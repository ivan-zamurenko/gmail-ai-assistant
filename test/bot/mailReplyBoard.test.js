import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMailReplyStore } from '../../bot/src/mailReplyStore.js';
import { createMailReplyWorkflow } from '../../bot/src/mailReplyWorkflow.js';
import { createMailReplyBoard } from '../../bot/src/mailReplyBoard.js';
import { createMailCaseViews } from '../../bot/src/mailCaseViews.js';

const mail=(id='source1')=>({version:1,id,threadId:`thread_${id}`,mailbox:'depot@example.test',from:'Sender <sender@example.test>',subject:'Parcel 123456789',text:'Please check parcel 123456789.',to:'sender@example.test',revision:'a'.repeat(64),consignments:['123456789'],replyAllowed:true,context:{messages:[],truncated:false,unavailable:false},date:1000});
const json=value=>value?.toJSON?.()??value;
const controls=payload=>(payload.components??[]).flatMap(row=>json(row).components);
const action=(payload,label)=>controls(payload).find(button=>button.label===label)?.custom_id;
function discordChannel(id){
  const messages=new Map();let sequence=0;
  const channel={id,guildId:'guild',client:{user:{id:'bot'}},sendCalls:0,failSend:null,messages:{
    async fetch(input){
      if(typeof input==='object')return new Map(messages);
      if(!messages.has(input))throw Object.assign(new Error('Unknown message'),{code:10008});
      return messages.get(input);
    },
  },async send(payload){
    channel.sendCalls++;
    if(channel.failSend==='before')throw new Error('Discord send interrupted');
    const message={id:`${id}_${++sequence}`,author:{id:'bot'},payload,
      async edit(next){message.payload=next;message.embeds=next.embeds?.map(json)??[];return message;},
      async delete(){messages.delete(message.id);}};
    await message.edit(payload);messages.set(message.id,message);
    if(channel.failSend==='after')throw new Error('Discord response lost');
    return message;
  },all:()=>[...messages.values()]};
  return channel;
}
function interaction(customId,message,changes={}){
  const responses={};
  return {customId,message,user:{id:'owner'},guildId:'guild',channelId:message?.id.startsWith('inbox')?'inbox':'reply',responses,
    async reply(payload){responses.reply=payload;},async update(payload){responses.update=payload;},
    async deferReply(payload){responses.defer=payload;},async editReply(payload){responses.edit=payload;},
    async showModal(payload){responses.modal=json(payload);},...changes};
}
async function setup(context,options={}){
  const directory=await mkdtemp(join(tmpdir(),'mail-reply-board-'));context.after(()=>rm(directory,{recursive:true,force:true}));
  const path=join(directory,'data','mail.json');
  const store=createMailReplyStore({path});
  const channels={inbox:discordChannel('inbox'),reply:discordChannel('reply')};
  const calls={send:[],read:[],markRead:[]};let clock=100000;
  const summaries=(options.summaries??[mail()]).map(({id,threadId,mailbox,from,subject,text,date})=>({id,threadId,mailbox,from,subject,text,date}));
  const readMessage=async id=>{calls.read.push(id);return options.read?options.read(id):mail(id);};
  let board;
  const workflow=createMailReplyWorkflow({store,readMessage,lookup:async query=>({consNumber:query,scans:[{parcel:'1',type:'At depot',date:'15/12/2026',time:'09:00'}]}),
    propose:options.propose??(async()=>({status:'ok',replyText:'Your parcel is at the depot.',needsHuman:false})),
    send:async args=>{calls.send.push(args);return {status:'sent',messageId:'sent1'};},onChange:record=>board.refresh(record.id)});
  const mailStore={recordRead:async({messageId})=>{const index=summaries.findIndex(item=>item.id===messageId);if(index>=0)summaries.splice(index,1);},get:async threadId=>{const entry=summaries.find(item=>item.threadId===threadId);return entry?{...entry,status:'new'}:null;},meta:async key=>key==='mailbox'?'depot@example.test':key==='health'?{error:false}:key==='sync'?{completedAt:1,runId:'snapshot1'}:null,
    list:async (state,{offset=0,limit=50}={})=>state==='new'?summaries.slice(offset,offset+limit):[]};
  const makeBoard=targetStore=>createMailReplyBoard({store:targetStore,workflow,readMessage,markRead:async args=>{calls.markRead.push(args);return options.markRead?options.markRead(args):{version:1,status:'read',messageId:args.messageId,threadId:args.threadId,mailbox:args.mailbox};},guildId:'guild',now:()=>clock,mailStore,
    resolveChannel:async kind=>({channel:channels[kind],ownerId:'owner'})});
  board=makeBoard(store);
  return {board,store,path,workflow,channels,calls,makeBoard,mailStore,summaries,advance:ms=>{clock+=ms;}};
}
async function prepare(board,channels){
  const original=channels.inbox.all()[0];
  await board.handle(interaction(action(original.payload,'🤖 Prepare AI reply'),original));
  return channels.reply.all()[0];
}

