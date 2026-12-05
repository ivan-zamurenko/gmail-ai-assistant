import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDeliveryTasks } from '../../bot/src/deliveryTasks.js';
import { createDeliveryBoard } from '../../bot/src/deliveryBoard.js';
const owner='22345678901234567', guild='12345678901234567', channelId='32345678901234567', messageId='42345678901234567';
const parcel={report:{state:'ready',consNumber:'123456789',event:{parcel:'1',type:'Delivered',time:'10:00',date:'30/11/2026',route:'103',depot:'22'},address:{contact:'PRIVATE CUSTOMER'}}};
async function fixture(context) {
 const directory=await mkdtemp(join(tmpdir(),'dpd-board-'));context.after(()=>rm(directory,{recursive:true,force:true}));
 const store=createDeliveryTasks({path:join(directory,'tasks.sqlite')});
 const sent=[],replies=[];let deleted=0,closed=0,publicChannel=false,failedSend=false;
 const message={id:messageId,delete:async()=>{deleted++;},edit:async payload=>sent.push(payload)};
 const channel={id:channelId,guildId:guild,type:0,send:async payload=>{sent.push(payload);if(failedSend)throw new Error('PRIVATE');return message;},messages:{fetch:async()=>message}};
 const roster=Array.from({length:27},(_,index)=>({depot:'22',route:String(100+index),driver:`DEMO_${index}`,date:'2026-12-01'}));
 const boardOptions={store,guildId:guild,onClosed:async()=>{closed++;},driverStore:{lookup:async()=> 'DEMO_OLD',list:async()=>roster},
   resolveChannel:async()=>{if(publicChannel)throw new Error('private required');return channel;},now:()=>new Date('2026-12-01T10:00:00Z')};
 const board=createDeliveryBoard(boardOptions);
 const interaction={user:{id:owner},guildId:guild,channelId,memberPermissions:{has:()=>true},message,
   reply:async payload=>replies.push(payload),deferReply:async()=>{},deferUpdate:async()=>{},editReply:async payload=>replies.push(payload)};
 return {board,restart:()=>createDeliveryBoard({...boardOptions,store:createDeliveryTasks({path:join(directory,'tasks.sqlite')})}),store,sent,replies,roster,interaction,message,get closed(){return closed;},get deleted(){return deleted;},setPublic:()=>{publicChannel=true;},failSend:()=>{failedSend=true;}};
}
test('report adds one persistent minimal card; duplicate and uncertain sends never replay',async context=>{
 const fixtureData=await fixture(context);
 await fixtureData.board.addFromReport(parcel,fixtureData.interaction);
 await fixtureData.board.addFromReport(parcel,fixtureData.interaction);
 assert.equal(fixtureData.sent.length,1);
 assert.equal(JSON.stringify(fixtureData.sent).includes('PRIVATE CUSTOMER'),false);
 assert.match(fixtureData.sent[0].embeds[0].toJSON().description,/DEMO_OLD/);
 const other=await fixture(context);other.failSend();
 await other.board.addFromReport(parcel,other.interaction);
 await other.board.addFromReport(parcel,other.interaction);
 assert.equal(other.sent.length,1);
 assert.equal((await other.store.list(owner))[0].publication,'uncertain');
 const denied=await fixture(context);denied.setPublic();
 await denied.board.addFromReport(parcel,denied.interaction);
 assert.equal((await denied.store.list(owner)).length,0);
});
test('card controls bind owner/admin/exact message; roster paginates and rejects changed assignments',async context=>{
 const fixtureData=await fixture(context);await fixtureData.board.addFromReport(parcel,fixtureData.interaction);
 const task=(await fixtureData.store.list(owner))[0];
 const click={...fixtureData.interaction,customId:`delivery:start:${task.id}`};
 for(const override of [{user:{id:'52345678901234567'}},{memberPermissions:{has:()=>false}},{message:{id:'62345678901234567'}}]) await fixtureData.board.handle({...click,...override});
 assert.equal((await fixtureData.store.get(task.id)).status,'waiting');
 await fixtureData.board.handle(click);assert.equal((await fixtureData.store.get(task.id)).status,'working');
 await fixtureData.board.handle({...click,customId:`delivery:assign:${task.id}`});
 const picker=fixtureData.replies.at(-1);
 assert.equal(picker.components[0].toJSON().components[0].options.length,25);
 const next=picker.components[1].toJSON().components.at(-1).custom_id;
 const acknowledgements=[];
 const pickerClick={...click,deferReply:async()=>acknowledgements.push('new'),deferUpdate:async()=>acknowledgements.push('update')};
 await fixtureData.board.handle({...pickerClick,customId:next});
 assert.deepEqual(acknowledgements,['update']);
 const page=fixtureData.replies.at(-1);assert.equal(page.components[0].toJSON().components[0].options.length,2);
 const select=page.components[0].toJSON().components[0];
 await fixtureData.board.handle({...pickerClick,customId:page.components[1].toJSON().components[0].custom_id});
 assert.equal(fixtureData.replies.at(-1).components[0].toJSON().components[0].options.length,25);
 await fixtureData.board.handle({...pickerClick,customId:next,user:{id:'52345678901234567'}});
 assert.deepEqual(acknowledgements,['update','update']);

 fixtureData.roster[25].driver='CHANGED';
 await fixtureData.board.handle({...click,customId:select.custom_id,values:['25']});
 assert.equal((await fixtureData.store.get(task.id)).assignee,null);
 await fixtureData.board.handle({...pickerClick,customId:select.custom_id,values:['26']});
 assert.deepEqual(acknowledgements,['update','update','update']);
 assert.equal((await fixtureData.store.get(task.id)).assignee.driver,'DEMO_26');
 assert.equal((await fixtureData.store.get(task.id)).previousDriver,'DEMO_OLD');
});
test('✅ closes only owner task with current admin permission and exact message after controller restart',async context=>{
 const fixtureData=await fixture(context);await fixtureData.board.addFromReport(parcel,fixtureData.interaction);
 const task=(await fixtureData.store.list(owner))[0];
 let administrator=false;
 const reaction={emoji:{name:'✅'},message:{id:messageId,guildId:guild,channelId,guild:{members:{fetch:async()=>({permissions:{has:()=>administrator}})}}}};
 await fixtureData.board.reaction(reaction,{id:owner,bot:false});assert.equal(fixtureData.deleted,0);
 administrator=true;
 await fixtureData.board.reaction(reaction,{id:'52345678901234567',bot:false});assert.equal(fixtureData.deleted,0);
 const restarted=fixtureData.restart();
 await restarted.reaction(reaction,{id:owner,bot:false});
 await restarted.reaction(reaction,{id:owner,bot:false});
 assert.equal((await fixtureData.store.get(task.id)).status,'done');
 assert.equal((await fixtureData.store.get(task.id)).history.filter(event=>event.action==='done').length,1);
 assert.ok(fixtureData.deleted>=1);
});


