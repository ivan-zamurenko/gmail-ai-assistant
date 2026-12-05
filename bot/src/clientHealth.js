/** Read-only capability probe. No depot requests, no automatic replay of operations. */
export const CLIENT_MESSAGES = Object.freeze({
  outdated:'Робочий клієнт застарів. Онови розширення до 6.3.0.130 і перезавантаж Dashboard.',
  unavailable:'Робочий клієнт не відповів. Перевір Chrome та розширення на робочому ПК. Операцію не запущено.',
  dashboard:'Клієнт відповідає. Відкрий авторизований Dashboard одного депо й повтори команду.',
});
export function createClientHealth({enqueueAndWait,acknowledgeResult,guildId,now=Date.now}) {
  let snapshot={state:'unknown',checkedAt:0,lastSeen:0},inFlight;
  const actor={requestedBy:'system-client-health',guildId};
  function get() {
    return {...snapshot,...(snapshot.checkedAt && now()-snapshot.checkedAt>90000?{state:'unknown'}:{})};
  }
  async function poll(force=false) {
    if(inFlight)return inFlight;
    if(!force && snapshot.checkedAt && now()-snapshot.checkedAt<45000)return get();
    inFlight=(async()=>{
      try {
        const result=await enqueueAndWait({command:'client_status',args:{version:1},...actor},{timeoutMs:25000,claimWindowMs:15000});
        const status=result.parcel?.clientStatus;
        const lastSeen=result.completedAt?.toMillis?.() ?? now();
        if(result.status==='done' && status?.version===1 && /^\d+(?:\.\d+){2,3}$/.test(status.extensionVersion ?? '')
          && typeof status.dashboardReady==='boolean' && Array.isArray(status.commands)
          && status.commands.length<=20 && status.commands.every(command=>/^[a-z_]{1,32}$/.test(command))) {
          snapshot={state:'ready',checkedAt:now(),lastSeen,extensionVersion:status.extensionVersion,dashboardReady:status.dashboardReady,commands:status.commands};
        } else if(result.status==='error' && result.summary==='Невідома queue command') snapshot={state:'outdated',checkedAt:now(),lastSeen};
        else snapshot={...snapshot,state:'unknown',checkedAt:now()};
        await acknowledgeResult(result.id,actor).catch(()=>{});
      } catch {snapshot={...snapshot,state:'unknown',checkedAt:now()};}
      return get();
    })().finally(()=>{inFlight=null;});
    return inFlight;
  }
  async function requireReady(command) {
    const status=await poll();
    const reason=status.state==='outdated'?'outdated':status.state!=='ready'?'unavailable'
      :!status.commands.includes(command)?'outdated':!status.dashboardReady?'dashboard':null;
    if(reason)throw Object.assign(new Error(CLIENT_MESSAGES[reason]),{code:'CLIENT_NOT_READY'});
  }
  return {get,poll,requireReady};
}
export function clientHealthText(status) {
  if(!status)return '⚪ Ще не перевірено';
  const contact=status.lastSeen?`\nОстання відповідь: <t:${Math.floor(status.lastSeen/1000)}:R>`:'';
  if(status.state==='outdated')return '🟠 Клієнт відповідає, але потребує оновлення'+contact;
  if(status.state!=='ready')return '⚪ Немає свіжого підтвердження зв’язку'+contact;
  return `🟢 Клієнт ${status.extensionVersion} відповідає\n${status.dashboardReady?'Dashboard знайдено':'⚠️ Відкрий Dashboard одного депо'}${contact}`;
}
