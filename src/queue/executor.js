import { markMailRead } from '../gmail/readState.js';
import { validateMailMarkRead } from '../../shared/mailReadState.js';
import { readMailReply, sendMailReply } from '../gmail/replySend.js';
import { validateMailRead, validateMailSend } from '../../shared/mailReply.js';
import { rescheduleReadMessage } from '../../shared/rescheduleReadDiagnostics.js';
import { depotSenderScan } from '../depot/senderScan.js';
import { validateReschedulePolicy, validateExecutionPlan } from '../../shared/reschedulePolicy.js';
import { protectedSenderSummary } from '../../shared/rescheduleSummary.js';
import { runSenderScan } from '../depot/senderProgress.js';
import { projectSenderScan } from '../../shared/senderScan.js';
import { projectPendingReview } from '../depot/pendingReviewResult.js';
import { depotDriverRoutes } from '../depot/driverRoutes.js';
import { validateDriverSnapshot } from '../../shared/driverAssignments.js';
import { logRescheduleResult } from '../depot/rescheduleDiagnostics.js';
import { irishDay, manualDateMessage, prepareDepotArgs } from '../../shared/depotCalendar.js';
import { resultReport } from './resultDetails.js';
import { reportSelection } from '../depot/reportSelection.js';
/**
 * src/queue/executor.js
 * =====================
 * Turns a queue task into a depot action and back into a one-line result.
 *
 * This is the only place on the extension side that knows depot verbs. It reuses
 * the exact same depotMain and depotLookup the popup runs, so "reschedule" and
 * "find" mean one thing across the whole extension.
 *
 * Wired so far: /reschedule all, /reschedule parcel, and /find. Unsupported
 * modes answer honestly rather than failing in some obscure way.
 */

import { depotMain }       from '../depot/depotScript.js';
import { depotLookup }     from '../depot/lookup.js';
import { fetchPodImage, podFailureCode }   from '../depot/podImage.js';
import { isDepotUrl }      from '../depot/depotTarget.js';
import {
  applyRecoveryResult,
  loadRecoveryTargets,
} from '../depot/rescheduleRecovery.js';
import {
  COMMANDS, RESCHEDULE_MODE, STATUS, TASK_SCHEMA_VERSION,
} from './contract.js';
import { CONSTANTS }       from '../utils/constants.js';
import { safeErrorMessage } from '../utils/errors.js';
import { loadConfig }      from '../config/config.js';
import { createMailAuth } from '../auth/mailAuth.js';
import { checkInbox, readInboxPage, markHandled } from '../gmail/inbox.js';

const done  = (summary, details) => ({ status: STATUS.DONE,  summary, ...(typeof details === 'object' ? details : { details }) });
const error = (summary)          => ({ status: STATUS.ERROR, summary });

const ACTION_ICON = { CHANGE_DATE: '✅', SKIP: '⏭️', REVIEW: '⚠️', ERROR: '❌' };
const config = loadConfig();

async function findDepotTabs() {
  // The pattern query can return a tab that has since navigated; re-check each
  // URL with the same rule the popup uses before anything is injected.
  const tabs = (await chrome.tabs.query({ url: CONSTANTS.DEPOT_URL_PATTERN }))
    .filter((tab) => isDepotUrl(tab.url));
  // Chrome's Memory Saver discards idle background tabs; waking a discarded depot
  // tab forces a full page reload (10–40s), which is the bulk of a slow /find.
  // Pinning them keeps the renderer alive so later tasks inject instantly.
  await Promise.all(tabs.map((tab) =>
    chrome.tabs.update(tab.id, { autoDiscardable: false }).catch(() => {})));
  return tabs;
}

/** The same per-parcel detail the depot console shows, rendered for Discord. */
function detailsFor(depotResult) {
  if (depotResult.dryRun && !depotResult.results) {
    const lines = (depotResult.packages ?? []).map((consignment) => `${String(consignment.consNumber).padEnd(11)} ${consignment.consId}`);
    return resultReport(lines);
  }
  const lines = (depotResult.results ?? []).map((parcelResult) =>
    `${String(parcelResult.consNumber).padEnd(11)} ${ACTION_ICON[parcelResult.action] ?? '•'} ${parcelResult.action}` +
    (parcelResult.status ? ` (${parcelResult.status})` : '') + (parcelResult.reason ? ` — ${parcelResult.reason}` : ''));
  return resultReport(lines);
}

