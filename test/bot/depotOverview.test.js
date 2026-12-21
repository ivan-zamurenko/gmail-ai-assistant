import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDepotOverview, overviewPayload } from '../../bot/src/depotOverview.js';
const guild='12345678901234567',channelId='22345678901234567',botId='32345678901234567';
async function fixture(context) {
  const directory=await mkdtemp(join(tmpdir(),'overview-'));
  context.after(()=>rm(directory,{recursive:true,force:true}));
  const messages=new Map();let sends=0,edits=0,failSend=false;
  const channel={id:channelId,guildId,messages:{fetch:async query=>{
    if(typeof query==='object')return new Map(messages);
    if(!messages.has(query))throw Object.assign(new Error('missing'),{code:10008});
    return messages.get(query);
  }},send:async payload=>{
    sends++;
    if(failSend)throw new Error('uncertain');
    const message={id:'42345678901234567',author:{id:botId},...payload,edit:async next=>{edits++;Object.assign(message,next);return message;}};
    messages.set(message.id,message);return message;
  }};
  const options={path:join(directory,'overview.json'),guildId:guild,botId:()=>botId,resolveChannel:async()=>channel,
    resolveBoardChannel:async()=>({id:'52345678901234567'}),taskStore:{summary:async()=>({waiting:2,working:1,problem:1,total:4,overdue:2,unassigned:1})},now:()=>new Date('2026-12-03T11:00:00Z')};
  return {options,messages,channel,stats:()=>({sends,edits}),failSend:()=>{failSend=true;}};
}
const guildId=guild;
test('overview is one durable message across concurrent refreshes and restart; controls bind exact message',async context=>{
  const state=await fixture(context),overview=createDepotOverview(state.options);
  await Promise.all([overview.refresh(),overview.refresh()]);
  assert.equal(state.stats().sends,1);assert.equal(state.stats().edits,1);
  const restarted=createDepotOverview(state.options);await restarted.refresh();
  assert.equal(state.stats().sends,1);
  const interaction={guildId:guild,channelId,message:[...state.messages.values()][0]};
  assert.equal(await restarted.matches(interaction),true);
  assert.equal(await restarted.matches({...interaction,channelId:'other'}),false);
  assert.equal(await restarted.matches({...interaction,message:{...interaction.message,author:{id:'other'}}}),false);
  state.messages.clear();await restarted.refresh();assert.equal(state.stats().sends,2,'confirmed deletion permits replacement');
});
test('uncertain send survives restart without another send; database failures do not publish zero',async context=>{
  const state=await fixture(context);state.failSend();
  await assert.rejects(createDepotOverview(state.options).refresh());
  await assert.rejects(createDepotOverview(state.options).refresh());
  assert.equal(state.stats().sends,1);
  const other=await fixture(context);other.options.taskStore.summary=async()=>{throw new Error('database unavailable');};
  await assert.rejects(createDepotOverview(other.options).refresh());assert.equal(other.stats().sends,0);
});
test('overview shows aggregate counts and explicit partial freshness, persisting no parcel data',async context=>{
  const state=await fixture(context),overview=createDepotOverview(state.options);
  await overview.record('pending',{at:'2026-12-03T10:00:00Z',complete:false,consignment:'SECRET'});
  await overview.refresh();
  const serialized=JSON.stringify([...state.messages.values()][0]);
  assert.match(serialized,/partial/i);assert.match(serialized,/Not recorded/);
  assert.ok(!serialized.includes('SECRET'));
  assert.ok(!(await readFile(state.options.path,'utf8')).includes('SECRET'));
  const payload=overviewPayload({counts:{waiting:0,working:0,problem:0,total:0,overdue:0,unassigned:0},state:{},day:'2026-12-03',boardUrl:'https://discord.com/channels/1/2',now:new Date('2026-12-03T10:00:00Z')});
  assert.match(JSON.stringify(payload),/Active tasks/);
  const detailed=overviewPayload({counts:{waiting:2,working:1,problem:1,total:4,overdue:2,unassigned:1},
   state:{drivers:{at:'2026-12-18T11:47:00Z',date:'2026-12-18'},pending:{at:'2026-12-18T11:41:00Z',complete:false}},
   day:'2026-12-18',boardUrl:'https://discord.com/channels/1/2',now:new Date('2026-12-18T12:00:00Z'),
   clientStatus:{state:'ready',dashboardReady:true,extensionVersion:'6.3.0.151',lastSeen:Date.parse('2026-12-18T11:59:00Z')},senderSummary:['Demo sender\nNot delivered: **2** · Unchecked: **0**\nSnapshot: 17.12.2026']});
  const fields=detailed.embeds[0].fields;
  assert.equal(fields[0].name,'📊 Task status');
  const table=fields[0].value.split('\n');
  assert.match(table[1],/⏳ Waiting.*│.*🚚 In progress.*│.*⚠️ Problem/);
  assert.equal(table[2],'───────────────┼───────────────┼───────────────');
  assert.equal(table[3],'       2       │       1       │       1       ');
  assert.equal(table[3].length,47);
  assert.ok(fields.slice(1).every(field=>field.name.startsWith('────────────────────────')));
  const larger=overviewPayload({counts:{waiting:123,working:10,problem:0,total:133,overdue:0,unassigned:0},state:{},day:'2026-12-18',boardUrl:'https://discord.com/channels/1/2',now:new Date('2026-12-18T12:00:00Z')});
  assert.equal(larger.embeds[0].fields[0].value.split('\n')[3],'      123      │      10       │       0       ');
  assert.match(fields.find(field=>field.name.endsWith('📌 Task attention')).value,/Overdue: \*\*2\*\*/);
  assert.match(fields.find(field=>field.name.endsWith('🔎 Last Pending review')).value,/⚠️ Partial/);
  assert.match(fields.find(field=>field.name.endsWith('🚚 Last driver import')).value,/<t:\d+:d> · <t:\d+:t>/);
  assert.match(fields.find(field=>field.name.endsWith('⚠️ Previous sender lists')).value,/previous snapshot/i);

});

