import test from 'node:test';
import assert from 'node:assert/strict';
import { executeTask, mailAuth } from '../../src/queue/executor.js';
import { COMMANDS as extension } from '../../src/queue/contract.js';
import { COMMANDS as bot } from '../../bot/src/contract.js';
test('mail command mirrors agree and reject malformed sends before Gmail authentication',async()=>{
 assert.equal(extension.MAIL_READ,'mail_read');assert.equal(extension.MAIL_SEND,'mail_send');assert.equal(bot.MAIL_READ,extension.MAIL_READ);assert.equal(bot.MAIL_SEND,extension.MAIL_SEND);
 const original=mailAuth.getToken;let auth=0;mailAuth.getToken=async()=>{auth++;throw new Error('test auth stopped');};
 try {
  for(const [command,args] of [['mail_read',{}],['mail_read',{version:1,messageId:'bad/path'}],['mail_send',{version:1,messageId:'source',confirmed:false}]]){
   assert.equal((await executeTask({schemaVersion:2,command,args})).status,'error');
  }
  assert.equal(auth,0);
  assert.equal((await executeTask({schemaVersion:2,command:'mail_read',args:{version:1,messageId:'source'}})).status,'error');assert.equal(auth,1);
 } finally {mailAuth.getToken=original;}
});
