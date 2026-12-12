import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMailReplyStore } from '../../bot/src/mailReplyStore.js';
import { createMailReplyWorkflow } from '../../bot/src/mailReplyWorkflow.js';

const source = overrides => ({version:1,id:'mail1',threadId:'thread1',mailbox:'depot@example.test',from:'Sender <sender@example.test>',subject:'Parcel 123456789',text:'Please check parcel 123456789.',to:'sender@example.test',revision:'a'.repeat(64),consignments:['123456789'],replyAllowed:true,...overrides});
async function setup(context, overrides={}) {
  const directory=await mkdtemp(join(tmpdir(),'mail-reply-workflow-'));
  context.after(()=>rm(directory,{recursive:true,force:true}));
  const path=join(directory,'data','mail.json');
  const store=createMailReplyStore({path,now:()=>1000});
  const calls={read:0,lookup:0,propose:0,send:[]};
  const workflow=createMailReplyWorkflow({store,now:()=>2000,
    readMessage:async()=>{calls.read++;return source();},
    lookup:async number=>{calls.lookup++;return {consNumber:number,scans:[{date:'12/12/2026'}]};},
    propose:async()=>{calls.propose++;return {status:'ok',replyText:'Your parcel is at the depot.',needsHuman:false};},
    send:async args=>{calls.send.push(args);return {version:1,status:'sent',messageId:'sent1'};},...overrides});
  const entry=await store.upsertInbox(source());
  return {path,store,workflow,calls,id:entry.id};
}

test('durable inbox dedupes source without overwriting full text or owner edits; new message is separate',async context=>{
  const {path,store,id}=await setup(context);
  await store.update(id,item=>({...item,source:source({text:'Complete '.repeat(1000)}),bindings:{inbox:{messageId:'card1'}}}));
  const again=await store.upsertInbox(source({text:'Clipped'}));
  assert.equal(again.id,id);assert.equal(again.source.text,'Complete '.repeat(1000));
  const next=await store.upsertInbox(source({id:'mail2'}));assert.notEqual(next.id,id);
  const reloaded=createMailReplyStore({path});
  assert.equal((await reloaded.list()).length,2);
  assert.equal((await reloaded.get(id)).bindings.inbox.messageId,'card1');
  assert.equal((await stat(path)).mode & 0o777,0o600);
  assert.equal((await stat(join(path,'..'))).mode & 0o777,0o700);
  await assert.rejects(store.update(id,item=>({...item,sourceMessageId:'another'})),/identity/);
});

test('prepare grounds exact source; stale edit and confirmation fail, exact reviewed revision sends once',async context=>{
  const {store,workflow,calls,id}=await setup(context);
  const prepared=await workflow.prepare(id,'owner');
  assert.equal(prepared.state,'review');assert.equal(prepared.source.text,source().text);
  const edited=await workflow.edit(id,{ownerId:'owner',revision:prepared.revision,body:'My reviewed response.'});
  await assert.rejects(workflow.confirm(id,{ownerId:'owner',revision:prepared.revision}),/changed/);
  await assert.rejects(workflow.edit(id,{ownerId:'intruder',revision:edited.revision,body:'Hijack'}),/owner/);
  const results=await Promise.allSettled([workflow.confirm(id,{ownerId:'owner',revision:edited.revision}),workflow.confirm(id,{ownerId:'owner',revision:edited.revision})]);
  assert.equal(results.filter(item=>item.status==='fulfilled').length,1);
  assert.equal(calls.send.length,1);assert.equal(calls.send[0].body,'My reviewed response.');
  assert.equal(calls.send[0].expectedRevision,source().revision);assert.equal(calls.send[0].confirmed,true);
  assert.equal((await store.get(id)).state,'sent');
  await assert.rejects(workflow.prepare(id,'owner'),/state/);
});

test('refuse returns case to inbox; duplicate prepare cannot generate twice and preparation restart is recoverable',async context=>{
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  const {store,path,workflow,id,calls}=await setup(context,{propose:async()=>{await pending;return {status:'ok',replyText:'At depot.',needsHuman:false};}});
  const preparing=workflow.prepare(id,'owner');
  // Wait on state, not timing, before issuing a competing request.
  while((await store.get(id)).state!=='preparing')await new Promise(resolve=>globalThis.setTimeout(resolve,1));
  await assert.rejects(workflow.prepare(id,'owner'),/state/);
  release();const prepared=await preparing;
  const refused=await workflow.refuse(id,{ownerId:'owner',revision:prepared.revision});
  assert.equal(refused.state,'inbox');assert.equal(refused.body,'');assert.equal(calls.send.length,0);
  await store.update(id,item=>({...item,state:'preparing'}));
  const reloaded=createMailReplyStore({path});assert.equal((await reloaded.get(id)).state,'needs_input');
});