test('cards move before AI, editing replaces reviewed text, Refuse returns one card to inbox',async context=>{
  let environment;
  environment=await setup(context,{propose:async()=>{
    assert.equal(environment.channels.inbox.all().length,0);
    assert.match(environment.channels.reply.all()[0].embeds[0].title,/Preparing/);
    return {status:'ok',replyText:'Initial answer.',needsHuman:false};
  }});
  const {board,channels,store}=environment;
  await board.sync();assert.equal(channels.inbox.all().length,1);
  let card=await prepare(board,channels);
  assert.equal(channels.reply.all().length,1);assert.match(card.embeds[0].description,/Initial answer/);
  const edit=interaction(action(card.payload,'✏️ Edit'),card);await board.handle(edit);
  assert.equal(edit.responses.modal.components[0].components[0].value,'Initial answer.');
  await board.handle(interaction(edit.responses.modal.custom_id,null,{channelId:'reply',fields:{getTextInputValue:()=> 'Owner corrected answer.'}}));
  card=channels.reply.all()[0];assert.match(card.embeds[0].description,/Owner corrected answer/);
  await board.handle(interaction(action(card.payload,'❌ Refuse'),card));
  assert.equal(channels.reply.all().length,0);assert.equal(channels.inbox.all().length,1);
  assert.equal((await store.list())[0].state,'inbox');assert.equal((await store.list())[0].body,'');
});

test('Send previews exact recipient/body; nonce, owner, revision and expiry guards stop stale or repeated confirmation',async context=>{
  const {board,channels,store,workflow,calls,advance}=await setup(context);
  await board.sync();let card=await prepare(board,channels);
  const firstPreview=interaction(action(card.payload,'📤 Send'),card);await board.handle(firstPreview);
  assert.match(firstPreview.responses.reply.embeds[0].toJSON().description,/sender@example\.test/);
  assert.match(firstPreview.responses.reply.embeds[0].toJSON().description,/Your parcel is at the depot/);
  assert.equal(calls.send.length,0);
  let record=(await store.list())[0];
  record=await workflow.edit(record.id,{ownerId:'owner',revision:record.revision,body:'My final answer.\n'+ 'A'.repeat(3600)});
  const stale=action(firstPreview.responses.reply,'✅ Confirm send');
  await assert.rejects(board.handle(interaction(stale,{id:'ephemeral',author:{id:'bot'}})),/changed/);
  card=channels.reply.all()[0];
  const secondPreview=interaction(action(card.payload,'📤 Send'),card);await board.handle(secondPreview);
  const confirmation=action(secondPreview.responses.reply,'✅ Confirm send');
  await assert.rejects(board.handle(interaction(confirmation,{id:'ephemeral',author:{id:'bot'}},{user:{id:'other'}})),/unavailable/);
  await assert.rejects(board.handle(interaction(confirmation.replace(/[^:]+$/,'badnonce'),{id:'ephemeral',author:{id:'bot'}})),/expired/);
  const next=interaction(action(secondPreview.responses.reply,'Next →'),{id:'ephemeral',author:{id:'bot'}});
  await board.handle(next);
  const pages=secondPreview.responses.reply.embeds[0].toJSON().description+next.responses.update.embeds[0].toJSON().description;
  assert.ok(pages.includes(record.body),'all reviewed body characters are visible across preview pages');
  advance(5*60000+1);
  await assert.rejects(board.handle(interaction(confirmation,{id:'ephemeral',author:{id:'bot'}})),/expired/);
  const finalPreview=interaction(action(card.payload,'📤 Send'),card);await board.handle(finalPreview);
  const finalId=action(finalPreview.responses.reply,'✅ Confirm send');
  const results=await Promise.allSettled([board.handle(interaction(finalId,{id:'ephemeral',author:{id:'bot'}})),board.handle(interaction(finalId,{id:'ephemeral',author:{id:'bot'}}))]);
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
  assert.equal(calls.send.length,1);assert.equal(calls.send[0].body,record.body);
  assert.equal((await store.get(record.id)).state,'sent');
  assert.equal(action(channels.reply.all()[0].payload,'📤 Send'),undefined);
});

