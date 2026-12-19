import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMailCases } from '../../bot/src/mailCases.js';
const mailbox='operator@example.test';
const message=(id,date,threadId='thread1')=>({id,threadId,date,from:'Demo sender',subject:'Delivery question',text:'Please check.',noText:false});
const page=(mail,nextPageToken=null)=>({version:2,mailbox,mail,nextPageToken});
async function setup(context){
 const directory=await mkdtemp(join(tmpdir(),'mail-read-receipt-'));context.after(()=>rm(directory,{recursive:true,force:true}));
 const path=join(directory,'mail.sqlite');let clock=10500;
 const options={path,now:()=>clock};
 return {store:createMailCases(options),restart:()=>createMailCases(options),advance:value=>{clock=value;}};
}

test('confirmed read receipt removes only its message and preserves newer same-thread work',async context=>{
 const {store}=await setup(context);
 await store.ingest(page([message('old',1000),message('new',2000),message('other',3000,'thread2')]),{runId:'first',since:0,until:10});
 await store.transition('thread1','waiting','new');
 await assert.rejects(store.recordRead({messageId:'old',mailbox:'wrong@example.test'}),/account/i);
 assert.equal((await store.get('thread1')).id,'new');
 await store.recordRead({messageId:'old',mailbox});
 assert.equal((await store.get('thread1')).id,'new');assert.equal((await store.get('thread1')).status,'waiting');
 await store.recordRead({messageId:'new',mailbox});
 assert.equal(await store.getUnread('thread1'),null);assert.equal((await store.get('thread1')).status,'waiting');assert.equal((await store.get('thread1')).unread,false);assert.equal((await store.get('thread2')).id,'other');
 assert.equal((await store.summary()).new,1);assert.equal((await store.summary()).waiting,1);
});

test('read receipts survive restart and reject old scan pages but permit later confirmed unread mail',async context=>{
 const {store,restart,advance}=await setup(context);
 const source=message('read',1000);
 await store.ingest(page([source],'next'),{runId:'inflight',since:0,until:10});
 await store.recordRead({messageId:'read',mailbox});
 const recovered=restart();
 await recovered.ingest(page([source]),{runId:'inflight',since:0,until:10});
 assert.equal(await recovered.get('thread1'),null,'scan that started before the read cannot restore it');
 // Timestamp precision is milliseconds for receipts, seconds for run starts.
 advance(11000);
 await recovered.ingest(page([source]),{runId:'fresh',since:0,until:11});
 assert.equal((await recovered.get('thread1')).id,'read','fresh Gmail unread result can re-open membership');
 await recovered.recordRead({messageId:'read',mailbox});
 await recovered.ingest(page([source]),{runId:'sameSecond',since:0,until:11});
 assert.equal(await recovered.get('thread1'),null,'equal boundary stays suppressed');
 await recovered.ingest(page([]),{runId:'freshEmpty',since:0,until:12});
 await recovered.ingest(page([source]),{runId:'laterUnread',since:0,until:13});
 assert.equal((await recovered.get('thread1')).id,'read');
});
