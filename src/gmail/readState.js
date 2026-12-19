import { CONSTANTS } from '../utils/constants.js';
import { MAIL_READ_STATE_VERSION, validateMailMarkRead } from '../../shared/mailReadState.js';
const API=CONSTANTS.GMAIL_API_BASE;
const labelsValid=value=>Array.isArray(value) && value.every(label=>typeof label==='string');
const excluded=labels=>['CHAT','DRAFT','TRASH','SPAM'].some(label=>labels.includes(label));
/** Only the chosen message loses UNREAD; neither its thread nor newer mail is changed. */
export async function markMailRead({token,mailbox,args,fetchImpl=globalThis.fetch}){
 let identity={};
 const result=status=>({version:MAIL_READ_STATE_VERSION,status,...identity});
 try{
  validateMailMarkRead(args);
  identity={messageId:args.messageId,threadId:args.threadId,mailbox:args.mailbox};
  if(args.mailbox!==mailbox)return result('refused');
 }catch{return result('refused');}
 const matches=value=>value?.id===args.messageId && value.threadId===args.threadId && labelsValid(value.labelIds);
 const call=async(path,init={})=>{
  const response=await fetchImpl(`${API}${path}`,{...init,signal:globalThis.AbortSignal.timeout(15000),headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'}});
  if(!response.ok)throw new Error('Gmail read-state unavailable');
  return response.json();
 };
 try{
  const profile=await call('/profile');
  if(String(profile?.emailAddress??'').toLowerCase()!==mailbox)return result('refused');
  const source=await call(`/messages/${encodeURIComponent(args.messageId)}?format=minimal`);
  if(!matches(source) || excluded(source.labelIds))return result('refused');
  if(!source.labelIds.includes('UNREAD'))return result('read');
 }catch{return result('refused');}
 try{
  // No transport retries: a lost response may follow a completed mutation.
  const changed=await call(`/messages/${encodeURIComponent(args.messageId)}/modify`,{method:'POST',body:JSON.stringify({removeLabelIds:['UNREAD']})});
  return result(matches(changed) && !changed.labelIds.includes('UNREAD')?'read':'uncertain');
 }catch{return result('uncertain');}
}
