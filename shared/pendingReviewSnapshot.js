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
  if (review?.version !== 1 || !Array.isArray(review.rows) || review.rows.length > 1000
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
    const identity = `${row.consNumber}:${row.parcel}`;
    if (identities.has(identity)) invalid();
    identities.add(identity);
    if (++rowCounts[row.category] > review.counts[row.category]) invalid();
  }
  return review;
}
