/** Read-only capability probe. No depot requests, no automatic replay of operations. */
export const CLIENT_MESSAGES = Object.freeze({
  outdated:'The work-PC client is outdated. Update the extension and reload the Dashboard.',
  unavailable:'The work-PC client did not respond. Check Chrome and the extension on the work PC. The operation has not started.',
  dashboard:'The client is connected. Open the signed-in Dashboard for one depot and try again.',
});
const minimumClientVersions = {pending_review:[6,3,0,151],reschedule:[6,3,0,143],reschedule_read:[6,3,0,143],reschedule_apply:[6,3,0,143],sender_scan:[6,3,0,135]};
function supportsCommandVersion(version,command) {
  const actual = String(version ?? '').split('.').map(Number);
  const required = minimumClientVersions[command];
  if (!required) return true;
  for (let index = 0; index < required.length; index++) {
    const difference = (actual[index] ?? 0) - required[index];
    if (difference) return difference > 0;
  }
  return true;
}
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
        } else if(result.status==='error' && ['Невідома queue command','Unknown queue command'].includes(result.summary)) snapshot={state:'outdated',checkedAt:now(),lastSeen};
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
      :(!status.commands.includes(command) || !supportsCommandVersion(status.extensionVersion,command))?'outdated':!status.dashboardReady?'dashboard':null;
    if(reason)throw Object.assign(new Error(CLIENT_MESSAGES[reason]),{code:'CLIENT_NOT_READY'});
  }
  return {get,poll,requireReady};
}
export function clientHealthText(status) {
  if(!status)return '⚪ Not checked yet';
  const contact=status.lastSeen?`\n🕒 Last response: <t:${Math.floor(status.lastSeen/1000)}:R>`:'';
  if(status.state==='outdated')return '🟠 Client connected; update required'+contact;
  if(status.state!=='ready')return '⚪ No recent connection confirmation'+contact;
  return `🟢 **Connected** · v${status.extensionVersion}\n${status.dashboardReady?'✅ Dashboard ready':'⚠️ Open the Dashboard for one depot'}${contact}`;
}