test('lost Discord publication recovers one marked card after restart; absent marker never triggers blind duplicate',async context=>{
  const {board,store,path,channels,makeBoard}=await setup(context);
  const entry=await store.upsertInbox(mail());
  channels.inbox.failSend='after';
  await assert.rejects(board.refresh(entry.id),/lost/);
  assert.equal(channels.inbox.all().length,1);
  const restarted=createMailReplyStore({path});
  channels.inbox.failSend=null;
  await makeBoard(restarted).refresh(entry.id);
  assert.equal(channels.inbox.sendCalls,1);assert.equal(channels.inbox.all().length,1);
  const unknown=await restarted.upsertInbox(mail('source2'));channels.inbox.failSend='before';
  await assert.rejects(makeBoard(restarted).refresh(unknown.id),/interrupted/);
  channels.inbox.failSend=null;
  await assert.rejects(makeBoard(restarted).refresh(unknown.id),/uncertain/);
  assert.equal(channels.inbox.sendCalls,2,'only initial attempts, no replay after uncertain publication');
});

test('one unavailable source does not prevent later Inbox cards from synchronizing',async context=>{
  const {board,channels,calls,store}=await setup(context,{summaries:[mail('broken'),mail('good')],read:async id=>{
    if(id==='broken')throw new Error('private provider details must not be shown');return mail(id);
  }});
  await board.sync();
  assert.ok(calls.read.includes('good'));
  const good=(await store.list()).find(record=>record.sourceMessageId==='good');
  assert.ok(good.bindings.inbox.messageId);
  assert.equal(good.source.revision,mail('good').revision);
  assert.ok(channels.inbox.all().some(card=>card.id===good.bindings.inbox.messageId));
  assert.ok(channels.inbox.all().every(card=>!JSON.stringify(card.payload).includes('private provider details')));
});

test('same source reappearing unread reopens dismissed case with fresh revision and full source preserved',async context=>{
  const {store}=await setup(context);
  const original=await store.upsertInbox(mail());
  await store.update(original.id,item=>({...item,state:'dismissed',source:{...item.source,text:'Complete source content'},revision:item.revision+1}));
  const resumed=await store.upsertInbox({...mail(),text:'Short sync snapshot'});
  assert.equal(resumed.id,original.id);assert.equal(resumed.state,'inbox');
  assert.equal(resumed.revision,original.revision+2);assert.equal(resumed.source.text,'Complete source content');
});

test('successful full-source retry repairs the existing visible card and invalidates earlier controls',async context=>{
  let available=false;
  const {board,store,channels}=await setup(context,{read:async id=>{
    if(!available)throw new Error('Work PC unavailable');return {...mail(id),text:'Complete repaired message for 123456789.'};
  }});
  await board.sync();
  const before=channels.inbox.all()[0],earlierId=before.id;
  const oldPrepare=action(before.payload,'🤖 Prepare AI reply');
  const oldRevision=(await store.list())[0].revision;
  assert.match(before.embeds[0].description,/Full text unavailable/);
  available=true;await board.sync();
  const after=channels.inbox.all()[0];
  assert.equal(after.id,earlierId);assert.equal(channels.inbox.sendCalls,1);
  assert.match(after.embeds[0].description,/Complete repaired message/);
  assert.doesNotMatch(after.embeds[0].description,/Full text unavailable/);
  assert.ok((await store.list())[0].revision>oldRevision);
  await assert.rejects(board.handle(interaction(oldPrepare,after)),/changed/);
});

test('completed Inbox snapshot cannot dismiss a case that entered AI review after its stale read',async context=>{
  const {board,store,workflow,channels,summaries}=await setup(context);
  await board.sync();const original=(await store.list())[0];
  summaries.length=0;
  const list=store.list;let raced=false;
  // Persistence can return a snapshot while an operator starts work; keep the real store for every mutation.
  store.list=async()=>{
    const stale=await list();
    if(!raced){raced=true;await workflow.prepare(original.id,'owner');}
    return stale;
  };
  await board.sync();
  assert.equal(raced,true);assert.equal((await store.get(original.id)).state,'review');
  assert.equal(channels.inbox.all().length,0);assert.equal(channels.reply.all().length,1);
  assert.match(channels.reply.all()[0].embeds[0].description,/Your parcel is at the depot/);
});

