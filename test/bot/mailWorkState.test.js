import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Buffer } from 'node:buffer';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createMailCases } from '../../bot/src/mailCases.js';
const mailbox='operator@example.test';
const message=(id,date,threadId='thread1')=>({id,threadId,date,from:'Demo sender',subject:'Delivery question',text:`Message ${id}`,noText:false});
const page=(mail,nextPageToken=null)=>({version:2,mailbox,mail,nextPageToken});
async function setup(context){
 const directory=await mkdtemp(join(tmpdir(),'mail-work-state-'));context.after(()=>rm(directory,{recursive:true,force:true}));
 const path=join(directory,'mail.sqlite');let clock=10000;
 const options={path,now:()=>clock};
 return {store:createMailCases(options),restart:()=>createMailCases(options),advance:value=>{clock=value;}};
}

test('waiting work retains exact read email and follow-up while plain read mail leaves the queue',async context=>{
 const {store,restart}=await setup(context);
 await store.ingest(page([message('waiting',1000),message('plain',2000,'plain')]),{runId:'first',since:0,until:10});
 await store.setWaiting('thread1','waiting',{reason:'Waiting for driver',followUpAt:20000});
 await store.recordRead({messageId:'waiting',mailbox});await store.recordRead({messageId:'plain',mailbox});
 assert.equal(await store.get('plain'),null);
 const recovered=restart(),entry=await recovered.get('thread1');
 assert.equal(entry.id,'waiting');assert.equal(entry.status,'waiting');assert.equal(entry.unread,false);
 assert.equal(entry.waitReason,'Waiting for driver');assert.equal(entry.followUpAt,20000);
 assert.equal(await recovered.getUnread('thread1'),null);assert.deepEqual(await recovered.listUnread('waiting'),[]);
 assert.deepEqual(await recovered.summary(),{new:0,working:0,waiting:1,closed:0,overdueWaiting:0});
 await recovered.transition('thread1','closed','waiting');
 const closed=(await recovered.list('closed'))[0];assert.equal(closed.id,'waiting');assert.equal(closed.waitReason,null);assert.equal(closed.followUpAt,null);
 await assert.rejects(recovered.transition('thread1','new','waiting'),/changed/,'read retained work cannot become unread New');
 assert.equal((await recovered.get('thread1')).status,'closed');
 await assert.rejects(recovered.setWaiting('thread1','waiting',{reason:'Stale waiting dialog',followUpAt:30000}),/changed/);
 assert.equal((await recovered.get('thread1')).status,'closed');
 await recovered.transition('thread1','working','waiting');assert.equal((await recovered.get('thread1')).status,'working');
 await recovered.setWaiting('thread1','waiting',{reason:'Explicitly reopened work',followUpAt:30000});
 assert.equal((await recovered.get('thread1')).status,'waiting');
});

test('new inbound resets waiting and stale completion cannot close the newer message',async context=>{
 const {store}=await setup(context);
 await store.ingest(page([message('old',1000)]),{runId:'first',since:0,until:10});
 await store.setWaiting('thread1','old',{reason:'Need dispatch confirmation',followUpAt:30000});
 await store.recordRead({messageId:'old',mailbox});
 await store.ingest(page([message('new',2000)]),{runId:'second',since:0,until:11});
 const current=await store.get('thread1');assert.equal(current.id,'new');assert.equal(current.status,'new');assert.equal(current.unread,true);
 assert.equal(current.waitReason,null);assert.equal(current.followUpAt,null);
 await assert.rejects(store.transition('thread1','closed','old'),/changed/);
 await assert.rejects(store.setWaiting('thread1','old',{reason:'Stale view',followUpAt:30000}),/changed/);
 await store.recordRead({messageId:'old',mailbox});assert.equal((await store.getUnread('thread1')).id,'new');
});

