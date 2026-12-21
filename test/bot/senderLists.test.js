import { Buffer } from 'node:buffer';
import { safeErrorMessage } from '../../bot/src/errors.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSenderLists, senderListPayload } from '../../bot/src/senderLists.js';
const sender={account:'DEMO01',name:'Demo',category:'food',enabled:true};
const group={account:'DEMO01',total:1,processed:1,failed:0,excluded:0,unchecked:0,rows:[{consNumber:'123456789',parcel:'1',cadDate:'2026-12-05',date:'2026-12-05',time:'08:00:00',status:'CAD',route:'V16',bay:'12'}]};
const snapshot={version:1,depot:'22',checkedAt:'2026-12-05T10:00:00Z',accounts:[group]};
const actor={requestedBy:'111111111111111111',guildId:'222222222222222222'};
test('sender refresh edits one message, navigation updates it, owner/expiry gates survive restart and cleanup',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'sender-test-'));let clock=new Date(snapshot.checkedAt),sends=0,edits=0,deletes=0;
 let storedMessage,expireOnFetch=false;
 const channel={id:'333333333333333333',guildId:actor.guildId,messages:{fetch:async arg=>{if(expireOnFetch)clock=new Date('2026-12-05T22:00:01Z');return typeof arg==='object'?new Map(storedMessage?[[storedMessage.id,storedMessage]]:[]):storedMessage;}},
  send:async payload=>{sends++;storedMessage={id:'444444444444444444',author:{id:'555555555555555555'},embeds:payload.embeds,edit:async next=>{edits++;storedMessage.embeds=next.embeds;},delete:async()=>{deletes++;storedMessage=null;}};return storedMessage;}};
 const options={path:join(directory,'senders.json'),guildId:actor.guildId,registry:[sender],resolveChannel:async()=>channel,botId:()=> '555555555555555555',now:()=>clock};
 try {
  const lists=createSenderLists(options);await lists.publish(snapshot,'first',actor);
  clock=new Date('2026-12-05T11:00:00Z');await lists.publish({...snapshot,checkedAt:clock.toISOString()},'second',actor);
  assert.equal(sends,1);assert.equal(edits,1);
  const state=JSON.parse(await readFile(options.path,'utf8'));const entry=state.entries[0];
  let opened=0,updates=0;
  const interaction={customId:`senders:open:${entry.token}:${entry.revision}:0`,user:{id:actor.requestedBy},guildId:actor.guildId,channelId:channel.id,message:storedMessage,values:['0'],
    deferReply:async()=>{},deferUpdate:async()=>{updates++;},editReply:async()=>{},followUp:async()=>{}};
  const open=async row=>{opened++;assert.equal(row.parcel,'1');};
  await lists.handle({...interaction,user:{id:'666666666666666666'}},open);assert.equal(opened,0);
  await lists.handle({...interaction,customId:`senders:open:${entry.token}:ffffffff:0`},open);assert.equal(opened,0);
  await lists.handle({...interaction,customId:`senders:open:${entry.token}:${entry.revision}:ofd`},open);assert.equal(opened,0);
  await lists.handle(interaction,open);assert.equal(opened,1);
  await lists.handle({...interaction,customId:`senders:page:${entry.token}:${entry.revision}:0`},open);assert.equal(updates,1);assert.equal(sends,1);

  const payload=senderListPayload({sender,group,checkedAt:snapshot.checkedAt,depot:'22',token:'demo',revision:'rev',expiresAt:'2026-12-05T22:00:00Z',page:0});
  assert.doesNotMatch(payload.embeds[0].description,/123456789/);assert.match(payload.embeds[0].description,/At depot: \*\*1/);assert.doesNotMatch(JSON.stringify(payload),/recipient|address|phone/);
  clock=new Date('2026-12-05T21:59:59Z');expireOnFetch=true;
  await assert.rejects(lists.publish({...snapshot,checkedAt:clock.toISOString()},'expiry-during-fetch',actor,{account:entry.account,token:entry.token,expiresAt:entry.expiresAt}));expireOnFetch=false;
  clock=new Date('2026-12-05T22:00:01Z');await lists.handle(interaction,open);assert.equal(opened,1);const restarted=createSenderLists(options);await restarted.cleanup();assert.equal(deletes,1);
  await assert.rejects(restarted.publish({...snapshot,checkedAt:clock.toISOString()},'late-refresh',actor,{account:entry.account,token:entry.token,expiresAt:entry.expiresAt}),error=>{assert.match(safeErrorMessage(error),/Run \/senders scan/);return true;});assert.equal(sends,1);
  await assert.rejects(restarted.publish(snapshot,'first',actor));assert.equal(sends,1);
 } finally {await rm(directory,{recursive:true,force:true});}
});
test('partial source remains visibly incomplete, with private parcel-detail selector and bounded page size',()=>{
 const rows=Array.from({length:20},(_,index)=>({...group.rows[0],consNumber:String(123456780+index)}));
 const payload=senderListPayload({sender,group:{...group,failed:2,unchecked:3,rows},checkedAt:snapshot.checkedAt,depot:'22',token:'demo',revision:'rev',expiresAt:'2026-12-05T22:00:00Z',page:0});
 for (const label of ['🚚 Out for delivery:', '✅ Delivered:', '❌ Failed:', '📦 At depot:', '⛔ Cancelled:', '❔ Other:']) {
  assert.ok(payload.embeds[0].description.split('\n').some(line=>line.startsWith(label)),`Separate line for ${label}`);
 }
 assert.match(payload.embeds[0].description,/Partial/);
 assert.equal(payload.components[0].components.length,4);
 assert.ok(payload.components.flatMap(row=>row.components).some(button=>button.label==='📦 At depot · 20'));
 assert.doesNotMatch(payload.embeds[0].description,/123456780/);
});

