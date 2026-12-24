import { irishDay } from '../../shared/depotCalendar.js';
import { validReviewInstant, validatePendingReviewSnapshot } from '../../shared/pendingReviewSnapshot.js';
import { classifyPendingParcel } from './pendingReview.js';

/** Project only operational findings; raw notes/history stay inside the extension. */
export function projectPendingReview(source) {
  if (source?.version !== 1 || !/^\d{1,4}$/.test(source.depot ?? '') || !Array.isArray(source.rows)
      || source.rows.length > 500 || !Number.isInteger(source.total) || source.total < source.rows.length || source.total > 5000) {
    throw new Error('Pending review source unavailable');
  }
  if (!validReviewInstant(source.checkedAt)) throw new Error('Pending review snapshot time unavailable');
  const snapshotDay = irishDay(new Date(source.checkedAt));
  const counts = {attention:0,review:0,on_delivery:0,waiting:0,ordinary:0,delivered:0};
  const rows = [];
  let failed = 0;
  for (const consignment of source.rows) {
    if (!/^\d{9}$/.test(consignment.consNumber ?? '')) throw new Error('Pending review identity unavailable');
    if (!consignment.error && (!validReviewInstant(consignment.checkedAt)
        || Date.parse(consignment.checkedAt) > Date.parse(source.checkedAt)
        || irishDay(new Date(consignment.checkedAt)) !== snapshotDay)) throw new Error('Pending review snapshot crossed day boundary');
    const scans = consignment.scans;
    const parcels = Array.isArray(scans) ? [...new Set(scans.map(scan => scan?.parcel).filter(parcel => /^[1-9]\d{0,5}$/.test(parcel ?? '')))] : [];
    if (consignment.error || !parcels.length) {
      failed++; counts.review++;
      rows.push({consNumber:consignment.consNumber,parcel:null,category:'review',reason:'source-unavailable',cadDates:[],waitingDays:null,latest:null,bay:'none',sequence_for_today:'none',date_arrive:null,days_at_depot:null,Last_status_scan:'none',depotConfirmed:false,cadAlert:null});
      continue;
    }
    for (const parcel of parcels) {
      const finding = classifyPendingParcel({parcel,status:consignment.status,depot:source.depot,scans,
        deliveryConstraint:consignment.deliveryConstraint,checkedAt:consignment.checkedAt});
      counts[finding.category]++;
      if (!['ordinary','delivered'].includes(finding.category)) rows.push({consNumber:consignment.consNumber,...finding});
    }
  }
  const priority = {attention:0,review:1,on_delivery:2,waiting:3};
  rows.sort((left,right) => (left.cadAlert?-1:priority[left.category]) - (right.cadAlert?-1:priority[right.category])
    || (right.waitingDays ?? 0) - (left.waitingDays ?? 0) || left.consNumber.localeCompare(right.consNumber)
    || Number(left.parcel) - Number(right.parcel));
  // The result is a temporary queue snapshot, not a daily history archive.
  const limitedRows = rows.slice(0,1000);
  while (new TextEncoder().encode(JSON.stringify(limitedRows)).byteLength > 650000) limitedRows.pop();
  return validatePendingReviewSnapshot({version:4,depot:source.depot,checkedAt:source.checkedAt,total:source.total,processed:source.rows.length,
    unchecked:source.total-source.rows.length,failed,counts,rows:limitedRows,omitted:rows.length-limitedRows.length});
}