/** Mirrors the popup's showDepotResult, condensed to one Discord line. */
function summarize(depotResult) {
  // Order matters: an empty scan returns a warning with no count, so it must be
  // checked before the dry-run line that reads depotResult.count.
  if (depotResult.warning) return depotResult.warning;
  if (depotResult.dryRun)  return `Dry run: checked ${depotResult.count} batches` + (Number.isInteger(depotResult.eligible)
    ? ` | Eligible: ${depotResult.eligible} | Skipped: ${depotResult.skipped} | Review: ${depotResult.review ?? 0} | Errors: ${depotResult.errors}${protectedSenderSummary(depotResult)}` : '')
    + (depotResult.date ? ` | Date: ${depotResult.date} (${depotResult.calendarTimeZone}; ${depotResult.calendarVersion})` : '');
  return `Done — Changed: ${depotResult.changed} | Skipped: ${depotResult.skipped} | Review: ${depotResult.review ?? 0} | Errors: ${depotResult.errors}${protectedSenderSummary(depotResult)}`;
}

/**
 * Runs an injected depot function across the open depot tabs and returns the
 * first real result.
 *
 * A tab can match by URL yet be the wrong one: its frame may be an error page
 * (throws on inject), or it may be a depot page that is not the one we need
 * (the depot script says so). The popup avoids this by running on the tab the
 * user is looking at; the queue has no active tab, so it tries each depot tab
 * until one actually answers. `classify` turns a raw result into a verdict:
 * `{ ok, value }` to accept, `{ wrongPage, reason }` to try the next tab, or
 * `{ reason }` for a genuine depot error that should stop the search.
 */
const UNCERTAIN = 'Change result unconfirmed. Check the depot before retrying [uncertain-write]';

async function runInDepotTabs(func, args, classify, mutation = false) {
  const tabs = await findDepotTabs();
  if (!tabs.length) return { reason: 'Open the depot tab and sign in' };

  let lastReason = null;
  const tabDiagnostics = []; // per-tab inject cost — a discarded/frozen tab is slow to wake

  for (const tab of tabs) {
    let injectionResult;
    const injectionStartedAt = Date.now();
    try {
      const [injection] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func,
        args,
        // The depot rejects POSTs from an isolated world; MAIN makes them
        // ordinary page requests, exactly like running the snippet in the console.
        world:  'MAIN',
      });
      injectionResult = injection?.result;
    } catch (caughtError) {
      if (mutation) return { reason: UNCERTAIN };
      const safeMessage = safeErrorMessage(caughtError, 'Depot injection failed');
      tabDiagnostics.push({ id: tab.id, discarded: tab.discarded, ms: Date.now() - injectionStartedAt, err: safeMessage });
      lastReason = /error page/i.test(caughtError?.message ?? '')
        ? 'The depot tab shows an error — refresh it (F5), check the depot network and sign in'
        : `Cannot access the depot tab — ${safeMessage}`;
      continue;
    }
    tabDiagnostics.push({ id: tab.id, discarded: tab.discarded, ms: Date.now() - injectionStartedAt });

    if (mutation && !injectionResult) return { reason: UNCERTAIN };
    const verdict = classify(injectionResult);
    if (verdict.wrongPage) { lastReason = verdict.reason; continue; }
    if (verdict.ok && verdict.value && typeof verdict.value === 'object') verdict.value._diag = tabDiagnostics;
    return verdict.ok ? { result: verdict.value } : { reason: verdict.reason };
  }

  return { reason: lastReason ?? 'No usable depot tab found' };
}

// depotMain reports a wrong page through __error; only these mean "try elsewhere".
const WRONG_PAGE = /trigger link not found|correct depot page/i;

function classifyDepot(depotResult) {
  if (!depotResult) return { wrongPage: true, reason: 'Depot script returned no result — are you on the depot page?' };
  if (depotResult.__error) {
    return WRONG_PAGE.test(depotResult.__error)
      ? { wrongPage: true, reason: depotResult.__error }
      : { ok: false, reason: depotResult.__error };
  }
  return { ok: true, value: depotResult };
}

