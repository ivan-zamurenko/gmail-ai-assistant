import test from 'node:test';
import assert from 'node:assert/strict';
import { createSenderViews } from '../../bot/src/senderViews.js';
import { createResultRecovery } from '../../bot/src/resultRecovery.js';
const registry=[{account:'DEMO01',name:'Demo',category:'food',enabled:true}];
const result={id:'synthetic-result',status:'done',command:'sender_scan',args:{accounts:['DEMO01']},parcel:{senderScan:{version:1,depot:'22',checkedAt:'2026-12-05T12:00:00Z',accounts:[{account:'DEMO01',total:0,processed:0,failed:0,excluded:0,unchecked:0,rows:[]}]}}};
test('sender command preflights before one queue request; retained recovery publishes without replay or find fallback',async()=>{
 let queued=0,published=0,acknowledged=0;const sequence=[];
 const views=createSenderViews({registry,lists:{preflight:async()=>sequence.push('preflight'),publish:async()=>{published++;return {published:1,unavailable:0};}},
  enqueueAndWait:async task=>{queued++;sequence.push('queue');assert.equal(task.command,'sender_scan');return result;},acknowledge:async()=>{acknowledged++;}});
 const interaction={user:{id:'actor'},guildId:'guild',options:{getString:()=>null},deferReply:async options=>{assert.equal(options.flags,64);},editReply:async()=>{}};
 await views.command(interaction);assert.deepEqual(sequence,['preflight','queue']);assert.equal(queued,1);assert.equal(published,1);
 const recover=createResultRecovery({getResult:async()=>result,recoverSenders:views.deliver,renderFind:()=>assert.fail('sender snapshot must not become find card')});
 await recover({...interaction,isButton:()=>true,customId:'result:show:synthetic-result'});
 assert.equal(published,2);assert.equal(queued,1);assert.equal(acknowledged,2);
});