test('uncertain expired publication cannot block cleanup of another account',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'sender-expiry-'));let deleted=0;
 const path=join(directory,'state.json'),token='11111111-1111-1111-1111-111111111111';
 const entry={account:'DEMO01',checkedAt:snapshot.checkedAt,expiresAt:'2026-12-05T22:00:00Z',status:'pending',owner:actor.requestedBy,channelId:'333333333333333333',token,revision:'12345678',depot:'22',group};
 await writeFile(path,JSON.stringify({version:1,guildId:actor.guildId,entries:[entry,{...entry,account:'DEMO02',status:'posted',messageId:'444444444444444444',group:{...group,account:'DEMO02'}}]}));
 const lists=createSenderLists({path,guildId:actor.guildId,registry:[sender,{...sender,account:'DEMO02'}],botId:()=> '555555555555555555',now:()=>new Date('2026-12-05T23:00:00Z'),resolveChannel:async()=>({guildId:actor.guildId,messages:{fetch:async value=>typeof value==='object'?new Map():{author:{id:'555555555555555555'},embeds:[{footer:{text:`DPD sender list · ${token}\n`}}],delete:async()=>{deleted++;}}}})});
 try {await lists.cleanup().catch(()=>{});assert.equal(deleted,1);} finally {await rm(directory,{recursive:true,force:true});}
});

test('unknown send outcome is retained and recovery never blindly sends a duplicate',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'sender-uncertain-'));let sends=0;
 const lists=createSenderLists({path:join(directory,'state.json'),guildId:actor.guildId,registry:[sender],now:()=>new Date(snapshot.checkedAt),botId:()=> '555555555555555555',
  resolveChannel:async()=>({id:'333333333333333333',guildId:actor.guildId,send:async()=>{sends++;throw new Error('timeout');},messages:{fetch:async()=>new Map()}})});
 try {
  await assert.rejects(lists.publish(snapshot,'first',actor));
  await assert.rejects(lists.publish(snapshot,'first',actor));assert.equal(sends,1);
 } finally {await rm(directory,{recursive:true,force:true});}
});

test('attention sorting keeps selected parcel identity and reports unknown scans separately',async()=>{
 const { orderSenderGroup, senderCounts }=await import('../../bot/src/senderLists.js');
 const input={...group,rows:['Delivered','CAD','Other','Out for delivery','Failed Delivery'].map((status,index)=>({...group.rows[0],status,parcel:String(index+1)}))};
 const ordered=orderSenderGroup(input);
 assert.deepEqual(ordered.rows.map(row=>row.parcel),['3','5','2','4','1']);
 assert.deepEqual(senderCounts(input),{delivered:1,onDelivery:1,waiting:1,attention:1,unknown:1});
});


