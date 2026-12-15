import test from 'node:test';
import { webcrypto } from 'node:crypto';
import assert from 'node:assert/strict';
import { validateMailMessage } from '../../shared/mailReply.js';
import { readMailReply, sendMailReply } from '../../src/gmail/replySend.js';
const mailbox='operator@example.invalid';
const op='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const encode=value=>globalThis.Buffer.from(value,'utf8').toString('base64url');
function fixture(text='Please check parcel 123456789. '+ 'Full message '.repeat(400)) {
 const source={id:'source',threadId:'thread',internalDate:'1000',labelIds:['INBOX'],payload:{mimeType:'text/plain',headers:[
  {name:'From',value:'Demo <sender@example.invalid>'},{name:'Reply-To',value:'reply@example.invalid'},
  {name:'Subject',value:'Parcel 123456789 — запит'},{name:'Message-ID',value:'<source@example.invalid>'}],body:{data:encode(text)}}};
 const state={source,thread:[{id:'source',internalDate:'1000',labelIds:['INBOX']}],posts:[],previous:{},requests:[],ledger:{},response:{id:'sent',threadId:'thread'}};
 const storage={get:async key=>({[key]:state.ledger[key]}),set:async values=>Object.assign(state.ledger,values)};
 const fetchImpl=async(url,init={})=>{
  state.requests.push(url);
  const previous=/\/messages\/([^/?]+)\?/.exec(url)?.[1];
  if(previous && previous!=='source' && state.previous[previous])return {ok:true,json:async()=>state.previous[previous]};
  if(url.endsWith('/profile'))return {ok:true,json:async()=>({emailAddress:mailbox})};
  if(url.includes('/messages/source?'))return {ok:true,json:async()=>state.source};
  if(url.includes('/threads/thread?'))return {ok:true,json:async()=>({id:'thread',messages:state.thread})};
  if(url.endsWith('/messages/send')){state.posts.push(JSON.parse(init.body));if(state.fail)throw new Error('lost');return {ok:true,json:async()=>state.response};}
  throw new Error('Unexpected request');
 };
 return {state,storage,fetchImpl,token:'fake',mailbox,cryptoImpl:webcrypto};
}
async function request(f){const source=await readMailReply({...f,messageId:'source'});return {version:1,operationId:op,messageId:source.id,threadId:source.threadId,mailbox,to:source.to,body:'Hello,\nПеревіряємо.',confirmed:true,expectedRevision:source.revision};}