test('an Inbox generation change during reconciliation preserves cards until a stable complete snapshot',async context=>{
  const {board,store,channels,summaries,mailStore}=await setup(context);
  await board.sync();const original=(await store.list())[0];summaries.length=0;
  const meta=mailStore.meta;let reads=0;
  mailStore.meta=async key=>key==='sync'?{completedAt:1,runId:++reads===1?'snapshot1':'snapshot2'}:meta(key);
  await board.sync();
  assert.equal((await store.get(original.id)).state,'inbox');assert.equal(channels.inbox.all().length,1);
  mailStore.meta=async key=>key==='sync'?{completedAt:2,runId:'snapshot2'}:meta(key);
  await board.sync();
  assert.equal((await store.get(original.id)).state,'dismissed');assert.equal(channels.inbox.all().length,0);
  summaries.push(mail());await board.sync();
  assert.equal((await store.get(original.id)).state,'inbox');assert.equal(channels.inbox.all().length,1);
});

test('each synchronization bounds full reads while persistent failures cannot starve later messages',async context=>{
  const summaries=Array.from({length:25},(_,index)=>mail(`source${index}`));
  const {board,calls,store,advance}=await setup(context,{summaries,read:async id=>{
    if(Number(id.replace('source',''))<10)throw new Error('Unsupported source');return mail(id);
  }});
  for(let tick=0;tick<3;tick++){
    const before=calls.read.length;await board.sync();
    assert.ok(calls.read.length-before<=10,'bounded source requests per synchronization');advance(60000);
  }
  assert.equal(new Set(calls.read).size,25,'even messages after permanent failures are attempted');
  const records=await store.list();
  assert.ok(records.filter(record=>Number(record.sourceMessageId.replace('source',''))>=10).every(record=>record.source.revision&&record.bindings.inbox.messageId));
});

test('dismissed source retries failed Discord deletion on later sync without a new card',async context=>{
 const {board,channels,store,summaries}=await setup(context);
 await board.sync();const card=channels.inbox.all()[0],remove=card.delete;
 let fail=true;card.delete=async()=>{if(fail)throw new Error('Temporary Discord failure');return remove();};
 summaries.length=0;await assert.rejects(board.sync());
 assert.equal((await store.list())[0].state,'dismissed');
 fail=false;await board.sync();assert.equal(channels.inbox.all().length,0);assert.equal(channels.inbox.sendCalls,1);
});

test('a delayed refresh cannot publish a dismissed Inbox case in the AI channel',async context=>{
 const {board,channels,store,summaries}=await setup(context);await board.sync();
 const record=(await store.list())[0];summaries.length=0;await board.sync();
 await board.refresh(record.id);assert.equal(channels.reply.sendCalls,0);assert.equal(channels.inbox.all().length,0);
});

test('operator can enter an exact parcel and prepare again; work remains after Gmail read',async context=>{
 const {board,channels,store,summaries}=await setup(context,{read:async id=>({...mail(id),subject:'Delivery question',text:'Please check this.',consignments:[]})});
 await board.sync();let card=await prepare(board,channels);
 assert.equal((await store.list())[0].state,'needs_input');
 const choose=interaction(action(card.payload,'🔎 Choose parcel'),card);await board.handle(choose);
 const modal=choose.responses.modal;
 assert.ok(modal.custom_id.includes(':parcel_save:'));
 await assert.rejects(board.handle(interaction(modal.custom_id,null,{channelId:'reply',user:{id:'other'},fields:{getTextInputValue:()=> '123456789'}})),/unavailable/);
 await board.handle(interaction(modal.custom_id,null,{channelId:'reply',fields:{getTextInputValue:()=> '123456789'}}));
 assert.equal((await store.list())[0].state,'review');
 card=channels.reply.all()[0];assert.match(card.embeds[0].description,/123456789/);
 summaries.splice(0);await board.sync();
 assert.equal(channels.reply.all().length,1,'reading in Gmail must not discard an active review');
 const updated=channels.reply.all()[0];
 await board.handle(interaction(action(updated.payload,'🔄 Prepare again'),updated));
 assert.equal((await store.list())[0].state,'review');
});

