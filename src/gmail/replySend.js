/** Account-bound, reviewed Gmail replies. A durable intent precedes the only send POST. */
import { CONSTANTS } from '../utils/constants.js';
import { normalizeReplyText } from './replyText.js';
import { mailDisplayHeaders } from './displayHeaders.js';
import { decideReply } from '../workflow/replyPolicy.js';
import { MAIL_REPLY_VERSION, MAIL_CONTEXT_LIMIT, MAIL_CONTEXT_MESSAGES, validateMailSend, validateMailMessage } from '../../shared/mailReply.js';
const API=CONSTANTS.GMAIL_API_BASE;
const inFlight=new Map();
const result=(status,extra={})=>({version:MAIL_REPLY_VERSION,status,...extra});
const identifier=value=>typeof value==='string' && /^[A-Za-z0-9_-]{1,256}$/.test(value);
const labelsValid=value=>Array.isArray(value) && value.every(label=>typeof label==='string');
const excluded=labels=>labels.includes('DRAFT') || labels.includes('CHAT');
const msgId=value=>typeof value==='string' && !control(value) && /^<[^<>\s]{1,200}@[^<>\s]{1,200}>$/.test(value);
const control=value=>[...value].some(char=>char.charCodeAt(0)<32 || char.charCodeAt(0)===127);
const b64=value=>globalThis.btoa(String.fromCharCode(...new TextEncoder().encode(value)));
const b64url=value=>b64(value).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const sha=async(value,cryptoImpl)=>[...new Uint8Array(await cryptoImpl.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
function mailboxAddress(value) {
 if(typeof value!=='string' || control(value))return null;
 const match=/^(?:(?:"[^"\r\n]*"|[^<>,;"]+)\s*)?<([^<>]+)>\s*$/.exec(value.trim());
 const address=(match?.[1] ?? value).trim();
 return /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(address)?address.toLowerCase():null;
}
function decodeHeader(value) {
 if(control(value))throw new Error('Mail headers unavailable');
 return value.replace(/(\?=)\s+(=\?)/g,'$1$2').replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi,(_all,charset,encoding,data)=>{
  let bytes;
  if(encoding.toLowerCase()==='b')bytes=Uint8Array.from(globalThis.atob(data),char=>char.charCodeAt(0));
  else bytes=Uint8Array.from(data.replace(/_/g,' ').replace(/=([0-9a-f]{2})/gi,(_match,hex)=>String.fromCharCode(parseInt(hex,16))),char=>char.charCodeAt(0));
  const decoded=new TextDecoder(charset,{fatal:true}).decode(bytes);
  if(control(decoded))throw new Error('Mail headers unavailable');
  return decoded;
 });
}
async function call(fetchImpl,token,path,init={}) {
 const response=await fetchImpl(`${API}${path}`,{...init,signal:globalThis.AbortSignal.timeout(15000),headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'}});
 if(!response.ok)throw Object.assign(new Error('Gmail reply unavailable'),{code:'http',status:response.status});
 return response.json();
}
/** Recent prior messages only; never hydrate drafts/chats or file attachments. */
async function readContext({token,raw,members,fetchImpl}) {
 const context={messages:[],truncated:false,unavailable:false};
 const previous=members.filter(item=>item.id!==raw.id && Number(item.internalDate)<Number(raw.internalDate))
  .sort((a,b)=>Number(b.internalDate)-Number(a.internalDate) || a.id.localeCompare(b.id));
 context.truncated=previous.length>MAIL_CONTEXT_MESSAGES;
 let remaining=MAIL_CONTEXT_LIMIT;
 for(const member of previous.slice(0,MAIL_CONTEXT_MESSAGES)) {
  if(!remaining){context.truncated=true;break;}
  try {
   const earlier=await call(fetchImpl,token,`/messages/${encodeURIComponent(member.id)}?format=full`);
   if(earlier?.id!==member.id || earlier.threadId!==raw.threadId || String(earlier.internalDate)!==String(member.internalDate)
    || !Array.isArray(earlier.labelIds) || earlier.labelIds.some(label=>typeof label!=='string')
    || earlier.labelIds.some(label=>['DRAFT','CHAT'].includes(label)))throw new Error('Mail context changed');
   const normalized=await normalizeReplyText(earlier,{fetchAttachment:attachmentId=>call(fetchImpl,token,`/messages/${encodeURIComponent(member.id)}/attachments/${encodeURIComponent(attachmentId)}`)});
   if(!normalized.text)throw new Error('Mail context body unavailable');
   const headers=mailDisplayHeaders(earlier);
   let text=normalized.text.slice(0,remaining);
   // Do not split a Unicode code point at the context budget boundary.
   if(/[\uD800-\uDBFF]$/.test(text))text=text.slice(0,-1);
   if(text.length<normalized.text.length)context.truncated=true;
   context.messages.push({id:member.id,from:decodeHeader(headers.from),subject:decodeHeader(headers.subject),text,date:Number(member.internalDate)});
   remaining-=text.length;
  } catch {context.unavailable=true;}
 }
 context.messages.reverse();return context;
}
async function threadMembers({token,threadId,fetchImpl}) {
 const thread=await call(fetchImpl,token,`/threads/${encodeURIComponent(threadId)}?format=metadata`);
 if(thread?.id!==threadId || !Array.isArray(thread.messages) || thread.messages.length>1000
  || thread.messages.some(item=>!identifier(item?.id) || !Number.isSafeInteger(Number(item.internalDate)) || Number(item.internalDate)<=0 || !labelsValid(item.labelIds))
  || new Set(thread.messages.map(item=>item.id)).size!==thread.messages.length)throw new Error('Mail thread unavailable');
 // Validate even excluded members before trusting the retained set.
 return thread.messages.filter(item=>!excluded(item.labelIds)).map(item=>({id:item.id,internalDate:Number(item.internalDate)}));
}
const memberRevision=members=>JSON.stringify(members.map(item=>[item.id,item.internalDate]).sort((a,b)=>a[0].localeCompare(b[0])));
const sourceLatest=(members,raw)=>members.some(item=>item.id===raw.id && item.internalDate===Number(raw.internalDate))
 && members.every(item=>item.id===raw.id || item.internalDate<Number(raw.internalDate));
async function sourceSnapshot({token,mailbox,messageId,fetchImpl,cryptoImpl}) {
 if(!identifier(messageId) || mailboxAddress(mailbox)!==mailbox)throw new Error('Mail source invalid');
 const profile=await call(fetchImpl,token,'/profile');
 if(String(profile?.emailAddress??'').toLowerCase()!==mailbox)throw new Error('Mail account changed');
 const raw=await call(fetchImpl,token,`/messages/${encodeURIComponent(messageId)}?format=full`);
 if(raw?.id!==messageId || !identifier(raw.threadId))throw new Error('Mail source mismatch');
 if(!labelsValid(raw.labelIds) || excluded(raw.labelIds))throw new Error('Mail source labels invalid');
 const normalized=await normalizeReplyText(raw,{fetchAttachment:attachmentId=>call(fetchImpl,token,`/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`)});
 let display;
 try {display=mailDisplayHeaders(raw);} catch {display={from:'Ambiguous sender — open Gmail',subject:'Ambiguous subject — open Gmail'};}
 try {display={from:decodeHeader(display.from),subject:decodeHeader(display.subject)};} catch {display={from:'Unsupported sender header — open Gmail',subject:'Unsupported subject header — open Gmail'};}
 const members=await threadMembers({token,threadId:raw.threadId,fetchImpl});
 const context=await readContext({token,raw,members,fetchImpl});
 // Context hydration adds network requests; verify the thread again before authorizing a reply.
 const currentMembers=await threadMembers({token,threadId:raw.threadId,fetchImpl});
 const latest=sourceLatest(members,raw) && sourceLatest(currentMembers,raw) && memberRevision(members)===memberRevision(currentMembers);
 const headers=normalized.headers;
 let policy=decideReply(normalized);
 const from=headers.from.length===1?mailboxAddress(headers.from[0]):null;
 const to=headers.replyTo.length===0?from:headers.replyTo.length===1?mailboxAddress(headers.replyTo[0]):null;
 const messageIdHeader=headers.messageId.length===1?headers.messageId[0]:'';
 let subject='';
 try {subject=headers.subject.length===1?decodeHeader(headers.subject[0]):'';} catch { /* An unsafe header cannot reach MIME. */ }
 if(subject)policy=decideReply({...normalized,headers:{...headers,subject:[subject]}});
 const references=headers.references.length<=1?(headers.references[0]??'').trim():null;
 const refs=references?references.split(/\s+/):[];
 if(!from || !to || !msgId(messageIdHeader) || !subject || references===null || !refs.every(msgId))policy={decision:'blocked',reason:'reply_headers_invalid'};
 // Missing parcel identity is resolved explicitly by the bot workflow before drafting.
 if(policy.reason==='no_consignment')policy={...policy,decision:'draft',consignments:[]};
 if(context.unavailable)policy={decision:'blocked',reason:'context_unavailable'};
 if(!latest)policy={decision:'blocked',reason:'thread_changed'};
 const replyAllowed=policy.decision==='draft';
 const revision=await sha(JSON.stringify({mailbox,id:raw.id,threadId:raw.threadId,headers:raw.payload?.headers,text:normalized.text,
  context,members:members.map(item=>[item.id,item.internalDate]).sort((a,b)=>a[0].localeCompare(b[0]))}),cryptoImpl);
 const message=validateMailMessage({version:MAIL_REPLY_VERSION,id:raw.id,threadId:raw.threadId,mailbox,...display,text:normalized.text,
  noText:!normalized.text,replyAllowed,reason:normalized.reason || (replyAllowed?null:policy.reason),to:replyAllowed?to:'',revision,
  consignments:policy.consignments ?? [],context});
 return {message,subject,messageIdHeader,references:refs};
}
export async function readMailReply({token,mailbox,messageId,fetchImpl=globalThis.fetch,cryptoImpl=globalThis.crypto}) {
 return (await sourceSnapshot({token,mailbox,messageId,fetchImpl,cryptoImpl})).message;
}
function subjectHeader(subject) {
 // Encoded words below the RFC 2047 length limit; split by code point, never inside UTF-8 bytes.
 const chunks=[];let chunk='';
 for(const char of subject){if(new TextEncoder().encode(chunk+char).length>36){chunks.push(chunk);chunk='';}chunk+=char;}
 if(chunk)chunks.push(chunk);
 return chunks.map(value=>`=?UTF-8?B?${b64(value)}?=`).join('\r\n ');
}
function mimeReply(source,args) {
 const references=[...source.references,source.messageIdHeader];
 const body=b64(args.body.replace(/\r?\n/g,'\r\n')).match(/.{1,76}/g).join('\r\n');
 return [`From: ${args.mailbox}`,`To: ${args.to}`,`Subject: ${subjectHeader(source.subject)}`,
  `Date: ${new Date().toUTCString()}`,`Message-ID: <${args.operationId}@dpd-assistance.invalid>`,
  `In-Reply-To: ${source.messageIdHeader}`,`References: ${references.join('\r\n ')}`,
  'MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',body].join('\r\n');
}
/** Ledger is keyed by account + source, not by click, and survives worker restarts. */
export async function sendMailReply({token,mailbox,args,storage=globalThis.chrome?.storage?.local,fetchImpl=globalThis.fetch,cryptoImpl=globalThis.crypto}) {
 try {validateMailSend(args);if(args.mailbox!==mailbox)throw new Error();} catch {return result('refused',{reason:'confirmation_invalid'});}
 const key=`mail-reply-send-v1:${await sha(`${mailbox}\n${args.messageId}`,cryptoImpl)}`;
 const requestHash=await sha(JSON.stringify(args),cryptoImpl);
 if(inFlight.has(key)){const pending=inFlight.get(key);return pending.requestHash===requestHash?pending.work:result('refused',{reason:'different_send_in_progress'});}
 const work=(async()=>{
  let saved;
  try {saved=(await storage.get(key))?.[key];} catch {return result('refused',{reason:'send_ledger_unavailable'});}
  if(saved){
   if(saved.status==='sent')return saved.requestHash===requestHash && identifier(saved.messageId)?result('sent',{messageId:saved.messageId}):result('refused',{reason:'already_sent'});
   return result('uncertain',{reason:'previous_send_unconfirmed'});
  }
  let source;
  try {source=await sourceSnapshot({token,mailbox,messageId:args.messageId,fetchImpl,cryptoImpl});} catch {return result('refused',{reason:'source_unavailable'});}
  if(!source.message.replyAllowed || source.message.threadId!==args.threadId || source.message.to!==args.to || source.message.revision!==args.expectedRevision)
   return result('refused',{reason:'source_changed'});
  const raw=b64url(mimeReply(source,args));
  try {await storage.set({[key]:{version:1,status:'sending',requestHash,operationId:args.operationId,at:Date.now()}});} catch {return result('refused',{reason:'send_ledger_unavailable'});}
  let sent;
  try {sent=await call(fetchImpl,token,'/messages/send',{method:'POST',body:JSON.stringify({raw,threadId:args.threadId})});}
  catch {return result('uncertain',{reason:'send_unconfirmed'});}
  if(!identifier(sent?.id) || sent.threadId!==args.threadId)return result('uncertain',{reason:'send_unconfirmed'});
  try {await storage.set({[key]:{version:1,status:'sent',messageId:sent.id,requestHash,operationId:args.operationId,at:Date.now()}});} catch {return result('uncertain',{reason:'send_ledger_unavailable'});}
  return result('sent',{messageId:sent.id});
 })().finally(()=>inFlight.delete(key));
 inFlight.set(key,{requestHash,work});return work;
}