test('waiting validates reason/date and pins the actually selected older unread source',async context=>{
 const {store}=await setup(context);
 await store.ingest(page([message('newerRead',2000)]),{runId:'first',since:0,until:10});
 await store.ingest(page([message('olderUnread',1000)]),{runId:'second',since:0,until:11});
 for(const input of [{reason:'',followUpAt:20000},{reason:' '.repeat(5),followUpAt:20000},{reason:'x'.repeat(301),followUpAt:20000},{reason:'Wait',followUpAt:10000},{reason:'Wait',followUpAt:Infinity}]) {
  await assert.rejects(store.setWaiting('thread1','olderUnread',input),/waiting/i);
 }
 assert.equal((await store.get('thread1')).status,'new');
 await store.setWaiting('thread1','olderUnread',{reason:'  Driver callback  ',followUpAt:20000});
 await store.recordRead({messageId:'olderUnread',mailbox});
 const pinned=await store.get('thread1');assert.equal(pinned.id,'olderUnread');assert.equal(pinned.text,'Message olderUnread');assert.equal(pinned.waitReason,'Driver callback');
 await store.ingest(page([]),{runId:'third',since:0,until:12});
 assert.equal((await store.get('thread1')).id,'olderUnread');assert.equal((await store.list('waiting')).length,1);
});


test('follow-up order puts earliest due first and exact sent completion never closes newer mail',async context=>{
 const {store,advance}=await setup(context);
 await store.ingest(page([message('one',1000),message('two',2000,'thread2')]),{runId:'first',since:0,until:10});
 await store.setWaiting('thread1','one',{reason:'First follow-up',followUpAt:20000});
 await store.setWaiting('thread2','two',{reason:'Later follow-up',followUpAt:30000});
 advance(25000);assert.equal((await store.summary()).overdueWaiting,1);
 assert.deepEqual((await store.list('waiting')).map(entry=>entry.id),['one','two']);
 await store.recordRead({messageId:'one',mailbox});
 assert.equal(await store.completeMessage('thread1','one'),true);
 assert.equal((await store.get('thread1')).status,'closed');assert.equal((await store.get('thread1')).followUpAt,null);
 await store.ingest(page([message('newer',4000)]),{runId:'newer',since:0,until:26});
 assert.equal(await store.completeMessage('thread1','one'),false);assert.equal((await store.get('thread1')).status,'new');
 await store.recordRead({messageId:'newer',mailbox});assert.equal(await store.get('thread1'),null);
 assert.equal(await store.completeMessage('thread1','newer'),true,'confirmed send can complete exact read source');
 assert.equal((await store.list('closed')).find(entry=>entry.threadId==='thread1').id,'newer');
});


test('existing SQLite schema migrates explicit work without reviving unprocessed read cache',async context=>{
 const directory=await mkdtemp(join(tmpdir(),'mail-work-migration-'));context.after(()=>rm(directory,{recursive:true,force:true}));
 const path=join(directory,'old.sqlite');
 const waiting=message('waiting',1000),unprocessed=message('oldRead',2000,'other');
 const sqlText=value=>`CAST(X'${Buffer.from(value).toString('hex')}' AS TEXT)`;
 await promisify(execFile)('/usr/bin/sqlite3',[path,`CREATE TABLE cases(thread_id TEXT PRIMARY KEY,message_id TEXT NOT NULL,message_date INTEGER NOT NULL,snapshot TEXT NOT NULL,status TEXT NOT NULL,updated_at INTEGER NOT NULL);
  INSERT INTO cases VALUES('thread1','waiting',1000,${sqlText(JSON.stringify(waiting))},'working',1000);
  INSERT INTO cases VALUES('other','oldRead',2000,${sqlText(JSON.stringify(unprocessed))},'new',2000);`]);
 const store=createMailCases({path,now:()=>10000});
 const retained=await store.get('thread1');assert.equal(retained.id,'waiting');assert.equal(retained.unread,false);assert.equal(retained.status,'working');
 assert.equal(await store.get('other'),null);assert.equal((await store.summary()).new,0);
 await store.setWaiting('thread1','waiting',{reason:'Confirm delivery',followUpAt:20000});
 assert.equal((await store.get('thread1')).followUpAt,20000);
});