test('Prepare again retries an unresolved case without treating null as an explicit parcel',async context=>{
 let resolved=false;
 const {board,channels,store}=await setup(context,{read:async id=>resolved?mail(id):({...mail(id),subject:'Question',text:'Please check.',consignments:[]})});
 await board.sync();await prepare(board,channels);
 assert.equal((await store.list())[0].selectedConsignment,null);
 resolved=true;
 const card=channels.reply.all()[0];
 await board.handle(interaction(action(card.payload,'🔄 Prepare again'),card));
 assert.equal((await store.list())[0].state,'review');
});


test('mail queue bridge prepares once and opens the existing reviewed card without overwriting edits',async context=>{
 let proposals=0;
 const {board,channels,store,workflow,calls,summaries}=await setup(context,{propose:async()=>{
  proposals++;return {status:'ok',replyText:'Initial answer.',needsHuman:false};
 }});
 const source=summaries[0],click={guildId:'guild',channelId:'inbox',user:{id:'owner'}};
 const links=await Promise.all([board.openReply(click,source),board.openReply(click,source)]);
 assert.equal(links[0],links[1]);assert.equal(proposals,1);assert.equal(calls.read.length,1);
 assert.equal(channels.reply.sendCalls,1);assert.equal(channels.inbox.sendCalls,0);
 const record=(await store.list())[0];
 assert.equal(links[0],`https://discord.com/channels/guild/reply/${record.bindings.reply.messageId}`);
 await workflow.edit(record.id,{ownerId:'owner',revision:record.revision,body:'My checked answer.'});
 assert.equal(await board.openReply(click,source),links[0]);
 assert.equal((await store.get(record.id)).body,'My checked answer.');assert.equal(proposals,1);
 await store.update(record.id,item=>({...item,state:'uncertain',revision:item.revision+1}));
 assert.equal(await board.openReply(click,source),links[0]);assert.equal(proposals,1);assert.equal(calls.send.length,0);
});

test('mail queue bridge rejects unauthorized or stale selections before reading or publishing',async context=>{
 const {board,channels,store,calls,summaries,mailStore}=await setup(context);
 const source=summaries[0],click={guildId:'guild',channelId:'inbox',user:{id:'owner'}};
 for(const denied of [{...click,user:{id:'other'}},{...click,guildId:'other'},{...click,channelId:'reply'}]) {
  await assert.rejects(board.openReply(denied,source),/unavailable/);
 }
 await assert.rejects(board.openReply(click,{...source,id:'old-message'}),/changed/);
 const get=mailStore.get;
 mailStore.get=async id=>({...await get(id),status:'closed'});
 await assert.rejects(board.openReply(click,source),/changed/);
 assert.equal(calls.read.length,0);assert.equal(channels.reply.sendCalls,0);assert.equal((await store.list()).length,0);
});


test('queue selection AI button reaches the private draft channel through the real board and workflow',async context=>{
 const {board,channels,store,calls,mailStore,summaries}=await setup(context);
 mailStore.summary=async()=>({new:summaries.length,working:0,waiting:0,closed:0});
 const views=createMailCaseViews({store:mailStore,guildId:'guild',channelId:'inbox',matches:async()=>true,openReply:board.openReply});
 let rendered;
 const base={guildId:'guild',channelId:'inbox',user:{id:'owner'},memberPermissions:{has:()=>true},
  deferReply:async()=>{},deferUpdate:async()=>{},reply:async payload=>{rendered=payload;},editReply:async payload=>{rendered=payload;}};
 await views.handle({...base,customId:'mailq:panel:new'});
 const select=controls(rendered).find(control=>control.type===3);
 await views.handle({...base,customId:select.custom_id,values:['0']});
 const prepareId=action(rendered,'🤖 AI reply');assert.ok(prepareId);
 await views.handle({...base,customId:prepareId});
 const record=(await store.list())[0];
 assert.equal(record.sourceMessageId,'source1');assert.equal(record.state,'review');
 assert.deepEqual(calls.read,['source1']);assert.equal(calls.send.length,0);
 assert.equal(channels.reply.sendCalls,1);assert.equal(channels.inbox.sendCalls,0);
 assert.match(channels.reply.all()[0].embeds[0].description,/Your parcel is at the depot/);
 assert.equal(rendered.content,`🤖 [Open AI reply](https://discord.com/channels/guild/reply/${record.bindings.reply.messageId})`);
});


