/** Injected, self-contained read-only adapter. Never returns page HTML/session data. */
export async function depotDriverRoutes() {
  let stage = 'REQUEST';
  const failure = () => ({ ok: false, code: `ROSTER_${stage}`, error: 'Driver routes unavailable or incomplete; verify depot page.' });
  let timer, reader;
  const controller = new globalThis.AbortController();
  try {
    const here = new URL(window.location.href);
    if (here.protocol !== 'http:' || !here.hostname.endsWith('.interlink.local')
        || here.username || here.password) return failure();
    stage = 'LINK';
    const target = raw => {
      try {
        const value = new URL(raw, here.href);
        return value.origin === here.origin && !value.username && !value.password && !value.hash
          && value.pathname.toLowerCase() === '/scripts/cgiip.exe/wservice=wsinterlink/wodashboardmonitorroutes.p'
          && value.searchParams.get('session') && value.searchParams.get('UID') ? value.href : null;
      } catch { return null; }
    };
    // A view's UID may differ from its referrer. Preserve an observed target URL,
    // never copy parameters from an unrelated page or evaluate a javascript link.
    const current = target(here.href);
    const links = current ? [current] : [...new Set([...document.querySelectorAll('a[href]')]
      .map(link => target(link.href)).filter(Boolean))];
    if (links.length !== 1) return failure();
    const url = new URL(links[0]);
    stage = 'REQUEST';
    const read = async () => {
      const response = await fetch(url.href, { method: 'GET', credentials: 'include', redirect: 'error', signal: controller.signal });
      if (!response.ok || !response.headers.get('content-type')?.includes('text/html')
          || Number(response.headers.get('content-length')) > 2_000_000 || !response.body) throw new Error('Unavailable');
      const contentType = response.headers.get('content-type');
      const charset = /charset\s*=\s*["']?([^;\s"']+)/i.exec(contentType)?.[1] ?? 'utf-8';
      const decoder = new TextDecoder(charset);
      reader = response.body.getReader(); let html = '', size = 0;
      while (true) {
        const { done, value } = await reader.read(); if (done) break;
        size += value.byteLength; if (size > 2_000_000) throw new Error('Unavailable');
        html += decoder.decode(value, { stream: true });
      }
      html += decoder.decode();
      const rosterDocument = new DOMParser().parseFromString(html, 'text/html');
      if (rosterDocument.querySelector('input[type="password"]')) throw new Error('Unavailable');
      const text = node => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
      stage = 'METADATA';
      const body = text(rosterDocument.body);
      const dates = [...body.matchAll(/Drivers? Routes\s*[-–]\s*(\d{2})\/(\d{2})\/(\d{4})/gi)];
      const depots = [...new Set([...body.matchAll(/\bDepot\s+(\d{1,4})\b/g)].map(depotMatch => depotMatch[1]))];
      if (dates.length !== 1 || depots.length !== 1) throw new Error('Unavailable');
      const [, day, month, year] = dates[0]; const date = `${year}-${month}-${day}`;
      if (new Date(`${date}T00:00:00Z`).toISOString().slice(0,10) !== date) throw new Error('Unavailable');
      stage = 'TABLE';
      const tables = [...rosterDocument.querySelectorAll('table')];
      const matches = tables.flatMap((table, tableIndex) => {
        const rows = [...table.rows];
        const index = rows.findIndex(row => { const labels = [...row.cells].map(text); return labels.includes('Route') && labels.includes('Driver'); });
        return index < 0 ? [] : [{ rows: rows.slice(index + 1), labels: [...rows[index].cells].map(text), tableIndex }];
      });
      if (matches.length !== 1) throw new Error('Unavailable');
      const { labels, tableIndex } = matches[0];
      const rows = matches[0].rows.length ? matches[0].rows
        : tables.slice(tableIndex + 1).flatMap(table => [...table.rows]);
      const seen = new Set();
      stage = 'ROWS';
      if (rows.length > 500) throw new Error('Unavailable');
      const assignments = rows.flatMap(row => {
        if (row.cells.length !== labels.length) throw new Error('Unavailable');
        const route = text(row.cells[labels.indexOf('Route')]).replace(/^\+\s*/, '');
        const driver = text(row.cells[labels.indexOf('Driver')]);
        if (!/^[A-Za-z0-9]{1,6}$/.test(route) || seen.has(route)) throw new Error('Unavailable');
        seen.add(route);
        // A blank cell provides no assignment; it never clears a saved driver.
        if (!driver) return [];
        if (!/^[A-Za-z0-9_.-]{1,64}$/.test(driver)) throw new Error('Unavailable');
        return [{ route, driver }];
      });
      stage = 'COUNT';
      // The menu count is not a roster total (confirmed source: 63 rows, menu 51).
      // Archive every validated observed assignment; never delete absent routes.
      if (!assignments.length || assignments.length > 500) throw new Error('Unavailable');
      return { ok: true, snapshot: { version: 1, depot: depots[0], date, rows: assignments } };
    };
    return await Promise.race([read(), new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('Unavailable')); }, 10000); })]);
  } catch { return failure(); }
  finally { clearTimeout(timer); controller.abort(); if (reader) void reader.cancel().catch(() => {}); }
}
