import test from 'node:test';
import assert from 'node:assert/strict';
import { markMailRead } from '../../src/gmail/readState.js';
import { validateMailMarkRead, validateMailReadState } from '../../shared/mailReadState.js';
const mailbox='operator@example.invalid';
const args={version:1,messageId:'source',threadId:'thread',mailbox,confirmed:true};
function fixture(){
 const state={profile:mailbox,source:{id:'source',threadId:'thread',labelIds:['INBOX','UNREAD']},response:{id:'source',threadId:'thread',labelIds:['INBOX']},calls:[],fail:false};
 const fetchImpl=async(url,init={})=>{
  state.calls.push({url,method:init.method??'GET',body:init.body?JSON.parse(init.body):null});
  if(url.endsWith('/profile'))return {ok:true,json:async()=>({emailAddress:state.profile})};
  if(url.includes('/messages/source?'))return {ok:true,json:async()=>state.source};
  if(url.endsWith('/messages/source/modify')){
   if(state.fail)throw new Error('PRIVATE_SESSION_DETAIL');
   return {ok:true,json:async()=>state.response};
  }
  throw new Error('Unexpected request');
 };
 return {state,fetchImpl,token:'synthetic',mailbox,args};
}
test('confirmed read changes only the exact Gmail message UNREAD label and validates identity',async()=>{
 const f=fixture();
 const result=await markMailRead(f);
 assert.deepEqual(result,{version:1,status:'read',messageId:'source',threadId:'thread',mailbox});
 assert.equal(validateMailReadState(result),result);
 const writes=f.state.calls.filter(call=>call.method==='POST');
 assert.equal(writes.length,1);assert.deepEqual(writes[0].body,{removeLabelIds:['UNREAD']});
 assert.ok(writes[0].url.endsWith('/messages/source/modify'));
 assert.ok(f.state.calls.every(call=>!call.url.includes('/threads/')&&!call.url.includes('/send')));
 f.state.calls.length=0;f.state.source.labelIds=['INBOX'];
 assert.equal((await markMailRead(f)).status,'read');assert.equal(f.state.calls.filter(call=>call.method==='POST').length,0);
});
test('read refuses unconfirmed/wrong account/message/thread/excluded labels before any mutation',async()=>{
 for(const change of [f=>{f.args={...args,confirmed:false};},f=>{f.args={...args,messageId:'bad/path'};},f=>{f.args={...args,mailbox:'other@example.invalid'};},f=>{f.state.profile='other@example.invalid';},f=>{f.state.source.id='other';},f=>{f.state.source.threadId='other';},f=>{delete f.state.source.labelIds;},...['CHAT','DRAFT','TRASH','SPAM'].map(label=>f=>{f.state.source.labelIds.push(label);})]){
  const f=fixture();change(f);assert.equal((await markMailRead(f)).status,'refused');
  assert.equal(f.state.calls.filter(call=>call.method==='POST').length,0);
 }
 assert.throws(()=>validateMailMarkRead({...args,version:2}));
 assert.throws(()=>validateMailReadState({version:1,status:'read'}));
});
test('lost response or unverified modify result stays uncertain without automatic replay',async()=>{
 for(const change of [f=>{f.state.fail=true;},f=>{f.state.response.id='other';},f=>{f.state.response.threadId='other';},f=>{f.state.response.labelIds.push('UNREAD');},f=>{delete f.state.response.labelIds;}]){
  const f=fixture();change(f);const result=await markMailRead(f);
  assert.equal(result.status,'uncertain');assert.equal(f.state.calls.filter(call=>call.method==='POST').length,1);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|SESSION|DETAIL/);
 }
});
