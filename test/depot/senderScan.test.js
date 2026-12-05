import test from 'node:test';
import assert from 'node:assert/strict';
import { projectSenderScan, validateSenderSnapshot, validateSenderRegistry } from '../../shared/senderScan.js';
const scan=(parcel,depot,type,date='04/12/2026',time='08:00:00')=>({parcel,depot,type,date,time,route:'V16',bay:'12'});
test('sender projection requires CAD on same physical parcel at local depot and preserves latest delivered scan',()=>{
 const result=projectSenderScan({depot:'22',checkedAt:'2026-12-05T12:00:00Z',accounts:[{account:'DEMO01',total:3,items:[
  {consNumber:'123456789',scans:[scan('1','22','CAD'),scan('1','22','Delivered','04/12/2026','14:00:00'),scan('2','43','CAD')]},
  {consNumber:'123456780',scans:[scan('1','43','CAD'),scan('1','22','Out for delivery')]},
  {consNumber:'123456781',error:true},
 ]}]});
 const group=result.accounts[0];assert.equal(group.rows.length,1);assert.equal(group.rows[0].status,'Delivered');
 assert.equal(group.rows[0].date,'2026-12-04');assert.equal(group.failed,1);assert.equal(group.excluded,2);
 assert.equal(group.rows[0].cadDate,'2026-12-04');assert.equal(group.unchecked,0);
 assert.deepEqual(validateSenderSnapshot(result),result);
 const duplicate=globalThis.structuredClone(result);duplicate.accounts[0].rows.push({...group.rows[0]});assert.throws(()=>validateSenderSnapshot(duplicate));
});
test('registry rejects duplicate accounts/unknown categories and unsafe timestamps never claim local CAD',()=>{
 assert.throws(()=>validateSenderRegistry([{account:'DEMO01',name:'Demo',category:'food',enabled:true},{account:'DEMO01',name:'Other',category:'pharma',enabled:true}]));
 assert.throws(()=>validateSenderRegistry([{account:'DEMO01',name:'Demo',category:'other',enabled:true}]));
 for(const history of [[scan('1','22','CAD','31/02/2026')],[scan('1','22','CAD','06/12/2026')], [scan('1','22','CAD'),scan('1','22','Delivered'),scan('1','22','Returned to depot')]]) {
  const result=projectSenderScan({depot:'22',checkedAt:'2026-12-05T12:00:00Z',accounts:[{account:'DEMO01',total:1,items:[{consNumber:'123456789',scans:history}]}]});
  assert.equal(result.accounts[0].rows.length,0);assert.equal(result.accounts[0].failed,1);
 }
});
