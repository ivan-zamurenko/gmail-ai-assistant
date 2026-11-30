/**
 * depot/lookup.js
 * ===============
 * Looks up a consignment by any number found in a customer email.
 *
 * Runs inside the depot tab via executeScript, so everything lives in one
 * self-contained function — the injected copy has no imports.
 *
 * The detail page shows only the *arranged* date, which stays untouched after a
 * parcel is carded and sent back. The scan history is the honest source.
 */

export async function depotLookup(numbers, { identityOnly = false } = {}) {

  function safeFailure(error, fallback = 'Depot operation failed') {
    const known = new Set([
      "Refusing a cross-origin depot request",
      "Quick search form not found — is this a depot page?",
      "Depot login required",
      "Unsupported depot response"
    ]);
    const raw = typeof error?.message === 'string' ? error.message : '';
    if (known.has(raw)) return raw;
    const status = raw.match(/(?:HTTP|Drive API|Drive) ([1-5]\d{2})\b/)?.[1];
    const codes = new Set(['permission-denied', 'unauthenticated', 'unavailable', 'deadline-exceeded', 'resource-exhausted', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND']);
    const candidate = error?.code ?? raw.match(/\[([a-zA-Z-]+)\]$/)?.[1];
    const code = codes.has(candidate) ? ` [${candidate}]` : '';
    return `${fallback}${status ? ` (HTTP ${status})` : ''}${code}`;
  }
  const SCAN_URL = '/scripts/cgiip.exe/WService=wsInterlink/woScanningHistoryList.p';
  const CONS_URL = '/scripts/cgiip.exe/WService=wsInterlink/woConsignmentDetails.p';

  const text  = (element) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const toDoc = (html) => {
    const parsedDocument = new DOMParser().parseFromString(html, 'text/html');
    if (parsedDocument.querySelector('input[type="password"]')) throw new Error('Depot login required');
    return parsedDocument;
  };
  const unsupported = () => { throw new Error('Unsupported depot response'); };

  // Runs in the page MAIN world: confirm the page is the depot (same rule as
  // depotTarget.js) and keep every request on its origin.
  function isDepotPage() {
    const here = new URL(window.location.href);
    return here.protocol === 'http:'
      && here.hostname.toLowerCase().endsWith('.interlink.local')
      && here.hostname.length > '.interlink.local'.length
      && here.href.startsWith(`${here.origin}/`); // no user:pass@ in the URL
  }

  function sameOrigin(raw) {
    const here = new URL(window.location.href);
    const url = new URL(raw, here.href);
    if (url.origin !== here.origin) throw new Error('Refusing a cross-origin depot request');
    return url.href;
  }

  function sessionParams() {
    const sessionParameters = new URLSearchParams(window.location.search);
    return { session: sessionParameters.get('session') ?? '', uid: sessionParameters.get('UID') ?? '' };
  }

  async function fetchDoc(url) {
    const response = await fetch(sameOrigin(url), { credentials: 'include' });
    if (!response.ok) throw new Error(`Depot page returned HTTP ${response.status}`);
    return toDoc(await response.text());
  }

  // ── Finding the consignment ──────────────────────────────────────────────────

  function depotQuery(input) {
    const raw = String(input ?? '').trim();
    // A leading zero is an explicit operator marker for a legacy eight-digit
    // number. Bare eight-digit input stays rejected so a typo cannot broaden
    // Quick Search to several consignments.
    if (/^\d{8}$/.test(raw)) {
      return { raw, error: '8-digit numbers require a leading zero marker' };
    }
    return { raw, query: /^0\d{8}$/.test(raw) ? raw.slice(1) : raw };
  }

  async function quickSearch(number) {
    const form = document.getElementById('ConQSearchForm');
    if (!form) throw new Error('Quick search form not found — is this a depot page?');

    const response = await fetch(sameOrigin(form.action), {
      method:      'POST',
      credentials: 'include',
      headers:     { 'Content-Type': 'application/x-www-form-urlencoded' },
      body:        new URLSearchParams({ 'con-quick-search': number }).toString(),
    });
    if (!response.ok) throw new Error(`Quick search HTTP ${response.status}`);
    return toDoc(await response.text());
  }

  /** Search results link straight to the detail page — unlike the CAD list, which uses chooseItem(). */
  function parseHitList(searchDocument) {
    if (!searchDocument.getElementById('MAINTABLE')) unsupported();
    const hits = new Map();
    for (const consignmentLink of searchDocument.querySelectorAll('#MAINTABLE a[href*="woConsignmentDetails.p"]')) {
      const consId = new URLSearchParams(consignmentLink.getAttribute('href').split('?')[1]).get('ConsId');
      if (!/^\d+$/.test(consId ?? '') || !text(consignmentLink)) unsupported();
      if (hits.has(consId) && hits.get(consId).consNumber !== text(consignmentLink)) unsupported();
      hits.set(consId, { consId, consNumber: text(consignmentLink) });
    }
    if (!hits.size && searchDocument.querySelectorAll('#MAINTABLE tbody tr').length) unsupported();
    return Array.from(hits.values());
  }

  /** Detail responses expose ConsId differently across depot page variants. */
  function consIdFromDetail(detailDocument) {
    const hidden = detailDocument.getElementById('hiddenConsIdValue')?.value
      || detailDocument.querySelector('input[name="ConsId" i]')?.value;
    if (hidden) return hidden;

    const ids = new Set();
    for (const linkedElement of detailDocument.querySelectorAll('[href*="ConsId="], [action*="ConsId="]')) {
      const raw = linkedElement.getAttribute('href') || linkedElement.getAttribute('action') || '';
      const query = raw.split('?')[1];
      const consId = query ? new URLSearchParams(query).get('ConsId') : '';
      if (consId && !/^\d+$/.test(consId)) unsupported();
      if (consId) ids.add(consId);
    }
    if (ids.size > 1) unsupported();
    return [...ids][0] ?? '';
  }

  function fetchConsignment(consId) {
    const { session, uid } = sessionParams();
    return fetchDoc(`${CONS_URL}?session=${encodeURIComponent(session)}&Mode=CS` +
      `&UID=${encodeURIComponent(uid)}&Type=PopUp&ConsId=${encodeURIComponent(consId)}`);
  }

  // ── Reading the detail page ──────────────────────────────────────────────────

  /** Rows render as `<label>Name</label> value`, so the value is a bare text node. */
  function readBlock(detailDocument, legendText) {
    const legend = Array.from(detailDocument.querySelectorAll('legend'))
      .find((legendElement) => text(legendElement) === legendText);
    if (!legend) return [];

    return Array.from(legend.parentElement.querySelectorAll('.form-row')).map((row) => {
      const clone = row.cloneNode(true);
      clone.querySelectorAll('label, div, input').forEach((nonValueElement) => nonValueElement.remove());
      return { label: text(row.querySelector('label')), value: text(clone) };
    });
  }

  const pick = (rows, label) => rows.find((fieldRow) => fieldRow.label === label)?.value ?? '';

  /** Depot versions use slightly different labels for phone and email fields. */
  const pickMatching = (rows, pattern) => rows.find((fieldRow) => pattern.test(fieldRow.label))?.value ?? '';

  /** The second address line sits in its own row under an empty label. */
  function addressLines(rows) {
    const start = rows.findIndex((fieldRow) => fieldRow.label === 'Address');
    if (start === -1) return [];

    const lines = [rows[start].value];
    for (let rowIndex = start + 1; rowIndex < rows.length && !rows[rowIndex].label; rowIndex++) lines.push(rows[rowIndex].value);
    return lines.filter(Boolean);
  }

  // ── Reading the scan history ─────────────────────────────────────────────────

  function scanUrl(consNumber) {
    const { session, uid } = sessionParams();
    return `${SCAN_URL}?session=${encodeURIComponent(session)}&form=theForm` +
      `&ConsBarcode=${encodeURIComponent(consNumber)}&UID=${encodeURIComponent(uid)}`;
  }

  /** Operational values hidden in the scan tooltip, e.g. Bay: 32, Sequence: 5. */
  function scanNoteField(notes, label) {
    const match = new RegExp(`(?:^|[,|]\\s*)${label}:\\s*([^,|]+)`, 'i').exec(notes);
    return match?.[1]?.trim() ?? '';
  }

  function parseScans(scanDocument) {
    if (!scanDocument.getElementById('MAINTABLE')) unsupported();
    return Array.from(scanDocument.querySelectorAll('#MAINTABLE tbody tr')).flatMap((scanRow) => {
      const cells = scanRow.querySelectorAll('td');
      if (cells.length < 12 || !(cells[3].getAttribute('title')?.trim() || text(cells[3])) || !text(cells[4])) unsupported();

      const [date = '', time = ''] = text(cells[4]).split(' ');
      const notes = cells[10].getAttribute('title')?.trim() || text(cells[10]);
      const imageCell = Array.from(cells).find((td) => /setEventID\s*\(/i.test(td.innerHTML));
      const eventId = imageCell?.innerHTML.match(/setEventID\s*\(\s*["']?(\d+)["']?\s*\)/i)?.[1] ?? '';
      return [{
        route:  text(cells[1]),
        depot:  text(cells[2]),
        // CSS clips the visible text, the title attribute carries the full wording.
        type:      cells[3].getAttribute('title')?.trim() || text(cells[3]),
        // One consignment can hold several parcels; each scan names which one.
        parcel:    text(cells[7]),
        date,
        time,
        notes,
        bay:        scanNoteField(notes, 'Bay'),
        sequence:   scanNoteField(notes, 'Sequence'),
        // The onward barcode carries a /N parcel suffix; keep only the barcode.
        onwardBc:   scanNoteField(notes, 'Onward BC').split('/')[0],
        signature: text(cells[11]),
        eventId,
        coords:    coordsFromRow(scanRow),
      }];
    });
  }

  /** The Map column links to OpenStreetMap with the scan's GPS in the query. */
  function coordsFromRow(scanRow) {
    const link = scanRow.querySelector('a[href*="openstreetmap.org"]');
    if (!link) return null;
    const mapParameters   = new URLSearchParams(link.getAttribute('href').split('?')[1] ?? '');
    if (!mapParameters.get('mlat')?.trim() || !mapParameters.get('mlon')?.trim()) return null;
    const lat = Number(mapParameters.get('mlat'));
    const lng = Number(mapParameters.get('mlon'));
    return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180 ? { lat, lng } : null;
  }

  /** Dates are DD/MM/YYYY, so sorting them as strings would put 10/08 before 07/08. */
  function stamp({ date, time }) {
    const [day, month, year] = date.split('/');
    return new Date(`${year}-${month}-${day}T${time || '00:00:00'}`).getTime();
  }

  const latest = (scans) => scans.reduce((latestScan, candidateScan) => (stamp(candidateScan) >= stamp(latestScan) ? candidateScan : latestScan));

  // ── One consignment ──────────────────────────────────────────────────────────

  async function lookupOne(input) {
    const normalized = depotQuery(input);
    if (normalized.error) {
      return { query: normalized.raw, ok: false, reason: normalized.error };
    }
    const query = normalized.query;
    const lookupStartedAt = Date.now();
    const searched = await quickSearch(query);
    const searchFinishedAt = Date.now();
    let detail = searched;
    let consId = '';
    const directNumber = searched.getElementById('hiddenConsBarcodeValue')?.value ?? '';

    if (directNumber) {
      consId = consIdFromDetail(searched);
      if (directNumber !== query) return { query, ok: false, reason: '0 matches' };
      if (!/^\d+$/.test(consId)) unsupported();
      if (identityOnly) return { query, ok: true, consNumber: directNumber, consId };
    } else {
      // Approximate matches are never promoted to verified identity.
      const hits = parseHitList(searched).filter(hit => hit.consNumber === query);
      if (hits.length !== 1) return { query, ok: false, reason: `${hits.length} matches` };
      if (identityOnly) return { query, ok: true, ...hits[0] };
      consId = hits[0].consId;
      detail = await fetchConsignment(consId);
      if (detail.getElementById('hiddenConsBarcodeValue')?.value !== query
          || consIdFromDetail(detail) !== consId) unsupported();
    }
    const detailFinishedAt = Date.now();
    const consNumber = query;
    const delivery   = readBlock(detail, 'Delivery Address');
    const confirm    = readBlock(detail, 'Confirmation / Notification / Delivery Details');
    const contact    = [...delivery, ...confirm];

    const scans = parseScans(await fetchDoc(scanUrl(consNumber)));
    const scansFinishedAt = Date.now();
    // The parcel exists even with no scans, so callers that only need identity
    // (label renaming) still get the number back.
    if (!scans.length) return { query, ok: false, reason: 'no scans', consNumber, consId };

    const delivered = scans.filter((scan) => /delivered/i.test(scan.type));

    // Only field scans (delivery, carding, failed attempt) carry GPS; the most
    // recent of those is where the parcel physically ended up.
    const located = scans.filter((scan) => scan.coords);
    const drop    = located.length ? latest(located) : null;

    return {
      query,
      ok:           true,
      consNumber,
      consId,
      status:       text(detail.querySelectorAll('h1 b')[1]),
      arrangedDate: pick(confirm, 'Arranged Delivery Date'),
      lastScan:     latest(scans),
      scanCount:    scans.length,
      scans,
      // The POD photo is fetched by the extension (podImage.js); only the event
      // id of the latest delivered scan leaves the page. null = not delivered.
      podEventId:   delivered.length ? latest(delivered).eventId : null,
      timing:       { search: searchFinishedAt - lookupStartedAt, detail: detailFinishedAt - searchFinishedAt, scans: scansFinishedAt - detailFinishedAt },
      drop:         drop && { ...drop.coords, type: drop.type, date: drop.date, time: drop.time },
      address: {
        contact:  pick(delivery, 'Contact'),
        company:  pick(delivery, 'Company Name'),
        lines:    addressLines(delivery),
        town:     pick(delivery, 'Town'),
        county:   pick(delivery, 'County'),
        postCode: pick(delivery, 'Post Code'),
        depot:    pick(delivery, 'Delivery Depot'),
        // Prefer a real mobile; fall back to a landline only when none is listed.
        mobile:   pickMatching(contact, /mobile/i) || pickMatching(contact, /telephone|phone/i),
        email:    pickMatching(contact, /e-?mail/i),
      },
    };
  }

  if (!isDepotPage()) {
    return numbers.map((query) => ({ query, ok: false, reason: 'Not a depot page (unexpected origin)' }));
  }

  const results = [];
  for (const query of numbers) {
    // One failure must not cost us the rest of the batch.
    try {
      results.push(await lookupOne(query));
    } catch (caughtError) {
      results.push({ query, ok: false, reason: safeFailure(caughtError, 'Lookup failed') });
    }
  }
  return results;
}