test('full source is untruncated; exact confirmed reply uses fresh source, UTF8 MIME and durable no-replay',async()=>{
 const f=fixture();const source=await readMailReply({...f,messageId:'source'});
 assert.ok(source.text.length>3500);assert.equal(source.text.endsWith('Full message '),true);assert.equal(source.replyAllowed,true);
 const args=await request(f);const sent=await sendMailReply({...f,args});assert.equal(sent.status,'sent');assert.equal(f.state.posts.length,1);
 const raw=globalThis.Buffer.from(f.state.posts[0].raw,'base64url').toString('utf8');
 assert.match(raw,/To: reply@example.invalid\r\n/);assert.match(raw,/From: operator@example.invalid\r\n/);assert.match(raw,/In-Reply-To: <source@example.invalid>/);
 assert.match(raw,/References: <source@example.invalid>/);assert.match(raw,/Subject: =\?UTF-8\?B\?/);assert.match(raw,/Content-Transfer-Encoding: base64/);assert.equal(f.state.posts[0].threadId,'thread');assert.doesNotMatch(raw,/\r\nCc:|\r\nBcc:/);
 assert.equal((await sendMailReply({...f,args:{...args,body:'Different edited reply',operationId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}})).status,'refused');assert.equal(f.state.posts.length,1);
});
test('lost HTTP response and concurrent sends cannot replay even with a new operation ID',async()=>{
 const f=fixture();const args=await request(f);f.state.fail=true;
 const outcomes=await Promise.all([sendMailReply({...f,args}),sendMailReply({...f,args})]);
 assert.ok(outcomes.every(outcome=>outcome.status==='uncertain'));assert.equal(f.state.posts.length,1);
 assert.equal((await sendMailReply({...f,args:{...args,operationId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'}})).status,'uncertain');assert.equal(f.state.posts.length,1);
});
test('unconfirmed, edited source/recipient, changed thread or failed ledger never posts',async()=>{
 for(const change of [args=>{args.confirmed=false;},args=>{args.to='other@example.invalid';},args=>{args.expectedRevision='b'.repeat(64);},args=>{args.body='';}]){
  const f=fixture();const args=await request(f);change(args);assert.equal((await sendMailReply({...f,args})).status,'refused');assert.equal(f.state.posts.length,0);
 }
 const f=fixture();const args=await request(f);f.state.thread.push({id:'newer',internalDate:'2000',labelIds:['SENT']});assert.equal((await sendMailReply({...f,args})).status,'refused');assert.equal(f.state.posts.length,0);
 const g=fixture();const args2=await request(g);g.storage.set=async()=>{throw new Error('disk failed');};assert.equal((await sendMailReply({...g,args:args2})).status,'refused');assert.equal(g.state.posts.length,0);
});
test('automated, ambiguous addresses and unsupported bodies remain displayable but cannot send',async()=>{
 for(const headers of [[{name:'Auto-Submitted',value:'auto-generated'}],[{name:'Reply-To',value:'other@example.invalid'}],[{name:'From',value:'Other <other@example.invalid>'}]]){
  const f=fixture();f.state.source.payload.headers.push(...headers);const read=await readMailReply({...f,messageId:'source'});assert.equal(read.replyAllowed,false);assert.ok(read.text);assert.equal(read.to,'');
 }
 const ambiguous=fixture();ambiguous.state.source.payload.headers.find(header=>header.name==='From').value='first@example.invalid, Demo <sender@example.invalid>';assert.equal((await readMailReply({...ambiguous,messageId:'source'})).replyAllowed,false);
 const encoded=fixture('Please check');encoded.state.source.payload.headers.find(header=>header.name==='Subject').value='=?UTF-8?B?'+globalThis.Buffer.from('Parcel 123456789 — запит').toString('base64')+'?=';const decoded=await readMailReply({...encoded,messageId:'source'});assert.equal(decoded.subject,'Parcel 123456789 — запит');assert.equal(decoded.replyAllowed,true);
 const f=fixture('No parcel here');f.state.source.payload.headers.find(header=>header.name==='Subject').value='Question';const manual=await readMailReply({...f,messageId:'source'});assert.equal(manual.replyAllowed,true);assert.equal(manual.to,'reply@example.invalid');assert.deepEqual(manual.consignments,[]);
 f.state.source.payload.mimeType='text/plain';f.state.source.payload.headers.push({name:'Content-Type',value:'text/plain; charset=unsupported-demo'});const read=await readMailReply({...f,messageId:'source'});assert.equal(read.noText,true);assert.equal(read.reason,'unsupported_charset');
});

function previous(f,id,date,text,labels=[]) {
 const raw={...globalThis.structuredClone(f.state.source),id,internalDate:String(date),labelIds:labels};
 raw.payload.body.data=encode(text);raw.payload.headers.find(header=>header.name==='From').value=labels.includes('SENT')?mailbox:'Earlier <earlier@example.invalid>';
 f.state.previous[id]=raw;f.state.thread.push({id,internalDate:String(date),labelIds:labels});return raw;
}
test('reply source includes only four most recent non-chat non-draft previous messages in chronological order',async()=>{
 const f=fixture('Current source remains unchanged.');
 for(let index=1;index<=5;index++)previous(f,`old${index}`,index*100,`Earlier body ${index}`,index===4?['SENT']:[]);
 previous(f,'draft',900,'Do not import draft',['DRAFT']);previous(f,'chat',950,'Do not import chat',['CHAT']);
 const source=await readMailReply({...f,messageId:'source'});
 assert.equal(source.text,'Current source remains unchanged.');
 assert.deepEqual(source.context.messages.map(item=>item.id),['old2','old3','old4','old5']);
 assert.equal(source.context.messages[2].from,mailbox);assert.equal(source.context.messages[0].date,200);
 assert.equal(source.context.messages[0].subject,'Parcel 123456789 — запит');
 assert.equal(source.context.truncated,true);assert.equal(source.context.unavailable,false);
 assert.ok(!f.state.requests.some(url=>/messages\/(?:draft|chat|old1)\?/.test(url)));
});
test('context size and unavailable bodies are explicit, bounded and validated',async()=>{
 const f=fixture();previous(f,'older',100,'a'.repeat(8000));previous(f,'newer',200,'b'.repeat(8000));
 let source=await readMailReply({...f,messageId:'source'});
 assert.equal(source.context.messages.reduce((total,item)=>total+item.text.length,0),12000);
 assert.equal(source.context.truncated,true);assert.equal(source.context.messages.at(-1).text,'b'.repeat(8000),'nearest context has priority');
 const copy=globalThis.structuredClone(source);copy.context.messages[0].text+='x';assert.throws(()=>validateMailMessage(copy),/context invalid/);
 for(const context of [{messages:[],truncated:false,unavailable:true},{messages:[],truncated:false},{messages:[],truncated:'yes',unavailable:false},{messages:[...source.context.messages,...source.context.messages,...source.context.messages],truncated:false,unavailable:false}])assert.throws(()=>validateMailMessage({...source,context}),/context invalid/);
 delete f.state.previous.older;
 source=await readMailReply({...f,messageId:'source'});assert.equal(source.context.unavailable,true);assert.deepEqual(source.context.messages.map(item=>item.id),['newer']);
});
test('changed earlier context refuses send even when current source and thread membership stay identical',async()=>{
 const f=fixture();const earlier=previous(f,'old',100,'First context.');
 const args=await request(f);earlier.payload.body.data=encode('Changed context.');
 assert.equal((await sendMailReply({...f,args})).status,'refused');assert.equal(f.state.posts.length,0);
});

test('unavailable context cannot authorize a reply or send even when its failed snapshot stays stable',async()=>{
 const f=fixture();previous(f,'missing',100,'Old context');delete f.state.previous.missing;
 const source=await readMailReply({...f,messageId:'source'});
 assert.equal(source.replyAllowed,false);assert.equal(source.reason,'context_unavailable');assert.equal(source.to,'');
 const args={...await request(f),to:'reply@example.invalid'};
 assert.equal((await sendMailReply({...f,args})).status,'refused');assert.equal(f.state.posts.length,0);
});
test('raw source and all thread labels are validated before draft/chat filtering',async()=>{
 for(const labels of [undefined,'INBOX',['INBOX',42],['CHAT'],['DRAFT']]) {
  const f=fixture();f.state.source.labelIds=labels;
  await assert.rejects(readMailReply({...f,messageId:'source'}),/Mail source labels invalid/);
 }
 for(const labels of ['CHAT',['CHAT',42],undefined]) {
  const f=fixture();f.state.thread.push({id:'ignored',internalDate:'50',labelIds:labels});
  await assert.rejects(readMailReply({...f,messageId:'source'}),/Mail thread unavailable/);
 }
});
test('thread changes during context hydration invalidate both preparation and send preflight',async()=>{
 for(const mode of ['read','send']) {
  const f=fixture();previous(f,'older',100,'Previous context');
  const args=mode==='send'?await request(f):null;
  const original=f.fetchImpl;
  f.fetchImpl=async(url,init)=>{
   const response=await original(url,init);
   if(url.includes('/messages/older?'))f.state.thread.push({id:'newReply',internalDate:'2000',labelIds:['INBOX']});
   return response;
  };
  if(mode==='read') {
   const source=await readMailReply({...f,messageId:'source'});assert.equal(source.replyAllowed,false);assert.equal(source.reason,'thread_changed');
  } else assert.equal((await sendMailReply({...f,args})).status,'refused');
  assert.equal(f.state.posts.length,0);
 }
});
