import { randomUUID } from 'node:crypto';
import { existsSync,readFileSync,writeFileSync,renameSync,mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { validateSenderRegistry } from '../../shared/senderRegistry.js';
/** One bot writer, atomic local persistence. A lease survives a bot restart. */
export function createSenderRegistryStore({path,seed,now=()=>Date.now()}) {
  let state=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{version:1,revision:1,senders:seed,busyUntil:0};
  state.senders=validateSenderRegistry(state.senders);
  if(state.version!==1 || !Number.isSafeInteger(state.revision) || state.revision<1 || !Number.isFinite(state.busyUntil))throw new Error('Invalid sender registry');
  function save(next) {
    mkdirSync(dirname(path),{recursive:true,mode:0o700});
    writeFileSync(path+'.tmp',JSON.stringify(next),{mode:0o600});renameSync(path+'.tmp',path);state=next;
  }
  const list=()=>globalThis.structuredClone(state.senders);
  function update(account,changes) {
    if(state.busyUntil>now())throw new Error('A reschedule is running or its result is uncertain. Try again after the policy lease ends.');
    const senders=list(),index=senders.findIndex(sender=>sender.account===account);
    if(index<0)senders.push({account,...changes});else senders[index]={...senders[index],...changes};
    save({...state,revision:state.revision+1,senders:validateSenderRegistry(senders)});
  }
  return {list,update,
    begin() {
      if(state.busyUntil>now())throw new Error('Another reschedule may still be running; wait for its result or policy expiry.');
      const issuedAt=now(),expiresAt=issuedAt+2*60*60_000;
      const leaseId=randomUUID();
      save({...state,busyUntil:expiresAt,leaseId});
      return {version:2,leaseId,revision:state.revision,issuedAt,expiresAt,senders:list().filter(sender=>sender.excludeFromReschedule).map(({account,category})=>({account,category}))};
    },
    finish(leaseId){if(state.leaseId===leaseId)save({...state,busyUntil:0,leaseId:null});},
  };
}
