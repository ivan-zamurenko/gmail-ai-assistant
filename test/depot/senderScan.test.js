import { currentSenderStatus } from '../../shared/senderStatus.js';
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
 assert.deepEqual(group.readErrors,['123456781']);
 assert.deepEqual(validateSenderSnapshot(result),result);
 const unsafe=globalThis.structuredClone(result);unsafe.accounts[0].readErrors=['https://private'];assert.throws(()=>validateSenderSnapshot(unsafe));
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


test('current sender status follows latest scan, keeps unknowns explicit and only infers failed return after OFD',()=>{
 const statusFor=types=>projectSenderScan({depot:'22',checkedAt:'2026-12-05T12:00:00Z',accounts:[{account:'DEMO01',total:1,items:[{consNumber:'123456789',scans:types.map((type,index)=>scan('1','22',type,'04/12/2026',`0${index+1}:00:00`))}]}]}).accounts[0].rows[0]?.status;
 assert.equal(statusFor(['CAD scan','Carded','OFD']),'Out for delivery');
 assert.equal(statusFor(['CAD scan','OFD','Delivered']),'Delivered');
 assert.equal(statusFor(['CAD scan','Unexpected movement']),'Other');
 assert.equal(statusFor(['CAD scan','OFD','Returned to depot']),'Failed Delivery');
 assert.equal(statusFor(['CAD scan','Returned to depot']),'Returned to depot');
 assert.equal(statusFor(['CAD scan','OFD','Delivered','Returned to depot']),'Returned to depot');
 assert.equal(statusFor(['CAD scan','OFD','CAD scan','Returned to depot']),'Returned to depot');
 assert.equal(statusFor(['CAD scan','Cancelled OFD scan']),'Other');
 assert.equal(currentSenderStatus([
  {status:'Returned to depot',depot:'22',date:'2026-12-04',time:'12:00:00'},
  {status:'Out for delivery',depot:'22',date:'2026-12-04',time:'10:00:00'},
  {status:'Delivered',depot:'22',date:'2026-12-04',time:'10:00:00'},
 ],'22'),'Returned to depot','conflicting earlier evidence must not imply a failed attempt');
});
