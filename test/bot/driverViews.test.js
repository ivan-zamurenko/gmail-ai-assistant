import test from 'node:test';
import assert from 'node:assert/strict';

test('driver sync confirms conflicting snapshot privately, denies other actor and only ACKs after save/delivery', async () => {
  const { createDriverViews } = await import('../../bot/src/driverViews.js');
  const events = [], result = { id:'demo', status:'done', parcel: { driverAssignments: { version:1, depot:'22',date:'2026-11-30', rows:[{route:'03',driver:'DEMO_B'}] } } };
  let payload;
  const view = createDriverViews({ store: { sync: async (_s, options) => { events.push('save'); return options?.expected ? {saved:1,conflicts:[]} : {saved:0,conflicts:[{route:'03',driver:'DEMO_B'}],current:[{route:'03',driver:'DEMO_A'}]}; } },
    enqueueAndWait: async () => result, acknowledge: async () => events.push('ack') });
  const actor = { user:{id:'owner'},guildId:'guild',channelId:'channel',memberPermissions:{has:()=>true},
    options:{getSubcommand:()=> 'sync'},deferReply:async()=>{},editReply:async requestPayload=>{payload=requestPayload;events.push('deliver');},reply:async()=>events.push('deny') };
  await view.command(actor); assert.deepEqual(events,['save','deliver']);
  const customId=payload.components[0].toJSON().components[0].custom_id;
  await view.handle({...actor,customId,user:{id:'other'}}); assert.equal(events.at(-1),'deny');
  await view.handle({...actor,customId}); assert.deepEqual(events.slice(-3),['save','deliver','ack']);
  view.close();
});

test('drivers are admin-gated and retained sync recovery only reimports locally', async () => {
  const { createInteractionHandler } = await import('../../bot/src/interactions.js');
  const events=[];
  const result={id:'demo',command:'drivers_sync',status:'done',parcel:{driverAssignments:{version:1,depot:'22',date:'2026-11-30',rows:[{route:'03',driver:'DEMO_A'}]}}};
  const handler=createInteractionHandler({cfg:{guildId:'guild'},driverStore:{sync:async()=>{events.push('save');return {saved:1,conflicts:[]};}},
    enqueueAndWait:async()=>{events.push('enqueue');return result;},acknowledgeResult:async()=>events.push('ack'),getResult:async()=>result});
  const base={user:{id:'owner'},guildId:'guild',channelId:'channel',memberPermissions:{has:()=>false},commandName:'drivers',
    isChatInputCommand:()=>true,isButton:()=>false,options:{getSubcommand:()=> 'sync'},reply:async()=>events.push('deny'),deferReply:async()=>{},editReply:async()=>events.push('deliver')};
  await handler(base); assert.deepEqual(events,['deny']); events.length=0;
  await handler({...base,memberPermissions:{has:()=>true}});assert.deepEqual(events,['enqueue','save','deliver','ack']);events.length=0;
  await handler({...base,memberPermissions:{has:()=>true},commandName:undefined,isChatInputCommand:()=>false,isButton:()=>true,customId:'result:show:demo'});
  assert.deepEqual(events,['save','deliver','ack']);
});
