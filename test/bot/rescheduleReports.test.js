import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRescheduleReports } from '../../bot/src/rescheduleReports.js';
const guildId='222222222222222222',owner='111111111111111111',channelId='333333333333333333',bot='555555555555555555';
const completed=Date.parse('2026-12-11T12:00:00Z');
const result=(dryRun=false)=>({id:'synthetic-run',command:'reschedule_apply',status:'done',args:{dryRun,mode:'all'},summary:'Done — Changed: 1 | Skipped: 2 | Review: 0 | Errors: 0',completedAt:{toMillis:()=>completed},execMs:9000,
 rescheduleTiming:{totalMs:15000,preparationMs:3000,executionMs:12000},parcel:{rescheduleResults:{version:1,lines:['123456789 ✅ CHANGE_DATE (PENDING) — CAD today','987654321 ⏭️ SKIP (PENDING) — No CAD']}}});
async function fixture(){
 const directory=await mkdtemp(join(tmpdir(),'reschedule-reports-'));let clock=completed,sends=0,deletes=0,sendError=false,message,payload;
 const channel={id:channelId,guildId,messages:{fetch:async id=>typeof id==='object'?new Map(message?[[message.id,message]]:[]):message},send:async value=>{
  sends++;payload=value;if(sendError===true)throw new Error('Uncertain send');
  message={id:'444444444444444444',author:{id:bot},embeds:value.embeds,delete:async()=>{deletes++;message=null;}};if(sendError==='after')throw new Error('Lost acknowledgement');return message;
 }};
 const options={path:join(directory,'state.json'),guildId,resolveChannel:async()=>channel,botId:()=>bot,now:()=>new Date(clock)};
 return {options,create:()=>createRescheduleReports(options),actor:{requestedBy:owner,guildId},get sends(){return sends;},get deletes(){return deletes;},get message(){return message;},get payload(){return payload;},set clock(value){clock=value;},set sendError(value){sendError=value;},close:()=>rm(directory,{recursive:true,force:true})};
}
test('reschedule report public summary is aggregate, timing durable, retry idempotent and expiry clears private rows after restart',async()=>{
 const f=await fixture();try{
  const reports=f.create();await reports.publish(result(),f.actor);
  assert.equal(f.sends,1);assert.doesNotMatch(JSON.stringify(f.payload),/123456789|987654321/);
  assert.match(f.payload.embeds[0].description,/Changed: 1/);
  assert.match(JSON.stringify(f.payload),/15\.0 s/);assert.match(JSON.stringify(f.payload),/3\.0 s/);
  await f.create().publish({...result(),rescheduleTiming:undefined},f.actor);assert.equal(f.sends,1);
  const saved=JSON.parse(await readFile(f.options.path,'utf8'));assert.equal(saved.entries[0].timing.totalMs,15000);
  f.clock=completed+12*60*60*1000;await f.create().cleanup();assert.equal(f.deletes,1);
  assert.doesNotMatch(await readFile(f.options.path,'utf8'),/123456789|987654321/);
  await assert.rejects(f.create().publish(result(),f.actor));assert.equal(f.sends,1);
 }finally{await f.close();}
});
test('dry-run is explicitly a preview, categories open privately and owner/admin/channel bindings reject foreign controls',async()=>{
 const f=await fixture();try{
  const reports=f.create();await reports.publish(result(true),f.actor);
  assert.match(f.payload.embeds[0].title,/DRY RUN/);assert.match(JSON.stringify(f.payload),/Will reschedule/);
  const customId=f.payload.components[0].components[0].custom_id;let privatePayload,flags;
  const interaction={customId,user:{id:owner},guildId,channelId,message:f.message,memberPermissions:{has:()=>true},
   deferReply:async value=>{flags=value.flags;},editReply:async value=>{privatePayload=value;return {id:'666666666666666666'};},reply:async value=>{privatePayload=value;},deferUpdate:async()=>{},followUp:async value=>{privatePayload=value;}};
  await reports.handle(interaction);assert.equal(flags,64);assert.match(JSON.stringify(privatePayload),/123456789/);assert.doesNotMatch(JSON.stringify(privatePayload),/987654321/);
  for(const override of [{user:{id:'777777777777777777'}},{memberPermissions:{has:()=>false}},{channelId:'888888888888888888'}]){
   privatePayload=null;await reports.handle({...interaction,...override});assert.doesNotMatch(JSON.stringify(privatePayload),/123456789/);
  }
  assert.equal(f.sends,1);
 }finally{await f.close();}
});
test('uncertain publication never blindly resends and missing completion or invalid lines cannot be retained',async()=>{
 const f=await fixture();try{
  f.sendError=true;await assert.rejects(f.create().publish(result(),f.actor));await assert.rejects(f.create().publish(result(),f.actor));assert.equal(f.sends,1);
  await assert.rejects(f.create().publish({...result(),id:'bad-time',completedAt:undefined},f.actor));
  await assert.rejects(f.create().publish({...result(),id:'bad-lines',parcel:{rescheduleResults:{version:1,lines:['x'.repeat(601)]}}},f.actor));
 }finally{await f.close();}
});
test('safe protected/no-op totals survive publicly while error summaries stay private; pages bind to private messages',async()=>{
 const f=await fixture();try{
  const reports=f.create();
  const value={...result(),summary:'No unprotected Pending consignments to reschedule | 🛡️ Protected skipped: 3 (🥑 Food: 2, 💊 Pharma: 1)',parcel:undefined};
  await reports.publish(value,f.actor);
  assert.match(f.payload.embeds[0].description,/Protected skipped: 3/);assert.match(f.payload.embeds[0].description,/No unprotected Pending/);
  const long={...result(),id:'long-result',status:'error',summary:'Could not inspect 123456789 | Date: 12/12/2026 (123456789)',parcel:{rescheduleResults:{version:1,lines:Array.from({length:12},(_,i)=>`${123456780+i} ⚠️ REVIEW (PENDING) — ${'reason '.repeat(60)}`)}}};
  await reports.publish(long,f.actor);assert.doesNotMatch(JSON.stringify(f.payload),/123456789/);
  let payload;const interaction={customId:f.payload.components[0].components.at(-1).custom_id,user:{id:owner},guildId,channelId,message:f.message,memberPermissions:{has:()=>true},
   deferReply:async()=>{},deferUpdate:async()=>{},editReply:async value=>{payload=value;return{id:'666666666666666666'};},followUp:async value=>{payload=value;}};
  await reports.handle(interaction);assert.match(JSON.stringify(payload),/Could not inspect 123456789/);
  assert.ok(payload.embeds[0].description.length<=4096);
  const next=payload.components.flatMap(row=>row.components).find(button=>button.label==='Next →').custom_id;
  await reports.handle({...interaction,customId:next,message:{id:'666666666666666666'}});assert.match(payload.embeds[0].footer.text,/Page 2/);
  await reports.handle({...interaction,customId:next,message:f.message});assert.match(payload.content,/unavailable/);
  f.clock=completed+12*60*60*1000;
  await f.create().handle(interaction);assert.match(payload.content,/unavailable/);
 }finally{await f.close();}
});

