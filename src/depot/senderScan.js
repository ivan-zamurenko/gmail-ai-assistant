/** Self-contained MAIN-world adapter. Reads only, never evaluates depot scripts. */
export async function depotSenderScan(accounts,progressNonce='',identitiesOnly=false,includePending=false) {
  let diagnostic = 'DASHBOARD';
  let stage='dashboard', accountIndex=0, itemIndex=0, httpStatus;
  // Self-contained for MAIN-world injection. Never log source/error objects or URLs.
  const reportFailure = scope => {
    try { console.warn('[DPD sender scan]',{scope,stage,reason:diagnostic,accountIndex,itemIndex,
      ...(httpStatus ? {httpStatus} : {})}); } catch { /* Diagnostics cannot stop the scan. */ }
  };
  const failure = () => {
    reportFailure('scan');
    // Keep the shared reschedule result contract; detail is local to the console.
    const transportReasons=['HTTP','TIMEOUT','NETWORK','SCAN_TIMEOUT','AUTH_REQUIRED','RESPONSE_FORMAT'];
    return {ok:false,code:'SENDER_SOURCE_UNAVAILABLE',diagnostic:transportReasons.includes(diagnostic)?'FETCH':diagnostic};
  };
  let ownsLock = false;
  let inspected=0,discovered=0;
  const progress=(stage,current,total)=>{if(progressNonce)window.__dpdSenderProgress={nonce:progressNonce,stage,current,total};};
  const startedAt = Date.now();
  const irishDay=value=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Dublin'}).format(new Date(value));
  const limitMs = 230000;
  const cleanText = element => (element?.textContent ?? '').replace(/\s+/g,' ').trim();
  const unavailable = (reason=diagnostic) => { diagnostic=reason; throw new Error('Sender source unavailable'); };
  try {
    const here = new URL(window.location.href);
    if (here.protocol !== 'http:' || !here.hostname.endsWith('.interlink.local') || here.username || here.password
      || !/\/woIndex\.p$/i.test(here.pathname) || !Array.isArray(accounts) || (!accounts.length && !includePending) || accounts.length > 10
      || accounts.some(account => typeof account !== 'string' || !/^[A-Z0-9]{1,16}$/.test(account))
      || new Set(accounts).size !== accounts.length || window.__dpdAssistanceRescheduleLock) return failure();
    diagnostic='DEPOT';
    const depotNumbers = [...document.querySelectorAll('#menubar ul#depot > li')]
      .map(element => /^Depot\s+(\d{1,4})$/i.exec(cleanText(element))?.[1]).filter(Boolean);
    if (depotNumbers.length !== 1) return failure();
    window.__dpdAssistanceRescheduleLock = true; ownsLock = true;progress('depot-probe',0,accounts.length);
    diagnostic='CREDENTIALS';
    const scripts = [...document.querySelectorAll('script')].map(script => script.textContent ?? '').join('\n');
    const prefix = '/scripts/cgiip.exe/WService=wsInterlink/';
    function credentials(functionName,endpoint) {
      const start = scripts.indexOf(`function ${functionName}(`);
      if (start < 0) unavailable();
      const next = scripts.indexOf('\nfunction ',start+9);
      const body = scripts.slice(start,next < 0 ? start+12000 : next);
      const literal = body.match(new RegExp(`${endpoint.replace('.', '\\.')}\\?session=([^'"&\\s]+)`));
      const identifiers = [...new Set([...body.matchAll(/&UID=([^'"&\s]+)/g)].map(match=>match[1]))];
      if (!literal || identifiers.length !== 1 || /[<>]/.test(literal[1]+identifiers[0])) unavailable();
      return {session:decodeURIComponent(literal[1]),UID:decodeURIComponent(identifiers[0])};
    }
    const dashboardCredentials = credentials('loadDataCS','woCSDashBoard.p');
    const listCredentials = credentials('lookupConsignmentList','woConsignmentList.p');
    if (JSON.stringify(dashboardCredentials) !== JSON.stringify(listCredentials)) unavailable();
    const makeUrl = (endpoint,parameters) => {
      const url = new URL(prefix+endpoint,here.origin);
      for (const [key,value] of Object.entries({...dashboardCredentials,...parameters})) url.searchParams.set(key,value);
      return url;
    };
    async function readDocument(endpoint,parameters) {
      diagnostic='FETCH';httpStatus=undefined;
      stage=({'woCSDashBoard.p':'account-dashboard','woConsignmentList.p':'list','woConsignmentDetails.p':'detail','woScanningHistoryList.p':'history'})[endpoint];
      const maxBytes = identitiesOnly && endpoint === 'woConsignmentList.p' ? 12000000 : 2000000;
      if (Date.now()-startedAt > limitMs) unavailable('SCAN_TIMEOUT');
      const controller = new globalThis.AbortController();
      const timer = setTimeout(()=>controller.abort(),Math.min(10000,limitMs-(Date.now()-startedAt)));
      let reader;
      try {
        const response = await fetch(makeUrl(endpoint,parameters).href,{method:'GET',credentials:'include',redirect:'error',signal:controller.signal,cache:'no-store'});
        if (!response.ok) {httpStatus=response.status;unavailable('HTTP');}
        if (!response.headers.get('content-type')?.includes('text/html') || !response.body) unavailable('RESPONSE_FORMAT');
        if (Number(response.headers.get('content-length')) > maxBytes) unavailable('LIST_SIZE');
        const charset = /charset\s*=\s*["']?([^;\s"']+)/i.exec(response.headers.get('content-type'))?.[1] ?? 'utf-8';
        const decoder = new TextDecoder(charset); reader = response.body.getReader();
        let html = '', size = 0;
        while (true) {
          const chunk = await reader.read(); if (chunk.done) break;
          size += chunk.value.byteLength; if (size > maxBytes) unavailable('LIST_SIZE');
          html += decoder.decode(chunk.value,{stream:true});
        }
        html += decoder.decode();
        const parsed = new DOMParser().parseFromString(html,'text/html');
        if (parsed.querySelector('input[type="password"]')) unavailable('AUTH_REQUIRED');
        return parsed;
      } catch(error) {
        if(diagnostic==='FETCH')diagnostic=controller.signal.aborted || error?.name==='AbortError'?'TIMEOUT':'NETWORK';
        throw new Error('Sender source unavailable');
      } finally {clearTimeout(timer);controller.abort();if(reader)void reader.cancel().catch(()=>{});}
    }
    async function readLists(sourceRow,columns,{parentRow=false,includeAlerts=true}={}) {
      diagnostic='LIST_FORMAT';
      const sources = [];
      const mapping = {T:'Total',TA:'TotalAlert',P:'Pending',PA:'PendingAlert'};
      for (const [column,types] of columns) {
        const cell = sourceRow.cells[column];
        const counts = /^(\d{1,4})\s*\/\s*(\d{1,4})$/.exec(cleanText(cell));
        if (!counts) unavailable();
        // Exact account/parent membership is checked by the caller. A confirmed
        // 0/0 has no list to fetch; unused placeholder links need no RowNo.
        if (Number(counts[1]) === 0 && Number(counts[2]) === 0) continue;
        const links = [...cell.querySelectorAll('a')];
        const parsedLinks = links.map(link => ({link,match:/CL\(\s*['"](\d{1,32})['"]\s*,\s*['"]([A-Z]+)['"]\s*\)/.exec(link.getAttribute('href') ?? '')}));
        if (parsedLinks.some(value=>!types.includes(value.match?.[2]))) unavailable();
        for (const [position,type] of types.entries()) {
          if (!includeAlerts && position === 1) continue;
          const expected = Number(counts[position+1]);
          const matches = parsedLinks.filter(value=>value.match?.[2]===type);
          if (matches.length > 1 || (expected > 0 && matches.length !== 1)) unavailable();
          if (!matches.length) continue; // Account-child zeros are plain text.
          if (cleanText(matches[0].link) !== String(expected)) unavailable();
          const rowNumber = matches[0].match[1];
          if ((!parentRow && (expected === 0) !== (rowNumber === '0')) || expected > 5000) unavailable();
          if (expected) sources.push({expected,rowNumber,type:mapping[type]});
        }
      }
      const consignments = new Map(), numbers = new Map();
      for (const source of sources) {
        const list = await readDocument('woConsignmentList.p',{RowNo:source.rowNumber,Type:source.type,DashName:'Customer'});
        diagnostic='LIST_FORMAT';
        if (!list.getElementById('MAINTABLE')) unavailable();
        const rows = [...list.querySelectorAll('#MAINTABLE tbody tr')];
        if (rows.length !== source.expected) unavailable('LIST_COUNT');
        const sourceIds = new Set();
        for (const row of rows) {
          if (row.cells.length !== 10) unavailable();
          const links = [...row.cells[1].querySelectorAll('a')];
          if (links.length !== 1) unavailable();
          const displayedNumber = cleanText(links[0]);
          // Depot supplies the exact internal ID below. Use the existing legacy
          // zero marker for eight-digit list numbers, consistently across accounts.
          const consNumber = /^\d{8}$/.test(displayedNumber) ? `0${displayedNumber}` : displayedNumber;
          const consId = /chooseItem\(\s*['"](\d{1,32})['"]\s*,\s*['"]PopUp['"]\s*\)/.exec(links[0].getAttribute('href') ?? '')?.[1];
          if (!/^\d{9}(?:\d{5})?$/.test(consNumber) || !consId || sourceIds.has(consId)
            || (consignments.has(consId) && consignments.get(consId) !== consNumber)
            || (numbers.has(consNumber) && numbers.get(consNumber) !== consId)) unavailable();
          sourceIds.add(consId);consignments.set(consId,consNumber);numbers.set(consNumber,consId);
        }
      }
      if (consignments.size > 5000) unavailable();
      return consignments;
    }
    async function readAccount(account) {
      const dashboard = await readDocument('woCSDashBoard.p',{Index:'Customer',Page:'INDEX',FillByCS:account,rnd:String(Date.now())});
      diagnostic='ACCOUNT_FORMAT';
      const filter = dashboard.querySelector('#fillByCS'), mode = dashboard.querySelector('#viewNameCS');
      if ((filter && filter.value !== account) || (mode && mode.value !== 'Customer')) unavailable();
      const groups = [...dashboard.querySelectorAll('#MyDepot')];
      if (groups.length !== 1) unavailable();
      const accountRows = [...groups[0].querySelectorAll(':scope > #contentMyDepot > table > tbody > tr')];
      // Missing children alone are not proof of zero. Require a response-bound
      // account filter plus explicit zero totals, including protected alerts.
      if (accountRows.length === 0) {
        const filters = [...dashboard.querySelectorAll('#fillByCS')];
        const modes = [...dashboard.querySelectorAll('#viewNameCS')];
        const bodies = [...groups[0].querySelectorAll(':scope > #contentMyDepot > table > tbody')];
        const parents = [...dashboard.querySelectorAll('tr')].filter(row =>
          /^\+?\s*My Depot$/i.test(cleanText(row.cells[0])));
        if (filters.length !== 1 || filters[0].value !== account
          || modes.length !== 1 || modes[0].value !== 'Customer' || bodies.length !== 1
          || parents.length !== 1 || parents[0].cells.length !== 10
          || ![1,6].every(column => /^0\s*\/\s*0$/.test(cleanText(parents[0].cells[column])))) unavailable();
        await readLists(parents[0],[[6,['T','TA']],[1,['P','PA']]],{parentRow:true});
        return identitiesOnly ? {account,items:[]} : {account,total:0,items:[]};
      }
      // Populated fragments must demonstrate exact account membership.
      if (accountRows.length !== 1 || accountRows[0].cells.length !== 10
        || cleanText(accountRows[0].cells[0]).split(/\s+-\s+/)[0] !== account) unavailable();
      const consignments = await readLists(accountRows[0],[[6,['T','TA']],[1,['P','PA']]]);
      if(consignments.size>1000)unavailable('ACCOUNT_LIMIT');
      if(identitiesOnly)return {account,items:[...consignments].map(([consId,consNumber])=>({consId,consNumber}))};
      discovered+=consignments.size;progress('listing',inspected,discovered);
      const items = [];
      for (const [consId,consNumber] of consignments) {
        if (Date.now()-startedAt > limitMs-10000 || items.length >= 500) break;
        itemIndex=items.length+1;
        try {
          const detail = await readDocument('woConsignmentDetails.p',{Mode:'CS',Type:'PopUp',ConsId:consId});
          diagnostic='DETAIL_IDENTITY';
          const barcode = detail.getElementById('hiddenConsBarcodeValue')?.value;
          let actualId = detail.getElementById('hiddenConsIdValue')?.value || detail.querySelector('input[name="ConsId" i]')?.value;
          if (!actualId) {
            const ids = new Set([...detail.querySelectorAll('[href*="ConsId="], [action*="ConsId="]')].map(element =>
              new URLSearchParams((element.getAttribute('href') || element.getAttribute('action') || '').split('?')[1] ?? '').get('ConsId')).filter(Boolean));
            if(ids.size===1)actualId=[...ids][0];
          }
          if (barcode !== consNumber.replace(/^0(?=\d{8}$)/,'') || actualId !== consId) unavailable();
          const history = await readDocument('woScanningHistoryList.p',{form:'theForm',ConsBarcode:barcode});
          diagnostic='HISTORY_FORMAT';
          if (!history.getElementById('MAINTABLE')) unavailable();
          const historyRows = [...history.querySelectorAll('#MAINTABLE tbody tr')];
          if (!historyRows.length || historyRows.length > 1000) unavailable();
          const scans = historyRows.flatMap(row => {
            const cells = [...row.querySelectorAll('td')]; if (cells.length < 12) unavailable();
            const parcel = cleanText(cells[7]); if (parcel === '0') return [];
            const stamp = /^(\d{2}\/\d{2}\/\d{4})\s*(\d{2}:\d{2}(?::\d{2})?)$/.exec(cleanText(cells[4]));
            const notes = cells[10].getAttribute('title') || cleanText(cells[10]);
            const bay = /(?:^|[,|]\s*)Bay:\s*([^,|]+)/i.exec(notes)?.[1]?.trim() ?? '';
            const rawType = cells[3].getAttribute('title')?.trim() || cleanText(cells[3]);
            return [{parcel,depot:cleanText(cells[2]),route:cleanText(cells[1]),type:rawType.slice(0,48),date:stamp?.[1] ?? '',time:stamp?.[2] ?? '',
              bay:/^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,23}$/.test(bay)?bay:''}];
          });
          items.push({consNumber,scans});
        } catch {reportFailure('item');items.push({consNumber,error:true});}
        inspected++;progress('listing',inspected,discovered);
      }
      return {account,total:consignments.size,items};
    }
    let pending;
    if(includePending) {
      if(!identitiesOnly)unavailable();
      const dashboard=await readDocument('woCSDashBoard.p',{Index:'Customer',Page:'INDEX',FillByCS:'',rnd:String(Date.now())});
      diagnostic='PENDING_ROW';
      const rows=[...dashboard.querySelectorAll('tr')].filter(row=>/^\+?\s*My Depot$/i.test(cleanText(row.cells[0])) && row.cells.length===10);
      if(rows.length!==1)unavailable();
      const consignments=await readLists(rows[0],[[1,['P','PA']]],{parentRow:true,includeAlerts:false});
      pending=[...consignments].map(([consId,consNumber])=>({consId,consNumber}));
    }
    const results = [];
    for (const account of accounts) {
      accountIndex++;itemIndex=0;
      try {results.push(await readAccount(account));}
      catch {reportFailure('account');results.push({account,error:true});}
    }
    if(includePending && irishDay(startedAt)!==irishDay(Date.now()))unavailable();
    return {ok:true,source:{...(includePending?{version:1,pending}:{}),depot:depotNumbers[0],checkedAt:new Date(includePending?startedAt:Date.now()).toISOString(),accounts:results}};
  } catch {return failure();}
  finally {if(ownsLock)window.__dpdAssistanceRescheduleLock=false;if(progressNonce && window.__dpdSenderProgress?.nonce===progressNonce)delete window.__dpdSenderProgress;}
}
