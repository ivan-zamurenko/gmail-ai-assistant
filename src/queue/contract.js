/**
 * src/queue/contract.js
 * =====================
 * The extension's mirror of bot/src/contract.js — the shared vocabulary both
 * halves must agree on. When a name changes in the bot's contract, change it
 * here too, or the queue silently stops matching.
 */

export const COMMANDS = Object.freeze({
  RESCHEDULE: 'reschedule',
  RESCHEDULE_READ: 'reschedule_read', // v1 identities only
  RESCHEDULE_APPLY: 'reschedule_apply', // v2 bot-owned policy; legacy clients reject

  FIND:       'find',
  REPORT:     'report',
  CLIENT_STATUS: 'client_status', // read-only capabilities, v1
  SENDER_SCAN: 'sender_scan', // additive read-only request/result v1
  PENDING_REVIEW: 'pending_review', // read-only request v1; result snapshot v4 (client155+): P-only, first local CAD, missing-CAD alerts
  DRIVERS_SYNC: 'drivers_sync', // additive read-only command; result version1
  // Mail-to-Discord (2026-11-05): read unread Inbox / add the AI-Read label.
  MAIL_CHECK: 'mail_check',
  MAIL_MARK:  'mail_mark',
  MAIL_READ:  'mail_read', // v1 full source for explicit owner review
  MAIL_MARK_READ: 'mail_mark_read', // v1 confirmed exact-message UNREAD removal
  MAIL_SEND:  'mail_send', // v1 confirmed exact reply; durable no-replay ledger
});

// Sub-modes of /reschedule, carried in task.args.mode.
export const RESCHEDULE_MODE = Object.freeze({
  ALL:      'all',      // scan CAD list, reschedule every future-dated parcel
  PARCEL:   'parcel',   // reschedule one consignment to a given date
  BARCODES: 'barcodes', // scan Drive labels, reschedule the parcels found
  RETRY:    'retry',    // retry today's saved Drive-label server errors
});

export const STATUS = Object.freeze({
  PENDING:   'pending',
  CLAIMED:   'claimed',
  DONE:      'done',
  ERROR:     'error',
  CANCELLED: 'cancelled',
});

export const TASK_SCHEMA_VERSION = 2;

// Firestore collection that carries tasks in both directions.
export const TASKS_COLLECTION = 'tasks';

// Optional parcel.rescheduleResults envelope; task request version stays unchanged.
export const RESCHEDULE_RESULT_VERSION = 1;

// MAIL_CHECK args.version=2 uses unread-Inbox-only bounded mailPage; absent version retains legacy behavior.
export { MAIL_SYNC_VERSION } from '../../shared/mailSync.js';
