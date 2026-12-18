/**
 * src/depot/depotScript.js
 * ========================
 * Injected into the depot tab via chrome.scripting.executeScript({ func, args }).
 * MUST be self-contained — no imports, no outer scope references.
 *
 * Modes:
 *   'cad'    — reads the current pending list and checks parcel-history eligibility
 *   'labels' — receives exact targets resolved from Drive label photos
 *   'manual' — receives one exact target and an operator-selected date
 *   'pending_review' — bounded GET-only evidence, no calendar or mutation path
 *
 * @param {{ dryRun?: boolean, mode?: 'cad'|'labels'|'manual', date?: string,
 *           targets?: Array<{consNumber, consId, type}> }} options
 * @returns {{ dryRun?, count?, changed?, skipped?, errors?, results?, warning?, __error? }}
 */
export async function depotMain({ dryRun = true, mode = 'cad', date = '', targets = [], calendar, senderPolicy, executionPlan } = {}) {

  const reviewDeadline = Date.now() + 4 * 60_000;
  let reviewStage = 'DEPOT', reviewReason='SOURCE_UNAVAILABLE';
  const reviewFailure=reason=>{reviewReason=reason;throw new Error('Pending review source unavailable');};

  function safeFailure(error, fallback = 'Depot operation failed') {
    const known = new Set([
      "Scan history unavailable or malformed",
      "Consignment identity mismatch; manual review required",
      "Eligibility changed before save; manual review required",
      "Calendar plan missing or invalid; refresh the operation",
      "Calendar plan expired at Irish midnight; refresh the operation",
      "Manual date must use YYYY-MM-DD",
      "Manual date is not a valid calendar date",
      "Manual date must be a future working day",
      "Refusing a cross-origin depot request",
      "Pending trigger link not found — are you on the correct depot page?",
      "Unexpected trigger href",
      "Reschedule form not found",
      "Reschedule rejected by server",
      "Reschedule outcome uncertain; check the depot before retrying",
      "Another reschedule is already running in this tab",
      "Already arranged for the target date; nothing sent",
      "Reschedule: server did not confirm. See console for details.",
      "Status not found — depot page structure may have changed",
      "Not the correct depot page (unexpected origin)",
      "Sender protection policy missing or invalid; update the extension",
      "Sender policy expired; stop",
      "Reschedule plan expired or depot changed; stop",
      "Unsupported depot mode"
    ]);
    const raw = typeof error?.message === 'string' ? error.message : '';
    if (known.has(raw)) return raw;
    const status = raw.match(/(?:HTTP|Drive API|Drive) ([1-5]\d{2})\b/)?.[1];
    const codes = new Set(['permission-denied', 'unauthenticated', 'unavailable', 'deadline-exceeded', 'resource-exhausted', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND']);
    const candidate = error?.code ?? raw.match(/\[([a-zA-Z-]+)\]$/)?.[1];
    const code = codes.has(candidate) ? ` [${candidate}]` : '';
    return `${fallback}${status ? ` (HTTP ${status})` : ''}${code}`;
  }

  // ── Constants ──────────────────────────────────────────────────────────────────

  // Bump whenever classify() rules change, so an old preview is recognisable.
  const POLICY_VERSION = 'IE-reschedule-2026-12-07.5';

  const STATUS = {
    PENDING:    'PENDING',
    GOODS_HELD: 'GOODS HELD',
    DELIVERED:  'DELIVERED',
    OFD:        'OFD',
  };

  // Type codes used by lookupConsignmentList() on the depot page
  const CONS_LIST_TYPE = {
    P: 'Pending', PA: 'PendingAlert', IFU: 'IFUMisdirects', IFUA: 'IFUMisdirectsAlert',
    GH: 'GoodsHeld', GHA: 'GoodsHeldAlert', OFD: 'OFD', OFDA: 'OFDAlert',
    POD: 'POD', PODA: 'PODAlert', R: 'Returns', RA: 'ReturnsAlert',
    RS: 'Rescheduled', RSA: 'RescheduledAlert', T: 'Total', TA: 'TotalAlert',
    F: 'Future', NFU: 'NFUMisdirects', NFUA: 'NFUMisdirectsAlert',
  };



  // ── Date helpers ───────────────────────────────────────────────────────────────

  // Calendar policy is computed once in the trusted extension caller. MAIN
  // receives a plain snapshot, never code/closures. Recheck its day before IO
  // and each mutation; crossing Irish midnight requires a fresh operator run.
  const plan = calendar && { ...calendar };
  function assertCalendarPlan() {
    const validDate = value => {
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const parsed = new Date(`${value}T00:00:00Z`);
      return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
    };
    if (!plan || plan.version !== 'IE-BPFI-2026-2027-v1' || plan.timeZone !== 'Europe/Dublin'
        || !validDate(plan.today) || !validDate(plan.targetDate) || plan.targetDate <= plan.today
        || !['2026', '2027'].includes(plan.today.slice(0, 4))
        || !['2026', '2027'].includes(plan.targetDate.slice(0, 4))
        || (mode === 'manual' && date !== plan.targetDate)) {
      throw new Error('Calendar plan missing or invalid; refresh the operation');
    }
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Dublin', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date());
    const part = type => parts.find(datePart => datePart.type === type).value;
    if (`${part('year')}-${part('month')}-${part('day')}` !== plan.today) {
      throw new Error('Calendar plan expired at Irish midnight; refresh the operation');
    }
    if(senderPolicy?.version!==2 || !Number.isFinite(senderPolicy.expiresAt) || Date.now()>=senderPolicy.expiresAt
      || !Number.isFinite(senderPolicy.issuedAt) || senderPolicy.issuedAt>Date.now()
      || senderPolicy.expiresAt-senderPolicy.issuedAt>7200000)throw new Error('Sender policy expired; stop');
    if(executionPlan) {
      const depots=[...document.querySelectorAll('#menubar ul#depot > li')].map(element=>/^Depot\s+(\d{1,4})$/i.exec(element.textContent.trim())?.[1]).filter(Boolean);
      if(executionPlan.version!==1 || depots.length!==1 || depots[0]!==executionPlan.depot
        || executionPlan.day!==plan.today || !Number.isFinite(executionPlan.expiresAt) || Date.now()>=executionPlan.expiresAt)
        throw new Error('Reschedule plan expired or depot changed; stop');
    }

  }

  // ── Classify ───────────────────────────────────────────────────────────────────

  const normalize = value => String(value ?? '').trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
  const decision = (action, reason) => ({ action, reason });

  function civilDate(value) {
    const match = /^(\d{2})\/(\d{2})\/(\d{4}|\d{2})$/.exec(value);
    if (!match) return null;
    const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
    const date = new Date(Date.UTC(year, Number(match[2]) - 1, Number(match[1])));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== Number(match[2]) - 1 || date.getUTCDate() !== Number(match[1])) return null;
    return date.toISOString().slice(0, 10);
  }

  // Pure policy: the physical-parcel evidence permits one whole-series change.
  // Unknown latest events are not evidence that a parcel is still in the depot.
  function classify(status, notes, scans, today) {
    if (status === STATUS.GOODS_HELD) {
      const confirmed = notes.some(note => {
        // Depot row: optional "DD/MM/YYYY HH:MM", optional "<Name>, Depot NN PLACE - ", optional "- ", optional
        // "Reschedule requested by customer.", the change itself, optional final period.
        const match = /^(?:\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}(?::\d{2})?\s+)?(?:[^,\n]{1,80},\s*depot\s+\d{1,3}\b[^\n]{0,60}?\s-\s+)?(?:-\s*)?(?:reschedule\s+requested\s+by\s+customer\.\s*)?del\.\s*date\s+changed\s+from\s+(\d{2}\/\d{2}\/(?:\d{4}|\d{2}))\s+to\s+(\d{2}\/\d{2}\/(?:\d{4}|\d{2}))\.?\s*$/i.exec(note.trim());
        return match && civilDate(match[1]) && civilDate(match[2]) === today;
      });
      return confirmed ? decision('CHANGE_DATE', 'Confirmed delivery-date change to today')
        : decision('SKIP', 'No confirmed delivery-date change to today');
    }
    if (![STATUS.PENDING, STATUS.OFD, STATUS.DELIVERED].includes(status)) {
      return decision('REVIEW', 'Unsupported consignment status; manual review required');
    }
    if (!scans.length) return decision('REVIEW', 'Scan history missing; manual review required');
    const parcels = new Map();
    for (const scan of scans) {
      const day = civilDate(scan.date);
      const time = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(scan.time);
      if (!/^\d{2}\/\d{2}\/\d{4}$/.test(scan.date) || !day || day > today
          || !time || Number(time[1]) > 23 || Number(time[2]) > 59 || Number(time[3] ?? 0) > 59 || !scan.type) {
        return decision('REVIEW', 'Scan identity or timestamp invalid; manual review required');
      }
      if (!/^[1-9]\d{0,5}$/.test(scan.parcel)) {
        return decision('REVIEW', 'Scan identity or timestamp invalid; manual review required');
      }
      const stamp = `${day}T${time[1]}:${time[2]}:${time[3] ?? '00'}`;
      const entries = parcels.get(scan.parcel) ?? [];
      const scanType = normalize(scan.type);
      // NearRoute is a scan-row route code; its confirmed description is Nearest Route Assigned.
      // Require that pair so a route label cannot hide OFD/delivery/unknown movement.
      // The depot shows a cancelled OFD as "Cancelled OFD scan" (owner-confirmed tooltip);
      // only that exact description joins the existing cancelled-OFD rule.
      const type = normalize(scan.route) === 'nearroute' && scanType === 'nearest route assigned'
        ? 'nearroute' : scanType === 'cancelled ofd scan' ? 'cancelled out for delivery' : scanType;
      entries.push({ ...scan, day, stamp, type });
      parcels.set(scan.parcel, entries);
    }
    let allowed = null;
    let nearRouteOnly = false;
    for (const entries of parcels.values()) {
      const lastStamp = entries.reduce((latest, entry) => entry.stamp > latest ? entry.stamp : latest, '');
      const latest = entries.filter(entry => entry.stamp === lastStamp);
      if (new Set(latest.map(entry => entry.type)).size !== 1) {
        return decision('REVIEW', 'Conflicting latest scans; manual review required');
      }
      const last = latest[0];
      if (!['cad', 'cad scan', 'nearroute', 'cancelled out for delivery', 'out for delivery', 'delivered',
        'return to depot', 'returned to depot', 'goods held', 'pending', 'carded',
        'failed delivery', 'incorrect address'].includes(last.type)) {
        return decision('REVIEW', 'Unknown latest scan; manual review required');
      }
      // Owner 2026-11-06: a CAD scan today is required; NearRoute after it is fine, alone it is not.
      const cadToday = entries.some(entry => ['cad', 'cad scan'].includes(entry.type) && entry.day === today);
      if (['cad', 'cad scan', 'nearroute'].includes(last.type) && last.day === today) {
        if (cadToday) {
          allowed = decision('CHANGE_DATE', last.type === 'nearroute'
            ? 'CAD today, then NearRoute; parcel remains in depot' : 'CAD today; parcel remains in depot');
        } else {
          nearRouteOnly = true;
        }
      } else if (status === STATUS.PENDING && last.type === 'cancelled out for delivery'
          && !entries.some(entry => ['return to depot', 'returned to depot'].includes(entry.type))) {
        allowed ??= decision('CHANGE_DATE', 'Cancelled OFD; parcel never returned to depot');
      }
    }
    return allowed ?? decision('SKIP', nearRouteOnly ? 'NearRoute today without CAD scan' : 'No eligible physical parcel in depot');
  }

  // ── Origin guard ───────────────────────────────────────────────────────────────

  // This runs in the page MAIN world. The tab can navigate after the extension
  // checked its URL, so confirm where we actually are (same rule as
  // depotTarget.js) and never send session-bearing requests to another origin.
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

  // ── Fetch helpers ──────────────────────────────────────────────────────────────

  function getSessionParams() {
    const sessionParameters = new URLSearchParams(window.location.search);
    return { session: sessionParameters.get('session'), uid: sessionParameters.get('UID') };
  }

  async function fetchDoc(url) {
    if (mode === 'pending_review') {
      const remainingMs = reviewDeadline - Date.now();
      if (remainingMs <= 0) reviewFailure('REVIEW_TIMEOUT');
      reviewReason='SOURCE_READ';
      const controller = new globalThis.AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(remainingMs,10000));
      try {
        const response = await fetch(sameOrigin(url), { method:'GET', credentials:'include', redirect:'error', signal:controller.signal });
        if (!response.ok) reviewFailure('SOURCE_HTTP');
        let html;
        if (response.body?.getReader) {
          const charset = /charset=([^;\s]+)/i.exec(response.headers.get('content-type') ?? '')?.[1] ?? 'utf-8';
          const decoder = new TextDecoder(charset);
          const reader = response.body.getReader();
          let bytes = 0;
          html = '';
          try {
            while (true) {
              const chunk = await reader.read();
              if (chunk.done) break;
              bytes += chunk.value.byteLength;
              if (bytes > 2_000_000) reviewFailure('SOURCE_SIZE_LIMIT');
              html += decoder.decode(chunk.value,{stream:true});
            }
            html += decoder.decode();
          } finally { await reader.cancel().catch(() => {}); }
        } else {
          html = await response.text();
          if (html.length > 2_000_000) reviewFailure('SOURCE_SIZE_LIMIT');
        }
        const source=new DOMParser().parseFromString(html, 'text/html');
        if(source.querySelector?.('input[type="password"]'))reviewFailure('SOURCE_LOGIN');
        return source;
      } catch(error) {
        if(controller.signal.aborted || error?.name==='AbortError')reviewReason='SOURCE_TIMEOUT';
        throw new Error('Pending review source unavailable');
      } finally { clearTimeout(timer);controller.abort(); }
    }
    const response = await fetch(sameOrigin(url), { credentials: 'include' });
    if (!response.ok) throw new Error(`Depot page returned HTTP ${response.status}`);
    return new DOMParser().parseFromString(await response.text(), 'text/html');
  }

  // ── Pending list ───────────────────────────────────────────────────────────────

  // Legacy CAD callers must use the same blue My Depot scope as bulk reschedule.
  // Never fall back to the global Alerts/header link.
  function getPendingListUrl() {
    const candidates = [...document.querySelectorAll('tr')].filter(row =>
      /^\+?\s*My Depot$/i.test(row.cells[0]?.textContent.trim() ?? '')
    ).flatMap(row => [...(row.cells[1]?.querySelectorAll('a') ?? [])].flatMap(link => {
      const match = (link.getAttribute('href') ?? '').match(/CL\(\s*['"](\d+)['"]\s*,\s*['"]P['"]\s*\)/);
      return match ? [{rowNumber:match[1],count:link.textContent.trim()}] : [];
    }));
    if (candidates.length !== 1 || !/^\d{1,4}$/.test(candidates[0].count)) throw new Error('My Depot blue Pending link unavailable or ambiguous');
    const source = candidates[0];
    if (Number(source.count) === 0) return null;
    const {session,uid} = getSessionParams();
    if (!session || !uid) throw new Error('Depot session unavailable');
    const parameters = new URLSearchParams({session,UID:uid,RowNo:source.rowNumber,Type:'Pending',DashName:'Customer'});
    return `/scripts/cgiip.exe/WService=wsInterlink/woConsignmentList.p?${parameters}`;
  }

  // Dashboard has separate My Depot / Other Depot rows and a second Collections table.
  // Read only the two confirmed Pending links from the My Depot delivery row.
  function getMyDepotPendingUrls() {
    const unavailable=reason=>{
      console.warn('[DPD pending review]',{stage:'LINK',reason});
      throw new Error('My Depot Pending links unavailable');
    };
    const candidates = [...document.querySelectorAll('tr')].filter(row =>
      /^\+?\s*My Depot$/i.test(row.cells[0]?.textContent.trim() ?? '')
    ).map(row => [...(row.cells[1]?.querySelectorAll('a') ?? [])].map(link => {
      const match=(link.getAttribute('href') ?? '').match(/CL\(\s*(['"])(\d+)\1\s*,\s*(['"])(P|PA)\3\s*\)/);
      return match ? [match[0],match[2],match[4],link.textContent.trim()] : null;
    }).filter(Boolean)).filter(links => links.length);
    if (candidates.length !== 1) unavailable('MY_DEPOT_ROW_MISSING_OR_AMBIGUOUS');
    const links = candidates[0];
    if (links.length !== 2 || new Set(links.map(match => match[2])).size !== 2
        || links.some(match => !/^\d+$/.test(match[1]) || !/^\d{1,4}$/.test(match[3]))) unavailable('PENDING_LINK_MISSING_OR_DUPLICATED');
    const {session,uid} = getSessionParams();
    if (!session || !uid) unavailable('SESSION_MISSING');
    // Each list owns its token; Pending and PendingAlert need not share RowNo.
    return ['P','PA'].flatMap(type => {
      const match = links.find(link => link[2] === type);
      if(Number(match[3])===0)return []; // Explicit Dashboard zero, never inferred from an empty response.
      const parameters = new URLSearchParams({session,UID:uid,RowNo:match[1],Type:CONS_LIST_TYPE[type],DashName:'Customer'});
      return [`/scripts/cgiip.exe/WService=wsInterlink/woConsignmentList.p?${parameters}`];
    });
  }

  // The Route column has moved between depot releases, so trust the header over a fixed index.
  function findRouteIndex(pendingDocument) {
    const headers = Array.from(pendingDocument.querySelectorAll('thead th, thead td'));
    const routeColumnIndex = headers.findIndex(headerCell => /route/i.test(headerCell.textContent ?? ''));
    if (routeColumnIndex === -1) {
      console.warn('[pending list] ROUTE_HEADER_MISSING: falling back to column 6');
      return 5;
    }
    return routeColumnIndex;
  }

  function parseRows(pendingDocument) {
    const routeColumnIndex = findRouteIndex(pendingDocument);
    return Array.from(pendingDocument.querySelectorAll('tbody tr')).flatMap(pendingRow => {
      const cells  = pendingRow.querySelectorAll('td');
      const link = cells[1]?.querySelector('a');
      if (!link) {
        if (mode === 'pending_review') reviewFailure('LIST_ROW_FORMAT');
        return [];
      }
      let selectionMatch = (link.getAttribute('href') ?? '').match(/chooseItem\('([^']+)'\s*,\s*'([^']+)'\)/);
      if(mode==='pending_review') {
        const exact=(link.getAttribute('href') ?? '').match(/chooseItem\(\s*(['"])(\d+)\1\s*,\s*(['"])(PopUp)\3\s*\)/);
        selectionMatch=exact?[exact[0],exact[2],exact[4]]:null;
      }
      if (!selectionMatch) {
        if (mode === 'pending_review') reviewFailure('LIST_ROW_FORMAT');
        return [];
      }
      const displayedNumber=link.textContent.trim();
      const consNumber=mode==='pending_review' && /^\d{8}$/.test(displayedNumber)?`0${displayedNumber}`:displayedNumber;
      return [{ consNumber, consId: selectionMatch[1], type: selectionMatch[2],
                route: cells[routeColumnIndex]?.textContent.trim().toLowerCase() ?? '' }];
    });
  }

  async function fetchPendingList() {
    const url = getPendingListUrl();
    if (!url) return [];
    const rows = parseRows(await fetchDoc(url));
    console.log(`[pending list] ${rows.length} row(s) parsed`);
    return rows;
  }

  // ── Consignment detail ─────────────────────────────────────────────────────────

  async function fetchConsignment(consId, type = 'PopUp') {
    const { session, uid } = getSessionParams();
    return fetchDoc(
      `/scripts/cgiip.exe/WService=wsInterlink/woConsignmentDetails.p` +
      `?session=${encodeURIComponent(session)}&Mode=CS&UID=${encodeURIComponent(uid)}` +
      `&Type=${encodeURIComponent(type)}&ConsId=${encodeURIComponent(consId)}`
    );
  }

  async function getNotes(consignmentDocument) {
    for (const script of consignmentDocument.querySelectorAll('script')) {
      const text = script.textContent ?? '';
      let url = text.match(/ConsignmentsNotes['"]\s*\)\s*\.load\s*\(\s*['"]([^'"]+)['"]/)?.[1];
      // Real page (2026-11-06): urlConNotes = '<base>ConsId=' + consReq + '&rnd=' + my_num + '&UID=…'.
      if (!url && /ConsignmentsNotes['"]\s*\)\s*\.load\s*\(\s*urlConNotes\s*\)/.test(text)) {
        const parts = /urlConNotes\s*=\s*'([^']*woConsignmentsNotes\.p[^']*)'\s*\+\s*consReq\s*\+\s*'([^']*)'\s*\+\s*my_num\s*\+\s*'([^']*)'/.exec(text);
        const consReq = /consReq\s*=\s*'(\d{1,32})'/.exec(text)?.[1];
        if (parts && consReq) url = `${parts[1]}${consReq}${parts[2]}${Math.random()}${parts[3]}`;
      }
      if (!url) continue;
      const notesDocument = await fetchDoc(url);
      const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
      // Each note is a form row: date, time, author, depot, then the note text.
      const rows = Array.from(notesDocument.querySelectorAll('.form-row')).map(row => clean(row.textContent)).filter(Boolean);
      if (rows.length) return rows;
      // Match complete note cells, not a substring in arbitrary/negated prose.
      const cells = Array.from(notesDocument.querySelectorAll('td')).map(cell => clean(cell.textContent));
      return cells.length ? cells : [clean(notesDocument.body?.textContent)];
    }
    return [];
  }

  function readSenderAccount(consignmentDocument) {
    const labels = [...consignmentDocument.querySelectorAll('label[for="account-no"]')];
    const accountMatch = labels.length === 1
      // Observed depot field: Account No. + account + NBSP separator + company.
      // Do not collapse that separator: an empty account must not become the company.
      && /^Account No\.[ \t\r\n]*([A-Z0-9]{1,16})[ \t\r\n]*\u00a0/.exec(String(labels[0].parentElement?.textContent ?? '').trim());
    return accountMatch ? accountMatch[1] : null;
  }

  function evaluateSender(account) {
    if (!account) return {action:'REVIEW',reason:'Sender account unavailable or ambiguous; manual review required',category:'unknown-sender'};
    const protectedSender = senderPolicy.senders.find(sender => sender.account === account);
    return protectedSender ? {action:'SKIP',reason:`Protected ${protectedSender.category} shipment; date unchanged`,
      category:protectedSender.category} : null;
  }

  async function readEligibility(consignment) {
    const consignmentDocument = await fetchConsignment(consignment.consId, consignment.type);
    // The zero prefix is the existing explicit marker for a legacy 8-digit
    // number. No suffix/approximate match may join another series' scan history.
    const expectedNumber = consignment.consNumber.replace(/^0(?=\d{8}$)/, '');
    const actualNumber = consignmentDocument.getElementById('hiddenConsBarcodeValue')?.value ?? '';
    let actualId = consignmentDocument.getElementById('hiddenConsIdValue')?.value
      || consignmentDocument.querySelector('input[name="ConsId" i]')?.value;
    if (!actualId) {
      const ids = new Set();
      for (const element of consignmentDocument.querySelectorAll('[href*="ConsId="], [action*="ConsId="]')) {
        const raw = element.getAttribute('href') || element.getAttribute('action') || '';
        const id = new URLSearchParams(raw.split('?')[1] ?? '').get('ConsId');
        if (id) ids.add(id);
      }
      if (ids.size === 1) actualId = [...ids][0];
    }
    if (actualNumber !== expectedNumber || actualId !== consignment.consId) {
      throw new Error('Consignment identity mismatch; manual review required');
    }
    const status = normalize(consignmentDocument.querySelectorAll('h1 b')[1]?.textContent).toUpperCase();
    if (!status) throw new Error('Status not found — depot page structure may have changed');
    if (mode !== 'pending_review') {
      const protection = evaluateSender(readSenderAccount(consignmentDocument));
      if (protection) return {status,...protection};
    }
    let notes = [], scans = [];
    if (mode !== 'pending_review' && status === STATUS.GOODS_HELD) notes = await getNotes(consignmentDocument);
    if (mode === 'pending_review' || [STATUS.PENDING, STATUS.OFD, STATUS.DELIVERED].includes(status)) {
      const { session, uid } = getSessionParams();
      const scanDocument = await fetchDoc(`/scripts/cgiip.exe/WService=wsInterlink/woScanningHistoryList.p`
        + `?session=${encodeURIComponent(session)}&form=theForm&ConsBarcode=${encodeURIComponent(actualNumber)}&UID=${encodeURIComponent(uid)}`);
      if (!scanDocument.getElementById('MAINTABLE')) throw new Error('Scan history unavailable or malformed');
      const rows = Array.from(scanDocument.querySelectorAll('#MAINTABLE tbody tr'));
      if (rows.length > 1000) throw new Error('Scan history unavailable or malformed');
      scans = rows.flatMap(row => {
        const cells = row.querySelectorAll('td');
        if (cells.length < 12) throw new Error('Scan history unavailable or malformed');
        const text = cell => cell.textContent?.trim() ?? '';
        const parcel = text(cells[7]);
        // Owner: Par #0 is administrative, outside physical-parcel checks.
        // Skip it before reading its name or timestamp (including malformed ones).
        if (parcel === '0') return [];
        // textContent does not insert whitespace for <br> in detached depot HTML.
        // Fixed date width permits an unambiguous adjacent date/time boundary.
        const stamp = /^(\d{2}\/\d{2}\/\d{4})\s*(\d{2}:\d{2}(?::\d{2})?)$/.exec(text(cells[4]));
        const scanNotes=cells[10].getAttribute('title')?.trim() || text(cells[10]);
        const field=label=>new RegExp(`(?:^|[,|]\\s*)${label}:\\s*([^,|]+)`,'i').exec(scanNotes)?.[1]?.trim() ?? '';
        const safeField=value=>/^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,23}$/.test(value)?value:'';
        return [{ parcel, ...(mode === 'pending_review' && {depot:text(cells[2]),bay:safeField(field('Bay')),sequence:safeField(field('Sequence'))}), route: text(cells[1]), type: cells[3].getAttribute('title')?.trim() || text(cells[3]),
          date: stamp?.[1] ?? '', time: stamp?.[2] ?? '' }];
      });
    }
    if (mode === 'pending_review') {
      // No observed empty-notes marker exists in the source contract yet.
      // Even blank HTTP200 HTML must not prove absence of customer constraints.
      const deliveryConstraint = status === STATUS.GOODS_HELD ? {kind:'held'} : {kind:'unknown'};
      return {status,scans,deliveryConstraint,checkedAt:new Date().toISOString()};
    }
    return { status, ...classify(status, notes, scans, plan.today), category:null };
  }

  // ── Actions ────────────────────────────────────────────────────────────────────

  async function submitReschedule(consId, tomorrowInput, recheck, progress) {
    const { session } = getSessionParams();
    const formUrl = `/scripts/cgiip.exe/WService=wsInterlink/woRearrangeConsignment.p` +
      `?session=${encodeURIComponent(session)}&ConsId=${encodeURIComponent(consId)}`;

    progress('FORM', 'Loading date form');
    const formDoc = await fetchDoc(formUrl);
    const form    = formDoc.querySelector('form');
    if (!form) {
      throw new Error('Reschedule form not found');
    }

    const actionUrl = sameOrigin(form.getAttribute('action') ?? formUrl);

    // Reconcile before writing: after a lost response the depot may already hold
    // the target date. An untouched form shows today (owner-verified), and the
    // target is always a later day, so a default can never be mistaken for done.
    const currentDate = Array.from(form.elements ?? [])
      .find(formElement => formElement?.name === 'arranged-date' && !formElement.disabled)?.value?.trim();
    if (currentDate === tomorrowInput) return { already: true };


    // Echo every field back exactly as the server filled it — a field we omit
    // may be stored empty, and the date is the only thing we may change.
    const body = new URLSearchParams();
    for (const formElement of form.elements) {
      if (!formElement.name || formElement.disabled) continue;
      if (formElement.type === 'submit' || formElement.type === 'button' || formElement.type === 'reset') continue;
      if ((formElement.type === 'radio' || formElement.type === 'checkbox') && !formElement.checked) continue;
      body.append(formElement.name, formElement.value);
    }
    // Overrides mirror a real Save recorded from the depot UI: the hidden
    // `action` field carries the verb, and the page leaves arranged-cancel out
    // unless you pick "Cancel delivery".
    body.set('action', 'Save');
    body.set('arranged-by', 'customer');
    body.set('arrange', '1');
    body.set('arranged-date', tomorrowInput);
    body.set('btnSave', 'Save');
    body.delete('arranged-cancel');

    assertCalendarPlan();
    progress('RECHECK', 'Checking fresh identity and eligibility before Save');
    const freshEligibility = await recheck();
    if (freshEligibility.category !== null) return {blockedEligibility:freshEligibility};
    if (freshEligibility.action !== 'CHANGE_DATE') throw new Error('Eligibility changed before save; manual review required');
    assertCalendarPlan();
    progress('SAVE', 'POST date form; waiting for server confirmation');
    let response;
    try {
      response = await fetch(actionUrl, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
    } catch {
      // The request may have reached the depot; never call this a failure or a rollback.
      throw new Error('Reschedule outcome uncertain; check the depot before retrying');
    }
    if (!response.ok) throw new Error(`Reschedule POST returned HTTP ${response.status}`);

    const responseText = await response.text();
    const resultDocument = new DOMParser().parseFromString(responseText, 'text/html');

    const errorElement = resultDocument.querySelector('.panel-danger p, #panel-error p, .alert-danger p, .alert-danger, .error p');
    const errorMessage = errorElement?.textContent.trim();
    if (errorMessage) throw new Error('Reschedule rejected by server');

    const successElement = resultDocument.querySelector('.panel-success p, #panel-success p, .alert-success p, .success p');
    if (successElement) return successElement.textContent.trim();

    // The depot answers with the form again, so the date it now holds is the
    // honest confirmation — this system may have no success banner at all.
    const savedDate = resultDocument.querySelector('[name="arranged-date"]')?.getAttribute('value');
    if (savedDate === tomorrowInput) return `arranged-date is now ${savedDate}`;

    throw new Error(`Reschedule: server did not confirm. See console for details.`);
  }

  // ── Process loop ───────────────────────────────────────────────────────────────

  async function processPackages(packages, arrangedDate) {
    const counts = {changed:0,skipped:0,review:0,errors:0,eligible:0};
    const results = [];
    const protectedSkipped = {food:0,pharma:0};

    // Count each final outcome once, whether decided initially or before Save.
    // Category is internal; keep the existing public result/queue shape unchanged.
    function recordResult(result, category = null) {
      switch (result.action) {
        case 'CHANGE_DATE':
          counts.eligible++;
          if (!dryRun) counts.changed++;
          break;
        case 'REVIEW': counts.review++; break;
        case 'ERROR': counts.errors++; break;
        default: counts.skipped++;
      }
      if (result.action === 'SKIP' && (category === 'food' || category === 'pharma')) protectedSkipped[category]++;
      results.push(result);
    }

    for (const [index, consignment] of packages.entries()) {
      try { assertCalendarPlan(); } catch {
        for(const remaining of packages.slice(index))recordResult({consNumber:remaining.consNumber,consId:remaining.consId,
          status:'ERROR',action:'ERROR',reason:'Not processed: policy, date or execution plan expired; start a fresh operation'});
        break;
      }
      // Owner-approved public con_id on outcomes only. Internal ConsId, raw status,
      // Notes, session URL and form/server bodies stay out of diagnostics.
      const prefix = `[DPD reschedule] [${index + 1}/${packages.length}]`;
      const number = /^\d{8,9}$|^\d{14}$/.test(String(consignment.consNumber ?? '')) ? String(consignment.consNumber) : 'unknown con_id';
      const outcome = label => `${number} → ${label}`;
      const progress = (phase, message) => {
        const label = { SAVED: '✅ Rescheduled', WOULD_CHANGE: '🔎 Would reschedule', SKIPPED: '⏭️ Skipped' }[phase];
        console.log(`${prefix} ${phase} | ${label ? `${outcome(label)} | ` : ''}${message}`);
      };
      try {
        progress('CHECK', 'Reading current status and parcel evidence');
        const initial = await readEligibility(consignment);
        const checkedAt = new Date().toISOString();
        const { status } = initial;
        let { reason, action, category } = initial;
        if (action === 'CHANGE_DATE') {
          if (!dryRun) {
            assertCalendarPlan();
            const saved = await submitReschedule(consignment.consId, arrangedDate,
              () => readEligibility(consignment), progress);
            if (saved?.blockedEligibility) {
              ({action,reason,category} = saved.blockedEligibility);
              progress(action === 'REVIEW' ? 'REVIEW' : 'SKIPPED',reason);
            } else if (saved?.already) {
              action = 'SKIP';
              reason = 'Already arranged for the target date; nothing sent';
              progress('SKIPPED', reason);
            } else {
              progress('SAVED', 'Date change confirmed by server');
            }
          } else {
            progress('WOULD_CHANGE', reason);
          }
        } else if (action === 'REVIEW') {
          console.warn(`${prefix} REVIEW | ${outcome('⚠️ Review required')} | ${reason}`);
        } else {
          progress('SKIPPED', reason);
        }
        recordResult({ consNumber: consignment.consNumber, consId: consignment.consId, status, action, reason, checkedAt }, category);
      } catch (caughtError) {
        console.error(`${prefix} ERROR | ${outcome('❌ Error')} | ${safeFailure(caughtError, 'Reschedule failed')}`);
        recordResult({ consNumber: consignment.consNumber, consId: consignment.consId, status: 'ERROR', action: 'ERROR', reason: safeFailure(caughtError, 'Reschedule failed') });
      }
    }
    const {eligible,...totals} = counts;
    return { ...totals, protectedSkipped, results, ...(dryRun && { eligible }) };
  }

  // ── Entry point ────────────────────────────────────────────────────────────────

  let ownsLock = false;
  try {

    if (!isDepotPage()) throw new Error('Not the correct depot page (unexpected origin)');
    if (!['cad', 'labels', 'manual', 'pending_review'].includes(mode)) throw new Error('Unsupported depot mode');
    if (mode === 'pending_review') {
      const currentReviewDay = () => new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Dublin'}).format(new Date());
      const startedDay = currentReviewDay();
      if (window.__dpdAssistanceRescheduleLock) throw new Error('Another reschedule is already running in this tab');
      const depotNumbers = [...document.querySelectorAll('#menubar ul#depot > li')]
        .map(menuItem => menuItem.textContent.trim().match(/^Depot\s+(\d{1,4})$/i))
        .filter(Boolean)
        .map(match => match[1]);
      if (depotNumbers.length !== 1) throw new Error('Review depot identity unavailable');
      const depots = depotNumbers;
      reviewStage = 'LINK';
      const pendingUrls = getMyDepotPendingUrls();
      reviewStage = 'LIST';
      const pendingRows = [];
      for (const pendingUrl of pendingUrls) {
        const sourceRows = parseRows(await fetchDoc(pendingUrl));
        // A blank/login response is not evidence that this part of Pending is empty.
        if (!sourceRows.length) reviewFailure('LIST_EMPTY_UNVERIFIED');
        pendingRows.push(...sourceRows);
      }
      if (pendingRows.length > 5000) reviewFailure('LIST_ROW_LIMIT');
      if (pendingRows.some(row => !/^\d{9}$/.test(row.consNumber) || !/^\d+$/.test(row.consId))) reviewFailure('LIST_IDENTITY');
      const targetsById = new Map();
      for (const row of pendingRows) {
        const previous = targetsById.get(row.consId);
        if (previous && previous.consNumber !== row.consNumber) reviewFailure('LIST_IDENTITY_CONFLICT');
        targetsById.set(row.consId,row);
      }
      reviewStage = 'HISTORY';
      const reviewRows = [];
      let scanCount = 0;
      for (const target of targetsById.values()) {
        if (window.__dpdAssistanceRescheduleLock || currentReviewDay() !== startedDay) break;
        if (reviewRows.length >= 500 || scanCount >= 10000 || Date.now() >= reviewDeadline) break;
        try {
          const evidence = await readEligibility(target);
          if (scanCount + evidence.scans.length > 10000) break;
          scanCount += evidence.scans.length;
          reviewRows.push({consNumber:target.consNumber,...evidence});
        } catch { reviewRows.push({consNumber:target.consNumber,error:'SOURCE_UNAVAILABLE'}); }
      }
      if (currentReviewDay() !== startedDay) throw new Error('Review crossed Irish midnight; repeat the read-only review');
      return {pendingReviewSource:{version:1,depot:depots[0],total:targetsById.size,rows:reviewRows,checkedAt:new Date().toISOString()}};
    }
    // One live writer per tab: popup and Discord can inject into the same page.
    if (!dryRun) {
      if (window.__dpdAssistanceRescheduleLock) throw new Error('Another reschedule is already running in this tab');
      window.__dpdAssistanceRescheduleLock = true;
      ownsLock = true;
    }
    const protectedAccounts = new Set();
    if (senderPolicy?.version !== 2 || !Array.isArray(senderPolicy.senders) || senderPolicy.senders.length > 10
      || senderPolicy.senders.some(sender => {
        if (!/^[A-Z0-9]{1,16}$/.test(sender?.account ?? '') || !['food','pharma'].includes(sender.category)
          || protectedAccounts.has(sender.account)) return true;
        protectedAccounts.add(sender.account); return false;
      })) throw new Error('Sender protection policy missing or invalid; update the extension');
    console.log(`[DPD reschedule] START | mode=${mode} | ${dryRun ? 'DRY RUN' : 'LIVE'}`);
    assertCalendarPlan();
    const arrangedDate = plan.targetDate.split('-').reverse().join('/');
    console.log(`[DPD reschedule] TARGET_DATE | ${arrangedDate} | Europe/Dublin`);
    const allRows = mode === 'cad' ? await fetchPendingList() : [];
    const exactTargets = Array.isArray(targets) ? targets : [];
    const packages = mode === 'cad'
      ? Array.from(new Map(allRows.filter(row => /^\d{9}$/.test(row.consNumber) && /^\d+$/.test(row.consId)).map(row => [row.consId, row])).values())
      : Array.from(new Map(exactTargets.flatMap((target) => {
        const consNumber = String(target?.consNumber ?? '').trim();
        const consId = String(target?.consId ?? '').trim();
        if (!/^\d{9}$/.test(consNumber) || !/^\d+$/.test(consId)) return [];
        return [[consId, { consNumber, consId, type: 'PopUp' }]];
      })).values());

    console.log(`[DPD reschedule] TARGETS | ${packages.length} consignment(s)`);
    if (packages.length === 0) {
      let warning;
      if (mode === 'manual') {
        warning = 'No exact verified parcel target was supplied.';
      } else if (mode === 'labels') {
        warning = 'No exact verified label targets were supplied.';
      } else if (allRows.length === 0) {
        warning = 'Pending list came back empty — the list page did not load or its layout changed.';
      } else if (mode === 'cad') {
        const routes = [...new Set(allRows.map(pendingRow => pendingRow.route))].filter(Boolean);
        warning = `No exact consignment targets among ${allRows.length} pending. Routes seen: ${routes.join(', ') || '(all blank)'}`;
      }
      console.warn('[DPD reschedule] NO_TARGETS | Nothing to process');
      console.log('[DPD reschedule] DONE | Checked: 0 | Changed: 0 | Skipped: 0 | Errors: 0');
      return { changed: 0, skipped: 0, errors: 0, warning };
    }

    const result = await processPackages(packages, arrangedDate);
    console.log(`[DPD reschedule] DONE | Checked: ${packages.length} | `
      + (dryRun ? `Eligible: ${result.eligible} | ` : '')
      + `Changed: ${result.changed} | Skipped: ${result.skipped} | Review: ${result.review} | Errors: ${result.errors}`);
    if (dryRun) {
      return {
        ...result,
        dryRun: true,
        count:  packages.length,
        packages: packages.map(({ consNumber, consId }) => ({ consNumber, consId })),
        date: arrangedDate,
        calendarVersion: plan.version,
        policyVersion: POLICY_VERSION,
        calendarTimeZone: plan.timeZone,
      };
    }

    return result;

  } catch (caughtError) {
    if (mode === 'pending_review') {
      if(reviewStage==='LIST')console.warn('[DPD pending review]',{stage:reviewStage,reason:reviewReason});
      return {__error:`PENDING_REVIEW_${reviewStage}`};
    }
    console.error('[DPD reschedule] FATAL |', safeFailure(caughtError));
    return { __error: safeFailure(caughtError) };
  } finally {
    if (ownsLock) window.__dpdAssistanceRescheduleLock = false;
  }
}
