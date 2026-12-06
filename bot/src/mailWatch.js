/** Polls the work-PC extension for new depot22 mail and posts each message once. */
import { COMMANDS } from './contract.js';
import { safeErrorMessage } from './errors.js';
import { renderMailCard, renderNotice } from './mailViews.js';

export const MAIL_ACTOR = 'mail-watch';

export function createMailWatch({ enqueueAndWait, acknowledgeResult, getChannel, store, guildId, trackMessage = () => {}, now = Date.now, log = console }) {
  let running = null;
  let problem = null;

  async function notify(text) {
    try { trackMessage(await (await getChannel()).send(renderNotice(text))); } catch (error) { log.error('Mail notice failed:', safeErrorMessage(error, 'Discord send failed')); }
  }

  async function run() {
    let result;
    try {
      result = await enqueueAndWait({ command: COMMANDS.MAIL_CHECK, args: {}, requestedBy: MAIL_ACTOR }, { timeoutMs: 90_000 });
    } catch (error) {
      result = { status: 'error', summary: safeErrorMessage(error, 'Work PC is not responding') };
    }
    if (result.id) await acknowledgeResult(result.id, { requestedBy: MAIL_ACTOR, guildId }).catch(() => {});
    if (result.status !== 'done') {
      // One notice per distinct problem, not one every two minutes.
      if (problem !== result.summary) { problem = result.summary; await notify(`⚠️ **Mailbox checks unavailable:** ${result.summary}`); }
      return;
    }
    if (problem) { problem = null; await notify('✅ **Mailbox checks have resumed.**'); }
    const mail = Array.isArray(result.parcel?.mail) ? result.parcel.mail : [];
    const channel = mail.some(item => !store.has(item?.id)) ? await getChannel() : null;
    for (const item of [...mail].reverse()) {
      if (typeof item?.id !== 'string' || store.has(item.id)) continue;
      const entry = { ...item, seenAt: now() };
      const posted = await channel.send(renderMailCard(entry));
      store.put({ ...entry, postedId: posted.id });
      trackMessage(posted, () => store.update(item.id, { postedId: null }));
    }
    store.prune();
  }

  /** Concurrent callers share one in-flight check. */
  function poll() {
    running ??= run().catch(error => log.error('Mail poll failed:', safeErrorMessage(error, 'Mail poll failed'))).finally(() => { running = null; });
    return running;
  }

  return { poll };
}
