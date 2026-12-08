/** Static read-only preparation failures; never forward provider text or session data. */
export const RESCHEDULE_READ_MESSAGES = Object.freeze({
  DASHBOARD: 'Open the main depot Dashboard and refresh the page; nothing changed. [DASHBOARD]',
  DEPOT: 'Could not identify the active depot; nothing changed. [DEPOT]',
  CREDENTIALS: 'Could not read the Dashboard request settings; refresh the page. Nothing changed. [CREDENTIALS]',
  FETCH: 'A depot page could not be loaded; nothing changed. [FETCH]',
  LIST_SIZE: 'The depot list exceeds the supported size; nothing changed. [LIST_SIZE]',
  LIST_COUNT: 'The list row count differs from the Dashboard count; nothing changed. [LIST_COUNT]',
  LIST_FORMAT: 'The depot list format or parcel identity could not be verified; nothing changed. [LIST_FORMAT]',
  PENDING_ROW: 'Could not find one My Depot Pending row; nothing changed. [PENDING_ROW]',
  SOURCE: 'Pending or protected sender lists unavailable; nothing changed.',
});
export function rescheduleReadMessage(code) {
  return Object.hasOwn(RESCHEDULE_READ_MESSAGES,code) ? RESCHEDULE_READ_MESSAGES[code] : RESCHEDULE_READ_MESSAGES.SOURCE;
}
