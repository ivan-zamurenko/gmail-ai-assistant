import { STATUS, TASKS_COLLECTION } from './contract.js';
import { buildPendingTask } from './pendingTask.js';
import { safeErrorMessage } from './errors.js';

/** Queue control flow with explicit infrastructure ports; importing never starts Firebase. */
export function createQueueService({
  db, executorUid, guildId, serverTimestamp, timestampFromMillis, randomId,
  now = Date.now, scheduleTimeout = setTimeout, cancelTimeout = clearTimeout,
}) {
  const TERMINAL = new Set([STATUS.DONE, STATUS.ERROR, STATUS.CANCELLED]);

  const RETENTION_MS = 24 * 60 * 60_000;
  const CLOCK_SKEW_MS = 5 * 60_000; // Bounded tolerance for server timestamp vs Mac clock.
  const tasks = () => db.collection(TASKS_COLLECTION);
  const millis = value => typeof value?.toMillis === 'function' ? value.toMillis() : NaN;
  const owned = (data, actor) => data?.executorUid === executorUid
    && data?.delivery?.version === 1 && data.delivery.guildId === guildId
    && actor?.guildId === guildId && data.requestedBy === actor.requestedBy;
  const available = data => TERMINAL.has(data?.status) && !data.delivery?.deliveredAt
    && Number.isFinite(millis(data.completedAt))
    && millis(data.completedAt) <= now() + CLOCK_SKEW_MS && now() - millis(data.completedAt) < RETENTION_MS;

  async function getResult(id, actor) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(id)) return null;
    const snapshot = await tasks().doc(id).get();
    const data = snapshot.exists ? snapshot.data() : null;
    return owned(data, actor) && available(data) ? { ...data, id: snapshot.id } : null;
  }

  async function listResults(actor, consignment) {
    if (actor?.guildId !== guildId || typeof actor.requestedBy !== 'string') return [];
    if (consignment !== undefined && !/^(?:\d{9}|\d{14})$/.test(consignment)) return [];
    const snapshots = await tasks().where('requestedBy', '==', actor.requestedBy).get();
    return snapshots.docs.map(taskSnapshot => ({ ...taskSnapshot.data(), id: taskSnapshot.id }))
      .filter(data => owned(data, actor) && available(data)
        && (consignment === undefined || data.args?.conId === consignment || data.parcel?.consNumber === consignment))
      .sort((firstTask, secondTask) => millis(secondTask.completedAt) - millis(firstTask.completedAt));
  }

  async function acknowledgeResult(id, actor) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(id)) return false;
    const taskReference = tasks().doc(id);
    const marked = await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(taskReference);
      const data = snapshot.exists ? snapshot.data() : null;
      if (!owned(data, actor) || !TERMINAL.has(data.status)) return false;
      transaction.update(taskReference, { delivery: { ...data.delivery, deliveredAt: serverTimestamp() } });
      return true;
    });
    if (marked) await taskReference.delete();
    return marked;
  }

  async function sweepResults() {
    const snapshots = await tasks().where('executorUid', '==', executorUid).get();
    for (const snapshot of snapshots.docs) {
      const taskReference = tasks().doc(snapshot.id);
      // Recheck transactionally: a stale query must never delete active work.
      await db.runTransaction(async transaction => {
        const current = await transaction.get(taskReference);
        if (!current.exists) return;
        const data = current.data();
        if (data.executorUid !== executorUid || !TERMINAL.has(data.status)) return;
        if (data.delivery?.guildId && data.delivery.guildId !== guildId) return;
        if (data.delivery?.deliveredAt || !Number.isFinite(millis(data.completedAt))
            || millis(data.completedAt) > now() + CLOCK_SKEW_MS
            || now() - millis(data.completedAt) >= RETENTION_MS) transaction.delete(taskReference);
      });
    }
  }

  /**
   * Drops a task on the queue and resolves with the extension's result document.
   * Timeout cancels pending work; claimed work rejects as uncertain without replay.
   */
  function enqueueAndWait(task, {
    timeoutMs = 5 * 60_000,
    claimWindowMs = 60_000,
    onProgress,
  } = {}) {
    const id  = randomId();
    const taskReference = db.collection(TASKS_COLLECTION).doc(id);

    const record = buildPendingTask(task, {
      id,
      executorUid: executorUid,
      createdAt: serverTimestamp(),
      expiresAt: timestampFromMillis(now() + claimWindowMs),
    });

    record.delivery = { version: 1, guildId };

    return new Promise((resolvePromise, reject) => {
      let settled = false;
      let unsubscribe = () => {};
      let lastProgress = '';

      const cleanup = () => {
        cancelTimeout(timer);
        unsubscribe();
      };
      const finishWithResult = (data) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolvePromise({ ...data, id });
      };
      const finishWithError = (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };

      const timer = scheduleTimeout(async () => {
        try {
          const data = await db.runTransaction(async (transaction) => {
            const taskSnapshot = await transaction.get(taskReference);
            if (!taskSnapshot.exists) return null;
            const current = taskSnapshot.data();
            if (current.status === STATUS.PENDING) {
              const cancelled = {
                ...current,
                status: STATUS.CANCELLED,
                summary: 'Task expired before execution',
              };
              transaction.update(taskReference, {
                status:      STATUS.CANCELLED,
                summary:     cancelled.summary,
                completedAt: serverTimestamp(),
              });
              return cancelled;
            }
            return current;
          });

          if (data && TERMINAL.has(data.status)) finishWithResult(data);
          else finishWithError(new Error(
            data?.status === STATUS.CLAIMED
              ? 'Extension started execution, but the result is unconfirmed. Do not retry the live command automatically.'
              : 'Extension did not respond in time — check its status and depot session.',
          ));
        } catch (error) {
          finishWithError(new Error(safeErrorMessage(error)));
        }
      }, timeoutMs);

      unsubscribe = taskReference.onSnapshot(
        (taskSnapshot) => {
          const data = taskSnapshot.data();
          if (!data) return;
          if (data.status === STATUS.CLAIMED && typeof onProgress === 'function') {
            const progress = {
              stage: data.progressStage,
              current: data.progressCurrent,
              total: data.progressTotal,
              elapsedMs: data.progressMs,
            };
            const key = JSON.stringify(progress);
            if (typeof progress.stage === 'string' && key !== lastProgress) {
              lastProgress = key;
              try { onProgress(progress); } catch { /* UI diagnostics must not stop work */ }
            }
          }
          if (!TERMINAL.has(data.status)) return;
          finishWithResult(data);
        },
        // Do not reject early: the extension may already have claimed/executed the
        // task. The timeout transaction will determine pending vs claimed safely.
        (error) => console.error('Queue listener error:', safeErrorMessage(error)),
      );

      taskReference.set(record).catch((error) => {
        finishWithError(new Error(safeErrorMessage(error)));
      });
    });
  }

  return { enqueueAndWait, getResult, listResults, acknowledgeResult, sweepResults };
}