test('private sender categories paginate in place, keep exact parcel selection and reject stale/foreign controls',async()=>{
 const { createSenderParcelViews } = await import('../../bot/src/senderParcelViews.js');
 let clock=new Date(snapshot.checkedAt).getTime(), current=true, payload, updates=0, replies=0, opened;
 const rows=[...Array.from({length:12},(_,index)=>({...group.rows[0],parcel:String(index+1),status:'Out for delivery'})),
  {...group.rows[0],parcel:'13',status:'Delivered'},{...group.rows[0],parcel:'14',status:'Carded'},
  {...group.rows[0],parcel:'15',status:'Cancelled'},{...group.rows[0],parcel:'16',status:'Other'}];
 const entry={token:'source',revision:'rev',sender,group:{...group,rows},depot:'22',checkedAt:snapshot.checkedAt,expiresAt:'2026-12-05T22:00:00Z'};
 const views=createSenderParcelViews({now:()=>clock,currentEntry:async()=>{if(!current)throw new Error('stale');return entry;}});
 const message={id:'777777777777777777'};
 const interaction={user:{id:actor.requestedBy},guildId:actor.guildId,channelId:'333333333333333333',message,
  memberPermissions:{has:()=>true},
  editReply:async value=>{payload=value;return message;},deferUpdate:async()=>{updates++;},deferReply:async()=>{replies++;},followUp:async()=>{}};
 const openDetails=async row=>{opened=row.parcel;};
 await views.open(entry,'ofd',interaction);
 assert.match(payload.embeds[0].description,/Out for delivery/);assert.doesNotMatch(payload.embeds[0].description,/P13/);
 const controls=()=>payload.components.flatMap(row=>row.components);
 const next=controls().find(button=>button.label==='Next →').custom_id;
 await views.handle({...interaction,customId:next},openDetails);
 assert.equal(updates,1);assert.equal(replies,0);assert.match(payload.embeds[0].description,/P12/);
 const delivered=controls().find(button=>button.label==='✅ Delivered · 1').custom_id;
 const selector=controls().find(control=>control.type===3);
 await views.handle({...interaction,customId:selector.custom_id,values:['12']},openDetails);assert.equal(opened,undefined,'filtered-out index must not open Delivered');
 await views.handle({...interaction,customId:selector.custom_id,values:[selector.options[1].value]},openDetails);assert.equal(opened,'12');
 await views.handle({...interaction,customId:delivered},openDetails);assert.match(payload.embeds[0].description,/P13/);
 const oldSelector=controls().find(control=>control.type===3);
 opened=undefined;
 await views.handle({...interaction,user:{id:'888888888888888888'},customId:oldSelector.custom_id,values:['12']},openDetails);assert.equal(opened,undefined);
 await views.handle({...interaction,memberPermissions:{has:()=>false},customId:oldSelector.custom_id,values:['12']},openDetails);assert.equal(opened,undefined);
 await views.handle({...interaction,message:{id:'999999999999999999'},customId:oldSelector.custom_id,values:['12']},openDetails);assert.equal(opened,undefined);
 current=false;
 await views.handle({...interaction,customId:oldSelector.custom_id,values:['12']},openDetails);assert.equal(opened,undefined);
 current=true;clock+=6*60_000;
 await views.handle({...interaction,customId:oldSelector.custom_id,values:['12']},openDetails);assert.equal(opened,undefined);
});


test('read errors expose only private consignment IDs, paginate and explain legacy missing identifiers',async()=>{
 const {senderParcelListPayload}=await import('../../bot/src/senderPresentation.js');
 const readErrors=Array.from({length:12},(_,index)=>String(123456780+index));
 const entry={sender,group:{...group,total:13,processed:13,failed:12,readErrors},checkedAt:snapshot.checkedAt,
  depot:'22',token:'demo',revision:'rev',expiresAt:'2026-12-05T22:00:00Z'};
 const summary=senderListPayload(entry);
 assert.ok(summary.components.flatMap(row=>row.components).some(button=>button.label==='⚠️ Read errors · 12'));
 assert.doesNotMatch(JSON.stringify(summary),/123456780/);
 const page=senderParcelListPayload(entry,'session','errors',1);
 assert.match(page.embeds[0].description,/123456791/);
 assert.doesNotMatch(page.embeds[0].description,/123456780/);
 assert.ok(!page.components.flatMap(row=>row.components).some(control=>control.type===3),'unknown physical parcel must not open report');
 const legacy=senderParcelListPayload({...entry,group:{...group,failed:1}},'session','errors',0);
 assert.match(legacy.embeds[0].description,/Refresh statuses/);
 assert.match(legacy.embeds[0].title,/Read errors · 1/);
});

