import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMailReplyStore } from '../../bot/src/mailReplyStore.js';
import { createMailReplyWorkflow } from '../../bot/src/mailReplyWorkflow.js';

const source = overrides => ({version:1,id:'mail1',threadId:'thread1',mailbox:'depot@example.test',from:'Sender <sender@example.test>',subject:'Parcel 123456789',text:'Please check parcel 123456789.',to:'sender@example.test',revision:'a'.repeat(64),consignments:['123456789'],replyAllowed:true,context:{messages:[],truncated:false,unavailable:false},...overrides});
async function setup(context, overrides={}) {
  const directory=await mkdtemp(join(tmpdir(),'mail-reply-workflow-'));
  context.after(()=>rm(directory,{recursive:true,force:true}));
  const path=join(directory,'data','mail.json');
  const store=createMailReplyStore({path,now:()=>1000});
  const calls={read:0,lookup:0,propose:0,send:[]};
  const workflow=createMailReplyWorkflow({store,now:()=>2000,
    readMessage:async()=>{calls.read++;return source();},
    lookup:async number=>{calls.lookup++;return {consNumber:number,scans:[{parcel:'1',type:'At Depot',date:'12/12/2026',time:'10:00:00'}]};},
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
  },send:async()=>{assert.deepEqual(phases,['preparing','review','checking','sending']);return {status:'sent',messageId:'sent1'};}});
  const ready=await first.workflow.prepare(first.id,'owner');
  await first.workflow.confirm(first.id,{ownerId:'owner',revision:ready.revision});
  assert.deepEqual(phases,['preparing','review','checking','sending','sent']);
  const failed=await setup(context,{onChange:async record=>{if(record.state==='sending')throw new Error('Discord unavailable');}});
  const review=await failed.workflow.prepare(failed.id,'owner');
  await assert.rejects(failed.workflow.confirm(failed.id,{ownerId:'owner',revision:review.revision}),/Discord unavailable/);
  assert.equal(failed.calls.send.length,0);assert.equal((await failed.store.get(failed.id)).state,'sending');
  await assert.rejects(failed.workflow.confirm(failed.id,{ownerId:'owner',revision:review.revision}),/changed/);
});

test('preparation records parcel-specific facts and checks depot and email again before sending',async context=>{
  let current=source(),scans=[{parcel:'1',type:'Delivered',date:'12/12/2026',time:'10:00:00'},{parcel:'2',type:'At Depot',date:'12/12/2026',time:'09:00:00'}];
  const values=[];
  const {workflow,id,calls}=await setup(context,{readMessage:async()=>current,lookup:async consNumber=>({consNumber,scans}),propose:async value=>{values.push(value);return {status:'ok',replyText:'Please review both parcels.',needsHuman:true};}});
  const first=await workflow.prepare(id,'owner');
  assert.equal(first.evidence.consignment,'123456789');assert.equal(first.evidence.checkedAt,2000);
  assert.deepEqual(first.evidence.facts.map(fact=>fact.parcel),['1','2']);assert.match(first.evidence.revision,/^[a-f0-9]{64}$/);
  assert.equal(first.requestSummary,source().text);assert.equal(values[0].subject,source().subject);
  scans=[...scans,{parcel:'2',type:'Delivered',date:'12/12/2026',time:'11:00:00'}];
  const changed=await workflow.confirm(id,{ownerId:'owner',revision:first.revision});
  assert.equal(changed.state,'needs_input');assert.equal(changed.reason,'depot_changed');assert.equal(calls.send.length,0);
  const second=await workflow.prepare(id,'owner');
  current=source({revision:'b'.repeat(64)});
  const newMail=await workflow.confirm(id,{ownerId:'owner',revision:second.revision});
  assert.equal(newMail.reason,'source_changed');assert.equal(calls.send.length,0);
});

