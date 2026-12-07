import test from 'node:test';
import assert from 'node:assert/strict';
import { createClientHealth } from '../../bot/src/clientHealth.js';
test('reachable legacy client is outdated, not offline; probe cache expires and blocks real operation',async()=>{
 let clock=100000,calls=0,result={id:'probe',status:'error',summary:'Невідома queue command'};
 const health=createClientHealth({guildId:'demo',now:()=>clock,acknowledgeResult:async()=>{},enqueueAndWait:async task=>{calls++;assert.equal(task.command,'client_status');return result;}});
 await assert.rejects(health.requireReady('sender_scan'),/outdated/);assert.equal(health.get().state,'outdated');
 await health.poll();assert.equal(calls,1);
 clock+=60000;result={id:'probe',status:'done',parcel:{clientStatus:{version:1,extensionVersion:'6.3.0.130',dashboardReady:true,commands:['sender_scan']}}};
 await assert.rejects(health.requireReady('sender_scan'),/outdated/);
 clock+=60000;result.parcel.clientStatus.extensionVersion='6.3.0.135';
 await health.requireReady('sender_scan');assert.equal(health.get().state,'ready');
 clock+=60000;result.parcel.clientStatus.commands.push('reschedule');result.parcel.clientStatus.extensionVersion='6.3.0.132';
 await assert.rejects(health.requireReady('reschedule'),/outdated/);
 clock+=60000;result.parcel.clientStatus.extensionVersion='6.3.0.133';
 await health.requireReady('reschedule');
 clock+=91000;assert.equal(health.get().state,'unknown');
});