test('sender PDF exports retained same-channel snapshots privately with provenance and no refresh',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'sender-pdf-'));
 const channelId='333333333333333333',botId='555555555555555555';let payload,flags,captured,clock=new Date(snapshot.checkedAt),renders=0;
 const token='11111111-1111-1111-1111-111111111111';
 const entry={account:sender.account,checkedAt:snapshot.checkedAt,expiresAt:'2026-12-05T22:00:00Z',status:'posted',owner:actor.requestedBy,channelId,token,revision:'12345678',messageId:'444444444444444444',depot:'22',group};
 const path=join(directory,'state.json');
 const entries=[entry,{...entry,account:'DEMO02',token:'22222222-2222-2222-2222-222222222222',group:{...group,account:'DEMO02',total:3,processed:2,failed:1,unchecked:1},checkedAt:'2026-12-05T09:00:00Z'},
  {...entry,account:'PHARMA01',group:{...group,account:'PHARMA01'},channelId:'777777777777777777'},
  {...entry,account:'OTHER01',group:{...group,account:'OTHER01'},owner:'888888888888888888'}];
 await writeFile(path,JSON.stringify({version:1,guildId:actor.guildId,entries}));
 const lists=createSenderLists({path,guildId:actor.guildId,registry:[sender,{...sender,account:'DEMO02'},{...sender,account:'PHARMA01',category:'pharma'},{...sender,account:'OTHER01'}],botId:()=>botId,now:()=>clock,
  renderReport:async data=>{renders++;captured=data;return Buffer.from('%PDF-synthetic');},resolveChannel:async()=>{throw new Error('must not fetch or publish');}});
 const message={id:entry.messageId,author:{id:botId},embeds:[{footer:{text:`DPD sender list · ${token}\n`}}]};
 const interaction={customId:`senders:pdf:${token}:${entry.revision}:0`,user:{id:actor.requestedBy},guildId:actor.guildId,channelId,message,memberPermissions:{has:()=>true},deferReply:async value=>{flags=value.flags;},editReply:async value=>{payload=value;}};
 try {
  const card=senderListPayload({...entry,sender});assert.ok(card.components.flatMap(row=>row.components).some(button=>button.label==='📄 Download DPD Report'));
  await lists.handle(interaction);assert.equal(flags,64);assert.equal(renders,1);assert.equal(payload.files[0].name,'dpd-food-deliveries.pdf');
  assert.equal(captured.rows.length,2);assert.equal(captured.rows[0].cons_id,'123456789');assert.match(captured.summary.join(' '),/Read errors: 1/);
  const {composeChannelReportPdf}=await import('../../bot/src/channelReportPdf.js');
  assert.equal((await composeChannelReportPdf(captured)).subarray(0,5).toString(),'%PDF-');
  assert.match(captured.notice,/owner|authorized/i);assert.ok(captured.rows.every(row=>row.parcel==='1'));assert.doesNotMatch(JSON.stringify(captured),/PHARMA01|OTHER01/);
  for(const override of [{user:{id:'999999999999999999'}},{memberPermissions:{has:()=>false}},{channelId:'999999999999999999'},{message:{...message,author:{id:'999999999999999999'}}}]) {
   payload=null;await lists.handle({...interaction,...override});assert.equal(renders,1);assert.ok(!payload.files);
  }
  clock=new Date(entry.expiresAt);await lists.handle(interaction);assert.equal(renders,1);
 } finally {await rm(directory,{recursive:true,force:true});}
});


test('confirmed empty senders publish no card; unread and excluded-only results remain visible',async context=>{
 const directory=await mkdtemp(join(tmpdir(),'sender-empty-'));
 context.after(()=>rm(directory,{recursive:true,force:true}));
 let sends=0,edits=0,storedMessage;
 const channel={id:'333333333333333333',guildId:actor.guildId,
  messages:{fetch:async()=>storedMessage},send:async payload=>{
   sends++;storedMessage={id:'444444444444444444',author:{id:'555555555555555555'},embeds:payload.embeds,
    edit:async next=>{edits++;storedMessage.embeds=next.embeds;}};return storedMessage;
  }};
 const path=join(directory,'state.json');
 const lists=createSenderLists({path,guildId:actor.guildId,registry:[sender],now:()=>new Date(snapshot.checkedAt),
  botId:()=> '555555555555555555',resolveChannel:async()=>channel});
 const empty={...group,total:0,processed:0,rows:[]};
 assert.deepEqual(await lists.publish({...snapshot,accounts:[empty]},'zero',actor),{published:0,unavailable:0});
 assert.equal(sends,0);
 assert.deepEqual(await lists.publish({...snapshot,accounts:[{account:sender.account,error:true}]},'failed',actor),{published:0,unavailable:1});
 for(const source of [{...group,failed:1,rows:[]},{...group,processed:0,unchecked:1,rows:[]},{...group,excluded:1,rows:[]}]) {
  assert.deepEqual(await lists.publish({...snapshot,accounts:[source]},'nonempty',actor),{published:1,unavailable:0});
 }
 assert.equal(sends,1);assert.equal(edits,2);
 const retained=await readFile(path,'utf8');
 await lists.publish({...snapshot,accounts:[empty]},'zero-again',actor);
 assert.equal(sends,1);assert.equal(edits,2);
 assert.deepEqual(JSON.parse(await readFile(path,'utf8')).entries,JSON.parse(retained).entries,'dated historical snapshot retains its original expiry');
});
