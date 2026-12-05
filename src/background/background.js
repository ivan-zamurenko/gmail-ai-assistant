/**
 * background.js — Service Worker
 * ==============================
 * Wires Chrome events only. Two jobs:
 *   1. Keep the offscreen document alive — it holds the realtime queue listener.
 *   2. Run depot injections for it, because chrome.scripting lives only here.
 */

import { logger }      from '../utils/logger.js';
import { getAuthToken, removeCachedAuthToken } from '../auth/getAuthToken.js';
import {
  executeTask,
  mailAuth,
  lookupLabelTarget,
  rescheduleLabelTargets,
} from '../queue/executor.js';
import { LABEL_RESCHEDULE_RECOVERY_KEY } from '../depot/rescheduleRecovery.js';
import { STATUS }      from '../queue/contract.js';
import { CONSTANTS }   from '../utils/constants.js';
import { safeErrorMessage } from '../utils/errors.js';
import { authorizeSender } from '../queue/labelScanJob.js';
import { createLabelScanRoutes } from './labelScanRoutes.js';

const OFFSCREEN_URL   = 'src/offscreen/offscreen.html';
const POPUP_URL       = 'src/popup/popup.html';
const WORKER_URL      = 'src/background/background.js';
const KEEPALIVE_ALARM = 'offscreen-keepalive';

let creatingOffscreen = null;
let healthTimer = null;
const reportedFailures = new Set();

function reportFailure(code, error) {
  if (reportedFailures.has(code)) return;
  reportedFailures.add(code);
  logger.warn(code, safeErrorMessage(error, 'Background operation failed'));
}

function ensureOffscreen() {
  if (creatingOffscreen) return creatingOffscreen;
  creatingOffscreen = (async () => {
    try {
      if (!await chrome.offscreen.hasDocument()) {
        await chrome.offscreen.createDocument({
          url: OFFSCREEN_URL,
          reasons: ['WORKERS'],
          justification: 'Maintain the Discord task queue listener and run Drive label scans that need a DOM canvas.',
        });
        logger.info('background: offscreen listener started');
      }
      reportedFailures.delete('OFFSCREEN_UNAVAILABLE');
    } catch (error) {
      reportFailure('OFFSCREEN_UNAVAILABLE', error);
    }
  })().finally(() => { creatingOffscreen = null; });
  return creatingOffscreen;
}

// A depot tab hidden ~5 min gets frozen by Chrome; the next inject then pays a
// long unfreeze (seen as 15–45s on /find). A periodic no-op keeps the tab warm
// so the real task always injects into a live renderer.
async function warmDepotTabs() {
  try {
    const tabs = await chrome.tabs.query({ url: CONSTANTS.DEPOT_URL_PATTERN });
    await Promise.all(tabs.map(tab =>
      chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => true })));
    reportedFailures.delete('DEPOT_WARMUP_UNAVAILABLE');
  } catch (error) {
    reportFailure('DEPOT_WARMUP_UNAVAILABLE', error);
  }
}

function start() {
  void ensureOffscreen();
  void warmDepotTabs();
  if (healthTimer !== null) return;
  // Periodic health checks recover after transient failures; they never replay depot tasks.
  healthTimer = setInterval(ensureOffscreen, 20_000);
  Promise.resolve().then(() => chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 1 }))
    .catch(error => reportFailure('KEEPALIVE_ALARM_UNAVAILABLE', error));
}

chrome.runtime.onInstalled.addListener(() => {
  logger.info('background: extension installed / updated');
  start();
});

chrome.runtime.onStartup.addListener(start);

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== KEEPALIVE_ALARM) return;
  ensureOffscreen();
  warmDepotTabs();
});

// Popup label scan job (S04-03): popup starts it, offscreen runs it, we keep the record.
const labelScan = createLabelScanRoutes({
  storage: chrome.storage.local,
  ensureOffscreen,
  sendToRunner: (message) => chrome.runtime.sendMessage(message),
  newId: () => globalThis.crypto.randomUUID(),
});
const LABEL_SCAN = {
  'label-scan-start': (message) => labelScan.start(message),
  'label-scan-progress': (message) => labelScan.progress(message),
  'label-scan-item': (message) => labelScan.item(message),
  'label-scan-cancel': (message) => labelScan.cancel(message),
  'label-scan-finish': (message) => labelScan.finish(message),
  'label-scan-boot': () => labelScan.boot(),
};

