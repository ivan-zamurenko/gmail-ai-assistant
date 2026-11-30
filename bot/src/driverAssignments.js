/** Single-writer local SQLite adapter; no shell, SQL/driver data never enter logs. */
import { execFile } from 'node:child_process';
import { mkdir, open, lstat, chmod, rm, rename } from 'node:fs/promises';
import { dirname } from 'node:path';
import { assignmentDay, validateDriverSnapshot } from '../../shared/driverAssignments.js';
const literal = value => `CAST(X'${Buffer.from(String(value)).toString('hex')}' AS TEXT)`;
export function createDriverAssignments({ path, binary = '/usr/bin/sqlite3', now = () => new Date() }) {
  let pending = Promise.resolve();
  const serial = operation => { const job = pending.then(operation); pending = job.catch(() => {}); return job; };
  const query = sql => new Promise((resolve, reject) => {
    const child = execFile(binary, ['-init', '/dev/null', '-batch', '-bail', '-json', path],
      { timeout: 5000, maxBuffer: 2 * 1024 * 1024 }, (error, stdout) => {
        if (error) return reject(new Error('Driver database unavailable or changed; retry sync'));
        try { resolve(stdout.trim() ? JSON.parse(stdout) : []); }
        catch { reject(new Error('Driver database response invalid')); }
      });
    child.stdin.on('error', () => {});
    child.stdin.end('.timeout 3000\n' + sql);
  });
  const ready = async () => {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await chmod(dirname(path), 0o700);
    try { const file = await open(path, 'wx', 0o600); await file.close(); } catch (error) { if (error.code !== 'EEXIST') throw new Error('Driver database unavailable'); }
    if (!(await lstat(path)).isFile()) throw new Error('Driver database unavailable');
    await chmod(path, 0o600);
    await query('CREATE TABLE IF NOT EXISTS route_assignments (depot TEXT NOT NULL, date TEXT NOT NULL, route TEXT NOT NULL, driver TEXT NOT NULL, captured_at TEXT NOT NULL, PRIMARY KEY(depot,date,route));');
  };
  const read = (date, depot) => query(`SELECT depot,date,route,driver,captured_at FROM route_assignments WHERE date=${literal(date)}${depot ? ` AND depot=${literal(depot)}` : ''} ORDER BY depot,route;`);
  return {
    sync(value, { expected } = {}) { return serial(async () => {
      const snapshot = validateDriverSnapshot(value); await ready();
      const current = await read(snapshot.date, snapshot.depot);
      if (expected && JSON.stringify(expected) !== JSON.stringify(current)) throw new Error('Driver assignments changed; repeat sync');
      const conflicts = snapshot.rows.filter(row => current.some(old => old.route === row.route && old.driver !== row.driver));
      if (conflicts.length && !expected) return { saved: 0, conflicts, current };
      const condition = `depot=${literal(snapshot.depot)} AND date=${literal(snapshot.date)}`;
      const guards = [`(SELECT COUNT(*) FROM route_assignments WHERE ${condition})=${current.length}`,
        ...current.map(row => `EXISTS(SELECT 1 FROM route_assignments WHERE ${condition} AND route=${literal(row.route)} AND driver=${literal(row.driver)} AND captured_at=${literal(row.captured_at)})`)];
      const changes = snapshot.rows.filter(row => !current.some(old => old.route === row.route && old.driver === row.driver));
      if (changes.length && current.length) {
        const backup = path + '.backup.tmp';
        await rm(backup, { force:true });
        await query(`VACUUM INTO ${literal(backup)};`);
        await chmod(backup, 0o600); await rename(backup, path + '.backup');
      }
      const values = changes.map(row => `(${literal(snapshot.depot)},${literal(snapshot.date)},${literal(row.route)},${literal(row.driver)},${literal(now().toISOString())})`);
      await query(`BEGIN IMMEDIATE; CREATE TEMP TABLE guard(ok INTEGER CHECK(ok=1)); INSERT INTO guard VALUES(CASE WHEN ${guards.join(' AND ')} THEN 1 ELSE 0 END);
        ${values.length ? `INSERT INTO route_assignments VALUES ${values.join(',')} ON CONFLICT(depot,date,route) DO UPDATE SET driver=excluded.driver,captured_at=excluded.captured_at;` : ''} COMMIT;`);
      return { saved: changes.length, conflicts: [], current };
    }); },
    list(date) { return serial(async () => { if (!assignmentDay(date)) throw new Error('Invalid date'); await ready(); return read(assignmentDay(date)); }); },
    lookup(event) { return serial(async () => {
      const date = assignmentDay(event?.date);
      if (!date || !/^\d{1,4}$/.test(event?.depot ?? '') || !/^[A-Za-z0-9]{1,6}$/.test(event?.route ?? '')) return null;
      await ready(); const rows = await read(date, event.depot);
      return rows.find(row => row.route === event.route)?.driver ?? null;
    }); },
  };
}