// depotLookup returns one result per query; only a missing search box means the
// tab is wrong. "0 matches" / "no scans" are honest answers, not wrong pages.
function classifyLookup(lookupResults) {
  if (!Array.isArray(lookupResults) || !lookupResults.length) {
    return { wrongPage: true, reason: 'Depot lookup returned no result — are you on the depot page?' };
  }
  const [lookupResult] = lookupResults;
  if (!lookupResult.ok && /depot page/i.test(lookupResult.reason ?? '')) return { wrongPage: true, reason: lookupResult.reason };
  return { ok: true, value: lookupResult };
}

const injectDepot = async (args) => {
  let prepared;
  try { prepared = prepareDepotArgs(args); }
  catch (caughtError) { return { reason: safeErrorMessage(caughtError, 'Calendar preparation failed') }; }
  const response = await runInDepotTabs(depotMain, [prepared], classifyDepot, args.dryRun === false);
  logRescheduleResult(response.result ?? { __error: response.reason });
  return response;
};
const injectLookup = (conId, options) => runInDepotTabs(
  depotLookup,
  options ? [[String(conId)], options] : [[String(conId)]],
  classifyLookup,
);

/** Internal offscreen bridge: exact depot lookup for a decoded label number. */
export async function lookupLabelTarget(conId) {
  if (typeof conId !== 'string' || !/^\d{9}$/.test(conId)) {
    return { reason: 'Invalid label number' };
  }
  return injectLookup(conId, { identityOnly: true });
}

/** Internal offscreen bridge: apply the shared label reschedule rules. */
export async function rescheduleLabelTargets({ dryRun, targets, senderPolicy }) {
  if (typeof dryRun !== 'boolean' || !Array.isArray(targets)) {
    return { reason: 'Invalid label reschedule batch' };
  }
  return injectDepot({ dryRun, mode: 'labels', targets, senderPolicy });
}

async function runPlannedBatch(dryRun,senderPolicy,executionPlan) {
  const excluded=executionPlan.protectedSkipped.food+executionPlan.protectedSkipped.pharma;
  if(!executionPlan.targets.length)return done(`No unprotected Pending consignments to reschedule${protectedSenderSummary(executionPlan)}`);
  const { result: depotResult, reason } = await injectDepot({ dryRun, mode: 'labels', targets:executionPlan.targets, senderPolicy, executionPlan });
  if (reason) return error(reason);
  for(const category of ['food','pharma']) {
    depotResult.protectedSkipped ??= {food:0,pharma:0};
    depotResult.protectedSkipped[category]+=executionPlan.protectedSkipped[category];
  }
  depotResult.skipped=(depotResult.skipped??0)+excluded;
  if(Number.isInteger(depotResult.count))depotResult.count+=excluded;
  return done(summarize(depotResult), detailsFor(depotResult));
}

const manualDateError = manualDateMessage;

async function runParcel({ conId, newDate, dryRun, senderPolicy }) {
  const { result: lookup, reason: lookupReason } = await injectLookup(conId);
  if (lookupReason) return error(lookupReason);
  // Only one confirmed consignment may continue; "no scans" still carries a number.
  if (!lookup?.ok || !lookup.consNumber) return error(findFailure(lookup ?? {}));
  if (!lookup.consId) return error('Depot lookup did not return an exact internal ConsId');

  const targetNumber = /^0\d{8}$/.test(conId) ? conId : lookup.consNumber;
  const { result: depotResult, reason } = await injectDepot({
    dryRun,
    mode: 'manual', senderPolicy,
    date: newDate,
    targets: [{ consNumber: targetNumber, consId: lookup.consId, type: 'PopUp' }],
  });
  if (reason) return error(reason);
  return done(`${summarize(depotResult)} | Date: ${newDate}`, detailsFor(depotResult));
}

