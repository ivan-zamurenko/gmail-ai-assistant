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
  const calls={send:[],read:[],markRead:[],completed:[]};let clock=100000;
  const summaries=(options.summaries??[mail()]).map(({id,threadId,mailbox,from,subject,text,date})=>({id,threadId,mailbox,from,subject,text,date}));
  const readMessage=async id=>{calls.read.push(id);return options.read?options.read(id):mail(id);};
  let board;
  const workflow=createMailReplyWorkflow({store,readMessage,lookup:async query=>({consNumber:query,scans:[{parcel:'1',type:'At depot',date:'15/12/2026',time:'09:00'}]}),
    propose:options.propose??(async()=>({status:'ok',replyText:'Your parcel is at the depot.',needsHuman:false})),
    send:async args=>{calls.send.push(args);return {status:'sent',messageId:'sent1'};},onChange:record=>board.refresh(record.id)});
  const mailStore={recordRead:async({messageId})=>{const index=summaries.findIndex(item=>item.id===messageId);if(index>=0)summaries.splice(index,1);},get:async threadId=>{const entry=summaries.find(item=>item.threadId===threadId);return entry?{...entry,status:'new'}:null;},meta:async key=>key==='mailbox'?'depot@example.test':key==='health'?{error:false}:key==='sync'?{completedAt:1,runId:'snapshot1'}:null,
    list:async (state,{offset=0,limit=50}={})=>state==='new'?summaries.slice(offset,offset+limit):[]};
  const makeBoard=targetStore=>createMailReplyBoard({store:targetStore,workflow,readMessage,onSent:async record=>{calls.completed.push(record.id);},markRead:async args=>{calls.markRead.push(args);return options.markRead?options.markRead(args):{version:1,status:'read',messageId:args.messageId,threadId:args.threadId,mailbox:args.mailbox};},guildId:'guild',now:()=>clock,mailStore,
    resolveChannel:async kind=>({channel:channels[kind],ownerId:'owner'})});
  board=makeBoard(store);
  return {board,store,path,workflow,channels,calls,makeBoard,mailStore,summaries,advance:ms=>{clock+=ms;}};
}
async function legacyInbox(store,channels,entry){
 const record=entry??await store.upsertInbox(mail());
 const card=await channels.inbox.send({embeds:[{footer:{text:`Email case ${record.id} · 1/1`}}],components:[]});
 await store.update(record.id,current=>({...current,bindings:{...current.bindings,inbox:{channelId:'inbox',messageId:card.id,attempted:true,renderedRevision:record.revision}}}));
 return card;
}
async function prepare(board,channels){
  await board.openReply({guildId:'guild',channelId:'inbox',user:{id:'owner'}},mail());
  return channels.reply.all()[0];
}

test('only active drafts are posted; editing replaces text and Refuse removes the card',async context=>{
  let environment;
  environment=await setup(context,{propose:async()=>{
    assert.equal(environment.channels.inbox.all().length,0);
    assert.match(environment.channels.reply.all()[0].embeds[0].title,/Preparing/);
    return {status:'ok',replyText:'Initial answer.',needsHuman:false};
  }});
  const {board,channels,store}=environment;
  await board.sync();assert.equal(channels.inbox.all().length,0);
  let card=await prepare(board,channels);
  assert.equal(channels.reply.all().length,1);assert.match(card.embeds[0].description,/Initial answer/);
  const edit=interaction(action(card.payload,'✏️ Edit'),card);await board.handle(edit);
  assert.equal(edit.responses.modal.components[0].components[0].value,'Initial answer.');
  await board.handle(interaction(edit.responses.modal.custom_id,null,{channelId:'reply',fields:{getTextInputValue:()=> 'Owner corrected answer.'}}));
  card=channels.reply.all()[0];assert.match(card.embeds[0].description,/Owner corrected answer/);
  await board.handle(interaction(action(card.payload,'❌ Refuse'),card));
  assert.equal(channels.reply.all().length,0);assert.equal(channels.inbox.all().length,0);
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
  assert.equal(channels.reply.all().length,0,'confirmed sent cards leave the active channel');
  await board.sync();assert.deepEqual(calls.completed,[record.id],'completion persists once after confirmed send');
});

