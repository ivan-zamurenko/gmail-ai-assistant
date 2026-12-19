import { mailParcelSummary, consignmentsIn } from '../../bot/src/mailViews.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMailCases } from '../../bot/src/mailCases.js';
import { createMailQueue, mailPanelChoice } from '../../bot/src/mailQueue.js';
import { createMailCaseViews } from '../../bot/src/mailCaseViews.js';
const message = (id, date) => ({ id, threadId:'thread1', date, from:'Demo', subject:'Parcel 123456789', text:'Please check.', noText:false });
const page = (mail, nextPageToken = null) => ({version:2,mail,nextPageToken});
async function database(context) {
  const directory = await mkdtemp(join(tmpdir(),'mail-cases-'));
  context.after(()=>rm(directory,{recursive:true,force:true}));
  return join(directory,'mail.sqlite');
}

test('real SQLite: restart, closed dedupe, older history and newer inbound; stale close cannot hide new mail', async context => {
  const path = await database(context);
  const store = createMailCases({path,now:()=>10000});
  await store.ingest(page([message('m2',2000)]), {runId:'snapshot',since:0,until:10});
  await store.transition('thread1','closed','m2');
  const restarted = createMailCases({path,now:()=>1000000000});
  await restarted.ingest(page([message('m2',2000),message('m1',1000)]), {runId:'snapshot',since:0,until:10});
  assert.equal((await restarted.get('thread1')).status,'closed');
  await restarted.ingest(page([message('m3',3000)]), {runId:'snapshot',since:0,until:10});
  assert.equal((await restarted.get('thread1')).status,'new');
  await assert.rejects(restarted.transition('thread1','closed','m2'),/changed/);
  assert.equal((await restarted.list('new')).length,1);
  assert.equal((await stat(path)).mode & 0o777,0o600);
  const legacyPath=path+'.json';
  await writeFile(legacyPath,JSON.stringify({old:{...message('legacy',4000),threadId:'legacyThread',hidden:true,seenAt:4000}}));
  const migrated=createMailCases({path:path+'.migrated',legacyPath});
  assert.equal(await migrated.get('legacyThread'),null,'unverified legacy cache must not appear in unread Inbox');
  await migrated.ingest(page([{...message('legacy',4000),threadId:'legacyThread'}]),{runId:'verified',since:0,until:10});
  assert.equal((await migrated.get('legacyThread')).status,'new');
  await migrated.transition('legacyThread','closed','legacy');
  const migratedRestart=createMailCases({path:path+'.migrated',legacyPath});
  assert.equal((await migratedRestart.get('legacyThread')).status,'closed','migration runs only once');
});

test('page persists before ACK; partial sync resumes and legacy reply never advances watermark', async context => {
  const store = createMailCases({path:await database(context),now:()=>1000000});
  const requests=[];let calls=0;
  const queue=createMailQueue({store,guildId:'g',now:()=>1000000,
    enqueueAndWait:async request=>{requests.push(request.args);calls++;return calls===1?{id:'one',status:'done',parcel:{mailPage:page([message('m1',1000)],'next')}}:calls===2?{status:'error'}:{status:'done',parcel:{mail:[]}};},
    acknowledgeResult:async()=>assert.ok(await store.get('thread1'))});
  await queue.poll();
  const checkpoint=await store.meta('sync');
  assert.equal(checkpoint.nextPageToken,'next');assert.equal(checkpoint.completedAt,undefined);
  await queue.poll();assert.equal(requests[2].pageToken,'next');
  assert.deepEqual(await store.meta('sync'),checkpoint);
  assert.equal((await store.meta('health')).reason,'client_update');
  const recoveryRequests=[];
  const recovery=createMailQueue({store,guildId:'g',now:()=>2000000,acknowledgeResult:async()=>{},enqueueAndWait:async request=>{
    recoveryRequests.push(request.args);
    return recoveryRequests.length===1?{status:'error',parcel:{mailSyncError:'cursor_invalid'}}:{status:'done',parcel:{mailPage:page([message('m1',1000)])}};
  }});
  await recovery.poll();await recovery.poll();
  assert.equal(recoveryRequests[1].pageToken,null);
  assert.equal(recoveryRequests[1].until,checkpoint.until,'invalid cursor restarts same window');
  assert.equal((await store.meta('sync')).completedAt,checkpoint.until);
  assert.equal((await store.list('new')).length,1);
});