async function runRetry(dryRun,senderPolicy) {
  const expectedDay = irishDay();
  const targets = await loadRecoveryTargets(chrome.storage.local);
  if (targets.length === 0) {
    return done('No server errors from today’s Scan Drive Labels');
  }

  const { result: depotResult, reason } = await injectDepot({ dryRun, mode: 'labels', targets, expectedDay, senderPolicy });
  if (reason) return error(`${reason} | ${targets.length} parcels retained for retry`);

  if (dryRun) {
    return done(`${summarize(depotResult)} | Saved for retry: ${targets.length}`, detailsFor(depotResult));
  }

  const remaining = await applyRecoveryResult(chrome.storage.local, depotResult);
  return done(`${summarize(depotResult)} | Remaining for retry: ${remaining.length}`, detailsFor(depotResult));
}

// ── Find one consignment ───────────────────────────────────────────────────────

/** Turns a lookup miss into a plain-English one-liner for Discord. */
function findFailure(lookupResult) {
  const consignmentNumber = lookupResult.consNumber || lookupResult.query;
  if (/no scans/i.test(lookupResult.reason))       return `${consignmentNumber} — no scans yet (parcel hasn't moved)`;
  if (/^\d+ matches$/i.test(lookupResult.reason)) {
    const [matchCount] = lookupResult.reason.split(' ');
    return Number(matchCount) === 0
      ? `${consignmentNumber} — not found`
      : `${consignmentNumber} — ambiguous: ${matchCount} matches, use the full number`;
  }
  return `${consignmentNumber} — ${lookupResult.reason}`;
}

async function runFind(args) {
  const conId = args?.conId;
  if (!conId) return error('Consignment number is missing');

  const { result: lookupResult, reason } = await injectLookup(conId);
  if (reason)  return error(reason);
  if (!lookupResult.ok) return error(findFailure(lookupResult));

  // Operator find needs scan facts only; POD stays in the driver report flow.
  return projectFindResult(lookupResult);
}

/** Report selection is read-only; chosen tuples are rechecked against fresh depot scans. */
async function runReport(args) {
  const { result: lookupResult, reason } = await injectLookup(args.conId);
  if (reason) return error(reason);
  if (!lookupResult?.ok) return error(findFailure(lookupResult));
  const selected = reportSelection(lookupResult.scans, args.selection);
  if (selected.error) return error(selected.error);
  if (selected.candidates) return { status: STATUS.DONE, parcel: { report: {
    version: 1, state: 'choose', consNumber: args.conId, candidates: selected.candidates,
  } } };
  const event = selected.event;
  const podResult = event.type === 'Delivered' && event.eventId
    ? await fetchPodImage(event.eventId, config.podAuth) : null;
  if (podResult?.error) console.warn('[report] POD_UNAVAILABLE', podFailureCode(podResult.error));
  // Preserve the complete approved address. Oversized values require manual review,
  // never a silently shortened destination. Arbitrary depot fields stay local.
  const sourceAddress = lookupResult.address && typeof lookupResult.address === 'object' ? lookupResult.address : {};
  const address = {};
  for (const key of ['contact', 'company', 'town', 'county', 'postCode', 'mobile']) {
    const value = sourceAddress[key];
    if (value != null && (typeof value !== 'string' || value.length > 1000)) return error('Report address unavailable; manual review required.');
    address[key] = value ?? '';
  }
  const lines = sourceAddress.lines ?? [];
  if (!Array.isArray(lines) || lines.length > 10 || lines.some(line => typeof line !== 'string' || line.length > 1000)) {
    return error('Report address unavailable; manual review required.');
  }
  address.lines = lines;
  if (sourceAddress.truncated === true) address.truncated = true;
  if (event.signature != null && (typeof event.signature !== 'string' || event.signature.length > 1000)) {
    return error('Report signature unavailable; manual review required.');
  }
  const podBody = podResult?.image?.body;
  const pod = typeof podBody === 'string' && podBody.length <= 700000 && /^[A-Za-z0-9+/=]+$/.test(podBody)
    ? { mime: 'image/jpeg', body: podBody } : null;
  const coords = event.coords;
  const validCoords = coords && Number.isFinite(coords.lat) && Math.abs(coords.lat) <= 90
    && Number.isFinite(coords.lng) && Math.abs(coords.lng) <= 180;
  return { status: STATUS.DONE, parcel: {
    ...(pod && { pod }),
    report: { version: 1, state: 'ready', consNumber: args.conId,
      address,
      event: { parcel: String(Number(event.parcel)), type: event.type, date: event.date, time: event.time,
        route: /^[A-Za-z0-9]{1,6}$/.test(event.route ?? '') ? event.route : '',
        depot: /^\d{1,4}$/.test(event.depot ?? '') ? event.depot : '',
        signature: event.type === 'Delivered' ? event.signature ?? '' : '',
        coords: validCoords ? { lat: coords.lat, lng: coords.lng } : null },
    },
  } };
}

