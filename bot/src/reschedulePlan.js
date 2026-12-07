import { validateReschedulePolicy, validateExecutionPlan } from '../../shared/reschedulePolicy.js';
import { irishDay } from '../../shared/depotCalendar.js';
const invalid=()=>{throw new Error('Reschedule lists incomplete, conflicting or expired; nothing changed');};
function identities(items) {
  if(!Array.isArray(items) || items.length>5000)invalid();
  const byId=new Map(),byNumber=new Map();
  for(const item of items) {
    if(!/^\d{9}(?:\d{5})?$/.test(item?.consNumber ?? '') || !/^\d{1,32}$/.test(item?.consId ?? '')
      || (byId.has(item.consId)&&byId.get(item.consId)!==item.consNumber)
      || (byNumber.has(item.consNumber)&&byNumber.get(item.consNumber)!==item.consId))invalid();
    byId.set(item.consId,item.consNumber);byNumber.set(item.consNumber,item.consId);
  }
  return byId;
}
/** Linear Set subtraction happens on the bot, without scan histories. */
export function planReschedule(source,policy,now=Date.now()) {
  validateReschedulePolicy(policy,now);
  const checkedAt=Date.parse(source?.checkedAt);
  if(source?.version!==1 || !/^\d{1,4}$/.test(source.depot ?? '') || !Number.isFinite(checkedAt)
    || checkedAt>now || now-checkedAt>15*60000 || irishDay(new Date(checkedAt))!==irishDay(new Date(now))
    || !Array.isArray(source.accounts) || source.accounts.length!==policy.senders.length)invalid();
  const pending=identities(source.pending), protectedIds=new Map(),protectedNumbers=new Map(),seen=new Set();
  for(const group of source.accounts) {
    const sender=policy.senders.find(sender=>sender.account===group.account);
    if(!sender || seen.has(group.account) || group.error)invalid();
    seen.add(group.account);
    for(const [consId,consNumber] of identities(group.items)) {
      if(protectedIds.has(consId) || protectedNumbers.has(consNumber))invalid();
      protectedIds.set(consId,{consNumber,category:sender.category});protectedNumbers.set(consNumber,consId);
    }
  }
  const targets=[],protectedSkipped={food:0,pharma:0};
  for(const [consId,consNumber] of pending) {
    const protectedItem=protectedIds.get(consId);
    if(protectedItem) {
      if(protectedItem.consNumber!==consNumber)invalid();
      protectedSkipped[protectedItem.category]++;
    } else {
      if(protectedNumbers.has(consNumber) || !/^\d{9}$/.test(consNumber))invalid();
      targets.push({consId,consNumber,type:'PopUp'});
    }
  }
  return validateExecutionPlan({version:1,depot:source.depot,day:irishDay(new Date(now)),expiresAt:checkedAt+15*60000,targets,protectedSkipped},now);
}
