import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePendingReviewSnapshot } from '../../shared/pendingReviewSnapshot.js';
import { projectPendingReview } from '../../src/depot/pendingReviewResult.js';

test('review projects exact parcel evidence, honest partial counts and no source notes', () => {
  const result=projectPendingReview({version:1,depot:'22',total:3,checkedAt:'2026-12-01T12:00:00Z',rows:[
    {consNumber:'123456789',status:'PENDING',checkedAt:'2026-12-01T12:00:00Z',deliveryConstraint:{kind:'none'},notes:'PRIVATE',scans:[
      {parcel:'1',type:'CAD',date:'27/11/2026',time:'08:00',depot:'22'},
      {parcel:'2',type:'Delivered',date:'01/12/2026',time:'09:00',depot:'22'},
    ]}, {consNumber:'987654321',error:'SOURCE_UNAVAILABLE'},
  ]});
  assert.equal(result.version,4);assert.equal(result.rows[0].sequence_for_today,'none');
  assert.equal(result.counts.attention,1);assert.equal(result.counts.delivered,1);
  assert.equal(result.unchecked,1);assert.equal(result.failed,1);
  assert.equal(result.rows[0].depotConfirmed,true);assert.equal(result.rows[1].depotConfirmed,false);
  assert.equal(result.rows[0].parcel,'1');assert.doesNotMatch(JSON.stringify(result),/PRIVATE|notes|signature/);
});

test('snapshot cannot silently mix Irish calendar days or future row checks', () => {
  const source={version:1,depot:'22',total:1,checkedAt:'2026-07-01T23:00:01Z',rows:[
    {consNumber:'123456789',status:'PENDING',checkedAt:'2026-07-01T22:59:59Z',deliveryConstraint:{kind:'unknown'},scans:[{parcel:'1',type:'CAD',date:'01/07/2026',time:'08:00',depot:'22'}]},
  ]};
  assert.throws(()=>projectPendingReview(source),/snapshot/i);
  source.rows[0].checkedAt='2026-07-01T23:00:02Z';
  assert.throws(()=>projectPendingReview(source),/snapshot/i);
});


test('v4 snapshot rejects unsafe fields, invented age and Nearest route as last status',()=>{
 const snapshot=projectPendingReview({version:1,depot:'22',total:1,checkedAt:'2026-12-01T12:00:00Z',rows:[
  {consNumber:'123456789',status:'PENDING',checkedAt:'2026-12-01T12:00:00Z',deliveryConstraint:{kind:'none'},scans:[
   {parcel:'1',type:'CAD',date:'27/11/2026',time:'08:00',depot:'22',bay:'32',sequence:'2'},
  ]},
 ]});
 for(const field of [{bay:'https://private'},{sequence_for_today:undefined},{date_arrive:'2026-11-31T08:00:00Z'},
  {days_at_depot:100},{days_at_depot:2},{depotConfirmed:undefined},{depotConfirmed:false},{latest:{type:'Out for Delivery',depot:'22'}},{Last_status_scan:'Nearest Route Assigned'},
  {Last_status_scan:'private\ntext'},{checkedAt:'2026-12-02T12:00:00Z'}]) {
  const invalid=globalThis.structuredClone(snapshot);Object.assign(invalid.rows[0],field);
  assert.throws(()=>validatePendingReviewSnapshot(invalid));
 }
 assert.equal(snapshot.rows[0].bay,'32');assert.equal(snapshot.rows[0].sequence_for_today,'none');
});


test('v4 projection keeps confirmed old CAD with unknown arrangements but separates uncertain location',()=>{
 const row={consNumber:'123456789',status:'PENDING',checkedAt:'2026-12-01T12:00:00Z',deliveryConstraint:{kind:'unknown'}};
 const source={version:1,depot:'22',total:1,checkedAt:row.checkedAt,rows:[{...row,scans:[{parcel:'1',type:'CAD',date:'28/11/2026',time:'08:00',depot:'22'},
  {parcel:'2',type:'Out for Delivery',date:'01/12/2026',time:'08:00',depot:'22'}]}]};
 const result=projectPendingReview(source);
 assert.equal(result.version,4);assert.equal(result.rows.find(row=>row.parcel==='1').depotConfirmed,true);
 assert.equal(result.rows.find(row=>row.parcel==='2').depotConfirmed,false);
 assert.equal(result.rows.find(row=>row.parcel==='1').category,'review');
 const legacy=globalThis.structuredClone(result);legacy.version=2;legacy.rows.forEach(row=>delete row.depotConfirmed);
 assert.equal(validatePendingReviewSnapshot(legacy).version,2);
});


test('v4 includes return alerts with unknown age and rejects forged alert evidence',()=>{
 const result=projectPendingReview({version:1,depot:'22',total:1,checkedAt:'2026-12-24T12:00:00Z',rows:[
  {consNumber:'123456789',status:'PENDING',checkedAt:'2026-12-24T12:00:00Z',deliveryConstraint:{kind:'unknown'},
   scans:[{parcel:'1',type:'Optimized for next day',date:'24/12/2026',time:'10:00',depot:'22'}]},
 ]});
 const row=result.rows[0];assert.equal(row.reason,'missing-cad-after-return');assert.equal(row.days_at_depot,null);
 assert.equal(row.cadAlert.at,'2026-12-24T10:00:00.000Z');assert.equal(row.depotConfirmed,false);
 for(const field of [{cadAlert:null},{cadAlert:{type:'CAD',at:row.cadAlert.at}},{cadAlert:{type:row.cadAlert.type,at:'2026-12-25T10:00:00Z'}},{category:'attention'},{depotConfirmed:true},{latest:{type:'CAD',depot:'22'}}]) {
  const invalid=globalThis.structuredClone(result);Object.assign(invalid.rows[0],field);assert.throws(()=>validatePendingReviewSnapshot(invalid));
 }
});