test('timeout and restart of claimed send remain uncertain with no resend or refusal escape',async context=>{
  const {path,store,workflow,id,calls}=await setup(context,{send:async()=>{throw new Error('Untrusted provider payload');}});
  const prepared=await workflow.prepare(id,'owner');
  const result=await workflow.confirm(id,{ownerId:'owner',revision:prepared.revision});
  assert.equal(result.state,'uncertain');assert.equal(result.reason,'send_uncertain');
  await assert.rejects(workflow.confirm(id,{ownerId:'owner',revision:result.revision}),/state/);
  await assert.rejects(workflow.refuse(id,{ownerId:'owner',revision:result.revision}),/state/);
  await store.update(id,item=>({...item,state:'sending'}));
  const reloaded=createMailReplyStore({path});assert.equal((await reloaded.get(id)).state,'uncertain');
  assert.equal(calls.send.length,0);
});

test('missing or ambiguous consignment and mismatched parcel never reach AI; policy refusal blocks editing',async context=>{
  for(const incoming of [source({text:'Question',subject:'Question',consignments:[]}),source({text:'123456789 and 123456780',consignments:['123456789','123456780']})]){
    const {workflow,calls,id}=await setup(context,{readMessage:async()=>incoming});
    const result=await workflow.prepare(id,'owner');
    assert.equal(result.state,'needs_input');assert.equal(calls.lookup,0);assert.equal(calls.propose,0);
  }
  const mismatched=await setup(context,{lookup:async()=>({consNumber:'123456780'})});
  assert.equal((await mismatched.workflow.prepare(mismatched.id,'owner')).reason,'parcel_ambiguous');assert.equal(mismatched.calls.propose,0);
  const refused=await setup(context,{readMessage:async()=>source({replyAllowed:false,reason:'automated_mail',to:''})});
  const result=await refused.workflow.prepare(refused.id,'owner');
  await assert.rejects(refused.workflow.edit(refused.id,{ownerId:'owner',revision:result.revision,body:'Anything'}),/eligible/);
});

test('source mismatch cannot replace a case; rejected AI text is not retained as a sendable proposal',async context=>{
  const mismatch=await setup(context,{readMessage:async()=>source({id:'mail2'})});
  assert.equal((await mismatch.workflow.prepare(mismatch.id,'owner')).reason,'source_changed');
  assert.equal(mismatch.calls.propose,0);
  const rejected=await setup(context,{propose:async()=>({status:'rejected',replyText:'Guaranteed delivery tomorrow.',reason:'unsupported_commitment'})});
  const result=await rejected.workflow.prepare(rejected.id,'owner');
  assert.equal(result.state,'needs_input');assert.equal(result.body,'');
  await assert.rejects(rejected.workflow.confirm(rejected.id,{ownerId:'owner',revision:result.revision}),/state/);
});

test('publication shows preparation before AI and disables Send before transport; failed publication cannot send',async context=>{
  const phases=[];
  const first=await setup(context,{onChange:async record=>phases.push(record.state),propose:async()=>{
    assert.deepEqual(phases,['preparing']);return {status:'ok',replyText:'Reviewed response.',needsHuman:false};
  },send:async()=>{assert.deepEqual(phases,['preparing','review','sending']);return {status:'sent',messageId:'sent1'};}});
  const ready=await first.workflow.prepare(first.id,'owner');
  await first.workflow.confirm(first.id,{ownerId:'owner',revision:ready.revision});
  assert.deepEqual(phases,['preparing','review','sending','sent']);
  const failed=await setup(context,{onChange:async record=>{if(record.state==='sending')throw new Error('Discord unavailable');}});
  const review=await failed.workflow.prepare(failed.id,'owner');
  await assert.rejects(failed.workflow.confirm(failed.id,{ownerId:'owner',revision:review.revision}),/Discord unavailable/);
  assert.equal(failed.calls.send.length,0);assert.equal((await failed.store.get(failed.id)).state,'sending');
  await assert.rejects(failed.workflow.confirm(failed.id,{ownerId:'owner',revision:review.revision}),/changed/);
});
