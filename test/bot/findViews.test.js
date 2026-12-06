import test from 'node:test';
import assert from 'node:assert/strict';
import { createFindViews } from '../../bot/src/findViews.js';
import { buildParcelEmbed } from '../../bot/src/render.js';

test('private find navigation stays on saved scans and rejects other actors and expired views', async () => {
 let clock=1000, renders=0;
 const views=createFindViews({buildParcelEmbed:async (...args)=>{renders++;return buildParcelEmbed(...args);},now:()=>clock});
 const actor={user:{id:'owner'},guildId:'guild',channelId:'channel',createdTimestamp:clock};
 const parcel={consNumber:'123456789',address:{},scans:Array.from({length:15},(_,scanIndex)=>({parcel:scanIndex===14?'2':'1',type:'Received',date:'03/11/2026',time:`10:${String(scanIndex).padStart(2,'0')}:00`}))};
 const payload=await views.open(parcel,actor);
 const ids=payload.components.flatMap(row=>row.toJSON().components.map(button=>button.custom_id));
 assert.ok(!ids.some(id=>id.endsWith(':all:1')),'overview has no mixed scan pages');
 const selected=ids.find(id=>id.endsWith(':1:0'));
 assert.ok(selected);
 const next=selected.replace(/:1:0$/,':1:1');
 let edited,replies=0,deferred=0;
 const click={...actor,customId:next,message:{id:'message'},deferUpdate:async()=>{deferred++;},editReply:async requestPayload=>{edited=requestPayload;},reply:async()=>{replies++;}};
 await views.handle({...click,user:{id:'other'}});assert.equal(replies,1);assert.equal(renders,1);
 await views.handle({...click,channelId:'elsewhere'});assert.equal(replies,2);assert.equal(renders,1);
 await views.handle(click);assert.equal(deferred,1);assert.match(edited.embeds[1].toJSON().footer.text,/Page 2 of 2/);
 assert.deepEqual(edited.attachments,[],'clear old files when changing card');
 await views.handle({...click,customId:selected});assert.match(edited.embeds[0].toJSON().title,/Parcel 1/);assert.equal(edited.files.length,0);
 clock+=14*60_000;const before=renders;
 await views.handle(click);assert.equal(replies,3);assert.equal(renders,before);
 views.close();
});

test('find and recovered find both expose private navigation without re-enqueue on button clicks', async () => {
 const { createInteractionHandler }=await import('../../bot/src/interactions.js');
 const parcel={consNumber:'123456789',address:{},scans:Array.from({length:13},(_,scanIndex)=>({parcel:'1',type:'Received',date:'03/11/2026',time:`10:${String(scanIndex).padStart(2,'0')}:00`}))};
 const result={id:'synthetic-result',parcel,command:'find'};
 let enqueued=0,acked=0,payload,privateFlag;
 const handler=createInteractionHandler({cfg:{guildId:'guild'},enqueueAndWait:async()=>{enqueued++;return result;},buildParcelEmbed,
  acknowledgeResult:async()=>{acked++;},listResults:async()=>[result]});
 const base={user:{id:'owner'},guildId:'guild',channelId:'channel',memberPermissions:{has:()=>true},options:{getString:()=> '123456789'},
  isChatInputCommand:()=>true,isButton:()=>false,deferReply:async requestPayload=>{privateFlag=requestPayload.flags;},editReply:async requestPayload=>{payload=requestPayload;}};
 await handler({...base,commandName:'find'});assert.ok(privateFlag);assert.equal(acked,1);
 const id=payload.components[0].toJSON().components[0].custom_id;
 await handler({...base,isChatInputCommand:()=>false,isButton:()=>true,customId:id,deferUpdate:async()=>{}});
 assert.equal(enqueued,1);assert.equal(acked,1);assert.match(payload.embeds[1].toJSON().footer.text,/Page 2 of 2/);
 let denied=false;
 await handler({...base,isChatInputCommand:()=>false,isButton:()=>true,customId:id,memberPermissions:{has:()=>false},reply:async()=>{denied=true;}});
 assert.equal(denied,true);
 await handler({...base,commandName:'result'});assert.ok(payload.components.length);assert.equal(acked,2);assert.equal(enqueued,1);
});