test('private mail pagination edits one reply; foreign sessions rejected; parcel lookup is explicit', async context => {
  const unsupported={subject:'Consignment number: 1234567890',text:''};
  assert.deepEqual(consignmentsIn(unsupported),[],'never silently shorten an unsupported number for lookup');
  assert.match(mailParcelSummary(unsupported),/1234567890.*check number format/);
  const store=createMailCases({path:await database(context),now:()=>10000});
  await store.ingest(page(Array.from({length:7},(_,index)=>({...message(`m${index}`,1000+index),threadId:`t${index}`}))),{runId:'snapshot',since:0,until:10});
  let rendered;const lookups=[];
  const base={user:{id:'owner'},guildId:'g',channelId:'c',memberPermissions:{has:()=>true},deferReply:async()=>{},editReply:async value=>{rendered=value;},update:async value=>{rendered=value;},reply:async value=>{rendered=value;},deferUpdate:async()=>{}};
  await store.setMeta('health',{error:true});
  let finishPoll;
  const polling=new Promise(resolve=>{finishPoll=resolve;});
  const views=createMailCaseViews({store,guildId:'g',channelId:'c',matches:async()=>true,poll:async()=>{await polling;await store.setMeta('health',{error:false});await store.setMeta('sync',{...await store.meta('sync'),completedAt:10});},openFind:async(_,number)=>lookups.push(number)});
  let commandFinished=false;
  const command=views.handle({...base,customId:'mailq:panel:refresh'}).then(()=>{commandFinished=true;});
  await new Promise(resolve=>globalThis.setTimeout(resolve,30));
  assert.equal(commandFinished,false,'refresh must not return stale pre-login failure');
  finishPoll();await command;
  const initialList=rendered;
  await views.handle({...base,channelId:'other',customId:'mailq:panel:new'});
  assert.match(rendered.content,/unavailable/);
  rendered=initialList;
  assert.doesNotMatch(rendered.embeds[0].toJSON().footer.text,/❌/);
  assert.match(rendered.embeds[0].toJSON().description,/<t:\d+:f>/,'show actual received date');
  assert.doesNotMatch(rendered.embeds[0].toJSON().description,/<t:\d+:R>/);
  const components=()=>rendered.components.flatMap(row=>row.toJSON().components);
  const next=components().find(button=>button.label==='Next →').custom_id;
  await views.handle({...base,customId:next,user:{id:'stranger'}});
  assert.match(rendered.content,/Open/);
  await views.handle({...base,customId:next});
  assert.match(rendered.embeds[0].toJSON().title,/2\/2/);
  const select=components().find(component=>component.type===3);
  await views.handle({...base,customId:select.custom_id,values:[select.options[0].value]});
  const lookup=components().find(button=>button.label==='Parcel').custom_id;
  await views.handle({...base,customId:lookup});assert.deepEqual(lookups,['123456789']);
});


test('uncertain private panel send is recovered once with concise subjects but no message bodies', async context => {
  const store=createMailCases({path:await database(context)});
  await store.ingest(page([message('m1',1000)]),{runId:'snapshot',since:0,until:10});
  let sends=0;let sentPayload;const posted={id:'panel1',author:{id:'bot'},embeds:[],edit:async()=>{}};
  const channel={id:'channel',guildId:'g',isTextBased:()=>true,client:{user:{id:'bot'}},
    messages:{fetch:async()=>new Map([['panel1',posted]])},send:async payload=>{
      sends++;sentPayload=payload;posted.embeds=payload.embeds.map(embed=>embed.toJSON());throw new Error('Lost acknowledgement');
    }};
  const options={store,guildId:'g',getChannel:async()=>channel};
  await assert.rejects(createMailQueue(options).refresh());
  await createMailQueue(options).refresh();
  assert.equal(sends,1);assert.equal((await store.meta('panel')).messageId,'panel1');
  assert.match(JSON.stringify(sentPayload),/Parcel 123456789/);assert.doesNotMatch(JSON.stringify(sentPayload),/Please check/);
});

