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
  const old = review([scan('CAD','27/11/2026')]);
  assert.equal(old.category,'attention'); assert.equal(old.waitingDays,3+8/24); assert.equal(old.cadDates.length,1);
  const repeated = review([scan('CAD'),scan('CAD','28/11/2026'),scan('CAD','27/11/2026')]);
  assert.equal(repeated.category,'attention'); assert.equal(repeated.waitingDays,3+8/24);
  assert.equal(repeated.reason,'repeated-cad-days');
  assert.deepEqual(repeated.cadDates,['2026-11-27','2026-11-28','2026-11-30']);
});

test('current OFD is separate; yesterday OFD and failures without a return need review', () => {
  for (const failure of ['Carded','Incorrect Address','Failed Delivery']) {
    const history=[scan('CAD','29/11/2026'),scan('Out for Delivery','29/11/2026',{time:'09:00'}),scan(failure,'29/11/2026',{time:'12:00'})];
    assert.equal(review(history).category,'review');
    const returned=review([...history,scan('Returned to depot')]);
    assert.equal(returned.category,'review'); assert.equal(returned.reason,'missing-cad-after-return');
  }
  assert.equal(review([scan('CAD','29/11/2026'),scan('Out for Delivery')]).category,'on_delivery');
  assert.equal(review([scan('CAD','29/11/2026'),scan('Out for Delivery','29/11/2026',{time:'09:00'})]).category,'review');
  assert.equal(review([scan('CAD','29/11/2026'),scan('Cancelled OFD scan')]).category,'review');
});

test('delivery belongs to one physical parcel; post-delivery movement needs review', () => {
  const history=[scan('CAD','29/11/2026'),scan('Delivered'),scan('CAD','27/11/2026',{parcel:'2'})];
  assert.equal(review(history).category,'delivered');
  assert.equal(review(history,{parcel:'2',status:'DELIVERED'}).category,'attention');
  assert.equal(review([scan('Delivered','29/11/2026'),scan('CAD')]).category,'review');
  assert.equal(review([scan('CAD','29/11/2026'),scan('Not Delivered')]).category,'review');
  assert.equal(review(history,{parcel:'0'}).category,'review');
});

test('only verified constraints explain waiting; arranged date alone is not consent', () => {
  const history=[scan('CAD','27/11/2026')];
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
  assert.equal(review([scan('CAD','27/11/2026'),scan('Nearest Route Assigned',undefined,{route:'NearRoute'})]).category,'attention');
  assert.equal(review([scan('CAD','29/11/2026'),scan('Nearest Route Assigned')]).category,'review');
});

test('elapsed aging does not increase at Irish midnight; output is minimal and input remains untouched', () => {
  const history=[scan('CAD','01/07/2026',{notes:'PRIVATE',signature:'PRIVATE',coords:{lat:1,lng:2},eventId:'PRIVATE'}),scan('Administrative','01/07/2026',{parcel:'0'})];
  const before=JSON.stringify(history);
  const result=review(history,{checkedAt:'2026-07-01T23:30:00Z'});
  assert.equal(result.category,'ordinary'); assert.equal(result.reviewDate,'2026-07-02'); assert.equal(result.waitingDays,16.5/24);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE|notes|signature|coords|eventId/);
  assert.equal(JSON.stringify(history),before);
  const ordered=[scan('CAD','29/11/2026'),scan('CAD')];
  assert.deepEqual(review(ordered),review([...ordered].reverse()));
  assert.deepEqual(review(ordered),review([...ordered,ordered[1]]));
});

test('current depot segment and unresolved constraints cannot borrow old evidence', () => {
  const transferred=[scan('CAD','27/11/2026'),scan('CAD','28/11/2026',{depot:'99'}),scan('CAD')];
  const fresh=review(transferred);
  assert.equal(fresh.category,'attention');assert.deepEqual(fresh.cadDates,['2026-11-27','2026-11-30']);
  assert.equal(review([scan('CAD')],{status:'UNKNOWN'}).category,'review');
  const scheduled=review([scan('CAD','29/11/2026')],{deliveryConstraint:{kind:'scheduled',date:'2026-12-01'}});
  assert.equal(scheduled.agreedDeliveryDate,'2026-12-01');
});