test('overview controls require guild, administrator and saved message before private queue commands',async()=>{
  const {createInteractionHandler}=await import('../../bot/src/interactions.js');
  let requests=[],deferred=[],records=[];
  const handler=createInteractionHandler({cfg:{guildId:guild},overview:{matches:async interaction=>interaction.message.id==='bound',record:async(...args)=>records.push(args)},
    driverStore:{sync:async()=>({saved:0,conflicts:[]})},
    enqueueAndWait:async request=>{requests.push(request);return request.command==='drivers_sync'
      ? {status:'done',parcel:{driverAssignments:{version:1,depot:'22',date:'2026-12-03',rows:[{route:'V16',driver:'DEMO'}]}}}
      : {status:'error',summary:'PENDING_REVIEW_DEPOT'};}});
  const base={guildId:guild,user:{id:'owner'},channelId,message:{id:'bound'},customId:'overview:drivers',
    isChatInputCommand:()=>false,isButton:()=>true,memberPermissions:{has:()=>true},
    reply:async()=>{},deferReply:async function(payload){this.deferred=true;deferred.push(payload);},editReply:async()=>{}};
  for(const overrides of [{guildId:'other'},{memberPermissions:{has:()=>false}},{message:{id:'other'}}])await handler({...base,...overrides});
  assert.equal(requests.length,0);
  await handler(base);await handler({...base,customId:'overview:pending'});
  assert.deepEqual(requests.map(request=>request.command),['drivers_sync','pending_review']);
  assert.ok(deferred.every(payload=>payload.flags===64));
  assert.equal(records.length,1);assert.equal(records[0][0],'drivers','failed review must not appear fresh');
});

