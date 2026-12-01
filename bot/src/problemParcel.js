/** Project only operator-approved problem facts from an exact /find snapshot. */
export function problemReason(value) {
  if (typeof value !== 'string' || value.length > 240) throw new Error('Problem reason must be 1–240 characters');
  const reason = value.replace(/\s+/g, ' ').trim();
  if (!reason || /[\x00-\x1f\x7f]/.test(reason)) throw new Error('Problem reason must be 1–240 characters');
  return reason;
}
export function problemTaskFromFind(snapshot, parcelNumber, reason) {
  if (typeof snapshot?.consNumber !== 'string' || !/^(?:\d{9}|\d{14})$/.test(snapshot.consNumber)
      || typeof parcelNumber !== 'string' || !/^[1-9]\d{0,5}$/.test(parcelNumber)
      || !Array.isArray(snapshot.scans) || snapshot.scans.length > 1000
      || !snapshot.scans.some(scan => typeof scan?.parcel === 'string'
        && /^\d{1,6}$/.test(scan.parcel) && String(Number(scan.parcel)) === parcelNumber)) {
    throw new Error('Exact parcel unavailable; use /find again');
  }
  return { kind:'attention', consignment:snapshot.consNumber, parcel:parcelNumber, reason:problemReason(reason) };
}
