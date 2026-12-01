import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDeliveryTasks } from '../../bot/src/deliveryTasks.js';

const input = { guild:'12345678901234567', owner:'22345678901234567', channel:'32345678901234567',
  consignment:'123456789', parcel:'1', dueDate:'2026-12-01', previousDriver:'DEMO.OLD', sourceDate:'2026-11-30', sourceRoute:'103',eircode:'D02AF30',event:{parcel:'1',type:'Delivered',date:'30/11/2026',time:'10:00'} };
async function fixture(context) {
  const directory = await mkdtemp(join(tmpdir(), 'dpd-delivery-'));
  context.after(() => rm(directory, { recursive:true, force:true }));
  const path = join(directory, 'tasks.sqlite');
  return { path, store:createDeliveryTasks({path}) };
}
test('task archive persists exact parcels, deduplicates active work and never stores report PII', async context => {
  const {path,store} = await fixture(context);
  const [first, duplicate] = await Promise.all([store.add({...input,address:'SECRET'}), store.add(input)]);
  assert.equal(first.created, true); assert.equal(duplicate.created, false);
  assert.equal(first.task.id, duplicate.task.id);
  await store.add({...input,parcel:'2',event:{...input.event,parcel:'2'}});
  const reopened = createDeliveryTasks({path});
  assert.equal((await reopened.list(input.owner)).length, 2);
  assert.equal(JSON.stringify(await reopened.list(input.owner)).includes('SECRET'), false);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  await assert.rejects(store.add({...input,owner:'42345678901234567'}));
  await assert.rejects(store.add({...input,parcel:'0'}));
  await assert.rejects(store.add({...input,dueDate:'2026-02-30'}));
});
test('manual completion is durable, owner-bound and terminal; publication remains uncertain without replay', async context => {
  const {path,store} = await fixture(context);
  const {task} = await store.add(input);
  await assert.rejects(store.change(task.id, 'other', 'done'));
  await store.change(task.id,input.owner,'assign',{driver:'DEMO.NEW',route:'B02',depot:'22',date:input.dueDate});
  await store.change(task.id,input.owner,'start');
  await store.change(task.id,input.owner,'posted',{messageId:'52345678901234567'});
  const reopened = createDeliveryTasks({path});
  const posted = await reopened.findMessage(input.guild,input.channel,'52345678901234567');
  assert.equal(posted.eircode,'D02AF30');
  assert.deepEqual(posted.event,input.event);
  assert.equal(posted.assignee.driver,'DEMO.NEW'); assert.equal(posted.previousDriver,'DEMO.OLD');
  await reopened.change(task.id,input.owner,'done');
  await assert.rejects(reopened.change(task.id,input.owner,'start'));
  assert.equal((await reopened.list(input.owner)).length,0);
  assert.equal((await reopened.get(task.id)).history.at(-1).action,'done');
  const next = await reopened.add(input);
  assert.notEqual(next.task.id,task.id);
  await reopened.change(next.task.id,input.owner,'uncertain');
  assert.equal((await reopened.add(input)).task.publication,'uncertain');
  await assert.rejects(reopened.change(next.task.id,input.owner,'posted',{messageId:'62345678901234567'}));
});

test('repeated status clicks are idempotent and a full history never prevents manual completion',async context=>{
  const {store}=await fixture(context);
  const {task}=await store.add(input);
  await store.change(task.id,input.owner,'start');
  await store.change(task.id,input.owner,'start');
  assert.equal((await store.get(task.id)).history.length,2);
  for(let changeIndex=0;changeIndex<198;changeIndex++)await store.change(task.id,input.owner,changeIndex%2===0?'problem':'start');
  await assert.rejects(store.change(task.id,input.owner,'problem'),/history limit/);
  assert.equal((await store.change(task.id,input.owner,'done')).status,'done');
  assert.equal((await store.list(input.owner)).length,0);
});
