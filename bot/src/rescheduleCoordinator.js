import { RESCHEDULE_READ_MESSAGES } from '../../shared/rescheduleReadDiagnostics.js';
import { planReschedule } from './reschedulePlan.js';
/** The bot owns policy and subtraction; the browser receives only exact targets. */
export function createRescheduleCoordinator({registry,enqueueAndWait,acknowledgeResult,guildId,now=Date.now}) {
  return async function reschedule(task,options) {
    const startedAt=now();
    const senderPolicy=registry.begin();
    let readResult,applyStarted=false;
    try {
      let executionPlan;
      if(task.args.mode==='all') {
        readResult=await enqueueAndWait({...task,command:'reschedule_read',args:{version:1,senderPolicy}},options);
        if(readResult.status!=='done')throw new Error(Object.values(RESCHEDULE_READ_MESSAGES).includes(readResult.summary) ? readResult.summary : RESCHEDULE_READ_MESSAGES.SOURCE);
        executionPlan=planReschedule(readResult.parcel?.rescheduleSource,senderPolicy);
      }
      const preparedAt=now();
      applyStarted=true;
      const result=await enqueueAndWait({...task,command:'reschedule_apply',args:{...task.args,senderPolicy,...(executionPlan?{executionPlan}:{})}},options);
      const completedAt=now();
      result.rescheduleTiming={totalMs:Math.max(0,completedAt-startedAt),preparationMs:Math.max(0,preparedAt-startedAt),
        executionMs:Math.max(0,completedAt-preparedAt),completedAt:new Date(completedAt).toISOString()};
      // A terminal result closes the lease. A transport/timeout exception keeps it,
      // including after restart, because a claimed worker may still be executing.
      registry.finish(senderPolicy.leaseId);
      if(readResult?.id)await acknowledgeResult(readResult.id,{requestedBy:task.requestedBy,guildId:task.guildId??guildId}).catch(()=>{});
      return result;
    } catch(error) {
      if(!applyStarted)registry.finish(senderPolicy.leaseId); // This stage is strictly GET-only.
      throw error;
    }
  };
}