test('lost active-draft publication recovers one marked card; absent marker never triggers blind duplicate',async context=>{
 const {board,store,path,channels,makeBoard}=await setup(context);
 let entry=await store.upsertInbox(mail());entry=await store.update(entry.id,current=>({...current,state:'preparing'}));
 channels.reply.failSend='after';await assert.rejects(board.refresh(entry.id),/lost/);
 assert.equal(channels.reply.all().length,1);
 const restarted=createMailReplyStore({path});channels.reply.failSend=null;
 await makeBoard(restarted).refresh(entry.id);
 assert.equal(channels.reply.sendCalls,1);assert.equal(channels.reply.all().length,1);
 let unknown=await restarted.upsertInbox(mail('source2'));unknown=await restarted.update(unknown.id,current=>({...current,state:'needs_input'}));
 channels.reply.failSend='before';await assert.rejects(makeBoard(restarted).refresh(unknown.id),/interrupted/);
 channels.reply.failSend=null;await assert.rejects(makeBoard(restarted).refresh(unknown.id),/uncertain/);
 assert.equal(channels.reply.sendCalls,2);
});

test('an explicitly opened unavailable source does not prevent opening another draft',async context=>{
 const {board,channels,calls,store,summaries}=await setup(context,{summaries:[mail('broken'),mail('good')],read:async id=>{
  if(id==='broken')throw new Error('private provider details must not be shown');return mail(id);
 }});
 await board.sync();assert.equal(calls.read.length,0);
 const click={guildId:'guild',channelId:'inbox',user:{id:'owner'}};
 await board.openReply(click,summaries[0]);await board.openReply(click,summaries[1]);
 assert.ok(calls.read.includes('good'));
 assert.equal((await store.list()).find(record=>record.sourceMessageId==='good').state,'review');
 assert.ok(channels.reply.all().every(card=>!JSON.stringify(card.payload).includes('private provider details')));
});

test('same source reappearing unread reopens dismissed case with fresh revision and full source preserved',async context=>{
  const {store}=await setup(context);
  const original=await store.upsertInbox(mail());
  await store.update(original.id,item=>({...item,state:'dismissed',source:{...item.source,text:'Complete source content'},revision:item.revision+1}));
  const resumed=await store.upsertInbox({...mail(),text:'Short sync snapshot'});
  assert.equal(resumed.id,original.id);assert.equal(resumed.state,'inbox');
  assert.equal(resumed.revision,original.revision+2);assert.equal(resumed.source.text,'Complete source content');
});

test('explicit source retry repairs the existing draft and invalidates earlier controls',async context=>{
 let available=false;
 const {board,store,channels}=await setup(context,{read:async id=>{
  if(!available)throw new Error('Work PC unavailable');return {...mail(id),text:'Complete repaired message for 123456789.'};
 }});
 await board.sync();const before=await prepare(board,channels),earlierId=before.id;
 const oldPrepare=action(before.payload,'🔄 Prepare again'),oldRevision=(await store.list())[0].revision;
 available=true;await board.handle(interaction(oldPrepare,before));
 const after=channels.reply.all()[0];assert.equal(after.id,earlierId);assert.equal(channels.reply.sendCalls,1);
 assert.match(after.embeds[0].description,/Complete repaired message/);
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
  assert.equal((await store.get(original.id)).state,'inbox');assert.equal(channels.inbox.all().length,0);
  mailStore.meta=async key=>key==='sync'?{completedAt:2,runId:'snapshot2'}:meta(key);
  await board.sync();
  assert.equal((await store.get(original.id)).state,'dismissed');assert.equal(channels.inbox.all().length,0);
  summaries.push(mail());await board.sync();
  assert.equal((await store.get(original.id)).state,'inbox');assert.equal(channels.inbox.all().length,0);
});

test('sync registers many sources without background full reads or per-email posts',async context=>{
 const summaries=Array.from({length:25},(_,index)=>mail(`source${index}`));
 const {board,calls,store,channels}=await setup(context,{summaries,read:async()=>{throw new Error('No background hydration');}});
 await board.sync();await board.sync();
 assert.equal(calls.read.length,0);assert.equal((await store.list()).length,25);
 assert.equal(channels.inbox.sendCalls,0);assert.equal(channels.reply.sendCalls,0);
});

