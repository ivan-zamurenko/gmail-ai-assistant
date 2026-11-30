/** Exact identifiers: never infer that route 03 equals route 103 or 3. */
export function assignmentDay(value) {
  const parts = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value ?? '');
  const day = parts ? `${parts[3]}-${parts[2]}-${parts[1]}` : value;
  if (typeof day !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? day : null;
}
export function validateDriverSnapshot(value) {
  if (value?.version !== 1 || typeof value.depot !== 'string' || !/^\d{1,4}$/.test(value.depot ?? '') || !assignmentDay(value.date)
      || !Array.isArray(value.rows) || !value.rows.length || value.rows.length > 500) throw new Error('Driver snapshot invalid');
  const routes = new Set();
  const rows = value.rows.map(row => {
    if (typeof row?.route !== 'string' || !/^[A-Za-z0-9]{1,6}$/.test(row.route)
        || typeof row.driver !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(row.driver)
        || routes.has(row.route)) throw new Error('Driver snapshot invalid');
    routes.add(row.route); return { route: row.route, driver: row.driver };
  });
  return { version: 1, depot: value.depot, date: assignmentDay(value.date), rows };
}