test('problem form binds exact selected parcel, owner/admin and expiry without needing Delivered',async()=>{
 let clock=1000,modal,payload;const added=[];let denied=0;
 const source={consNumber:'123456789',address:{contact:'PRIVATE'},scans:[{parcel:'1',type:'CAD',date:'01/12/2026',time:'09:00'},{parcel:'2',type:'Pending',date:'01/12/2026',time:'09:01'}]};
 const views=createFindViews({buildParcelEmbed,now:()=>clock,addProblemTask:async(...args)=>added.push(args)});
 const actor={user:{id:'owner'},guildId:'guild',channelId:'channel',memberPermissions:{has:()=>true},createdTimestamp:clock};
 const buttons=value=>value.components.flatMap(row=>row.toJSON().components);
 const overview=await views.open(source,actor);
 assert.equal(buttons(overview).find(button=>button.label.includes('Flag for attention')).disabled,true,'multi-parcel overview must not guess');
 const selected=buttons(overview).find(button=>button.custom_id.endsWith(':2:0'))
   ?? buttons(overview).find(button=>button.custom_id.endsWith(':1:0'));
 const click={...actor,deferUpdate:async()=>{},editReply:async value=>{payload=value;},reply:async()=>{denied++;},showModal:async value=>{modal=value.toJSON();}};
 await views.handle({...click,customId:selected.custom_id});
 const mark=buttons(payload).find(button=>button.label.includes('Flag for attention'));
 assert.equal(mark.disabled,false);
 source.scans=[];
 await views.handle({...click,customId:mark.custom_id});
 assert.ok(modal.custom_id.startsWith('find:problem:'));
 const submit={...click,customId:modal.custom_id,isModalSubmit:()=>true,fields:{getTextInputValue:()=> 'Знайти в депо'}};
 for(const override of [{user:{id:'other'}},{memberPermissions:{has:()=>false}},{guildId:'other'},{channelId:'other'}])await views.handle({...submit,...override});
 assert.equal(added.length,0);assert.equal(denied,4);
 await views.handle(submit);
 assert.equal(added.length,1);assert.equal(added[0][0].scans.length,2,'form uses immutable snapshot');
 assert.equal(added[0][1],selected.custom_id.split(':').at(-2));assert.equal(added[0][2],'Знайти в депо');
 await views.handle(submit);assert.equal(added.length,1,'form submission is single-use');
 await views.handle({...click,customId:mark.custom_id});clock+=14*60_000;
 await views.handle({...submit,customId:modal.custom_id});assert.equal(added.length,1);
 views.close();
});

test('handler admits problem modal and task-card lookup selects only the saved physical parcel',async()=>{
 const {createInteractionHandler}=await import('../../bot/src/interactions.js');
 const source={consNumber:'123456789',address:{},scans:[{parcel:'1',type:'CAD',date:'01/12/2026',time:'09:00'},{parcel:'2',type:'Pending',date:'01/12/2026',time:'09:01'}]};
 let payload,modal,added=0,enqueued=0,acknowledged=0;
 const task={kind:'attention',consignment:'123456789',parcel:'2',event:null};
 const handler=createInteractionHandler({cfg:{guildId:'guild'},buildParcelEmbed,
  enqueueAndWait:async request=>{enqueued++;assert.equal(request.command,'find');return {id:'result',parcel:source};},
  acknowledgeResult:async()=>{acknowledged++;},
  deliveryReports:{handle:async(interaction,lookup)=>lookup(task,interaction)},
  deliveryBoard:{addFromFind:async(_snapshot,parcelNumber,reason)=>{added++;assert.equal(parcelNumber,'1');assert.equal(reason,'Знайти в депо');},handle:async(interaction,lookup)=>lookup(task,interaction)}});
 const actor={user:{id:'owner'},guildId:'guild',channelId:'channel',memberPermissions:{has:()=>true},
  isChatInputCommand:()=>true,isButton:()=>false,commandName:'find',options:{getString:()=> '123456789'},
  deferReply:async()=>{},deferUpdate:async()=>{},reply:async()=>{},editReply:async value=>{payload=value;},showModal:async value=>{modal=value.toJSON();}};
 const buttons=value=>value.components.flatMap(row=>row.toJSON().components);
 await handler(actor);
 const click={...actor,isChatInputCommand:()=>false,isButton:()=>true};
 await handler({...click,customId:buttons(payload).find(button=>button.custom_id.endsWith(':1:0')).custom_id});
 await handler({...click,customId:buttons(payload).find(button=>button.label.includes('Flag for attention')).custom_id});
 await handler({...click,isButton:()=>false,isModalSubmit:()=>true,customId:modal.custom_id,fields:{getTextInputValue:()=> 'Знайти в депо'}});
 assert.equal(added,1);assert.equal(enqueued,1);
 await handler({...click,customId:'delivery:open:demo'});
 assert.equal(enqueued,2);assert.match(payload.embeds[0].toJSON().title,/Parcel 2/);
 source.scans=source.scans.filter(scan=>scan.parcel==='1');
 const beforeAck=acknowledged;
 await handler({...click,customId:'delivery:open:demo'});
 assert.equal(acknowledged,beforeAck,'missing saved parcel is not delivered/ACKed as sibling');
 assert.equal(typeof payload,'string');assert.match(payload,/result/);
});
