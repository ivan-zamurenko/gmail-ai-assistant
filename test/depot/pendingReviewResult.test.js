import test from 'node:test';
import assert from 'node:assert/strict';
import { projectPendingReview } from '../../src/depot/pendingReviewResult.js';

test('review projects exact parcel evidence, honest partial counts and no source notes', () => {
  const result=projectPendingReview({version:1,depot:'22',total:3,checkedAt:'2026-12-01T12:00:00Z',rows:[
    {consNumber:'123456789',status:'PENDING',checkedAt:'2026-12-01T12:00:00Z',deliveryConstraint:{kind:'none'},notes:'PRIVATE',scans:[
      {parcel:'1',type:'CAD',date:'30/11/2026',time:'08:00',depot:'22'},
      {parcel:'2',type:'Delivered',date:'01/12/2026',time:'09:00',depot:'22'},
    ]}, {consNumber:'987654321',error:'SOURCE_UNAVAILABLE'},
  ]});
  assert.equal(result.counts.attention,1);assert.equal(result.counts.delivered,1);
  assert.equal(result.unchecked,1);assert.equal(result.failed,1);
  assert.equal(result.rows[0].parcel,'1');assert.doesNotMatch(JSON.stringify(result),/PRIVATE|notes|signature/);
});