test('unread membership excludes cached newer read mail and removes archived threads without deleting case state',async context=>{
 const store=createMailCases({path:await database(context)});
 await store.ingest(page([message('newer',2000)]),{runId:'first',since:0,until:10});
 await store.transition('thread1','working','newer');
 await store.ingest(page([message('olderUnread',1000)],'next'),{runId:'second',since:0,until:20});
 assert.equal((await store.get('thread1')).id,'olderUnread');
 assert.equal((await store.get('thread1')).status,'working');
 await assert.rejects(store.transition('thread1','closed','newer'),/changed/);
 await store.transition('thread1','closed','olderUnread');
 await store.ingest(page([]),{runId:'empty',since:0,until:30});
 assert.equal(await store.getUnread('thread1'),null);
 assert.equal((await store.get('thread1')).status,'closed');assert.equal((await store.get('thread1')).unread,false);
 assert.equal((await store.summary()).closed,1);
 await assert.rejects(store.transition('thread1','new','olderUnread'),/changed/);
 await store.ingest(page([message('olderUnread',1000)]),{runId:'returns',since:0,until:40});
 assert.equal((await store.get('thread1')).status,'closed','membership never resets local case status');
});

test('/mail publishes to the configured email panel and returns only a private link in the invoking channel', async context => {
  const store=createMailCases({path:await database(context)});
  const guildId='11111111111111111',channelId='22222222222222222',messageId='33333333333333333';
  let published=0,edited=0,reply,flags,polls=0;
  const posted={id:messageId,author:{id:'bot'},edit:async()=>{edited++;}};
  const channel={id:channelId,guildId,isTextBased:()=>true,client:{user:{id:'bot'}},
    messages:{fetch:async()=>posted},send:async()=>{published++;return posted;}};
  const queue=createMailQueue({store,guildId,getChannel:async()=>channel,now:()=>10000,
    enqueueAndWait:async()=>{polls++;return {status:'done',parcel:{mailPage:page([message('m1',1000)])}};},acknowledgeResult:async()=>{}});
  const interaction={user:{id:'owner'},guildId,channelId:'44444444444444444',memberPermissions:{has:()=>true},
    deferReply:async value=>{flags=value.flags;},editReply:async value=>{reply=value;}};
  const views=createMailCaseViews({store,guildId,channelId,poll:queue.poll,refresh:queue.refresh});
  await views.command(interaction);
  assert.equal(flags,64);
  assert.equal(polls,1);assert.equal(published,1);
  assert.match(reply.content,new RegExp(`https://discord.com/channels/${guildId}/${channelId}/${messageId}`));
  assert.deepEqual(reply.embeds,[]);assert.deepEqual(reply.components,[]);
  assert.doesNotMatch(JSON.stringify(reply),/123456789|Please check|Demo/);
  await views.command(interaction);
  assert.equal(published,1,'reuse the existing panel');assert.ok(edited>0);
  const failed=createMailCaseViews({store,guildId,channelId,poll:async()=>store.setMeta('health',{error:true}),refresh:queue.refresh});
  await failed.command(interaction);assert.match(reply.content,/failed/i);assert.doesNotMatch(reply.content,/updated/i);
  const wrong=createMailCaseViews({store,guildId,channelId:'55555555555555555',poll:async()=>{},refresh:async()=>{}});
  await wrong.command(interaction);assert.doesNotMatch(reply.content,/https:/);assert.match(reply.content,/unavailable/i);
  const unavailable=createMailCaseViews({store,guildId,channelId,poll:async()=>{},refresh:async()=>{throw new Error('Synthetic publication failure');}});
  await unavailable.command(interaction);assert.match(reply.content,/unavailable/i);assert.doesNotMatch(reply.content,/https:/);
});