/** Explicit outbound parcel contract; no depot/session objects cross this boundary. */
export function projectFindResult(lookupResult, podBody = '') {
  // /find is an administrator-only, ephemeral operational card. Keep the payload
  // structured and bounded; arbitrary depot notes still stay inside the extension.
  const operationalValue = (value) => {
    const clean = String(value ?? '').trim();
    return /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,23}$/.test(clean) ? clean : '';
  };
  const textValue = (value, max = 200) => Array.from(typeof value === 'string' ? value : '')
    .map((char) => {
      const code = char.charCodeAt(0);
      return code < 32 || code === 127 ? ' ' : char;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
  if (!Array.isArray(lookupResult.scans) || lookupResult.scans.length > 1000
      || lookupResult.scans.some(scan => !scan || typeof scan !== 'object')) {
    return error('Parcel data unavailable: unsupported or oversized scan history');
  }
  const scans = lookupResult.scans.map((scan) => {
    const bay      = operationalValue(scan.bay);
    const sequence = operationalValue(scan.sequence);
    const onwardBc = operationalValue(scan.onwardBc);
    return {
      parcel: typeof scan.parcel === 'string' && /^[A-Za-z0-9]{1,6}$/.test(scan.parcel) ? scan.parcel : '',
      type:   textValue(scan.type, 48),
      date:   typeof scan.date === 'string' && /^\d{2}\/\d{2}\/\d{4}$/.test(scan.date) ? scan.date : '',
      time:   typeof scan.time === 'string' && /^\d{2}:\d{2}(?::\d{2})?$/.test(scan.time) ? scan.time : '',
      route:  textValue(scan.route, 24),
      ...(scan.signature && { signature: textValue(scan.signature, 80) }),
      ...(bay && { bay }),
      ...(sequence && { sequence }),
      ...(onwardBc && { onwardBc }),
      ...(['Delivered', 'Carded', 'Failed Delivery', 'Incorrect Address'].includes(scan.type)
        && typeof scan.parcel === 'string' && /^[A-Za-z0-9]{1,6}$/.test(scan.parcel) && Number(scan.parcel) > 0
        && Number.isFinite(scan.coords?.lat) && Math.abs(scan.coords.lat) <= 90
        && Number.isFinite(scan.coords?.lng) && Math.abs(scan.coords.lng) <= 180
        && { coords: { lat: scan.coords.lat, lng: scan.coords.lng } }),
    };
  });
  const address = lookupResult.address && typeof lookupResult.address === 'object' ? lookupResult.address : {};
  const addressTruncated = address.truncated === true
    || (address.lines != null && !Array.isArray(address.lines))
    || (Array.isArray(address.lines) && (address.lines.length > 5
      || address.lines.some(line => typeof line !== 'string' || line.length > 200)))
    || [address.town, address.county].some(value => value != null
      && (typeof value !== 'string' || value.length > 200));
  const drop = lookupResult.drop;
  const validDrop = drop && Number.isFinite(drop.lat) && Math.abs(drop.lat) <= 90
    && Number.isFinite(drop.lng) && Math.abs(drop.lng) <= 180;
  const duration = value => Number.isFinite(value) && value >= 0 && value <= 7200000 ? value : 0;
  const parcel = {
    query:      textValue(lookupResult.query, 20),
    consNumber: textValue(lookupResult.consNumber, 20),
    arrangedDate: textValue(lookupResult.arrangedDate, 24),
    scans,
    ...(typeof podBody === 'string' && podBody.length <= 700000 && /^[A-Za-z0-9+/=]+$/.test(podBody) && { pod: { mime: 'image/jpeg', body: podBody } }),
    drop: validDrop ? { lat: drop.lat, lng: drop.lng, type: textValue(drop.type, 48), date: textValue(drop.date, 10), time: textValue(drop.time, 8) } : null,
    timing: { search: duration(lookupResult.timing?.search), detail: duration(lookupResult.timing?.detail), scans: duration(lookupResult.timing?.scans) },
    address: {
      ...(addressTruncated && { truncated: true }),
      contact:  textValue(address.contact),
      company:  textValue(address.company),
      lines:    (Array.isArray(address.lines) ? address.lines : []).slice(0, 5).map((line) => textValue(line)).filter(Boolean),
      town:     textValue(address.town),
      county:   textValue(address.county),
      postCode: textValue(address.postCode, 16),
      depot:    textValue(address.depot, 80),
      mobile:   textValue(address.mobile, 80),
      email:    textValue(address.email, 160),
    },
  };
  if (new TextEncoder().encode(JSON.stringify(parcel)).byteLength > 900000) {
    return error('Parcel data unavailable: result size limit exceeded');
  }
  return { status: STATUS.DONE, parcel };
}

/** @returns {Promise<{status: string, summary: string}>} */
export async function executeTask(task, {onProgress} = {}) {
  if (!task || task.schemaVersion !== TASK_SCHEMA_VERSION) {
    return error('Unsupported queue task version');
  }

  if (task.command === COMMANDS.CLIENT_STATUS) {
    if(task.args?.version!==1)return error('Unsupported client status request');
    const tabs=await findDepotTabs();
    const dashboards=tabs.filter(tab=>/\/woIndex\.p$/i.test(new URL(tab.url).pathname));
    let dashboardReady=false;
    if(dashboards.length && new Set(tabs.map(tab=>new URL(tab.url).origin)).size===1) {
      try {
        const [injection]=await chrome.scripting.executeScript({target:{tabId:(dashboards.find(tab=>tab.active)??dashboards[0]).id},world:'MAIN',func:()=>{
          const here=new URL(window.location.href);
          if(here.protocol!=='http:' || !here.hostname.endsWith('.interlink.local') || here.username || here.password || !/\/woIndex\.p$/i.test(here.pathname))return false;
          const depots=[...document.querySelectorAll('#menubar ul#depot > li')].filter(element=>/^Depot\s+\d{1,4}$/i.test(element.textContent.trim()));
          return depots.length===1 && Boolean(document.querySelector('#deliveries #MyDepot')) && !document.querySelector('input[type="password"]');
        }});
        dashboardReady=injection?.result===true;
      } catch { /* A reachable client can still have an unavailable Dashboard. */ }
    }
    return done('Client status',{parcel:{clientStatus:{version:1,extensionVersion:chrome.runtime.getManifest().version,
      dashboardReady,commands:Object.values(COMMANDS)}}});
  }

  if(task.command===COMMANDS.RESCHEDULE_READ) {
    if(task.args?.version!==1)return error('Unsupported reschedule read');
    try {
      validateReschedulePolicy(task.args.senderPolicy);
      const tabs=await findDepotTabs();
      const dashboards=tabs.filter(tab=>/\/woIndex\.p$/i.test(new URL(tab.url).pathname));
      if(!dashboards.length || new Set(tabs.map(tab=>new URL(tab.url).origin)).size!==1)return error('Open one depot Dashboard');
      const [injection]=await chrome.scripting.executeScript({target:{tabId:(dashboards.find(tab=>tab.active)??dashboards[0]).id},func:depotSenderScan,
        args:[task.args.senderPolicy.senders.map(sender=>sender.account),'',true,true],world:'MAIN'});
      if(!injection?.result?.ok)return error(rescheduleReadMessage(injection?.result?.diagnostic));
      const parcel={rescheduleSource:injection.result.source};
      if(new TextEncoder().encode(JSON.stringify(parcel)).byteLength>700000)return error('Reschedule list size limit exceeded; nothing changed');
      return done('Reschedule identities read',{parcel});
    } catch { return error('Reschedule lists unavailable; nothing changed'); }
  }

  if (task.command === COMMANDS.SENDER_SCAN) {
    if (task.args?.senderVersion !== 1 || !Array.isArray(task.args.accounts) || !task.args.accounts.length
      || task.args.accounts.length > 10 || task.args.accounts.some(account=>typeof account!=='string'||!/^[A-Z0-9]{1,16}$/.test(account))
      || new Set(task.args.accounts).size!==task.args.accounts.length) return error('Unsupported sender scan request');
    const tabs = await findDepotTabs();
    const dashboards = tabs.filter(tab=>/\/woIndex\.p$/i.test(new URL(tab.url).pathname));
    if (!dashboards.length || new Set(tabs.map(tab=>new URL(tab.url).origin)).size!==1) return error('Open the main depot Dashboard');
    const tab = dashboards.find(tab=>tab.active) ?? dashboards[0];
    try {
      const source = await runSenderScan(tab.id,task.args.accounts,onProgress);
      if (!source?.ok) return error('SENDER_SOURCE_UNAVAILABLE');
      return done('Sender scan completed',{parcel:{senderScan:projectSenderScan(source.source)}});
    } catch { return error('SENDER_SOURCE_UNAVAILABLE'); }
  }

  if (task.command === COMMANDS.PENDING_REVIEW) {
    if (task.args?.reviewVersion !== 1) return error('Unsupported Pending review request');
    const tabs = await findDepotTabs();
    if (!tabs.length || new Set(tabs.map(tab => new URL(tab.url).origin)).size !== 1) return error('Open depot tabs for one depot only');
    const tab = tabs.find(tab => /\/woIndex\.p$/i.test(new URL(tab.url).pathname)) ?? tabs.find(tab => tab.active) ?? tabs[0];
    try {
      const [injection] = await chrome.scripting.executeScript({target:{tabId:tab.id},func:depotMain,args:[{mode:'pending_review',dryRun:true}],world:'MAIN'});
      if (/^PENDING_REVIEW_(DEPOT|LINK|LIST|HISTORY)$/.test(injection?.result?.__error ?? '')) return error(injection.result.__error);
      const review = projectPendingReview(injection?.result?.pendingReviewSource);
      return done('Pending review completed', {parcel:{pendingReview:review}});
    } catch { return error('Pending review unavailable; open the main depot page'); }
  }

  if (task.command === COMMANDS.DRIVERS_SYNC) {
    if (task.args?.snapshotVersion !== 1) return error('Unsupported driver snapshot request');
    const tabs = await findDepotTabs();
    if (!tabs.length || new Set(tabs.map(tab => new URL(tab.url).origin)).size !== 1) return error('Open depot tabs for one depot only');
    const tab = tabs.find(tab => /\/woIndex\.p$/i.test(new URL(tab.url).pathname))
      ?? tabs.find(tab => tab.active) ?? tabs[0];
    try {
      const [read] = await chrome.scripting.executeScript({ target:{tabId:tab.id}, func:depotDriverRoutes, args:[], world:'MAIN' });
      if (!read?.result?.ok) return error(/^ROSTER_(REQUEST|LINK|METADATA|TABLE|ROWS|COUNT)$/.test(read?.result?.code ?? '')
        ? read.result.code : 'Driver routes unavailable or incomplete');
      const snapshot = validateDriverSnapshot(read.result.snapshot);
      return done('Driver assignments read', { parcel:{driverAssignments:snapshot} });
    } catch { return error('Driver routes unavailable'); }
  }

  if (task.command === COMMANDS.FIND || task.command === COMMANDS.REPORT) {
    const conId = task.args?.conId;
    if (typeof conId !== 'string' || !/^\d{9}(?:\d{5})?$/.test(conId)) {
      return error('Invalid consignment number');
    }
    return task.command === COMMANDS.REPORT ? runReport(task.args) : runFind(task.args);
  }

  if (task.command === COMMANDS.MAIL_MARK_READ) {
    try { validateMailMarkRead(task.args); }
    catch { return error('Invalid mail read-state request'); }
    return runMail(async token => {
      const mailbox = String(config.gmailAccount ?? '').trim().toLowerCase();
      const mailReadState = await markMailRead({ token, mailbox, args:task.args });
      return { status:mailReadState.status === 'read' ? STATUS.DONE : STATUS.ERROR,
        summary:mailReadState.status === 'read' ? 'Email marked as read' : mailReadState.status === 'uncertain'
          ? 'Email read status unconfirmed. Check Gmail; do not retry automatically.' : 'Email read-state update refused.',
        parcel:{mailReadState} };
    });
  }

  if (task.command === COMMANDS.MAIL_READ || task.command === COMMANDS.MAIL_SEND) {
    try { (task.command === COMMANDS.MAIL_READ ? validateMailRead : validateMailSend)(task.args); }
    catch { return error('Invalid mail reply request'); }
    return runMail(async token => {
      const mailbox = String(config.gmailAccount ?? '').trim().toLowerCase();
      if (task.command === COMMANDS.MAIL_READ) {
        const mailMessage = await readMailReply({ token, mailbox, messageId:task.args.messageId });
        return done('Email source retrieved', { parcel:{mailMessage} });
      }
      const mailSend = await sendMailReply({ token, mailbox, args:task.args });
      return { status:mailSend.status === 'sent' ? STATUS.DONE : STATUS.ERROR,
        summary:mailSend.status === 'sent' ? 'Email reply sent' : mailSend.status === 'uncertain'
          ? 'Email send unconfirmed. Check Gmail; do not retry.' : 'Email send refused. Review the current source.',
        parcel:{mailSend} };
    });
  }

  if (task.command === COMMANDS.MAIL_CHECK) return runMail(async token => {
    if (task.args?.version != null) {
      try {
        const mailPage=await readInboxPage({token,args:task.args});
        return done('Email page retrieved', {parcel:{mailPage:{...mailPage,mailbox:config.gmailAccount.trim().toLowerCase()}}});
      } catch(caughtError) {
        if(caughtError?.status===400 && task.args.pageToken) return {status:STATUS.ERROR,summary:'Email pages need to be read again',parcel:{mailSyncError:'cursor_invalid'}};
        throw caughtError;
      }
    }
    const mail = await checkInbox({ token });
    return done(`New messages: ${mail.length}`, { parcel: { mail } });
  });
  if (task.command === COMMANDS.MAIL_MARK) {
    const messageId = task.args?.messageId;
    if (typeof messageId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(messageId)) return error('Invalid message ID');
    return runMail(async token => { await markHandled({ token, messageId }); return done('AI-Read label added'); });
  }

  if (task.command !== COMMANDS.RESCHEDULE_APPLY) {
    return error('Unknown queue command');
  }

  try { validateReschedulePolicy(task.args?.senderPolicy); } catch { return error('Sender policy missing or expired'); }
  const { mode, dryRun = true, senderPolicy, executionPlan } = task.args ?? {};
  if (typeof dryRun !== 'boolean') return error('Invalid dryRun value');
  if (mode === RESCHEDULE_MODE.ALL) {
    try { validateExecutionPlan(executionPlan); } catch { return error('Exact execution plan missing or expired'); }
    return runPlannedBatch(dryRun,senderPolicy,executionPlan);
  }
  if (mode === RESCHEDULE_MODE.RETRY) return runRetry(dryRun,senderPolicy);
  if (mode === RESCHEDULE_MODE.PARCEL) {
    const { conId, newDate } = task.args ?? {};
    if (typeof conId !== 'string' || !/^\d{9}(?:\d{5})?$/.test(conId)) {
      return error('Invalid consignment number');
    }
    const dateError = manualDateError(newDate);
    if (dateError) return error(dateError);
    return runParcel({ conId, newDate, dryRun, senderPolicy });
  }

  return error(`Mode "${mode}" is not yet available in the extension`);
}

/** Work mailbox for the mail channel; account-checked, never interactive from the queue. */
export const mailAuth = createMailAuth({
  identity: globalThis.chrome?.identity, storage: globalThis.chrome?.storage?.session,
  clientId: config.gmailClientId, account: config.gmailAccount,
  redirectUri: globalThis.chrome?.identity?.getRedirectURL?.(),
});

async function runMail(work) {
  let token;
  try { token = await mailAuth.getToken({ interactive: false }); }
  catch (caughtError) { return error(caughtError?.message || 'Gmail is not authorized'); }
  try {
    return await work(token);
  } catch (caughtError) {
    if (caughtError?.status === 401) await mailAuth.forget().catch(() => {});
    return error(caughtError?.code === 'http' ? `Gmail returned HTTP ${caughtError.status}` : safeErrorMessage(caughtError, 'Gmail unavailable'));
  }
}
