import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPendingBoard } from '../../bot/src/pendingBoard.js';
const guild='12345678901234567',channelId='22345678901234567',owner='32345678901234567',bot='42345678901234567';
const snapshot=()=>({version:2,depot:'22',checkedAt:'2026-12-18T12:00:00Z',total:1,processed:1,unchecked:0,failed:0,omitted:0,
 counts:{attention:1,review:0,on_delivery:0,waiting:0,ordinary:0,delivered:0},rows:[{consNumber:'123456789',parcel:'1',category:'attention',reason:'previous-day-pending',
 checkedAt:'2026-12-18T12:00:00Z',bay:'12',sequence_for_today:'none',date_arrive:'2026-12-15T10:00:00Z',days_at_depot:74/24,Last_status_scan:'CAD scan',cadDates:['2026-12-15'],waitingDays:74/24,latest:{type:'CAD scan',date:'2026-12-18',time:'09:00:00',depot:'22'}}]});
test('pending board retains one neutral panel; private list, exact parcel and PDF remain bound and expire',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'pending-board-'));let clock=Date.parse('2026-12-18T12:00:00Z'),sends=0,rendered;
 let message;const channel={id:channelId,guildId:guild,messages:{fetch:async id=>typeof id==='string'?message:new Map(message?[[message.id,message]]:[])},
 send:async payload=>{sends++;message={id:'52345678901234567',author:{id:bot},...payload,edit:async p=>{Object.assign(message,p);return message;}};return message;}};
 const board=createPendingBoard({path:join(dir,'state.json'),guildId:guild,botId:()=>bot,resolveChannel:async()=>channel,now:()=>clock,renderPdf:async data=>{rendered=data;return Buffer.from('%PDF-demo');}});
 try {
  const result={id:'result-one',status:'done',parcel:{pendingReview:snapshot()}};
  await board.publish(result,{requestedBy:owner,guildId:guild});await board.publish(result,{requestedBy:owner,guildId:guild});assert.equal(sends,1);
  assert.doesNotMatch(JSON.stringify(message.embeds),/123456789|Bay:12/);
  const ids=message.components.flatMap(row=>row.components).map(button=>button.custom_id);
  const responses=[];const interaction={user:{id:owner},guildId:guild,channelId,memberPermissions:{has:()=>true},message,
   deferReply:async p=>assert.equal(p.flags,64),editReply:async p=>responses.push(p)};
  await board.handle({...interaction,customId:ids.find(id=>id.includes(':list:'))});
  const list=responses.at(-1);assert.match(JSON.stringify(list),/sequence_for_today|Seq today/);assert.match(JSON.stringify(list),/none/);
  const selector=list.components.flatMap(row=>row.components).find(c=>c.type===3);
  await board.handle({...interaction,message:{id:'private'},customId:selector.custom_id,values:['0']});assert.match(JSON.stringify(responses.at(-1)),/Last_status_scan/);
  await board.handle({...interaction,customId:ids.find(id=>id.includes(':pdf:'))});assert.equal(responses.at(-1).files.length,1);assert.equal(rendered.rows[0].consNumber,'123456789');
  const before=rendered;rendered=null;
  await board.handle({...interaction,channelId:'wrong',customId:ids.find(id=>id.includes(':pdf:'))});assert.equal(rendered,null);assert.ok(before);
  const large=snapshot();large.total=8;large.processed=8;large.counts.attention=8;
  large.rows=Array.from({length:8},(_,index)=>({...large.rows[0],consNumber:String(123456780+index),bay:'A'.repeat(24),sequence_for_today:'B'.repeat(24),Last_status_scan:'C'.repeat(120)}));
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
 await assert.rejects(createPendingBoard(options).publish({...result,parcel:{pendingReview:{...snapshot(),version:1}}},actor));
 } finally {await rm(dir,{recursive:true,force:true});}
});