// The offscreen listener asks us to run a task in the depot tab; we own
// chrome.scripting, it does not.
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Popup "sign in to the work mailbox": the auth window outlives the popup.
  if (message?.type === 'mail-signin') {
    if (sender?.id !== chrome.runtime.id || sender?.url !== chrome.runtime.getURL(POPUP_URL) || sender?.tab !== undefined) {
      sendResponse({ reason: 'Untrusted runtime sender' });
      return;
    }
    mailAuth.forget().then(() => mailAuth.getToken({ interactive: true }))
      .then(() => sendResponse({ ok: true }))
      .catch((caughtError) => sendResponse({ reason: caughtError?.message || 'Sign-in failed' }));
    return true;
  }
  if (Object.hasOwn(LABEL_SCAN, message?.type ?? '')) {
    const context = {
      runtimeId: chrome.runtime.id,
      popupUrl: chrome.runtime.getURL(POPUP_URL),
      offscreenUrl: chrome.runtime.getURL(OFFSCREEN_URL),
      workerUrl: chrome.runtime.getURL(WORKER_URL),
    };
    if (!authorizeSender(message.type, sender, context)) {
      sendResponse({ reason: 'Untrusted runtime sender' });
      return;
    }
    LABEL_SCAN[message.type](message).then(sendResponse).catch((caughtError) => {
      sendResponse({ reason: safeErrorMessage(caughtError) });
    });
    return true;
  }
  const supported = ['keepalive', 'execute', 'label-lookup', 'label-reschedule',
    'drive-auth-token', 'drive-remove-token', 'label-recovery-get',
    'label-recovery-set', 'label-recovery-remove'];
  if (!supported.includes(message?.type)) return;
  // Browser-provided sender metadata, never a claim supplied inside the payload.
  if (sender?.id !== chrome.runtime.id
      || sender?.url !== chrome.runtime.getURL(OFFSCREEN_URL)
      || sender?.tab !== undefined) {
    sendResponse({ status: STATUS.ERROR, reason: 'Untrusted runtime sender', summary: 'Untrusted runtime sender' });
    return;
  }
  // The offscreen heartbeat: receiving it keeps the worker awake between tasks.
  if (message?.type === 'keepalive') { sendResponse({ ok: true }); return; }
  if (message?.type === 'label-lookup') {
    lookupLabelTarget(message.number).then(sendResponse).catch((caughtError) => {
      sendResponse({ reason: safeErrorMessage(caughtError) });
    });
    return true;
  }
  if (message?.type === 'label-reschedule') {
    rescheduleLabelTargets(message.options).then(sendResponse).catch((caughtError) => {
      sendResponse({ reason: safeErrorMessage(caughtError) });
    });
    return true;
  }
  if (message?.type === 'drive-auth-token') {
    getAuthToken({ interactive: false })
      .then((token) => sendResponse({ token }))
      .catch((caughtError) => sendResponse({ reason: safeErrorMessage(caughtError) }));
    return true;
  }
  if (message?.type === 'drive-remove-token') {
    if (typeof message.token !== 'string' || !message.token) {
      sendResponse({ reason: 'Invalid cached Drive token' });
      return;
    }
    removeCachedAuthToken(message.token)
      .then(() => sendResponse({ ok: true }))
      .catch((caughtError) => sendResponse({ reason: safeErrorMessage(caughtError) }));
    return true;
  }
  if (message?.type === 'label-recovery-get') {
    if (message.key !== LABEL_RESCHEDULE_RECOVERY_KEY) {
      sendResponse({ reason: 'Invalid recovery storage key' });
      return;
    }
    chrome.storage.local.get(message.key)
      .then((result) => sendResponse({ result }))
      .catch((caughtError) => sendResponse({ reason: safeErrorMessage(caughtError) }));
    return true;
  }
  if (message?.type === 'label-recovery-set') {
    const entries = message.entries;
    if (!entries || Object.keys(entries).length !== 1
        || !(LABEL_RESCHEDULE_RECOVERY_KEY in entries)) {
      sendResponse({ reason: 'Invalid recovery storage value' });
      return;
    }
    chrome.storage.local.set(entries)
      .then(() => sendResponse({ result: true }))
      .catch((caughtError) => sendResponse({ reason: safeErrorMessage(caughtError) }));
    return true;
  }
  if (message?.type === 'label-recovery-remove') {
    if (message.key !== LABEL_RESCHEDULE_RECOVERY_KEY) {
      sendResponse({ reason: 'Invalid recovery storage key' });
      return;
    }
    chrome.storage.local.remove(message.key)
      .then(() => sendResponse({ result: true }))
      .catch((caughtError) => sendResponse({ reason: safeErrorMessage(caughtError) }));
    return true;
  }
  if (message?.type !== 'execute') return;
  executeTask(message.task,{onProgress:progress=>{void chrome.runtime.sendMessage({type:'task-progress',taskId:message.task.id,progress}).catch(()=>{});}})
    .then(sendResponse)
    .catch((caughtError) => sendResponse({ status: STATUS.ERROR, summary: safeErrorMessage(caughtError) }));
  return true; // keep the channel open for the async response
});
