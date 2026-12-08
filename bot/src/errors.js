import { RESCHEDULE_READ_MESSAGES } from '../../shared/rescheduleReadDiagnostics.js';
import { CLIENT_MESSAGES } from './clientHealth.js';
/** Only exact internal reasons and bounded protocol metadata cross diagnostic boundaries.
 * fallback must be a static, caller-owned operation label, never provider text.
 */
export function safeErrorMessage(error, fallback = 'Unexpected error') {
  const known = new Set([
    ...Object.values(CLIENT_MESSAGES),
    ...Object.values(RESCHEDULE_READ_MESSAGES),
    'Sender data invalid or incomplete',
    'Account not found.',
    'Unknown sender command.',
    'A reschedule is running or its result is uncertain. Try again after the policy lease ends.',
    'Another reschedule may still be running; wait for its result or policy expiry.',
    'Pending or protected sender lists unavailable; nothing changed.',
    'Reschedule lists incomplete, conflicting or expired; nothing changed',
    'Execution plan size limit exceeded',

    'This list has expired or been replaced. Run /senders scan for a new snapshot.',
    "Manual date must use YYYY-MM-DD",
    "Manual date is not a valid calendar date",
    "Manual date must be a future working day",
    "Refusing a cross-origin depot request",
    "Pending trigger link not found — are you on the correct depot page?",
    "Unexpected trigger href",
    "Reschedule form not found",
    "Reschedule rejected by server",
    "Reschedule: server did not confirm. See console for details.",
    "Status not found — depot page structure may have changed",
    "Not the correct depot page (unexpected origin)",
    "Unsupported depot mode",
    "Quick search form not found — is this a depot page?",
    "Depot script returned no result — check you are on the depot page",
    "Drive Folder ID is missing from local configuration",
    "Depot lookup returned nothing — open the depot page in the active tab",
    "Task cancelled",
    "Task expired before execution",
    "Extension started execution, but the result is unconfirmed. Do not retry the live command automatically.",
    "Extension did not respond in time — check its status and depot session."
  ]);
  const raw = typeof error?.message === 'string' ? error.message : '';
  if (known.has(raw)) return raw;
  const status = raw.match(/(?:HTTP|Drive API|Drive) ([1-5]\d{2})\b/)?.[1];
  const codes = new Set(['permission-denied', 'unauthenticated', 'unavailable', 'deadline-exceeded', 'resource-exhausted', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'uncertain-write', 'aborted', 'request-rejected']);
  const candidate = error?.code ?? raw.match(/\[([a-zA-Z-]+)\](?: \[retry-exhausted\])?$/)?.[1];
  if (candidate === 'uncertain-write') return 'Remote result uncertain; check before repeating [uncertain-write]';
  const exhausted = error?.exhausted === true || raw.includes('[retry-exhausted]');
  const code = codes.has(candidate) ? ` [${candidate}]` : '';
  return `${fallback}${status ? ` (HTTP ${status})` : ''}${code}${exhausted ? ' [retry-exhausted]' : ''}`;
}
