import { validateReschedulePolicy } from '../../shared/reschedulePolicy.js';
import { protectedSenderSummary } from '../../shared/rescheduleSummary.js';
import { safeErrorMessage } from '../utils/errors.js';
import { resultReport } from './resultDetails.js';
/**
 * Executes `/reschedule barcodes` in the offscreen DOM context.
 * Drive image decoding stays here; authenticated depot access is delegated to
 * the background worker through two narrow ports.
 */

import { loadConfig } from '../config/config.js';
import { createLabelVerifier, DEPOT_PROBE } from '../depot/labelVerifier.js';
import {
  addRecoveryTargets,
  applyRecoveryResult,
} from '../depot/rescheduleRecovery.js';
import {
  COMMANDS, RESCHEDULE_MODE, STATUS, TASK_SCHEMA_VERSION,
} from './contract.js';

const ACTION_ICON = { CHANGE_DATE: '✅', SKIP: '⏭️', REVIEW: '⚠️', ERROR: '❌' };

const done = (summary, details) => ({ status: STATUS.DONE, summary, ...(typeof details === 'object' ? details : { details }) });
const error = (summary, details) => ({ status: STATUS.ERROR, summary, ...(typeof details === 'object' ? details : details ? { details } : {}) });

function fatal(message) {
  return Object.assign(new Error(message), { fatal: true });
}

async function scanWithDriveAdapter(options) {
  const { processLabels } = await import('../depot/driveScanner.js');
  return processLabels(options);
}

function detailsFor(depotResult) {
  const legacyPreview = depotResult.dryRun && !depotResult.results;
  const lines = legacyPreview
    ? (depotResult.packages ?? []).map(consignment => `${String(consignment.consNumber).padEnd(11)} ${consignment.consId}`)
    : (depotResult.results ?? []).map(item =>
      `${String(item.consNumber).padEnd(11)} ${ACTION_ICON[item.action] ?? '•'} ${item.action}`
      + (item.status ? ` (${item.status})` : '') + (item.reason ? ` — ${item.reason}` : ''));
  return resultReport(lines);
}

export async function executeBarcodeTask(task, ports = {}) {
  if (task?.schemaVersion !== TASK_SCHEMA_VERSION
      || task.command !== COMMANDS.RESCHEDULE_APPLY
      || task.args?.mode !== RESCHEDULE_MODE.BARCODES) {
    return error('Invalid barcode queue task');
  }

  try { validateReschedulePolicy(task.args.senderPolicy); } catch { return error('Sender policy missing or expired; run /reschedule in Discord'); }
  const { dryRun = true } = task.args;
  if (typeof dryRun !== 'boolean') return error('Invalid dryRun value');
  const progress = (current, total, stage) => {
    try { ports.onProgress?.(current, total, stage); } catch { /* diagnostics must not stop work */ }
  };

  const config = (ports.loadConfig ?? loadConfig)();
  if (!config.driveFolderId) return error('Drive Folder ID is not configured in the extension');

  const lookup = ports.lookup;
  const reschedule = ports.reschedule;
  const tokenProvider = ports.getAuthToken;
  if (typeof lookup !== 'function'
      || typeof reschedule !== 'function'
      || typeof tokenProvider !== 'function') {
    return error('Barcode executor ports are unavailable');
  }

  const verifier = createLabelVerifier({
    lookup: async (number) => {
      const response = await lookup(number);
      if (response?.reason) throw fatal(response.reason);
      return response?.result;
    },
  });

  progress(0, 0, 'depot-probe');
  await verifier.verify(DEPOT_PROBE);
  progress(0, 0, 'depot-ready');

  progress(0, 0, 'drive-auth');
  const token = await tokenProvider();
  if (!token) return error('Google Drive is not authorized — open the extension and sign in');
  progress(0, 0, 'drive-ready');

  const scanLabels = ports.processLabels ?? scanWithDriveAdapter;
  let results;
  try {
    results = await scanLabels({
      folderInput: config.driveFolderId,
      token,
      verify: verifier.verify,
      dryRun,
      onProgress: progress,
      signal: ports.signal,
      journal: ports.journal,
    });
  } catch (caughtError) {
    if (caughtError.code === 'unauthenticated') {
      await ports.removeCachedAuthToken?.(token);
      return error('Google Drive authorization expired — open the extension and authorize Drive again');
    }
    return error(safeErrorMessage(caughtError, 'Drive scan failed'));
  }

  if (results.length === 0) return done('No label photos in the Drive folder');

  const numbers = results.filter(item => item.number).map(item => item.number);
  const { targets, unresolved } = verifier.targetsFor(numbers);
  const photoErrors = results.filter(item => item.error).length;
  const recognized = results.filter(item => item.number).length;
  // Photos filed as unknown with several numbers (G_DRIVE_POLICY) need a person.
  const photoReview = results.filter(item => item.review).length;
  const reviewNote = photoReview ? ` | Photos to review: ${photoReview}` : '';
  const storage = ports.storage ?? globalThis.chrome?.storage?.local;
  if (!dryRun && targets.length) await addRecoveryTargets(storage, targets);
  const stopped = results.find(item => ['uncertain-write', 'aborted', 'unauthenticated', 'permission-denied'].includes(item.errorCode));
  if (stopped) {
    if (stopped.errorCode === 'unauthenticated') await ports.removeCachedAuthToken?.(token);
    return error(`Photos: ${results.length - photoErrors}/${results.length} | File errors: ${photoErrors} | Saved targets: ${dryRun ? 0 : targets.length} | ${stopped.error}`);
  }
  if (targets.length === 0) {
    return (photoErrors ? error : done)(`Photos: ${results.length} | Recognized: ${recognized} | Exact targets: 0 | File errors: ${photoErrors}${reviewNote}`);
  }


  progress(0, targets.length, 'reschedule');
  const response = await reschedule({ dryRun, targets, senderPolicy:task.args.senderPolicy });
  if (response?.reason || !response?.result) {
    return error(`${response?.reason ?? 'Depot returned no result'} | For retry: ${targets.length}`);
  }

  const depotResult = response.result;
  if (dryRun) {
    return (photoErrors ? error : done)(
      `Dry run — Photos: ${results.length} | Recognized: ${recognized}`
      + ` | Reschedule: ${depotResult.eligible ?? depotResult.count ?? 0} | File errors: ${photoErrors}${reviewNote}`
      + (Number.isInteger(depotResult.eligible) ? ` | Skipped: ${depotResult.skipped} | Review: ${depotResult.review ?? 0} | Depot errors: ${depotResult.errors}${protectedSenderSummary(depotResult)}` : '')
      + (depotResult.date ? ` | Date: ${depotResult.date} (${depotResult.calendarTimeZone}; ${depotResult.calendarVersion})` : ''),
      detailsFor(depotResult),
    );
  }

  const remaining = await applyRecoveryResult(storage, depotResult);
  return (photoErrors ? error : done)(
    `Photos: ${results.length - photoErrors}/${results.length} | Changed: ${depotResult.changed}`
    + ` | File errors: ${photoErrors}${reviewNote}`
    + ` | Skipped: ${depotResult.skipped} | Review: ${depotResult.review ?? 0} | Errors: ${depotResult.errors}${protectedSenderSummary(depotResult)}`
    + ` | Retry: ${remaining.length}`
    + (unresolved ? ` | Unresolved: ${unresolved}` : ''),
    detailsFor(depotResult),
  );
}