test('legacy Inbox retirement retries failed exact deletion and never creates a replacement',async context=>{
 const {board,channels,store,summaries}=await setup(context);
 const card=await legacyInbox(store,channels),remove=card.delete;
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
 mailStore.summary=async()=>({new:summaries.length,working:0,waiting:0,closed:0});mailStore.transition=async()=>{};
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


test('private case mark-read changes only the selected message without creating a card or sending',async context=>{
 const {board,channels,store,calls,summaries}=await setup(context);
 await board.sync();const source={...summaries[0]},click={guildId:'guild',channelId:'inbox',user:{id:'owner'}};
 await assert.rejects(board.markReadFromCase({...click,user:{id:'other'}},source),/unavailable/);assert.equal(calls.markRead.length,0);
 assert.equal(await board.markReadFromCase(click,source),true);
 assert.deepEqual(calls.markRead,[{version:1,messageId:'source1',threadId:'thread_source1',mailbox:'depot@example.test',confirmed:true}]);
 assert.equal(calls.send.length,0);assert.equal(summaries.length,0);assert.equal(channels.inbox.sendCalls,0);
 assert.equal((await store.list())[0].state,'dismissed');
 await assert.rejects(board.markReadFromCase(click,source));assert.equal(calls.markRead.length,1);
});

test('mark-read failures retain case; interrupted marking requires a new owner click',async context=>{
 for(const outcome of ['uncertain','refused','mismatch']){
  const {board,channels,store,calls,summaries}=await setup(context,{markRead:async args=>({version:1,status:outcome==='mismatch'?'read':outcome,messageId:outcome==='mismatch'?'other':args.messageId,threadId:args.threadId,mailbox:args.mailbox})});
  await board.sync();assert.equal(await board.markReadFromCase({guildId:'guild',channelId:'inbox',user:{id:'owner'}},summaries[0]),false);
  assert.equal((await store.list())[0].state,'inbox');assert.equal(channels.inbox.sendCalls,0);assert.equal(calls.send.length,0);
 }
 const {board,store,path,workflow}=await setup(context);await board.sync();const record=(await store.list())[0];
 await store.update(record.id,item=>({...item,state:'marking_read',revision:item.revision+1}));
 await assert.rejects(workflow.prepare(record.id,'owner'),/preparation/);
 const recovered=createMailReplyStore({path});assert.equal((await recovered.get(record.id)).state,'inbox');
 assert.equal((await recovered.get(record.id)).reason,'mark_read_interrupted');
});

test('renderer upgrade refreshes existing active draft in place',async context=>{
 const {board,channels,store}=await setup(context);await board.sync();const card=await prepare(board,channels),record=(await store.list())[0];
 await card.edit({...card.payload,components:[]});
 await store.update(record.id,current=>({...current,bindings:{...current.bindings,reply:{...current.bindings.reply,renderedCardVersion:0}}}));
 await board.sync();assert.ok(action(card.payload,'📖 Original email'));assert.equal(channels.reply.sendCalls,1);
});

test('a stale held Inbox snapshot cannot reopen a confirmed-read card; a fresh unread snapshot can',async context=>{
 const {board,store,summaries}=await setup(context);await board.sync();
 const entry=(await store.list())[0];
 await store.update(entry.id,current=>({...current,state:'dismissed',reason:'marked_read',markedReadAt:100000,revision:current.revision+1}));
 assert.equal((await store.upsertInbox({...summaries[0],mailbox:'depot@example.test'},{snapshotStartedAt:100000})).state,'dismissed');
 assert.equal((await store.upsertInbox({...summaries[0],mailbox:'depot@example.test'},{snapshotStartedAt:101000})).state,'inbox');
});

test('fresh unread case survives delayed mark-read retirement without restoring old Inbox cards',async context=>{
 const {board,channels,store,summaries}=await setup(context);await board.sync();
 const entry=(await store.list())[0],summary={...summaries[0],mailbox:'depot@example.test'},update=store.update;let raced=false;
 await legacyInbox(store,channels,entry);
 store.update=async(id,fn)=>{const result=await update(id,fn);
  if(!raced&&result.state==='dismissed'&&result.reason==='marked_read'){raced=true;await store.upsertInbox(summary,{snapshotStartedAt:101000});}
  return result;
 };
 await board.markReadFromCase({guildId:'guild',channelId:'inbox',user:{id:'owner'}},summary);
 assert.equal((await store.get(entry.id)).state,'inbox');assert.equal(channels.inbox.all().length,0);
});

test('compact sync creates no per-email cards and performs no full reads',async context=>{
 const {board,channels,calls,store}=await setup(context,{summaries:[mail('one'),mail('two')]});
 await board.sync();await board.sync();
 assert.equal((await store.list()).length,2);assert.equal(calls.read.length,0);
 assert.equal(channels.inbox.sendCalls,0);assert.equal(channels.reply.sendCalls,0);
});


test('original email pages are private, owner/revision/ticket-bound and retain full context',async context=>{
 const originalText='Original 123456789. '+ 'Long original text. '.repeat(350);
 const {board,channels,store,workflow}=await setup(context,{read:async id=>({...mail(id),text:originalText,context:{messages:[{id:'earlier',from:'Previous',subject:'Earlier',date:500,text:'Earlier context'}],truncated:false,unavailable:false}})});
 await board.sync();const card=await prepare(board,channels);
 assert.doesNotMatch(card.embeds[0].description,/Earlier context/);
 const open=interaction(action(card.payload,'📖 Original email'),card);await board.handle(open);
 assert.equal(open.responses.reply.flags,64);
 let payload=open.responses.reply,joined=payload.embeds[0].data.description;
 const nextId=action(payload,'Next →');assert.ok(nextId);
 await assert.rejects(board.handle(interaction(nextId,{id:'ephemeral',author:{id:'bot'}},{user:{id:'other'}})),/unavailable/);
 await assert.rejects(board.handle(interaction(nextId.replace(/[^:]+$/,'badnonce'),{id:'ephemeral',author:{id:'bot'}})),/expired/);
 while(action(payload,'Next →')){
  const control=controls(payload).find(item=>item.label==='Next →');if(control.disabled)break;
  const next=interaction(control.custom_id,{id:'ephemeral',author:{id:'bot'}});await board.handle(next);payload=next.responses.update;joined+=payload.embeds[0].data.description;
 }
 assert.ok(joined.includes(originalText));assert.match(joined,/Earlier context/);
 const record=(await store.list())[0];await workflow.edit(record.id,{ownerId:'owner',revision:record.revision,body:'Changed draft'});
 await assert.rejects(board.handle(interaction(nextId,{id:'ephemeral',author:{id:'bot'}})),/changed/);
});

test('legacy retirement recovers only its marked attempted card; mismatches stay untouched',async context=>{
 const {board,channels,store}=await setup(context);const record=await store.upsertInbox(mail());
 const card=await legacyInbox(store,channels,record);
 await store.update(record.id,current=>({...current,bindings:{inbox:{channelId:'inbox',attempted:true}}}));
 await board.sync();assert.equal(channels.inbox.all().length,0);assert.equal((await store.get(record.id)).bindings.inbox,null);
 const other=await store.upsertInbox(mail('other'));const foreign=await legacyInbox(store,channels,other);foreign.author.id='not-bot';
 await assert.rejects(board.refresh(other.id),/mismatch/);assert.equal(channels.inbox.all().length,1);
 foreign.author.id='bot';await store.update(other.id,current=>({...current,bindings:{inbox:{channelId:'inbox',attempted:true}}}));
 foreign.embeds=[{footer:{text:'Not the expected case'}}];
 await assert.rejects(board.refresh(other.id),/uncertain/);assert.equal(channels.inbox.all().length,1);
 assert.equal(channels.inbox.sendCalls,2);assert.equal(card.id.startsWith('inbox'),true);
});

test('marking a reviewed or uncertain case read preserves its draft and active card',async context=>{
 const {board,channels,store,summaries,calls}=await setup(context);await board.sync();await prepare(board,channels);
 const source={...summaries[0]},record=(await store.list())[0],click={guildId:'guild',channelId:'inbox',user:{id:'owner'}};
 assert.equal(await board.markReadFromCase(click,source),true);
 assert.equal((await store.get(record.id)).body,record.body);assert.equal((await store.get(record.id)).state,'review');assert.equal(channels.reply.all().length,1);
 summaries.push(source);await store.update(record.id,current=>({...current,state:'uncertain',revision:current.revision+1}));
 assert.equal(await board.markReadFromCase(click,source),true);
 assert.equal((await store.get(record.id)).body,record.body);assert.equal((await store.get(record.id)).state,'uncertain');assert.equal(calls.send.length,0);
});


test('explicit AI action can resume a retained read waiting case without making Gmail unread',async context=>{
 const {board,store,mailStore,calls,summaries}=await setup(context);await board.sync();
 const entry=(await store.list())[0];
 await store.update(entry.id,current=>({...current,state:'dismissed',reason:'marked_read',markedReadAt:100000,revision:current.revision+1}));
 const get=mailStore.get;mailStore.get=async id=>({...await get(id),status:'waiting',unread:false});
 const url=await board.openReply({guildId:'guild',channelId:'inbox',user:{id:'owner'}},summaries[0]);
 assert.match(url,/discord.com/);assert.equal((await store.get(entry.id)).state,'review');
 assert.equal(calls.markRead.length,0);assert.equal(calls.send.length,0);
});

test('local Complete retires only an exact editable draft and preserves its history and uncertain work',async context=>{
 const {board,channels,store,summaries,mailStore,calls}=await setup(context,{summaries:[mail('complete'),mail('uncertain'),mail('older')]});
 const click={guildId:'guild',channelId:'inbox',user:{id:'owner'}};
 for(const source of summaries)await board.openReply(click,source);
 const records=await store.list(),completed=records.find(item=>item.sourceMessageId==='complete'),uncertain=records.find(item=>item.sourceMessageId==='uncertain');
 await store.update(uncertain.id,current=>({...current,state:'uncertain',revision:current.revision+1}));
 const get=mailStore.get;
 mailStore.get=async id=>{const current=await get(id);return {...current,id:current.id==='older'?'newer':current.id,status:'closed'};};
 await board.sync();
 const closed=await store.get(completed.id);
 assert.equal(closed.state,'dismissed');assert.equal(closed.reason,'case_completed');assert.equal(closed.body,completed.body);assert.deepEqual(closed.evidence,completed.evidence);
 assert.equal((await store.get(uncertain.id)).state,'uncertain');
 assert.equal((await store.list()).find(item=>item.sourceMessageId==='older').state,'review');
 assert.equal(channels.reply.all().length,2);assert.equal(calls.send.length,0);assert.equal(calls.markRead.length,0);
});

test('deleted active reply cards recover once on definitive fetch/edit10008 only',async context=>{
 for(const phase of ['fetch','edit']){
  const {board,channels,store}=await setup(context);await board.sync();const old=await prepare(board,channels),record=(await store.list())[0];
  if(phase==='fetch')await old.delete();
  else{
   const edit=old.edit;let first=true;
   old.edit=async payload=>{if(first){first=false;await old.delete();throw Object.assign(new Error('Deleted during edit'),{code:10008});}return edit(payload);};
   await store.update(record.id,current=>({...current,bindings:{...current.bindings,reply:{...current.bindings.reply,renderedCardVersion:0}}}));
  }
  await board.refresh(record.id);await board.refresh(record.id);
  const latest=await store.get(record.id);
  assert.notEqual(latest.bindings.reply.messageId,old.id);assert.equal(channels.reply.sendCalls,2);
  assert.equal(channels.reply.all().length,1);assert.equal(latest.body,record.body);assert.deepEqual(latest.evidence,record.evidence);
 }
 for(const phase of ['before','after']){
  const {board,channels,store}=await setup(context);await board.sync();const old=await prepare(board,channels),record=(await store.list())[0];await old.delete();
  channels.reply.failSend=phase;await assert.rejects(board.refresh(record.id));
  const pending=(await store.get(record.id)).bindings.reply;assert.equal(pending.attempted,true);assert.equal(pending.messageId,undefined);
  channels.reply.failSend=null;
  if(phase==='after'){await board.refresh(record.id);assert.equal(channels.reply.all().length,1);}
  else await assert.rejects(board.refresh(record.id),/uncertain/);
  assert.equal(channels.reply.sendCalls,2,'uncertain replacement cannot trigger another send');
 }
 for(const failure of ['network',50001,50013,'author']){
  const {board,channels,store}=await setup(context);await board.sync();const old=await prepare(board,channels),record=(await store.list())[0];
  if(failure==='author')old.author.id='other';
  else{const fetch=channels.reply.messages.fetch;channels.reply.messages.fetch=async input=>{if(input===old.id)throw Object.assign(new Error('Denied'),{code:failure});return fetch(input);};}
  await assert.rejects(board.refresh(record.id));assert.equal(channels.reply.sendCalls,1);
  assert.equal((await store.get(record.id)).bindings.reply.messageId,old.id);
 }
});
