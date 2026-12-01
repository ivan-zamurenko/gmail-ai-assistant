import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyPendingParcel } from '../../src/depot/pendingReview.js';

const scan = (type, date = '30/11/2026', extra = {}) => ({ parcel:'1', type, date, time:'08:00', depot:'22', route:'103', ...extra });
const review = (scans, extra = {}) => classifyPendingParcel({
  parcel:'1', status:'PENDING', depot:'22', scans,
  deliveryConstraint:{kind:'none'}, checkedAt:'2026-11-30T16:00:00Z', ...extra,
});

test('today-only CAD is ordinary; age and distinct CAD days are different facts', () => {
  const fresh = review([scan('CAD'), scan('CAD scan', undefined, {time:'09:00'})]);
  assert.equal(fresh.category,'ordinary'); assert.equal(fresh.cadDates.length,1);
  const old = review([scan('CAD','29/11/2026')]);
  assert.equal(old.category,'attention'); assert.equal(old.waitingDays,2); assert.equal(old.cadDates.length,1);
  const repeated = review([scan('CAD'),scan('CAD','29/11/2026'),scan('CAD','28/11/2026')]);
  assert.equal(repeated.category,'attention'); assert.equal(repeated.waitingDays,3);
  assert.equal(repeated.reason,'repeated-cad-days');
  assert.deepEqual(repeated.cadDates,['2026-11-28','2026-11-29','2026-11-30']);
});

test('current OFD is separate; yesterday OFD and failures without a return need review', () => {
  for (const failure of ['Carded','Incorrect Address','Failed Delivery']) {
    const history=[scan('CAD','29/11/2026'),scan('Out for Delivery','29/11/2026',{time:'09:00'}),scan(failure,'29/11/2026',{time:'12:00'})];
    assert.equal(review(history).category,'review');
    const returned=review([...history,scan('Returned to depot')]);
    assert.equal(returned.category,'attention'); assert.equal(returned.reason,'returned-after-attempt');
  }
  assert.equal(review([scan('CAD','29/11/2026'),scan('Out for Delivery')]).category,'on_delivery');
  assert.equal(review([scan('CAD','29/11/2026'),scan('Out for Delivery','29/11/2026',{time:'09:00'})]).category,'review');
  assert.equal(review([scan('CAD','29/11/2026'),scan('Cancelled OFD scan')]).category,'review');
});

test('delivery belongs to one physical parcel; post-delivery movement needs review', () => {
  const history=[scan('CAD','29/11/2026'),scan('Delivered'),scan('CAD','28/11/2026',{parcel:'2'})];
  assert.equal(review(history).category,'delivered');
  assert.equal(review(history,{parcel:'2',status:'DELIVERED'}).category,'attention');
  assert.equal(review([scan('Delivered','29/11/2026'),scan('CAD')]).category,'review');
  assert.equal(review([scan('CAD','29/11/2026'),scan('Not Delivered')]).category,'review');
  assert.equal(review(history,{parcel:'0'}).category,'review');
});

test('only verified constraints explain waiting; arranged date alone is not consent', () => {
  const history=[scan('CAD','29/11/2026')];
  assert.equal(review(history,{deliveryConstraint:{kind:'held'}}).category,'waiting');
  assert.equal(review(history,{deliveryConstraint:{kind:'scheduled',date:'2026-12-01'}}).category,'waiting');
  assert.equal(review(history,{deliveryConstraint:{kind:'scheduled',date:'2026-11-30'}}).category,'attention');
  assert.equal(review(history,{deliveryConstraint:undefined,arrangedDate:'01/12/2026'}).category,'review');
  assert.equal(review(history,{deliveryConstraint:{kind:'unknown'}}).category,'review');
  assert.equal(review(history,{deliveryConstraint:{kind:'scheduled',date:'2026-02-30'}}).category,'review');
  assert.equal(review([scan('CAD','29/11/2026'),scan('Goods Held')]).category,'waiting');
});