test('lost send acknowledgement reconciles after restart without duplicate and legacy execution time is labelled honestly',async()=>{
 const f=await fixture();try{
  f.sendError='after';
  await assert.rejects(f.create().publish({...result(),rescheduleTiming:undefined},f.actor));
  assert.match(JSON.stringify(f.payload),/Total: \*\*unavailable/);
  assert.match(JSON.stringify(f.payload),/Extension execution/);
  f.sendError=false;await f.create().publish({...result(),rescheduleTiming:undefined},f.actor);assert.equal(f.sends,1);
  const saved=JSON.parse(await readFile(f.options.path,'utf8'));assert.equal(saved.entries[0].status,'posted');
 }finally{await f.close();}
});
test('barcode photo, target, retry and error aggregates remain visible without publishing free-text diagnostics',async()=>{
 const f=await fixture();try{
  const reports=f.create();
  const summaries=[
   'Dry run — Photos: 5 | Recognized: 4 | Reschedule: 2 | File errors: 1 | Photos to review: 1 | Skipped: 1 | Review: 1 | Depot errors: 0',
   'Photos: 4/5 | Changed: 2 | File errors: 1 | Photos to review: 1 | Skipped: 1 | Review: 1 | Errors: 0 | Retry: 1 | Unresolved: 1',
   'Photos: 3 | Recognized: 2 | Exact targets: 0 | Saved targets: 1 | For retry: 1 | No match for 123456789',
  ];
  for(const [index,summary]of summaries.entries()){
   await reports.publish({...result(index===0),id:`barcode-${index}`,args:{mode:'barcodes',dryRun:index===0},summary},f.actor);
   for(const segment of summary.split(' | ').filter(value=>!value.startsWith('No match'))){
    assert.ok(f.payload.embeds[0].description.includes(segment),segment);
   }
   assert.doesNotMatch(JSON.stringify(f.payload),/123456789/);
  }
 }finally{await f.close();}
});

test('channel PDF keeps LIVE and DRY RUN separate, exports only authorized retained operations and denies forged controls',async()=>{
 const f=await fixture();let report,payload,renders=0,flags;
 try {
  f.options.renderReport=async data=>{renders++;report=data;return Buffer.from('%PDF-synthetic');};
  const reports=f.create();await reports.publish(result(true),f.actor);
  await reports.publish({...result(false),id:'foreign-run',summary:'Foreign owner result'}, {...f.actor,requestedBy:'777777777777777777'});
  await reports.publish({...result(false),id:'live-run'},f.actor);
  const button=f.payload.components.flatMap(row=>row.components).find(value=>value.label==='📄 Download DPD Report');assert.ok(button);
  const interaction={customId:button.custom_id,user:{id:owner},guildId,channelId,message:f.message,memberPermissions:{has:()=>true},
   deferReply:async value=>{flags=value.flags;},editReply:async value=>{payload=value;}};
  await reports.handle(interaction);assert.equal(flags,64);assert.equal(renders,1);assert.equal(payload.files[0].name,'dpd-rescheduled.pdf');
  assert.equal(report.rows.length,4);assert.doesNotMatch(JSON.stringify(report),/Foreign owner result/);assert.deepEqual(new Set(report.rows.map(row=>row.mode)),new Set(['DRY RUN','LIVE']));
  const {composeChannelReportPdf}=await import('../../bot/src/channelReportPdf.js');
  assert.equal((await composeChannelReportPdf(report)).subarray(0,5).toString(),'%PDF-');
  assert.match(report.notice,/not.*repeat|no.*operation/i);assert.match(report.notice,/omitted|limited/i);assert.match(JSON.stringify(report),/123456789/);
  for(const override of [{user:{id:'777777777777777777'}},{memberPermissions:{has:()=>false}},{channelId:'888888888888888888'},{message:{...f.message,author:{id:'999999999999999999'}}}]){
   payload=null;await reports.handle({...interaction,...override});assert.equal(renders,1);assert.ok(!payload.files);
  }
  f.clock=completed+12*60*60*1000;await reports.handle(interaction);assert.equal(renders,1);
 }finally{await f.close();}
});
