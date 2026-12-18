import { pendingReviewPayload } from '../../bot/src/pendingViews.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInteractionHandler } from '../../bot/src/interactions.js';

test('pending review is private, admin-only, ACK after delivery and recovered without queue replay', async () => {
  const events=[];
  const result={id:'review-demo',command:'pending_review',status:'done',parcel:{pendingReview:{version:1,depot:'22',total:1,processed:1,unchecked:0,failed:0,omitted:0,checkedAt:'2026-12-01T12:00:00Z',counts:{attention:1,review:0,on_delivery:0,waiting:0,ordinary:0,delivered:0},rows:[{consNumber:'123456789',parcel:'1',category:'attention',reason:'previous-day-pending',waitingDays:2,cadDates:['2026-11-30'],latest:{type:'CAD',date:'2026-11-30',time:'08:00:00'}}]}}};
  const handler=createInteractionHandler({cfg:{guildId:'guild'},enqueueAndWait:async task=>{assert.equal(task.command,'pending_review');events.push('enqueue');return result;},getResult:async()=>result,acknowledgeResult:async()=>events.push('ack')});
  const interaction={user:{id:'owner'},guildId:'guild',commandName:'pending',isChatInputCommand:()=>true,isButton:()=>false,
    memberPermissions:{has:()=>false},options:{getSubcommand:()=> 'review'},reply:async()=>events.push('denied'),
    deferReply:async payload=>{assert.equal(payload.flags,64);events.push('defer');},editReply:async payload=>{assert.ok(payload.content);events.push('deliver');}};
  await handler(interaction);assert.deepEqual(events,['denied']);events.length=0;
  await handler({...interaction,memberPermissions:{has:()=>true}});assert.deepEqual(events,['defer','enqueue','deliver','ack']);events.length=0;
  await handler({...interaction,memberPermissions:{has:()=>true},commandName:undefined,isChatInputCommand:()=>false,isButton:()=>true,customId:'result:show:review-demo'});
  assert.deepEqual(events,['defer','deliver','ack']);
});


test('review renders constraint conflicts and timestamped last scan evidence', () => {
  const payload=pendingReviewPayload({status:'done',parcel:{pendingReview:{version:1,total:1,processed:1,unchecked:0,failed:0,omitted:0,checkedAt:'2026-12-01T12:00:00Z',counts:{attention:0,review:1,on_delivery:0,waiting:0,ordinary:0,delivered:0},rows:[{consNumber:'123456789',parcel:'1',category:'review',reason:'delivery-constraint-conflicts-with-ofd',cadDates:['2026-11-30'],latest:{type:'Out for Delivery',date:'2026-12-01',time:'09:15:00'}}]}}});
  assert.match(payload.content,/Out for Delivery/);assert.match(payload.content,/09:15:00/);assert.match(payload.content,/2026-12-01T12:00:00Z/);
});

test('inconsistent retained snapshots are rejected without ACK while valid partial counts render', async () => {
  const valid={version:1,total:2,processed:1,unchecked:1,failed:0,omitted:1,checkedAt:'2026-12-01T12:00:00Z',counts:{attention:1,review:0,on_delivery:0,waiting:0,ordinary:0,delivered:0},rows:[]};
  assert.match(pendingReviewPayload({status:'done',parcel:{pendingReview:valid}}).content,/Partial/);
  const malformed=[{omitted:0,counts:{attention:0,review:0,on_delivery:0,waiting:0,ordinary:0,delivered:0}}, {processed:3},{unchecked:0},{failed:2},{omitted:0},{checkedAt:'2026-02-30T12:00:00Z'},
    {rows:[{consNumber:'123456789',parcel:'1',category:'review',reason:'unverified-delivery-constraint',cadDates:[]}],omitted:0}];
  for(const changes of malformed) {
    let acknowledged=0;
    const result={id:'bad-review',status:'done',command:'pending_review',parcel:{pendingReview:{...valid,...changes}}};
    assert.throws(()=>pendingReviewPayload(result));
    const handler=createInteractionHandler({cfg:{guildId:'guild'},getResult:async()=>result,acknowledgeResult:async()=>{acknowledged++;}});
    await handler({user:{id:'owner'},guildId:'guild',memberPermissions:{has:()=>true},isChatInputCommand:()=>false,isButton:()=>true,
      customId:'result:show:bad-review',deferReply:async()=>{},editReply:async()=>{}});
    assert.equal(acknowledged,0);
  }
});

test('review failures expose only allowlisted diagnostic codes', () => {
  const known=pendingReviewPayload({status:'error',summary:'PENDING_REVIEW_DEPOT'});
  assert.match(known.content,/PENDING_REVIEW_DEPOT/);
  const unknown=pendingReviewPayload({status:'error',summary:'private-source-string'});
  assert.doesNotMatch(unknown.content,/private-source-string/);
});

test('pending command preflights channel, publishes before ACK and never acknowledges failed publication',async()=>{
 const {createPendingViews}=await import('../../bot/src/pendingViews.js');
 const events=[];let failure=false,channelFailure=false;
 const result={id:'review-new',status:'done',parcel:{pendingReview:{version:1,total:0,processed:0,unchecked:0,failed:0,omitted:0,checkedAt:'2026-12-18T12:00:00Z',counts:{attention:0,review:0,on_delivery:0,waiting:0,ordinary:0,delivered:0},rows:[]}}};
 const views=createPendingViews({board:{preflight:async()=>{if(channelFailure)throw new Error('channel');events.push('preflight');},publish:async()=>{events.push('publish');if(failure)throw new Error('publish');return 'https://discord.com/channels/1/2/3';}},
 enqueueAndWait:async()=>{events.push('queue');return result;},acknowledge:async()=>events.push('ack')});
 const interaction={deferred:true,user:{id:'owner'},guildId:'guild',editReply:async payload=>{events.push('reply');if(!failure&&!channelFailure)assert.match(payload.content,/https:\/\/discord/);}};
 await views.command(interaction,'review');assert.deepEqual(events,['preflight','queue','publish','reply','ack']);
 events.length=0;failure=true;await views.command(interaction,'review');assert.deepEqual(events,['preflight','queue','publish','reply']);
 events.length=0;channelFailure=true;await views.command(interaction,'review');assert.deepEqual(events,['reply']);
});