test('deleted mail panel recovers once after fetch or edit10008 but never after permission/network/author failure',async context=>{
 for(const phase of ['fetch','edit']){
  const store=createMailCases({path:await database(context)});
  await store.setMeta('panel',{channelId:'channel',messageId:'old',marker:'old-marker',attempted:true,pending:false});
  let sends=0,edits=0;
  const replacement={id:'new',author:{id:'bot'},edit:async()=>{edits++;}};
  const channel={id:'channel',guildId:'g',client:{user:{id:'bot'}},isTextBased:()=>true,
   messages:{fetch:async id=>{if(id==='new')return replacement;if(phase==='fetch')throw Object.assign(new Error('Deleted'),{code:10008});return {author:{id:'bot'},edit:async()=>{throw Object.assign(new Error('Deleted during edit'),{code:10008});}};}},
   send:async()=>{sends++;const binding=await store.meta('panel');assert.equal(binding.attempted,true);assert.equal(binding.messageId,undefined);assert.notEqual(binding.marker,'old-marker');return replacement;}};
  const queue=createMailQueue({store,guildId:'g',getChannel:async()=>channel});
  await queue.refresh();await queue.refresh();
  assert.equal(sends,1);assert.equal(edits,1);assert.equal((await store.meta('panel')).messageId,'new');
 }
 for(const kind of [50001,50013,'network','author']){
  const store=createMailCases({path:await database(context)});
  const binding={channelId:'channel',messageId:'old',marker:'marker'};await store.setMeta('panel',binding);
  let sends=0;
  const channel={id:'channel',guildId:'g',client:{user:{id:'bot'}},isTextBased:()=>true,
   messages:{fetch:async()=>{if(kind==='author')return {author:{id:'other'}};throw Object.assign(new Error('Unavailable'),{code:kind});}},send:async()=>{sends++;}};
  await assert.rejects(createMailQueue({store,guildId:'g',getChannel:async()=>channel}).refresh());
  assert.equal(sends,0);assert.deepEqual(await store.meta('panel'),binding);
 }
});

test('replacement panel with lost send acknowledgement recovers by its new marker without another send',async context=>{
 const store=createMailCases({path:await database(context)});
 await store.setMeta('panel',{channelId:'channel',messageId:'deleted',marker:'old',attempted:true});
 let sends=0,posted;
 const channel={id:'channel',guildId:'g',client:{user:{id:'bot'}},isTextBased:()=>true,
  messages:{fetch:async arg=>{if(typeof arg==='object')return new Map([['new',posted]]);throw Object.assign(new Error('Deleted'),{code:10008});}},
  send:async payload=>{sends++;posted={id:'new',author:{id:'bot'},embeds:payload.embeds.map(embed=>embed.toJSON()),edit:async()=>{}};throw new Error('Lost acknowledgement');}};
 const options={store,guildId:'g',getChannel:async()=>channel};
 await assert.rejects(createMailQueue(options).refresh(),/Lost/);
 await createMailQueue(options).refresh();
 assert.equal(sends,1);assert.equal((await store.meta('panel')).messageId,'new');
});