test('list exposes uncertain work without reposting; explicit owner close can resolve an unpublished task',async context=>{
 const fixtureData=await fixture(context);fixtureData.failSend();
 await fixtureData.board.addFromReport(parcel,fixtureData.interaction);
 const task=(await fixtureData.store.list(owner))[0];
 await fixtureData.board.command({...fixtureData.interaction,options:{getSubcommand:()=> 'list'}});
 assert.equal(fixtureData.sent.length,1);
 assert.equal(fixtureData.replies.at(-1).files.length,0);
 assert.match(fixtureData.replies.at(-1).embeds[0].toJSON().description,/Публікацію не підтверджено/);
 assert.ok(fixtureData.replies.at(-1).embeds[0].toJSON().footer.text.includes(task.id));
 await fixtureData.board.command({...fixtureData.interaction,options:{getSubcommand:()=> 'close',getString:()=>task.id}});
 assert.equal((await fixtureData.store.list(owner)).length,0);
 assert.equal(fixtureData.sent.length,1);
});

test('undelivered find parcel becomes a minimal problem card and shares report-task dedupe',async context=>{
 const fixtureData=await fixture(context);
 const source={consNumber:'123456789',address:{contact:'PRIVATE CUSTOMER'},scans:[{parcel:'1',type:'CAD',notes:'PRIVATE NOTE'},{parcel:'2',type:'Pending'}]};
 await fixtureData.board.addFromFind(source,'1','Перевірити **адресу** @everyone',fixtureData.interaction);
 const task=(await fixtureData.store.list(owner))[0];
 assert.equal(task.kind,'attention');assert.equal(task.event,null);assert.equal(task.previousDriver,null);
 const card=fixtureData.sent[0];
 assert.match(card.embeds[0].toJSON().description,/Проблемна посилка/);assert.doesNotMatch(card.embeds[0].toJSON().description,/Повторна доставка|Попередній водій|PRIVATE/);
 assert.ok(card.embeds[0].toJSON().description.includes('\\*\\*адресу\\*\\*'));
 assert.deepEqual(card.allowedMentions,{parse:[]});
 assert.ok(card.components[0].toJSON().components.some(button=>button.label==='🔎 Деталі посилки'));
 await fixtureData.board.addFromReport(parcel,fixtureData.interaction);assert.equal(fixtureData.sent.length,1);
 await fixtureData.board.addFromFind(source,'3','Знайти в депо',fixtureData.interaction);assert.equal(fixtureData.sent.length,1,'unobserved physical parcel cannot create a task');
});

