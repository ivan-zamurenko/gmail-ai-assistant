/** Injected, self-contained read-only adapter. Never returns page HTML/session data. */
export async function depotDriverRoutes() {
  let stage = 'REQUEST';
  const failure = () => ({ ok: false, code: `ROSTER_${stage}`, error: 'Driver routes unavailable or incomplete; verify depot page.' });
  let timer, reader;
  const controller = new globalThis.AbortController();
  try {
    const here = new URL(window.location.href);
    if (here.protocol !== 'http:' || !here.hostname.endsWith('.interlink.local')
        || here.username || here.password || !here.searchParams.get('session') || !here.searchParams.get('UID')) return failure();
    const url = new URL('/scripts/cgiip.exe/WService=wsInterlink/woDashboardMonitorRoutes.p', here.origin);
    for (const key of ['session','UID']) url.searchParams.set(key, here.searchParams.get(key));
    const read = async () => {
      const response = await fetch(url.href, { method: 'GET', credentials: 'include', redirect: 'error', signal: controller.signal });
      if (!response.ok || !response.headers.get('content-type')?.includes('text/html')
          || Number(response.headers.get('content-length')) > 2_000_000 || !response.body) throw new Error('Unavailable');
      reader = response.body.getReader(); const decoder = new TextDecoder(); let html = '', size = 0;
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        size += value.byteLength; if (size > 2_000_000) throw new Error('Unavailable');
        html += decoder.decode(value, { stream: true });
      }
      html += decoder.decode();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      if (doc.querySelector('input[type="password"]')) throw new Error('Unavailable');
      const text = node => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
      stage = 'METADATA';
      const body = text(doc.body);
      const dates = [...body.matchAll(/Drivers? Routes\s*[-–]\s*(\d{2})\/(\d{2})\/(\d{4})/gi)];
      const depots = [...new Set([...body.matchAll(/\bDepot\s+(\d{1,4})\b/g)].map(m => m[1]))];
      const counts = [...body.matchAll(/Drivers Routes\s*(\d{1,3})\b/g)].map(m => Number(m[1]));
      if (dates.length !== 1 || depots.length !== 1 || counts.length !== 1 || counts[0] < 1 || counts[0] > 500) throw new Error('Unavailable');
      const [, day, month, year] = dates[0]; const date = `${year}-${month}-${day}`;
      if (new Date(`${date}T00:00:00Z`).toISOString().slice(0,10) !== date) throw new Error('Unavailable');
      stage = 'TABLE';
      const matches = [...doc.querySelectorAll('table')].flatMap(table => {
        const rows = [...table.rows];
        const index = rows.findIndex(row => { const labels = [...row.cells].map(text); return labels.includes('Route') && labels.includes('Driver'); });
        return index < 0 ? [] : [{ rows: rows.slice(index + 1), labels: [...rows[index].cells].map(text) }];
      });
      if (matches.length !== 1) throw new Error('Unavailable');
      const { rows, labels } = matches[0]; const seen = new Set();
      stage = 'ROWS';
      const assignments = rows.filter(row => [...row.cells].some(cell => text(cell))).map(row => {
        const route = text(row.cells[labels.indexOf('Route')]).replace(/^\+\s*/, '');
        const driver = text(row.cells[labels.indexOf('Driver')]);
        if (!/^\d{1,6}$/.test(route) || !/^[A-Za-z0-9_-]{1,64}$/.test(driver) || seen.has(route)) throw new Error('Unavailable');
        seen.add(route); return { route, driver };
      });
      stage = 'COUNT';
      if (assignments.length !== counts[0]) throw new Error('Unavailable');
      return { ok: true, snapshot: { version: 1, depot: depots[0], date, rows: assignments } };
    };
    return await Promise.race([read(), new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('Unavailable')); }, 10000); })]);
  } catch { return failure(); }
  finally { clearTimeout(timer); controller.abort(); if (reader) void reader.cancel().catch(() => {}); }
}
