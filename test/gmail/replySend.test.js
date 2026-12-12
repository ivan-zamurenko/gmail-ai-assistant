import test from 'node:test';
import { webcrypto } from 'node:crypto';
import assert from 'node:assert/strict';
import { readMailReply, sendMailReply } from '../../src/gmail/replySend.js';
const mailbox='operator@example.invalid';
const op='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const encode=value=>globalThis.Buffer.from(value,'utf8').toString('base64url');
function fixture(text='Please check parcel 123456789. '+ 'Full message '.repeat(400)) {
 const source={id:'source',threadId:'thread',internalDate:'1000',payload:{mimeType:'text/plain',headers:[
  {name:'From',value:'Demo <sender@example.invalid>'},{name:'Reply-To',value:'reply@example.invalid'},
  {name:'Subject',value:'Parcel 123456789 — запит'},{name:'Message-ID',value:'<source@example.invalid>'}],body:{data:encode(text)}}};
 const state={source,thread:[{id:'source',internalDate:'1000',labelIds:['INBOX']}],posts:[],ledger:{},response:{id:'sent',threadId:'thread'}};
 const storage={get:async key=>({[key]:state.ledger[key]}),set:async values=>Object.assign(state.ledger,values)};
 const fetchImpl=async(url,init={})=>{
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
 const f=fixture('No parcel here');f.state.source.payload.headers.find(header=>header.name==='Subject').value='Question';assert.equal((await readMailReply({...f,messageId:'source'})).replyAllowed,false);
 f.state.source.payload.mimeType='text/plain';f.state.source.payload.headers.push({name:'Content-Type',value:'text/plain; charset=unsupported-demo'});const read=await readMailReply({...f,messageId:'source'});assert.equal(read.noText,true);assert.equal(read.reason,'unsupported_charset');
});