test('list navigation is private-owner scoped, paginated and never publishes another card',async context=>{
 const fixtureData=await fixture(context);
 for(let index=0;index<6;index++)await fixtureData.board.addFromFind({consNumber:String(123456780+index),scans:[{parcel:'1'}]},'1','Перевірити',fixtureData.interaction);
 await fixtureData.board.command({...fixtureData.interaction,options:{getSubcommand:()=> 'list'}});
 const first=fixtureData.replies.at(-1);
 assert.equal(first.embeds.length,5);
 const next=first.components[0].toJSON().components[0].custom_id;
 await fixtureData.board.handle({...fixtureData.interaction,customId:next});
 assert.equal(fixtureData.replies.at(-1).embeds.length,1);
 assert.match(fixtureData.replies.at(-1).embeds[0].toJSON().title,/123456785/);
 await fixtureData.board.handle({...fixtureData.interaction,user:{id:'52345678901234567'},customId:next});
 assert.match(fixtureData.replies.at(-1).content,/Не вдалося/);
 assert.equal(fixtureData.sent.length,6,'pagination never reposts cards');
});

test('closed-task report cleanup runs even if the task card cannot be deleted',async context=>{
 const fixtureData=await fixture(context);await fixtureData.board.addFromReport(parcel,fixtureData.interaction);
 const task=(await fixtureData.store.list(owner))[0];
 fixtureData.message.delete=async()=>{throw new Error('Deletion unavailable');};
 await fixtureData.board.handle({...fixtureData.interaction,customId:`delivery:done:${task.id}`});
 assert.equal((await fixtureData.store.get(task.id)).status,'done');
 assert.equal(fixtureData.closed,1);
});

 test('concurrent report clicks run one lookup and release the busy task after completion',async context=>{
  const state=await fixture(context);await state.board.addFromReport(parcel,state.interaction);
  const [task]=await state.store.list(owner);
  let calls=0,release,started;
  const waiting=new Promise(resolve=>{release=resolve;});
  const admitted=new Promise(resolve=>{started=resolve;});
  const render=async()=>{calls++;started();await waiting;};
  const click={...state.interaction,customId:`delivery:report:${task.id}`};
  const first=state.board.handle(click,render);await admitted;
  await state.board.handle(click,async()=>{calls++;});
  assert.equal(calls,1);release();await first;
  await state.board.handle(click,async()=>{calls++;});assert.equal(calls,2);
});

test('driver search filters the existing picker and selection keeps original roster identity',async context=>{
 const fixtureData=await fixture(context);await fixtureData.board.addFromReport(parcel,fixtureData.interaction);
 const task=(await fixtureData.store.list(owner))[0];const click={...fixtureData.interaction};
 await fixtureData.board.handle({...click,customId:`delivery:assign:${task.id}`});
 const payload=fixtureData.replies.at(-1),search=payload.components.at(-1).toJSON().components[0];
 let modal;await fixtureData.board.handle({...click,customId:search.custom_id,showModal:async value=>{modal=value.toJSON();}});
 assert.ok(modal);
 await fixtureData.board.handle({...click,customId:modal.custom_id,fields:{getTextInputValue:()=> '126'}});
 const menu=fixtureData.replies.at(-1).components[0].toJSON().components[0];
 assert.equal(menu.options.length,1);assert.equal(menu.options[0].value,'26');
 await fixtureData.board.handle({...click,customId:menu.custom_id,values:['26']});
 assert.equal((await fixtureData.store.get(task.id)).assignee.route,'126');
});
