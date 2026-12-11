import test from 'node:test';
import { setImmediate } from 'node:timers';
import assert from 'node:assert/strict';
import { createInteractionHandler } from '../../bot/src/interactions.js';

const result={id:'result-demo',command:'reschedule_apply',args:{mode:'all',dryRun:true},status:'done',summary:'No unprotected Pending consignments to reschedule'};
function fixture({unavailable=false,failPublish=false}={}) {
 const events=[], replies=[];
 const reports={preflight:async()=>{events.push('preflight');if(unavailable)throw new Error('unavailable');},
  publish:async(value,actor)=>{events.push('publish');assert.equal(value,result);assert.equal(actor.requestedBy,'owner');if(failPublish)throw new Error('publish failed');return {channelId:'reports',messageId:'message'};},
  handle:async()=>events.push('control')};
 const handler=createInteractionHandler({cfg:{guildId:'guild'},rescheduleReports:reports,
  enqueueAndWait:async()=>{events.push('enqueue');return result;},getResult:async()=>result,
  acknowledgeResult:async()=>events.push('ack'),buildParcelEmbed:()=>assert.fail('never render a reschedule as parcel')});
 const interaction={user:{id:'owner'},guildId:'guild',channelId:'original',commandName:'reschedule',memberPermissions:{has:()=>true},
  options:{getSubcommand:()=> 'all',getBoolean:()=>true},isChatInputCommand:()=>true,isButton:()=>false,
  deferReply:async()=>{},editReply:async value=>replies.push(value),channel:{send:async()=>assert.fail('No reports in invocation channel')}};
 return {handler,interaction,events,replies};
}

test('all/no-op report is persisted before ACK; recovery republishes without depot replay and controls stay admin-only',async()=>{
 const f=fixture();await f.handler(f.interaction);
 assert.deepEqual(f.events,['preflight','enqueue','publish','ack']);
 assert.match(f.replies.at(-1).content,/reports/);
 f.events.length=0;await f.handler({...f.interaction,isChatInputCommand:()=>false,isButton:()=>true,customId:'result:show:result-demo'});
 assert.deepEqual(f.events,['publish','ack']);
 f.events.length=0;await f.handler({...f.interaction,isChatInputCommand:()=>false,isButton:()=>true,customId:'rescheduled:open:demo:all:0'});
 assert.deepEqual(f.events,['control']);
 f.events.length=0;await f.handler({...f.interaction,isChatInputCommand:()=>false,isButton:()=>true,customId:'rescheduled:open:demo:all:0',memberPermissions:{has:()=>false},reply:async()=>f.events.push('denied')});
 assert.deepEqual(f.events,['denied']);
});

test('channel preflight blocks queue; failed publication keeps result unacknowledged and never repeats mutation',async()=>{
 const unavailable=fixture({unavailable:true});await unavailable.handler(unavailable.interaction);
 assert.deepEqual(unavailable.events,['preflight']);
 assert.match(unavailable.replies.at(-1),/rescheduled-📅.*not started/);
 const failed=fixture({failPublish:true});await failed.handler(failed.interaction);
 assert.deepEqual(failed.events,['preflight','enqueue','publish']);
 assert.match(failed.replies.at(-1),/saved result|result/);
});

test('long barcode result uses retained report channel, even after interaction token expires',async()=>{
 const f=fixture();await f.handler({...f.interaction,options:{getSubcommand:()=> 'barcodes',getBoolean:()=>true},autoCleanupExpired:true});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(f.events,['preflight','enqueue','publish','ack']);
});