test('explicit parcel choice handles missing or multiple numbers with exact lookup and no guessing',async context=>{
  for(const incoming of [source({subject:'Question',text:'Please help',consignments:[]}),source({text:'123456789 and 123456780'})]) {
    const lookedUp=[];
    const {workflow,id}=await setup(context,{readMessage:async()=>incoming,lookup:async consNumber=>{lookedUp.push(consNumber);return {consNumber,scans:[]};}});
    const stopped=await workflow.prepare(id,'owner');assert.equal(stopped.state,'needs_input');assert.equal(lookedUp.length,0);
    const chosen=await workflow.prepare(id,'owner','123456780');
    assert.equal(chosen.state,'review');assert.equal(chosen.selectedConsignment,'123456780');assert.deepEqual(lookedUp,['123456780']);
    await assert.rejects(workflow.prepare(id,'owner','123'),/consignment/i);
  }
});

test('preflight failure and legacy drafts fail closed before any send; context reaches proposal intact',async context=>{
  let fail=false;let proposed;
  const incoming=source({context:{messages:[{id:'earlier',from:'Sender',date:1000,text:'Earlier question'}],truncated:false}});
  const {workflow,id,store,calls}=await setup(context,{readMessage:async()=>{if(fail)throw new Error('offline');return incoming;},propose:async value=>{proposed=value;return {status:'ok',replyText:'Reviewed.',needsHuman:false};}});
  const prepared=await workflow.prepare(id,'owner');assert.deepEqual(proposed.context,incoming.context);
  fail=true;const stopped=await workflow.confirm(id,{ownerId:'owner',revision:prepared.revision});
  assert.equal(stopped.state,'needs_input');assert.equal(stopped.reason,'preflight_unavailable');assert.equal(calls.send.length,0);
  fail=false;const fresh=await workflow.prepare(id,'owner');
  await store.update(id,item=>({...item,evidence:null}));
  const legacy=await workflow.confirm(id,{ownerId:'owner',revision:fresh.revision});
  assert.equal(legacy.reason,'evidence_missing');assert.equal(calls.send.length,0);
  for(const contextValue of [undefined,{messages:[],truncated:false,unavailable:true}]) {
    const unavailable=await setup(context,{readMessage:async()=>source({context:contextValue})});
    const stopped=await unavailable.workflow.prepare(unavailable.id,'owner','123456789');
    assert.equal(stopped.reason,'context_unavailable');assert.equal(unavailable.calls.propose,0);assert.equal(unavailable.calls.lookup,0);
  }
});

test('restart during preflight returns to manual review without treating an unsent email as uncertain',async context=>{
 const {workflow,id,store,path,calls}=await setup(context);
 await workflow.prepare(id,'owner');
 await store.update(id,item=>({...item,state:'checking',revision:item.revision+1}));
 const restarted=createMailReplyStore({path});
 const recovered=await restarted.get(id);
 assert.equal(recovered.state,'needs_input');assert.equal(recovered.reason,'preflight_interrupted');
 assert.equal(calls.send.length,0);
 await assert.rejects(workflow.confirm(id,{ownerId:'owner',revision:recovered.revision}),/changed|state/);
});

test('oversized email keeps fresh depot evidence so an owner-written reply can still be checked and sent',async context=>{
 const full=source({text:'Please check parcel 123456789. '+ 'x'.repeat(12000)});
 const {workflow,id,calls}=await setup(context,{readMessage:async()=>full});
 const prepared=await workflow.prepare(id,'owner');
 assert.equal(prepared.state,'needs_input');assert.equal(prepared.reason,'input_too_long');
 assert.ok(prepared.evidence);assert.equal(calls.propose,0);
 const edited=await workflow.edit(id,{ownerId:'owner',revision:prepared.revision,body:'My manually reviewed reply.'});
 const sent=await workflow.confirm(id,{ownerId:'owner',revision:edited.revision});
 assert.equal(sent.state,'sent');assert.equal(calls.send.length,1);
});