test('administrative scans cannot restore depot location after an unsuccessful attempt', () => {
  const history=[scan('CAD','29/11/2026'),scan('Failed Delivery','29/11/2026',{time:'10:00'})];
  for(const administrative of [scan('Pending'),scan('Nearest Route Assigned',undefined,{route:'NearRoute'})]) {
    assert.equal(review([...history,administrative]).category,'review');
    assert.equal(review([...history,scan('Returned to depot','29/11/2026',{time:'15:00'}),administrative]).category,'review');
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


test('strictly more than 48 hours uses earliest local CAD across cycles and repeated CAD never resets it',()=>{
 const history=[scan('CAD','28/11/2026',{time:'16:00'}),scan('CAD','29/11/2026')];
 const before=review(history,{checkedAt:'2026-11-30T15:59:59Z'});
 assert.equal(before.category,'ordinary');assert.equal(before.depotConfirmed,true);
 const exact=review(history);assert.equal(exact.category,'ordinary');assert.equal(exact.days_at_depot,2);
 const after=review(history,{checkedAt:'2026-11-30T16:00:01Z'});
 assert.equal(after.category,'attention');assert.equal(after.depotConfirmed,true);
 assert.equal(after.date_arrive,'2026-11-28T16:00:00.000Z');
 const returned=[...history,scan('Out for Delivery','29/11/2026',{time:'09:00'}),scan('Returned to depot','29/11/2026',{time:'12:00'}),scan('CAD','29/11/2026',{time:'12:10'})];
 const newStay=review(returned);assert.equal(newStay.category,'ordinary');assert.equal(newStay.depotConfirmed,true);
 assert.equal(newStay.date_arrive,'2026-11-28T16:00:00.000Z');
 assert.equal(review([...history,scan('Out for Delivery','29/11/2026',{time:'09:00'})]).date_arrive,'2026-11-28T16:00:00.000Z');
});

test('today CAD sequence is parcel-specific and last status skips Nearest route',()=>{
 const history=[scan('CAD','26/11/2026',{bay:'12',sequence:'2'}),
  scan('CAD',undefined,{time:'09:00',bay:'32',sequence:'5'}),
  scan('CAD',undefined,{time:'10:00',bay:'99',sequence:'88',parcel:'2'}),
  scan('Nearest Route Assigned',undefined,{time:'11:00',route:'NearRoute'})];
 const result=review(history);assert.equal(result.bay,'32');assert.equal(result.sequence_for_today,'5');
 assert.equal(result.Last_status_scan,'CAD');assert.equal(result.latest.time,'09:00:00');
 assert.equal(review(history.filter(s=>s.time!=='09:00')).sequence_for_today,'none');
 const noSequence=review([...history,scan('CAD',undefined,{time:'12:00',bay:'14'})]);
 assert.equal(noSequence.sequence_for_today,'none');assert.equal(noSequence.bay,'14');
 const conflict=review([...history,scan('CAD',undefined,{time:'09:00',bay:'31',sequence:'9'})]);
 assert.equal(conflict.category,'review');assert.equal(conflict.Last_status_scan,'none');assert.equal(conflict.latest,null);
 const dispatched=review([...history,scan('Out for Delivery',undefined,{time:'12:00'})]);
 assert.equal(dispatched.category,'on_delivery');assert.equal(dispatched.sequence_for_today,'5');
 assert.equal(dispatched.date_arrive,'2026-11-26T08:00:00.000Z');
 const otherDepot=review([...history,scan('CAD',undefined,{time:'12:00',sequence:'90',depot:'99'})]);
 assert.equal(otherDepot.sequence_for_today,'5');
});

test('48 elapsed hours cross Irish DST correctly and nonexistent spring clock times fail closed',()=>{
 const history=[scan('CAD','27/03/2026',{time:'10:00'})];
 assert.equal(review(history,{checkedAt:'2026-03-29T09:00:00Z'}).category,'ordinary');
 assert.equal(review(history,{checkedAt:'2026-03-29T10:00:00Z'}).days_at_depot,2);
 assert.equal(review(history,{checkedAt:'2026-03-29T10:00:01Z'}).category,'attention');
 const autumn=review([scan('CAD','23/10/2026',{time:'10:00'})],{checkedAt:'2026-10-25T09:00:01Z'});
 assert.equal(autumn.category,'attention');assert.equal(autumn.days_at_depot,2+1/86400);
 assert.equal(review([scan('CAD','29/03/2026',{time:'01:30'})],{checkedAt:'2026-03-30T10:00:00Z'}).category,'review');
});


test('confirmed depot presence is independent of unknown arrangements and never inferred from missing Delivered',()=>{
 const old=scan('CAD','27/11/2026');const unknown={deliveryConstraint:{kind:'unknown'}};
 const confirmed=review([old],unknown);
 assert.equal(confirmed.category,'review');assert.equal(confirmed.reason,'unverified-delivery-constraint');assert.equal(confirmed.depotConfirmed,true);
 for(const latest of [scan('Out for Delivery'),scan('Failed Delivery'),scan('Unrecognised Movement'),scan('CAD',undefined,{depot:'99'}),scan('Delivered')]) {
  assert.equal(review([old,latest],unknown).depotConfirmed,false);
 }
 for(const latest of [scan('Pending'),scan('Nearest Route Assigned',undefined,{route:'NearRoute'})]) {
  assert.equal(review([old,latest],unknown).depotConfirmed,true);
  assert.equal(review([old,scan('Failed Delivery','29/11/2026'),latest],unknown).depotConfirmed,false);
  assert.equal(review([old,scan('Unknown movement','29/11/2026'),latest],unknown).depotConfirmed,false);
  assert.equal(review([old,scan('Returned to depot','29/11/2026'),latest],unknown).depotConfirmed,false);
 }
 const held=review([old,scan('Goods Held')],unknown);assert.equal(held.depotConfirmed,true);assert.equal(held.category,'waiting');
 const conflict=review([old,scan('CAD'),scan('Delivered')],unknown);assert.equal(conflict.depotConfirmed,false);
 assert.equal(review([old],{parcel:'2',...unknown}).depotConfirmed,false);
});


test('explicit return without CAD flags the parcel and does not erase its original arrival',()=>{
 const old=scan('CAD','14/12/2026',{time:'08:00'});
 const returned=scan('Returned to depot','18/12/2026',{time:'10:00'});
 const options={checkedAt:'2026-12-18T12:00:00Z'};
 const withoutCad=review([old,returned],options);
 assert.equal(withoutCad.depotConfirmed,false);assert.equal(withoutCad.date_arrive,'2026-12-14T08:00:00.000Z');assert.ok(withoutCad.days_at_depot>4);
 assert.equal(withoutCad.category,'review');assert.equal(withoutCad.reason,'missing-cad-after-return');
 const current=review([old,returned,scan('CAD','18/12/2026',{time:'10:05'})],options);
 assert.equal(current.category,'attention');assert.equal(current.date_arrive,'2026-12-14T08:00:00.000Z');
 const oldReturn=review([old,scan('Returned to depot','15/12/2026',{time:'10:00'}),scan('CAD','15/12/2026',{time:'10:05'})],options);
 assert.equal(oldReturn.category,'attention');assert.equal(oldReturn.reason,'returned-after-attempt');
});


test('owner policy retains earliest local CAD and flags return/next-day without a later CAD',()=>{
 const old=scan('CAD','20/12/2026',{bay:'12'});
 const options={checkedAt:'2026-12-24T12:00:00Z',deliveryConstraint:{kind:'unknown'}};
 for(const type of ['Return to Depot','Returned to depot','Optimized for next day','Optimised for next day']) {
  const marker=scan(type,'23/12/2026',{time:'16:00'});
  const alert=review([old,scan('Out for Delivery','23/12/2026'),marker],options);
  assert.equal(alert.date_arrive,'2026-12-20T08:00:00.000Z');
  assert.equal(alert.reason,'missing-cad-after-return');assert.equal(alert.category,'review');
  assert.equal(alert.depotConfirmed,false,'missing CAD requires physical verification');
  assert.deepEqual(alert.cadAlert,{type,at:'2026-12-23T16:00:00.000Z'});
  const cleared=review([old,marker,scan('CAD','24/12/2026')],options);
  assert.equal(cleared.cadAlert,null);assert.equal(cleared.depotConfirmed,true);
  assert.equal(cleared.date_arrive,'2026-12-20T08:00:00.000Z');
  for(const later of ['Delivered','Out for Delivery']) {
   const superseded=review([old,marker,scan(later,'24/12/2026')],options);
   assert.equal(superseded.cadAlert,null);
  }
  assert.equal(review([old,marker,scan('CAD','24/12/2026',{parcel:'2'})],options).reason,'missing-cad-after-return');
  assert.equal(review([old,marker,scan('CAD','24/12/2026',{depot:'99'})],options).cadAlert,null);
 }
 const afterOldDelivery=review([old,scan('Delivered','21/12/2026'),scan('Returned to depot','23/12/2026')],options);
 assert.equal(afterOldDelivery.reason,'missing-cad-after-return');
 const young=review([scan('CAD','23/12/2026'),scan('Returned to depot','23/12/2026',{time:'17:00'})],options);
 assert.ok(young.days_at_depot<2);assert.equal(young.reason,'missing-cad-after-return');
 const priorOther=review([scan('CAD','19/12/2026',{depot:'99'}),old,scan('CAD','24/12/2026')],options);
 assert.equal(priorOther.date_arrive,'2026-12-20T08:00:00.000Z');
});
