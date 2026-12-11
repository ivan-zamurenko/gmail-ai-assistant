import test from 'node:test';
import assert from 'node:assert/strict';
import { planReschedule } from '../../bot/src/reschedulePlan.js';
const now=Date.parse('2026-12-07T10:00:00Z');
const policy={version:2,revision:1,issuedAt:now,expiresAt:now+7200000,senders:[{account:'123ABC',category:'food'}]};
const target={consId:'1',consNumber:'123456789'};
const source={version:1,depot:'22',checkedAt:new Date(now).toISOString(),pending:[target,{consId:'2',consNumber:'234567890'}],accounts:[{account:'123ABC',items:[target]}]};
test('bulk plan excludes exact protected identities, rejects missing/ambiguous/stale sources',()=>{
 const plan=planReschedule(source,policy,now);
 assert.deepEqual(plan.targets,[{consId:'2',consNumber:'234567890',type:'PopUp'}]);
 assert.deepEqual(plan.protectedSkipped,{food:1,pharma:0});
 assert.throws(()=>planReschedule({...source,accounts:[]},policy,now));
 assert.throws(()=>planReschedule({...source,accounts:[{account:'123ABC',error:true}]},policy,now));
 assert.throws(()=>planReschedule({...source,pending:[target,{consId:'1',consNumber:'345678901'}]},policy,now));
 assert.throws(()=>planReschedule(source,policy,now+16*60000));
});

test('registry lease survives restart and an old completion cannot unlock a new operation',async context=>{
 const {mkdtemp,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const {createSenderRegistryStore}=await import('../../bot/src/senderRegistryStore.js');
 const directory=await mkdtemp(join(tmpdir(),'sender-policy-'));context.after(()=>rm(directory,{recursive:true,force:true}));
 let clock=now;
 const options={path:join(directory,'registry.json'),seed:[{account:'DEMO01',name:'Demo',category:'food',enabled:true,excludeFromReschedule:true}],now:()=>clock};
 let store=createSenderRegistryStore(options);
 const first=store.begin();
 store=createSenderRegistryStore(options);
 assert.throws(()=>store.update('DEMO02',{name:'Second',category:'pharma',enabled:true,excludeFromReschedule:true}),/running|uncertain/);
 clock=first.expiresAt+1;const second=store.begin();
 store.finish(first.leaseId);
 assert.throws(()=>store.update('DEMO01',{enabled:false}),/running|uncertain/);
 store.finish(second.leaseId);store.update('DEMO01',{enabled:false});
 assert.equal(store.list()[0].excludeFromReschedule,true);
 store.update('DEMO02',{name:'Second',category:'pharma',enabled:true,excludeFromReschedule:true});
 assert.equal(store.begin().senders.length,2);
});

test('each run reads a fresh list; incomplete preparation never applies; uncertain apply retains lease',async()=>{
 const {createRescheduleCoordinator}=await import('../../bot/src/rescheduleCoordinator.js');
 const realNow=Date.now();
 const freshPolicy={...policy,issuedAt:realNow,expiresAt:realNow+7200000,leaseId:'demo'};
 const freshSource={...source,checkedAt:new Date(realNow).toISOString()};
 const calls=[],finished=[];
 let response=freshSource,uncertain=false;
 const run=createRescheduleCoordinator({guildId:'demo',registry:{begin:()=>freshPolicy,finish:id=>finished.push(id)},acknowledgeResult:async()=>{},
   enqueueAndWait:async task=>{calls.push(task);if(task.command==='reschedule_read')return {id:'read',status:'done',parcel:{rescheduleSource:response}};
     if(uncertain)throw new Error('Uncertain');return {id:'apply',status:'done'};}});
 const task={command:'reschedule',args:{mode:'all',dryRun:true},requestedBy:'operator'};
 await run(task);await run({...task,args:{mode:'all',dryRun:false}});
 assert.deepEqual(calls.map(task=>task.command),['reschedule_read','reschedule_apply','reschedule_read','reschedule_apply']);
 assert.equal(calls[1].args.executionPlan.targets.length,1);
 response={...freshSource,accounts:[]};await assert.rejects(run(task),/incomplete/);
 assert.equal(calls.at(-1).command,'reschedule_read');
 response=freshSource;uncertain=true;const completed=finished.length;await assert.rejects(run(task),/Uncertain/);
 assert.equal(finished.length,completed);
});


test('preparation failure exposes only approved diagnostics and never starts apply',async()=>{
 const {createRescheduleCoordinator}=await import('../../bot/src/rescheduleCoordinator.js');
 const {RESCHEDULE_READ_MESSAGES}=await import('../../shared/rescheduleReadDiagnostics.js');
 const {safeErrorMessage}=await import('../../bot/src/errors.js');
 let summary=RESCHEDULE_READ_MESSAGES.LIST_SIZE,finished=0;
 const run=createRescheduleCoordinator({registry:{begin:()=>policy,finish:()=>finished++},
  enqueueAndWait:async task=>{assert.equal(task.command,'reschedule_read');return {status:'error',summary};}});
 for(const sourceMessage of [RESCHEDULE_READ_MESSAGES.LIST_SIZE,'PRIVATE_SESSION']) {
  summary=sourceMessage;
  await assert.rejects(run({args:{mode:'all'}}),error=>{
   assert.equal(safeErrorMessage(error),sourceMessage==='PRIVATE_SESSION'?RESCHEDULE_READ_MESSAGES.SOURCE:sourceMessage);return true;
  });
 }
 assert.equal(finished,2);
});

test('reschedule timing includes preparation and queued execution, excluding report delivery',async()=>{
 const {createRescheduleCoordinator}=await import('../../bot/src/rescheduleCoordinator.js');
 let clock=Date.now();const started=clock;
 const run=createRescheduleCoordinator({now:()=>clock,registry:{begin:()=>({...policy,issuedAt:started,expiresAt:started+7200000}),finish:()=>{}},
  acknowledgeResult:async()=>{clock+=9000;},enqueueAndWait:async task=>{
   if(task.command==='reschedule_read'){clock+=2000;return {id:'read',status:'done',parcel:{rescheduleSource:{...source,checkedAt:new Date(started).toISOString()}}};}
   clock+=3000;return {id:'apply',status:'done',execMs:2500};
  }});
 const result=await run({command:'reschedule',args:{mode:'all',dryRun:true},requestedBy:'operator'});
 assert.deepEqual(result.rescheduleTiming,{totalMs:5000,preparationMs:2000,executionMs:3000,completedAt:new Date(started+5000).toISOString()});
 assert.equal(result.execMs,2500);
});
