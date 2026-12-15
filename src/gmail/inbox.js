import { mailDisplayHeaders } from './displayHeaders.js';
import { MAIL_SYNC_VERSION, MAIL_PAGE_SIZE, validateMailRequest, validateMailPage } from '../../shared/mailSync.js';
/**
 * src/gmail/inbox.js
 * ==================
 * Mail-to-Discord (owner decision MAIL-IN-DISCORD 2026-11-05): list unread
 * Inbox mail, and add the AI-Read label only after the owner
 * handled a message in Discord. Never sends, never marks as read, never deletes.
 */
import { CONSTANTS } from '../utils/constants.js';
import { normalizeMessage } from './mime.js';

const API = CONSTANTS.GMAIL_API_BASE;
export const READ_LABEL = 'AI-Read';
export const INBOX_QUERY = 'in:inbox is:unread -in:chats';
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(value);
function unreadInbox(raw) {
  if(!Array.isArray(raw?.labelIds) || raw.labelIds.some(label=>typeof label!=='string'))throw new Error('Gmail message labels unavailable');
  return raw.labelIds.includes('INBOX') && raw.labelIds.includes('UNREAD') && !raw.labelIds.includes('CHAT');
}
const clip = (value, max) => String(value ?? '').slice(0, max);

async function call(fetchImpl, token, url, init = {}) {
  const response = await fetchImpl(url, { signal:globalThis.AbortSignal.timeout(15000), ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
  if (!response.ok) throw Object.assign(new Error(`Gmail HTTP ${response.status}`), { code: 'http', status: response.status });
  return response.json();
}

/** @returns {Promise<Array<{id, threadId, from, subject, date, text, noText}>>} newest first, at most max. */
export async function checkInbox({ token, fetchImpl = globalThis.fetch, max = 10 }) {
  const params = new URLSearchParams({ q: INBOX_QUERY, maxResults: String(Math.min(Math.max(max, 1), 20)) });
  const list = await call(fetchImpl, token, `${API}/messages?${params}`);
  const ids = (Array.isArray(list?.messages) ? list.messages : []).map(message => message?.id).filter(identifier);
  const mail = [];
  for (const id of ids) {
    const raw = await call(fetchImpl, token, `${API}/messages/${encodeURIComponent(id)}?format=full`);
    if (raw?.id !== id) continue;
    if(!unreadInbox(raw))continue;
    const headers=mailDisplayHeaders(raw);
    const message = normalizeMessage(raw);
    const date = Number(raw.internalDate);
    mail.push({
      id, threadId: identifier(raw.threadId) ? raw.threadId : '',
      from: clip(headers.from, 200), subject: clip(headers.subject, 200),
      date: Number.isSafeInteger(date) && date > 0 ? date : 0,
      text: clip(message.text, 3500), noText: !message.text,
    });
  }
  return mail;
}

/** Add the AI-Read label (created once if missing). Idempotent in Gmail. */
export async function markHandled({ token, messageId, fetchImpl = globalThis.fetch }) {
  if (!identifier(messageId)) throw new Error('Gmail message ID invalid');
  const labels = await call(fetchImpl, token, `${API}/labels`);
  let labelId = (Array.isArray(labels?.labels) ? labels.labels : []).find(label => label?.name === READ_LABEL)?.id;
  if (!labelId) labelId = (await call(fetchImpl, token, `${API}/labels`, { method: 'POST',
    body: JSON.stringify({ name: READ_LABEL, labelListVisibility: 'labelShow', messageListVisibility: 'show' }) })).id;
  if (!identifier(labelId)) throw new Error('Gmail label unavailable');
  await call(fetchImpl, token, `${API}/messages/${encodeURIComponent(messageId)}/modify`,
    { method: 'POST', body: JSON.stringify({ addLabelIds: [labelId] }) });
  return { labelId };
}

/** One bounded page; bot persists each page before requesting the next. */
export async function readInboxPage({ token, fetchImpl = globalThis.fetch, args }) {
  validateMailRequest(args);
  const params = new URLSearchParams({ q:INBOX_QUERY, maxResults:String(MAIL_PAGE_SIZE) });
  if (args.pageToken) params.set('pageToken',args.pageToken);
  const list = await call(fetchImpl,token,`${API}/messages?${params}`);
  if (!list || (list.messages === undefined && list.resultSizeEstimate !== 0) || (list.messages !== undefined && !Array.isArray(list.messages)) || (list.messages?.length ?? 0) > MAIL_PAGE_SIZE) throw new Error('Mail page invalid');
  const mail=[];
  for (const entry of list.messages ?? []) {
    if (!identifier(entry?.id)) throw new Error('Mail message invalid');
    const raw=await call(fetchImpl,token,`${API}/messages/${encodeURIComponent(entry.id)}?format=full`);
    if (raw?.id !== entry.id) throw new Error('Mail message mismatch');
    if(!unreadInbox(raw))continue;
    const headers=mailDisplayHeaders(raw);
    const normalized=normalizeMessage(raw);
    mail.push({id:raw.id,threadId:raw.threadId,date:Number(raw.internalDate),from:clip(headers.from,200),
      subject:clip(headers.subject,200),text:clip(normalized.text,3500),noText:!normalized.text});
  }
  return validateMailPage({version:MAIL_SYNC_VERSION,mail,nextPageToken:list.nextPageToken ?? null});
}