test('case reads full Gmail text with pagination and hands the exact message to AI reply',async context=>{
 const store=createMailCases({path:await database(context)});
 await store.ingest(page([{...message('m1',1000),text:'',noText:true}]),{runId:'snapshot',since:0,until:10});
 await store.setMeta('mailbox','operator@example.test');
 let rendered,reads=0,opens=0,privacyBlocked=false;
 const fullText='Full email 123456789. '+ 'Long text. '.repeat(700)+'END OF MESSAGE';
 const base={user:{id:'owner'},guildId:'g',channelId:'c',memberPermissions:{has:()=>true},deferReply:async()=>{},deferUpdate:async()=>{},reply:async value=>{rendered=value;},editReply:async value=>{rendered=value;}};
 const views=createMailCaseViews({store,guildId:'g',channelId:'c',matches:async()=>true,
  readMessage:async id=>{assert.equal(id,'m1');reads++;return {id,threadId:'thread1',mailbox:'operator@example.test',text:fullText,noText:false};},
  openReply:async(interaction,entry)=>{if(privacyBlocked)throw new Error('Email channel must deny everyone access');assert.equal(interaction.user.id,'owner');assert.equal(entry.id,'m1');opens++;return 'https://discord.com/channels/111/222/333';}});
 const components=()=>rendered.components.flatMap(row=>row.toJSON().components);
 await views.handle({...base,customId:'mailq:panel:new'});
 const select=components().find(item=>item.type===3);
 await views.handle({...base,customId:select.custom_id,values:['0']});
 const ai=components().find(item=>item.label==='🤖 AI reply');assert.ok(ai,'case exposes AI handoff');
 const read=components().find(item=>item.label==='📖 Read email');
 await views.handle({...base,customId:read.custom_id,user:{id:'other'}});assert.equal(reads,1);
 await views.handle({...base,customId:read.custom_id});assert.equal(reads,2);
 let combined=rendered.embeds[0].toJSON().description;
 while(true){
  const next=components().find(item=>item.label==='Next text →');if(!next||next.disabled)break;
  await views.handle({...base,customId:next.custom_id});combined+=rendered.embeds[0].toJSON().description;
 }
 assert.equal(combined,fullText);assert.equal(reads,2,'paging never rereads Gmail');
 assert.ok(rendered.embeds[0].toJSON().footer.text.includes('Email text'));
 await views.handle({...base,customId:ai.custom_id});assert.equal(opens,1);assert.match(rendered.content,/https:\/\/discord.com\/channels\/111\/222\/333/);
 privacyBlocked=true;await views.handle({...base,customId:ai.custom_id});assert.match(rendered.content,/deny View Channel/);assert.deepEqual(rendered.allowedMentions,{parse:[]});privacyBlocked=false;
 await store.ingest(page([message('m2',2000)]),{runId:'newer',since:0,until:10});
 await views.handle({...base,customId:ai.custom_id});assert.equal(opens,1,'stale selection never hands off a new message');
 await views.handle({...base,customId:read.custom_id});assert.equal(reads,2,'stale read never reads a different message');
});

test('case full text rejects mismatched identity, mailbox changes and read failures without showing provider data',async context=>{
 const store=createMailCases({path:await database(context)});
 await store.ingest(page([message('m1',1000)]),{runId:'snapshot',since:0,until:10});
 await store.setMeta('mailbox','operator@example.test');
 let rendered,mode='mailbox';
 const base={user:{id:'owner'},guildId:'g',channelId:'c',memberPermissions:{has:()=>true},deferReply:async()=>{},deferUpdate:async()=>{},reply:async value=>{rendered=value;},editReply:async value=>{rendered=value;}};
 const views=createMailCaseViews({store,guildId:'g',channelId:'c',matches:async()=>true,readMessage:async()=>{
  if(mode==='throw')throw new Error('PRIVATE_PROVIDER_DETAIL');
  if(mode==='changed')await store.ingest(page([message('m2',2000)]),{runId:'newer',since:0,until:10});
  return {id:mode==='id'?'wrong':'m1',threadId:mode==='thread'?'wrong':'thread1',mailbox:mode==='mailbox'?'wrong@example.test':'operator@example.test',text:'PRIVATE_BODY',noText:false};
 }});
 for(mode of ['mailbox','id','thread','throw','changed']){
  await views.handle({...base,customId:'mailq:panel:new'});
  const select=rendered.components.flatMap(row=>row.toJSON().components).find(item=>item.type===3);
  await views.handle({...base,customId:select.custom_id,values:['0']});
  const read=rendered.components.flatMap(row=>row.toJSON().components).find(item=>item.label==='📖 Read email');
  if(read)await views.handle({...base,customId:read.custom_id});
  assert.doesNotMatch(JSON.stringify(rendered),/PRIVATE_BODY|PRIVATE_PROVIDER_DETAIL/);
  assert.match(rendered.content,/unavailable|changed/i);
 }
});


