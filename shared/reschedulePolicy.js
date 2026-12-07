/** Bot-issued policy; no sender configuration is bundled into the executor. */
export function validateReschedulePolicy(policy, now=Date.now()) {
  if(policy?.version!==2 || !Number.isSafeInteger(policy.revision) || policy.revision<1
    || !Number.isFinite(policy.issuedAt) || !Number.isFinite(policy.expiresAt)
    || policy.issuedAt>now || policy.expiresAt<=now || policy.expiresAt-policy.issuedAt>2*60*60_000
    || !Array.isArray(policy.senders) || policy.senders.length>10) throw new Error('Sender policy missing or expired; run /reschedule in Discord');
  const accounts=new Set();
  for(const sender of policy.senders) {
    if(!/^[A-Z0-9]{1,16}$/.test(sender?.account ?? '') || !['food','pharma'].includes(sender.category) || accounts.has(sender.account))throw new Error('Invalid sender policy');
    accounts.add(sender.account);
  }
  return policy;
}

export function validateExecutionPlan(plan,now=Date.now()) {
  if(plan?.version!==1 || !/^\d{1,4}$/.test(plan.depot ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(plan.day ?? '')
    || !Number.isFinite(plan.expiresAt) || plan.expiresAt<=now || plan.expiresAt>now+15*60000
    || !Array.isArray(plan.targets) || plan.targets.length>5000
    || ['food','pharma'].some(category=>!Number.isSafeInteger(plan.protectedSkipped?.[category]) || plan.protectedSkipped[category]<0))throw new Error('Invalid execution plan');
  if(new globalThis.TextEncoder().encode(JSON.stringify(plan)).byteLength>180000)throw new Error('Execution plan size limit exceeded');
  const ids=new Set(),numbers=new Set();
  for(const target of plan.targets) {
    if(!/^\d{9}$/.test(target?.consNumber ?? '') || !/^\d{1,32}$/.test(target?.consId ?? '') || target.type!=='PopUp'
      || ids.has(target.consId) || numbers.has(target.consNumber))throw new Error('Invalid exact target');
    ids.add(target.consId);numbers.add(target.consNumber);
  }
  return plan;
}