test('Inbox close marks only the selected message read and removes its card without sending',async context=>{
 const {board,channels,store,calls,summaries}=await setup(context);
 await board.sync();const original=channels.inbox.all()[0];
 const close=action(original.payload,'✅ Close · mark read');assert.ok(close);
 await assert.rejects(board.handle(interaction(close,original,{user:{id:'other'}})),/unavailable/);
 assert.equal(calls.markRead.length,0);
 const click=interaction(close,original);await board.handle(click);
 assert.deepEqual(calls.markRead,[{version:1,messageId:'source1',threadId:'thread_source1',mailbox:'depot@example.test',confirmed:true}]);
 assert.equal(calls.send.length,0);assert.equal(summaries.length,0);
 assert.equal(channels.inbox.all().length,0);assert.equal((await store.list())[0].state,'dismissed');
 assert.match(click.responses.edit.content,/read/i);
 await assert.rejects(board.handle(interaction(close,original)));assert.equal(calls.markRead.length,1);
});

test('mark-read failures retain Inbox; in-flight close cannot prepare or replay and restart requires a new click',async context=>{
 for(const outcome of ['uncertain','refused','mismatch']){
  const {board,channels,store,calls}=await setup(context,{markRead:async args=>({version:1,status:outcome==='mismatch'?'read':outcome,messageId:outcome==='mismatch'?'other':args.messageId,threadId:args.threadId,mailbox:args.mailbox})});
  await board.sync();const original=channels.inbox.all()[0];const click=interaction(action(original.payload,'✅ Close · mark read'),original);
  await board.handle(click);
  assert.equal((await store.list())[0].state,'inbox');assert.equal(channels.inbox.all().length,1);assert.equal(calls.send.length,0);
  assert.match(click.responses.edit.content,/not confirmed|not marked/i);
 }
 const {board,channels,store,path,workflow}=await setup(context);
 await board.sync();const record=(await store.list())[0];
 await store.update(record.id,item=>({...item,state:'marking_read',revision:item.revision+1}));
 await assert.rejects(workflow.prepare(record.id,'owner'),/preparation/);
 const recovered=createMailReplyStore({path});assert.equal((await recovered.get(record.id)).state,'inbox');
 assert.equal((await recovered.get(record.id)).reason,'mark_read_interrupted');
 assert.equal(channels.inbox.all().length,1);
});


test('existing Inbox cards receive the Close control after renderer upgrade without a duplicate post',async context=>{
 const {board,channels,store}=await setup(context);await board.sync();
 const record=(await store.list())[0],card=channels.inbox.all()[0];
 await card.edit({...card.payload,components:[]});
 await store.update(record.id,current=>({...current,bindings:{...current.bindings,inbox:{...current.bindings.inbox,renderedCardVersion:0}}}));
 await board.sync();
 assert.ok(action(card.payload,'✅ Close · mark read'));assert.equal(channels.inbox.sendCalls,1);
});

test('a stale held Inbox snapshot cannot reopen a confirmed-read card; a fresh unread snapshot can',async context=>{
 const {board,store,summaries}=await setup(context);await board.sync();
 const entry=(await store.list())[0];
 await store.update(entry.id,current=>({...current,state:'dismissed',reason:'marked_read',markedReadAt:100000,revision:current.revision+1}));
 assert.equal((await store.upsertInbox({...summaries[0],mailbox:'depot@example.test'},{snapshotStartedAt:100000})).state,'dismissed');
 assert.equal((await store.upsertInbox({...summaries[0],mailbox:'depot@example.test'},{snapshotStartedAt:101000})).state,'inbox');
});

test('reopened unread case must survive delayed mark-read cleanup',async context=>{
 const {board,channels,store,summaries}=await setup(context);await board.sync();
 const entry=(await store.list())[0],summary={...summaries[0],mailbox:'depot@example.test'};
 const card=channels.inbox.all()[0],update=store.update;let raced=false;
 store.update=async(id,fn)=>{
  const result=await update(id,fn);
  if(!raced && result.state==='dismissed' && result.reason==='marked_read'){
   raced=true;await store.upsertInbox(summary,{snapshotStartedAt:101000});
  }
  return result;
 };
 await board.handle(interaction(action(card.payload,'✅ Close · mark read'),card));
 assert.equal((await store.get(entry.id)).state,'inbox');
 assert.equal(channels.inbox.all().length,1,'fresh confirmed unread case should retain its card');
});
