/** Validation for the retained read-only review envelope, shared by its boundaries. */
export function validReviewInstant(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?Z$/.exec(value);
  if (!match) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === `${match[1]}.${(match[2] ?? '').padEnd(3,'0')}Z`;
}

export function validatePendingReviewSnapshot(review) {
  const invalid = () => { throw new Error('Pending review result unavailable'); };
  const integer = value => Number.isSafeInteger(value) && value >= 0 && value <= 100000;
  const shownCategories = ['attention','review','on_delivery','waiting'];
  const categories = [...shownCategories,'ordinary','delivered'];
  if (![1,2,3,4].includes(review?.version) || !Array.isArray(review.rows) || review.rows.length > 1000
      || !validReviewInstant(review.checkedAt)
      || !['total','processed','unchecked','failed','omitted'].every(key => integer(review[key]))
      || !categories.every(key => integer(review.counts?.[key]))) invalid();
  if (review.processed + review.unchecked !== review.total || review.failed > review.processed
      || review.failed > review.counts.review) invalid();
  if (categories.reduce((total,category) => total + review.counts[category],0) < review.processed) invalid();
  const visibleTotal = shownCategories.reduce((total,category) => total + review.counts[category],0);
  if (visibleTotal !== review.rows.length + review.omitted
      || (review.processed === 0 && categories.some(category => review.counts[category] !== 0))) invalid();
  const rowCounts = Object.fromEntries(shownCategories.map(category => [category,0]));
  const identities = new Set();
  for (const row of review.rows) {
    if (!row || !shownCategories.includes(row.category) || !/^\d{9}$/.test(row.consNumber ?? '')
        || !(row.parcel === null || (typeof row.parcel === 'string' && /^[1-9]\d{0,5}$/.test(row.parcel)))) invalid();
    if(review.version>=2) {
      const operational=value=>typeof value==='string' && /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,23}$/.test(value);
      if(!operational(row.bay) || !operational(row.sequence_for_today)
        || typeof row.Last_status_scan!=='string' || !row.Last_status_scan.trim() || row.Last_status_scan.length>120
        || /[\r\n\t]/.test(row.Last_status_scan) || /^nearest[ _-]+route(?:[ _-]+assigned)?$/i.test(row.Last_status_scan.trim())
        || (row.date_arrive!==null && (!validReviewInstant(row.date_arrive) || Date.parse(row.date_arrive)>Date.parse(review.checkedAt)))
        || (row.days_at_depot!==null && (!Number.isFinite(row.days_at_depot) || row.days_at_depot<0 || row.days_at_depot>100000))
        || (row.date_arrive===null)!==(row.days_at_depot===null)
        || (row.date_arrive!==null && (!validReviewInstant(row.checkedAt) || Date.parse(row.checkedAt)>Date.parse(review.checkedAt)
          || Math.abs((Date.parse(row.checkedAt)-Date.parse(row.date_arrive))/86400000-row.days_at_depot)>1e-8))
        || (row.category==='attention' && (row.days_at_depot===null || (review.version===2 ? row.days_at_depot<3 : row.days_at_depot<=2)))) invalid();
    }
    if(review.version>=3) {
      const latestType=String(row.latest?.type ?? '').trim().toLowerCase().replace(/[-_]+/g,' ').replace(/\s+/g,' ');
      if(typeof row.depotConfirmed!=='boolean' || (row.category==='attention' && !row.depotConfirmed)
        || (row.depotConfirmed && (row.parcel===null || row.latest?.depot!==review.depot || row.category==='on_delivery'
          || row.Last_status_scan!==row.latest?.type
          || !['cad','cad scan','return to depot','returned to depot','goods held','pending'].includes(latestType)))) invalid();
    }
    if(review.version===4) {
      const alert=row.cadAlert;
      if(alert!==null) {
        const type=String(alert?.type ?? '').trim().toLowerCase().replace(/[-_]+/g,' ').replace(/\s+/g,' ');
        if(!alert || !['return to depot','returned to depot','optimized for next day','optimised for next day'].includes(type)
          || !validReviewInstant(alert.at) || !validReviewInstant(row.checkedAt)
          || Date.parse(alert.at)>Date.parse(row.checkedAt) || Date.parse(row.checkedAt)>Date.parse(review.checkedAt)
          || row.parcel===null || row.category!=='review' || row.reason!=='missing-cad-after-return'
          || row.depotConfirmed!==false || row.latest?.depot!==review.depot
          || /^(delivered|out for delivery|cad|cad scan)$/i.test(row.latest?.type ?? '')) invalid();
      } else if(row.reason==='missing-cad-after-return') invalid();
    }
    const identity = `${row.consNumber}:${row.parcel}`;
    if (identities.has(identity)) invalid();
    identities.add(identity);
    if (++rowCounts[row.category] > review.counts[row.category]) invalid();
  }
  return review;
}
