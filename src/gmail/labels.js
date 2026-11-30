import { requireCapability } from '../config/capabilities.js';
/**
 * gmail/labels.js
 * ===============
 * Labels are the queue. A message carrying AI-Reply is waiting to be handled,
 * and moving its labels is how it leaves the queue — no separate bookkeeping.
 */

import { getAuthToken } from '../auth/getAuthToken.js';
import { request }      from '../utils/request.js';
import { CONSTANTS }    from '../utils/constants.js';

const API = CONSTANTS.GMAIL_API_BASE;

async function authHeader() {
  requireCapability('gmailRead', { manifest: chrome.runtime.getManifest() });
  return { Authorization: `Bearer ${await getAuthToken()}` };
}

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(value);

/** Gmail addresses labels by id, not by the name shown in the UI. */
export async function findLabelId(name) {
  if (typeof name !== 'string' || !name || name.length > 225) throw new Error('Gmail label name invalid');
  const labelsResponse = await request.get(`${API}/labels`, { headers: await authHeader() });
  if (!record(labelsResponse) || !Array.isArray(labelsResponse.labels) || labelsResponse.labels.length > 10000
      || labelsResponse.labels.some(label => !record(label) || !identifier(label.id) || typeof label.name !== 'string')) {
    throw new Error('Gmail labels response invalid');
  }
  const matches = labelsResponse.labels.filter(label => label.name === name);
  if (matches.length > 1) throw new Error('Gmail labels response invalid');
  return matches[0]?.id ?? null;
}

/** Read-only bounded enumeration, not a mailbox snapshot or processed count. */
export async function listByLabel(labelId, { maxPages = 20, maxMessages = 1000, signal } = {}) {
  if (!identifier(labelId)) throw new Error('Gmail label invalid');
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 100
      || !Number.isInteger(maxMessages) || maxMessages < 1 || maxMessages > 10000) {
    throw new Error('Gmail queue options invalid');
  }
  const headers = await authHeader();
  const ids = new Set();
  const tokens = new Set();
  let pageToken = '';
  const result = reason => ({ ids: [...ids], complete: reason === null, reason });
  for (let page = 0; page < maxPages; page++) {
    const params = new URLSearchParams({ labelIds: labelId });
    if (pageToken) params.set('pageToken', pageToken);
    const messagesResponse = await request.get(`${API}/messages?${params}`, { headers, signal });
    if (!record(messagesResponse) || (messagesResponse.messages !== undefined && !Array.isArray(messagesResponse.messages))
        || (messagesResponse.messages?.length ?? 0) > 500
        || messagesResponse.messages?.some(message => !record(message) || !identifier(message.id))
        || (messagesResponse.nextPageToken !== undefined
          && (typeof messagesResponse.nextPageToken !== 'string' || messagesResponse.nextPageToken.length > 2048))) {
      throw new Error('Gmail queue response invalid');
    }
    for (const { id } of messagesResponse.messages ?? []) {
      if (!ids.has(id) && ids.size === maxMessages) return result('message_limit');
      ids.add(id);
    }
    pageToken = messagesResponse.nextPageToken ?? '';
    if (!pageToken) return result(null);
    if (tokens.has(pageToken)) return result('repeated_page_token');
    if (ids.size === maxMessages) return result('message_limit');
    tokens.add(pageToken);
  }
  return result('page_limit');
}

export async function moveLabels() {
  requireCapability('gmailModify');
}
