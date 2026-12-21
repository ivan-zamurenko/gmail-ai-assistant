import { irishDay } from '../../shared/depotCalendar.js';

// Each adapter returns counters only. A failed, stale or absent source is never a successful zero.
export async function readWorkdaySources({mailStore,pendingBoard,senderLists,day,now}) {
  const [mail,pending,senders]=await Promise.all([mailStore,pendingBoard,senderLists].map(async store=>{
    try {return await store?.workday();} catch {return null;}
  }));
  const fresh=(at,ttl)=>{
    const time=Date.parse(at);
    return Number.isFinite(time) && time<=now.getTime()+60000 && time+ttl>now.getTime() && irishDay(new Date(time))===day;
  };
  const listLifetime=12*3600000;
  return {
    // The automatic mailbox poll runs every two minutes. Do not retain yesterday's inbox count.
    mail:mail && fresh(mail.at,5*60000) ? mail : {status:'unknown',unread:null,due:null,at:null},
    pending:pending && fresh(pending.at,listLifetime) ? pending : {status:'unknown',count:null,at:null},
    senders:senders?.flatMap(sender=>{
      if(!fresh(sender.at,listLifetime))return [{name:sender.name,category:sender.category,status:'unknown',at:null,
        total:null,ofd:null,depot:null,delivered:null}];
      return sender.status==='empty'?[]:[sender];
    }) ?? null,
  };
}
