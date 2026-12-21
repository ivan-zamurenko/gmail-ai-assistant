import test from 'node:test';
import assert from 'node:assert/strict';
import {createInteractionHandler} from '../../bot/src/interactions.js';
const guildId='111111111111111111',channelId='222222222222222222',owner='333333333333333333';
function click(action,edits=[]){
 return {guildId,channelId,message:{id:'board'},user:{id:owner},customId:'overview:'+action,
  isButton:()=>true,isChatInputCommand:()=>false,memberPermissions:{has:()=>true},
  reply:async payload=>edits.push(payload),deferReply:async function(payload){assert.equal(payload.flags,64);this.deferred=true;},
  editReply:async payload=>{edits.push(payload);return {id:'private'};}};
}
test('Start day uses one read-only run, continues after failure and rejects foreign/stale controls',async()=>{
 const calls=[],edits=[];
 let release;const gate=new Promise(resolve=>{release=resolve;});
 const overview={matches:async i=>i.message.id==='board',failed:async key=>calls.push('failed-'+key),refresh:async()=>calls.push('refresh')};
 const handle=createInteractionHandler({cfg:{guildId},overview,mail:{poll:async()=>{calls.push('mail');await gate;}},
  senderRegistry:[{account:'DEMO01',name:'Demo',category:'food',enabled:true}],
  pendingBoard:{preflight:async()=>{}},senderLists:{preflight:async()=>{},publish:async()=>({published:0,unavailable:0})},
  acknowledgeResult:async id=>calls.push('ack-'+id),
  enqueueAndWait:async task=>{
   calls.push(task.command);
   if(task.command==='pending_review')return {id:'pending',status:'error'};
   return {id:'sender',status:'done',args:task.args,parcel:{senderScan:{version:1,depot:'22',checkedAt:new Date().toISOString(),
    accounts:[{account:'DEMO01',total:0,processed:0,failed:0,unchecked:0,excluded:0,rows:[]}]}}};
  }});
 for(const patch of [{memberPermissions:{has:()=>false}},{message:{id:'old'}},{guildId:'foreign'}])await handle({...click('start'),...patch});
 assert.deepEqual(calls,[]);
 const first=handle(click('start',edits));
 await new Promise(resolve=>globalThis.setImmediate(resolve));
 const second=handle(click('start'));
 await new Promise(resolve=>globalThis.setImmediate(resolve));release();await Promise.all([first,second]);
 assert.deepEqual(calls,['mail','pending_review','ack-pending','failed-pending','sender_scan','ack-sender','refresh']);
 assert.match(JSON.stringify(edits.at(-1)),/Pending/);
 await handle(click('refresh'));assert.equal(calls.at(-1),'refresh');assert.equal(calls.length,8);
});

test('private PDF is bound to the exact operator, preview and live panel and keeps its snapshot',async()=>{
 const edits=[];
 let current=true,reads=0;
 const model={day:'2026-12-21',now:new Date('2026-12-21T12:00:00Z'),counts:{total:1,previous:1,completed:0},
  mail:{status:'unknown'},pending:{status:'unknown'},senders:[]};
 const handle=createInteractionHandler({cfg:{guildId},overview:{matches:async i=>i.message.id==='board',
  isCurrent:async(ch,id)=>current && ch===channelId && id==='board',snapshot:async()=>{reads++;return model;}}});
 await handle(click('summary',edits));
 const id=edits.at(-1).components[0].components[0].custom_id;
 const download=patch=>handle({...click('summary',edits),customId:id,message:{id:'private'},...patch});
 for(const patch of [{user:{id:'other'}},{message:{id:'wrong'}},{channelId:'other'},{memberPermissions:{has:()=>false}}]){
  await download(patch);assert.ok(!edits.at(-1).files);
 }
 current=false;await download({});assert.ok(!edits.at(-1).files);
 current=true;await download({});
 assert.equal(edits.at(-1).files[0].name,'dpd-workday-2026-12-21.pdf');
 assert.equal(reads,1);
});

test('mail and Pending open current boards without starting scans',async()=>{
 const edits=[];
 const handle=createInteractionHandler({cfg:{guildId},overview:{matches:async()=>true,snapshot:async()=>({pending:{status:'unknown'}})},
  mail:{currentUrl:async()=> 'https://discord.com/channels/1/2/3'},
  pendingBoard:{currentUrl:async()=> 'https://discord.com/channels/1/2/4'},
  enqueueAndWait:()=>assert.fail('navigation cannot start a scan')});
 await handle(click('mail',edits));await handle(click('pending',edits));
 assert.match(edits[0].content,/channels\/1\/2\/3/);
 assert.match(edits[1].content,/попередн/i);
 assert.match(edits[1].content,/channels\/1\/2\/4/);
});