test('older recovered result cannot replace newer freshness and Dublin rollover drives due dates',async context=>{
  const state=await fixture(context),days=[];
  state.options.now=()=>new Date('2026-06-02T23:30:00Z');
  state.options.taskStore.summary=async(_guild,day)=>{days.push(day);return {total:0,waiting:0,working:0,problem:0,overdue:0,unassigned:0};};
  const overview=createDepotOverview(state.options);
  await overview.record('pending',{at:'2026-06-02T12:00:00Z',complete:false});
  await overview.record('pending',{at:'2026-06-01T12:00:00Z',complete:true});
  await overview.refresh();
  assert.deepEqual(days,['2026-06-03']);
  const saved=JSON.parse(await readFile(state.options.path,'utf8'));
  assert.equal(saved.pending.at,'2026-06-02T12:00:00Z');assert.equal(saved.pending.complete,false);
});

test('overview acknowledges immediately before waiting for a refresh-bound message check',async()=>{
  const {createInteractionHandler}=await import('../../bot/src/interactions.js');
  let release,defers=0;
  const blocked=new Promise(resolve=>{release=resolve;});
  const handler=createInteractionHandler({cfg:{guildId:guild},overview:{matches:()=>blocked,refresh:async()=>{}},enqueueAndWait:async()=>({status:'error'})});
  const interaction={guildId:guild,user:{id:'owner'},customId:'overview:pending',isChatInputCommand:()=>false,isButton:()=>true,
    memberPermissions:{has:()=>true},deferReply:async()=>{defers++;interaction.deferred=true;},editReply:async()=>{}};
  const handling=handler(interaction);
  await new Promise(resolve=>globalThis.setImmediate(resolve));
  const earlyDefers=defers;release(true);await handling;
  assert.equal(earlyDefers,1);assert.equal(defers,1,'delegated review must not defer twice');
});

test('workday edits the bound panel with six controls, truthful counts and no source details',async context=>{
  const f=await fixture(context);
  const model={
    mail:{status:'ok',unread:5,due:3,at:'2026-12-03T10:59:00Z',subject:'PRIVATE'},
    pending:{status:'partial',count:0,at:'2026-12-03T10:30:00Z'},
    senders:[{name:'Demo',category:'food',total:7,ofd:3,depot:2,delivered:1,status:'ok',at:'2026-12-03T10:05:00Z'},
      {name:'Unknown',category:'pharma',status:'unknown',total:0}],
  };
  f.options.taskStore.workday=async()=>({previous:2,completed:3});
  const old=createDepotOverview(f.options);await old.refresh();
  const live=createDepotOverview({...f.options,readSources:async()=>model});
  await live.refresh();
  const panel=[...f.messages.values()][0];
  assert.equal(f.stats().sends,1);
  assert.match(panel.embeds[0].title,/Мій робочий день/);
  const controls=panel.components.map(row=>row.components.map(c=>c.custom_id));
  assert.deepEqual(controls,[['overview:start','overview:tasks','overview:refresh'],['overview:mail','overview:pending','overview:summary']]);
  const text=JSON.stringify(panel.embeds);
  assert.match(text,/\*\*5\*\*.*непрочитан/);
  assert.match(text,/частково/i);assert.match(text,/Demo.*3 на доставці/);
  assert.match(text,/Unknown.*не перевірено/i);
  assert.doesNotMatch(text,/PRIVATE|Unknown.{0,8}0/);
  assert.equal(await live.matches({guildId,channelId,message:panel}),true);
  await live.failed('pending');
  await createDepotOverview({...f.options,readSources:async()=>model}).refresh();
  assert.doesNotMatch(JSON.stringify(panel.embeds),/частково/i,'failed check hides obsolete partial data across restart');
});

test('after a failed full scan a single sender update cannot restore other stale counts',async context=>{
  const f=await fixture(context);
  const old={name:'Old',at:'2026-12-03T10:00:00Z',status:'ok',total:7};
  const fresh={name:'New',at:'2026-12-03T11:00:05Z',status:'ok',total:2};
  const overview=createDepotOverview({...f.options,readSources:async()=>({senders:[old,fresh]})});
  await overview.failed('senders');
  const {senders}=await overview.snapshot();
  assert.equal(senders[0].status,'unknown');
  assert.equal(senders[0].total,null);
  assert.equal(senders[1].total,2);
});