test('malformed, future, simultaneous conflicting and unknown evidence never becomes actionable', () => {
  for(const changed of [{date:'31/11/2026'},{time:'25:00'},{date:'01/12/2026'},{time:'23:00'},{type:'Unrecognised Movement'}]) {
    assert.equal(review([scan('CAD','29/11/2026'),scan('CAD',undefined,changed)]).category,'review');
  }
  assert.equal(review([scan('CAD'),scan('Delivered')]).category,'review');
  assert.equal(review([]).category,'review');
  assert.equal(review([scan('CAD','29/11/2026',{parcel:''})]).category,'review');
  assert.equal(review([scan('CAD','29/11/2026',{depot:'99'})]).category,'review');
  assert.equal(review([scan('CAD','29/11/2026'),scan('Nearest Route Assigned',undefined,{route:'NearRoute'})]).category,'attention');
  assert.equal(review([scan('CAD','29/11/2026'),scan('Nearest Route Assigned')]).category,'review');
});

test('Irish calendar days cross summer midnight; output is minimal and input remains untouched', () => {
  const history=[scan('CAD','01/07/2026',{notes:'PRIVATE',signature:'PRIVATE',coords:{lat:1,lng:2},eventId:'PRIVATE'}),scan('Administrative','01/07/2026',{parcel:'0'})];
  const before=JSON.stringify(history);
  const result=review(history,{checkedAt:'2026-07-01T23:30:00Z'});
  assert.equal(result.category,'attention'); assert.equal(result.reviewDate,'2026-07-02'); assert.equal(result.waitingDays,2);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|notes|signature|coords|eventId/);
  assert.equal(JSON.stringify(history),before);
  const ordered=[scan('CAD','29/11/2026'),scan('CAD')];
  assert.deepEqual(review(ordered),review([...ordered].reverse()));
  assert.deepEqual(review(ordered),review([...ordered,ordered[1]]));
});

test('current depot segment and unresolved constraints cannot borrow old evidence', () => {
  const transferred=[scan('CAD','27/11/2026'),scan('CAD','28/11/2026',{depot:'99'}),scan('CAD')];
  const fresh=review(transferred);
  assert.equal(fresh.category,'ordinary');assert.deepEqual(fresh.cadDates,['2026-11-30']);
  assert.equal(review([scan('CAD')],{status:'UNKNOWN'}).category,'review');
  const scheduled=review([scan('CAD','29/11/2026')],{deliveryConstraint:{kind:'scheduled',date:'2026-12-01'}});
  assert.equal(scheduled.agreedDeliveryDate,'2026-12-01');
});

test('administrative scans cannot restore depot location after an unsuccessful attempt', () => {
  const history=[scan('CAD','29/11/2026'),scan('Failed Delivery','29/11/2026',{time:'10:00'})];
  for(const administrative of [scan('Pending'),scan('Nearest Route Assigned',undefined,{route:'NearRoute'})]) {
    assert.equal(review([...history,administrative]).category,'review');
    assert.equal(review([...history,scan('Returned to depot','29/11/2026',{time:'15:00'}),administrative]).category,'attention');
  }
});

test('ambiguous Irish autumn scan hour is reviewed instead of guessing event order', () => {
  const history=[scan('CAD','24/10/2026'),scan('Delivered','25/10/2026',{time:'01:30'})];
  assert.equal(review(history,{checkedAt:'2026-10-25T10:00:00Z'}).category,'review');
});

test('unknown agreements do not hide factual current OFD or create urgency for today-only CAD', () => {
  const unknown={deliveryConstraint:{kind:'unknown'}};
  assert.equal(review([scan('CAD')],unknown).category,'ordinary');
  assert.equal(review([scan('CAD','29/11/2026'),scan('Out for Delivery')],unknown).category,'on_delivery');
  assert.equal(review([scan('CAD','29/11/2026')],unknown).category,'review');
});

test('today first CAD remains new despite earlier non-CAD intake events', () => {
  const history=[scan('Received into depot','29/11/2026'),scan('CAD')];
  assert.equal(review(history,{deliveryConstraint:{kind:'unknown'}}).category,'ordinary');
  assert.equal(review([...history,scan('CAD','29/11/2026',{time:'10:00'})],{deliveryConstraint:{kind:'unknown'}}).category,'review');
});
