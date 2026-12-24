import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPendingBoard } from '../../bot/src/pendingBoard.js';
const guild='12345678901234567',channelId='22345678901234567',owner='32345678901234567',bot='42345678901234567';
const snapshot=()=>({version:4,depot:'22',checkedAt:'2026-12-18T12:00:00Z',total:1,processed:1,unchecked:0,failed:0,omitted:0,
 counts:{attention:1,review:0,on_delivery:0,waiting:0,ordinary:0,delivered:0},rows:[{consNumber:'123456789',parcel:'1',category:'attention',reason:'previous-day-pending',
 depotConfirmed:true,cadAlert:null,checkedAt:'2026-12-18T12:00:00Z',bay:'12',sequence_for_today:'none',date_arrive:'2026-12-15T10:00:00Z',days_at_depot:74/24,Last_status_scan:'CAD scan',cadDates:['2026-12-15'],waitingDays:74/24,latest:{type:'CAD scan',date:'2026-12-18',time:'09:00:00',depot:'22'}}]});
test('pending board retains one neutral panel; private list, exact parcel and PDF remain bound and expire',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'pending-board-'));let clock=Date.parse('2026-12-18T12:00:00Z'),sends=0,rendered;
 let message;const channel={id:channelId,guildId:guild,messages:{fetch:async id=>typeof id==='string'?message:new Map(message?[[message.id,message]]:[])},
 send:async payload=>{sends++;message={id:'52345678901234567',author:{id:bot},...payload,edit:async p=>{Object.assign(message,p);return message;}};return message;}};
 const board=createPendingBoard({path:join(dir,'state.json'),guildId:guild,botId:()=>bot,resolveChannel:async()=>channel,now:()=>clock,renderPdf:async data=>{rendered=data;return Buffer.from('%PDF-demo');}});
 try {
  const result={id:'result-one',status:'done',parcel:{pendingReview:snapshot()}};
  await board.publish(result,{requestedBy:owner,guildId:guild});await board.publish(result,{requestedBy:owner,guildId:guild});assert.equal(sends,1);
  assert.match(message.embeds[0].title,/Over 2 days/);assert.match(message.embeds[0].description,/🔴.*1/);
  assert.doesNotMatch(JSON.stringify(message.embeds),/72h|unknown age/i);
  assert.doesNotMatch(JSON.stringify(message.embeds),/123456789|Bay:12/);
  const ids=message.components.flatMap(row=>row.components).map(button=>button.custom_id);
  const responses=[];const interaction={user:{id:owner},guildId:guild,channelId,memberPermissions:{has:()=>true},message,
   deferReply:async p=>assert.equal(p.flags,64),editReply:async p=>responses.push(p)};
  await board.handle({...interaction,customId:ids.find(id=>id.includes(':list:'))});
  const list=responses.at(-1);assert.match(JSON.stringify(list),/sequence_for_today|Seq today/);assert.match(JSON.stringify(list),/none/);
  const selector=list.components.flatMap(row=>row.components).find(c=>c.type===3);
  await board.handle({...interaction,message:{id:'private'},customId:selector.custom_id,values:['0']});assert.match(JSON.stringify(responses.at(-1)),/Last_status_scan/);
  await board.handle({...interaction,customId:ids.find(id=>id.includes(':pdf:'))});assert.equal(responses.at(-1).files.length,1);assert.equal(rendered.rows[0].consNumber,'123456789');
  const mixed=snapshot();mixed.total=4;mixed.processed=4;mixed.counts={attention:1,review:2,on_delivery:1,waiting:0,ordinary:0,delivered:0};
  mixed.rows=[{...mixed.rows[0],date_arrive:'2026-12-16T11:00:00Z',days_at_depot:49/24,waitingDays:49/24},
   {...mixed.rows[0],consNumber:'123456780',category:'review',date_arrive:'2026-12-16T12:00:00Z',days_at_depot:2,waitingDays:2},
   {...mixed.rows[0],consNumber:'123456781',category:'review',depotConfirmed:false,date_arrive:null,days_at_depot:null},
   {...mixed.rows[0],consNumber:'123456782',category:'on_delivery',depotConfirmed:false}];
  await board.publish({...result,id:'mixed',parcel:{pendingReview:mixed}},{requestedBy:owner,guildId:guild});
  const mixedIds=message.components.flatMap(row=>row.components).map(button=>button.custom_id);
  await board.handle({...interaction,message,customId:mixedIds.find(id=>id.includes(':pdf:'))});
  assert.equal(rendered.rows.length,1);assert.equal(rendered.rows[0].consNumber,'123456789');
  await board.handle({...interaction,message,customId:mixedIds.find(id=>id.includes(':list:'))});
  assert.doesNotMatch(JSON.stringify(responses.at(-1)),/123456780|123456781|123456782/);
  assert.match(JSON.stringify(responses.at(-1)),/📍|⏱/);
  const flagged=snapshot();flagged.total=3;flagged.processed=3;flagged.counts.review=2;
  flagged.rows.push(...[1,null].map((days,index)=>({...flagged.rows[0],consNumber:String(123456780+index),category:'review',reason:'missing-cad-after-return',depotConfirmed:false,
   date_arrive:days===null?null:'2026-12-17T12:00:00Z',days_at_depot:days,waitingDays:days,
   cadAlert:{type:'Optimized for next day',at:'2026-12-18T10:00:00Z'},Last_status_scan:'Optimized for next day',latest:{type:'Optimized for next day',depot:'22'}})));
  await board.publish({...result,id:'flagged',parcel:{pendingReview:flagged}},{requestedBy:owner,guildId:guild});
  assert.match(message.embeds[0].description,/Missing CAD[^\n]*2/);
  const flaggedIds=message.components[0].components.map(button=>button.custom_id);
  await board.handle({...interaction,message,customId:flaggedIds.find(id=>id.includes(':pdf:'))});
  assert.equal(rendered.rows.length,3);assert.match(rendered.rows[0].check,/MISSING CAD/);
  assert.equal((await board.workday()).count,1);assert.equal((await board.workday()).missingCad,2);
  await board.handle({...interaction,message,customId:flaggedIds.find(id=>id.includes(':list:'))});
  assert.match(responses.at(-1).embeds[0].description,/Missing CAD/);
  assert.match(responses.at(-1).embeds[0].description,/123456780|123456781/);
  const before=rendered;rendered=null;
  await board.handle({...interaction,channelId:'wrong',customId:ids.find(id=>id.includes(':pdf:'))});assert.equal(rendered,null);assert.ok(before);
  const large=snapshot();large.total=8;large.processed=8;large.counts.attention=8;
  large.rows=Array.from({length:8},(_,index)=>({...large.rows[0],consNumber:String(123456780+index),bay:'A'.repeat(24),sequence_for_today:'B'.repeat(24),Last_status_scan:'Returned'+' '.repeat(103)+'to depot',latest:{...large.rows[0].latest,type:'Returned'+' '.repeat(103)+'to depot'}}));
  await board.publish({...result,id:'result-large',parcel:{pendingReview:large}},{requestedBy:owner,guildId:guild});
  const listId=message.components[0].components.find(button=>button.custom_id.includes(':list:')).custom_id;
  await board.handle({...interaction,message,customId:listId});
  assert.ok(responses.at(-1).content.length<=2000);assert.ok(responses.at(-1).embeds[0].description.length<=4096);
  assert.match(responses.at(-1).embeds[0].description,/123456787/);
  clock+=13*60*60*1000;await board.handle({...interaction,customId:ids.find(id=>id.includes(':pdf:'))});assert.equal(rendered,null);
  await board.cleanup();assert.deepEqual(message.components,[]);
 } finally {await rm(dir,{recursive:true,force:true});}
});
test('pending publication lost acknowledgement recovers by marker without a duplicate send',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'pending-lost-'));let sends=0,message;
 const channel={id:channelId,guildId:guild,messages:{fetch:async id=>typeof id==='string'?message:new Map(message?[[message.id,message]]:[])},send:async payload=>{
  sends++;message={id:'52345678901234567',author:{id:bot},...payload,edit:async p=>{Object.assign(message,p);return message;}};throw new Error('lost acknowledgement');}};
 const options={path:join(dir,'state.json'),guildId:guild,botId:()=>bot,resolveChannel:async()=>channel,now:()=>Date.parse('2026-12-18T12:00:00Z')};
 try {const result={id:'result',status:'done',parcel:{pendingReview:snapshot()}},actor={guildId:guild,requestedBy:owner};
 await assert.rejects(createPendingBoard(options).publish(result,actor));
 await createPendingBoard(options).publish(result,actor);assert.equal(sends,1);
 const legacy=JSON.parse(await readFile(options.path,'utf8'));legacy.review.version=3;
 message.embeds[0].footer.text=`DPD pending 72h · ${legacy.token}`;
 await writeFile(options.path,JSON.stringify(legacy));
 const edit=message.edit;let cleanupEdits=0;message.edit=async payload=>{if(++cleanupEdits===1)throw new Error('temporary edit failure');return edit(payload);};
 await assert.rejects(createPendingBoard(options).cleanup());
 await createPendingBoard(options).cleanup();assert.equal(cleanupEdits,2);
 assert.deepEqual(message.components,[]);assert.match(message.content,/over 48 hours/);
 assert.equal(JSON.parse(await readFile(options.path,'utf8')).review,undefined);assert.equal(sends,1);

 for(const version of [1,2,3])await assert.rejects(createPendingBoard(options).publish({...result,parcel:{pendingReview:{...snapshot(),version}}},actor));
 } finally {await rm(dir,{recursive:true,force:true});}
});
