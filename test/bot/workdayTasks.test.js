import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDeliveryTasks } from '../../bot/src/deliveryTasks.js';

const task={guild:'12345678901234567',owner:'22345678901234567',channel:'32345678901234567',
  consignment:'123456789',parcel:'1',kind:'attention',reason:'PRIVATE',dueDate:'2026-03-30'};

test('workday counts active carryovers and manual closures across owners at both Dublin boundaries on the short spring day',async context=>{
  const dir=await mkdtemp(join(tmpdir(),'workday-'));
  context.after(()=>rm(dir,{recursive:true,force:true}));
  let time='2026-03-28T23:59:59Z';
  const store=createDeliveryTasks({path:join(dir,'tasks.sqlite'),now:()=>new Date(time)});
  await store.add(task);
  const closed=await store.add({...task,parcel:'2',owner:'42345678901234567'});
  const before=await store.add({...task,parcel:'3'});
  await store.change(before.task.id,task.owner,'done');
  await store.add({...task,guild:'52345678901234567'});
  time='2026-03-29T00:00:00Z';
  await store.change(closed.task.id,closed.task.owner,'done');
  await store.add({...task,parcel:'4',dueDate:'2026-03-28'});
  const late=await store.add({...task,parcel:'5'});
  time='2026-03-29T23:00:00Z';
  await store.change(late.task.id,task.owner,'done');
  assert.deepEqual(await store.workday(task.guild,'2026-03-29'),{previous:1,completed:1});
  assert.deepEqual(await store.workday(task.guild,'2026-03-30'),{previous:2,completed:1});
});

test('private task queue orders owner problems first, bounds output and links only confirmed cards',async()=>{
  const {showWorkdayTasks}=await import('../../bot/src/workdayTasks.js');
  const boardUrl='https://discord.com/channels/'+task.guild+'/'+task.channel;
  const row={...task,status:'waiting',publication:'posted',messageId:'52345678901234567'};
  const rows=[{...row,owner:'62345678901234567'},{...row,guild:'72345678901234567'},{...row,status:'done'},
    {...row,publication:'uncertain',dueDate:'2026-03-01'},...Array(8).fill({...row,messageId:'82345678901234567'}),
    {...row,status:'problem',messageId:'92345678901234567',assignee:{driver:'PRIVATE'}}];
  const details={title:'Task overview'};
  const actions=[{type:2,style:2,label:'Next',custom_id:'demo'}];
  let payload;
  await showWorkdayTasks({guildId:task.guild,user:{id:task.owner},editReply:async value=>{payload=value;}},
    {store:{list:async owner=>{assert.equal(owner,task.owner);return rows;}},day:'2026-03-30',boardUrl,details,actions});
  assert.ok(payload.content.indexOf('/92345678901234567')>=0);
  assert.ok(payload.content.indexOf('/92345678901234567')<payload.content.indexOf('/82345678901234567'));
  assert.ok(payload.content.length<=2000);
  assert.match(payload.content,/Ще 2/);
  assert.doesNotMatch(JSON.stringify(payload),/PRIVATE|52345678901234567|\b123456789\b/);
  assert.deepEqual(payload.allowedMentions,{parse:[]});
  assert.deepEqual(payload.embeds,[details]);
  assert.equal(payload.components[0].components[0].url,boardUrl);
  assert.deepEqual(payload.components[0].components.slice(1),actions);
});
