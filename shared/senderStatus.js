/** Canonical scan names and operational categories, independent of Discord. */
const scanAliases = new Map([
  ['cad', 'CAD'], ['cad scan', 'CAD'],
  ['ofd', 'Out for delivery'], ['out for delivery', 'Out for delivery'],
  ['delivered', 'Delivered'], ['carded', 'Carded'],
  ['incorrect address', 'Incorrect Address'], ['failed delivery', 'Failed Delivery'],
  ['return to depot', 'Returned to depot'], ['returned to depot', 'Returned to depot'],
  ['cancelled', 'Cancelled'],
]);
export const SENDER_STATUSES = new Set([...scanAliases.values(), 'Other']);
export const SENDER_CATEGORIES = ['all', 'ofd', 'delivered', 'failed', 'depot', 'cancelled', 'other'];

export function normalizeSenderScanType(type) {
  return scanAliases.get(String(type ?? '').trim().replace(/\s+/g, ' ').toLowerCase()) ?? 'Other';
}

/** Scans must be newest first and belong to one physical parcel. */
export function currentSenderStatus(scans, localDepot) {
  const latest = scans[0];
  if (latest.status !== 'Returned to depot' || latest.depot !== localDepot) return latest.status;
  // A fresh CAD starts another cycle. Unknown movement or Delivered prevents inference.
  const previousMovement = scans.slice(1).find(scan =>
    ['CAD', 'Out for delivery', 'Delivered', 'Other'].includes(scan.status));
  if (previousMovement && scans.some(scan => scan.date === previousMovement.date && scan.time === previousMovement.time
    && (scan.status !== previousMovement.status || scan.depot !== previousMovement.depot))) return latest.status;
  return previousMovement?.status === 'Out for delivery' && previousMovement.depot === localDepot
    ? 'Failed Delivery' : latest.status;
}

export function senderCategory(status) {
  if (status === 'Delivered') return 'delivered';
  if (status === 'Out for delivery') return 'ofd';
  if (status === 'CAD') return 'depot';
  if (['Carded', 'Incorrect Address', 'Failed Delivery'].includes(status)) return 'failed';
  if (status === 'Cancelled') return 'cancelled';
  return 'other';
}

export function countSenderStatuses(rows) {
  const counts = Object.fromEntries(SENDER_CATEGORIES.map(category => [category, 0]));
  for (const row of rows) { counts.all++; counts[senderCategory(row.status)]++; }
  return counts;
}

// Keep the persisted expiry-summary shape compatible with earlier releases.
export function senderCounts(group) {
  const counts = countSenderStatuses(group.rows);
  return {delivered:counts.delivered,onDelivery:counts.ofd,waiting:counts.depot,
    attention:counts.failed+counts.cancelled,unknown:counts.other};
}
export function orderSenderGroup(group) {
  const priority = row => ({other:0,failed:1,cancelled:1,depot:2,ofd:3,delivered:4})[senderCategory(row.status)];
  return {...group,rows:[...group.rows].sort((left,right)=>priority(left)-priority(right)||left.date.localeCompare(right.date)||left.time.localeCompare(right.time)||left.consNumber.localeCompare(right.consNumber)||Number(left.parcel)-Number(right.parcel))};
}