test('compact private email view separates waiting, Gmail read and completion',async context=>{
 const store=createMailCases({path:await database(context)});
 await store.ingest({...page([message('m1',1000)]),mailbox:'operator@example.test'},{runId:'snapshot',since:0,until:10});
 await store.transition('thread1','waiting','m1');
 let rendered,modal,reads=0,marks=0;
 const base={user:{id:'owner'},guildId:'g',channelId:'c',memberPermissions:{has:()=>true},deferReply:async()=>{},deferUpdate:async()=>{},reply:async value=>{rendered=value;},editReply:async value=>{rendered=value;},showModal:async value=>{modal=value.toJSON();}};
 const views=createMailCaseViews({store,guildId:'g',channelId:'c',matches:async()=>true,
  readMessage:async id=>{reads++;return {id,threadId:'thread1',mailbox:'operator@example.test',text:'The complete email body.',noText:false};},
  markRead:async(_,entry)=>{marks++;await store.recordRead({messageId:entry.id,mailbox:'operator@example.test'});return true;}});
 const controls=()=>rendered.components.flatMap(row=>row.toJSON().components);
 await views.handle({...base,customId:'mailq:panel:waiting'});
 const select=controls().find(item=>item.type===3);
 await views.handle({...base,customId:select.custom_id,values:['0']});
 assert.doesNotMatch(JSON.stringify(rendered),/Follow-up due/,'no deadline means no overdue warning');
 assert.equal(reads,1,'selection loads full source automatically');
 assert.match(rendered.embeds[0].toJSON().description,/complete email body/);
 assert.equal(rendered.components[0].components.length,4,'four primary actions');
 const waiting=controls().find(item=>item.label==='⏳ Wait').custom_id;
 await views.handle({...base,customId:waiting});assert.ok(modal);
 await views.handle({...base,customId:modal.custom_id,fields:{getTextInputValue:key=>key==='reason'?'Waiting for driver':'2'}});
 const entry=await store.get('thread1');assert.equal(entry.status,'waiting');assert.equal(entry.waitReason,'Waiting for driver');assert.ok(entry.followUpAt>Date.now());assert.equal(marks,0);
 const read=controls().find(item=>item.label==='✅ Mark read').custom_id;
 await views.handle({...base,customId:read});assert.equal(marks,1);
 assert.equal((await store.get('thread1')).status,'waiting');assert.equal((await store.get('thread1')).unread,false);
 const complete=controls().find(item=>item.label==='🏁 Complete').custom_id;
 await views.handle({...base,customId:complete});assert.equal(marks,1);assert.equal((await store.get('thread1')).status,'closed');
 assert.equal((await store.list('closed')).length,1);
});


test('persistent panel selection pins exact message and waiting modal rejects a changed conversation',async context=>{
 const store=createMailCases({path:await database(context)});
 await store.ingest({...page([message('m1',1000)]),mailbox:'operator@example.test'},{runId:'snapshot',since:0,until:10});
 let rendered,modal,reads=0;
 const base={user:{id:'owner'},guildId:'g',channelId:'c',memberPermissions:{has:()=>true},deferReply:async()=>{},deferUpdate:async()=>{},reply:async value=>{rendered=value;},editReply:async value=>{rendered=value;},showModal:async value=>{modal=value.toJSON();}};
 const views=createMailCaseViews({store,guildId:'g',channelId:'c',matches:async()=>true,readMessage:async id=>{reads++;return {id,threadId:'thread1',mailbox:'operator@example.test',text:'Exact full source',noText:false};}});
 const choice=mailPanelChoice(message('m1',1000));
 await views.handle({...base,customId:'mailq:panel:select',values:[choice]});assert.equal(reads,1);
 const waiting=rendered.components.flatMap(row=>row.toJSON().components).find(item=>item.label==='⏳ Wait').custom_id;
 await views.handle({...base,customId:waiting});assert.ok(modal);
 await store.ingest({...page([message('m2',2000)]),mailbox:'operator@example.test'},{runId:'newer',since:0,until:10});
 await views.handle({...base,customId:modal.custom_id,fields:{getTextInputValue:key=>key==='reason'?'Driver':'2'}});
 assert.equal((await store.get('thread1')).status,'new');assert.equal((await store.get('thread1')).waitReason,null);
 await views.handle({...base,customId:'mailq:panel:select',values:[choice]});assert.equal(reads,1);assert.match(rendered.content,/changed/);
});
