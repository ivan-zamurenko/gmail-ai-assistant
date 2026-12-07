/** Bounded read-only mail page contract. No OAuth/session data; work mailbox binds storage and private Gmail links. */
export const MAIL_SYNC_VERSION = 2;
export const MAIL_PAGE_SIZE = 10;
export const mailIdentifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(value);
const cursorValid = value => value == null || (typeof value === 'string' && value.length > 0 && value.length <= 2048 && [...value].every(character => character.charCodeAt(0) >= 33 && character.charCodeAt(0) <= 126));
export function validateMailRequest(request) {
  if (request?.version !== MAIL_SYNC_VERSION || !Number.isSafeInteger(request.since) || !Number.isSafeInteger(request.until)
    || request.since !== 0 || request.until <= request.since || !cursorValid(request.pageToken)) throw new Error('Mail sync request invalid');
  return request;
}
export function validateMailPage(page) {
  if (page?.mailbox != null && (typeof page.mailbox !== 'string' || !/^[^\s@]{1,128}@[^\s@]{1,125}$/.test(page.mailbox))) throw new Error('Mail account invalid');
  if (page?.version !== MAIL_SYNC_VERSION || !Array.isArray(page.mail) || page.mail.length > MAIL_PAGE_SIZE
    || !cursorValid(page.nextPageToken)) throw new Error('Mail sync response invalid; update work-PC extension');
  const identifiers = new Set();
  for (const message of page.mail) {
    if (!mailIdentifier(message?.id) || !mailIdentifier(message.threadId) || identifiers.has(message.id)
      || !Number.isSafeInteger(message.date) || message.date < 1
      || !['from','subject','text'].every(field => typeof message[field] === 'string' && message[field].length <= (field === 'text' ? 3500 : 200))) {
      throw new Error('Mail sync response invalid');
    }
    identifiers.add(message.id);
  }
  return page;
}
