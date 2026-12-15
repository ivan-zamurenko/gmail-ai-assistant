/** Explicitly confirmed mail reply contract; does not alter the legacy draft flow. */
export const MAIL_REPLY_VERSION = 1;
export const MAIL_TEXT_LIMIT = 65536;
export const MAIL_REPLY_LIMIT = 4000;
export const MAIL_CONTEXT_LIMIT = 12000;
export const MAIL_CONTEXT_MESSAGES = 4;
const id=value=>typeof value==='string' && /^[A-Za-z0-9_-]{1,256}$/.test(value);
const address=value=>typeof value==='string' && value.length<=254 && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(value);
export function validateMailRead(args) {
 if(args?.version!==MAIL_REPLY_VERSION || !id(args.messageId))throw new Error('Mail reply request invalid');
 return args;
}
export function validateMailSend(args) {
 validateMailRead(args);
 if(!id(args.threadId) || !address(args.mailbox) || !address(args.to) || args.confirmed!==true
  || typeof args.operationId!=='string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(args.operationId)
  || typeof args.expectedRevision!=='string' || !/^[a-f0-9]{64}$/.test(args.expectedRevision)
  || typeof args.body!=='string' || !args.body.trim() || args.body.length>MAIL_REPLY_LIMIT
  || [...args.body].some(char=>char.charCodeAt(0)===0))throw new Error('Mail send confirmation invalid');
 return args;
}
export function validateMailMessage(message) {
 if(message?.version!==MAIL_REPLY_VERSION || !id(message.id) || !id(message.threadId) || !address(message.mailbox)
  || typeof message.replyAllowed!=='boolean' || typeof message.noText!=='boolean'
  || typeof message.text!=='string' || message.text.length>MAIL_TEXT_LIMIT
  || !['from','subject'].every(key=>typeof message[key]==='string' && message[key].length<=4096)
  || typeof message.revision!=='string' || !/^[a-f0-9]{64}$/.test(message.revision)
  || !Array.isArray(message.consignments) || message.consignments.length>100
  || message.consignments.some(value=>!/^\d{9}(?:\d{5})?$/.test(value))
  || (message.replyAllowed && (!address(message.to) || !message.text || message.noText)))throw new Error('Mail source invalid');
 if(message.context!==undefined) {
  const context=message.context;
  if(!context || typeof context.truncated!=='boolean' || typeof context.unavailable!=='boolean' || (context.unavailable && message.replyAllowed)
   || !Array.isArray(context.messages) || context.messages.length>MAIL_CONTEXT_MESSAGES
   || new Set(context.messages.map(item=>item?.id)).size!==context.messages.length
   || context.messages.some(item=>!id(item?.id) || item.id===message.id || !Number.isSafeInteger(item.date) || item.date<1
    || !['from','subject'].every(key=>typeof item[key]==='string' && item[key].length<=4096)
    || typeof item.text!=='string' || item.text.length>MAIL_CONTEXT_LIMIT)
   || context.messages.reduce((total,item)=>total+item.text.length,0)>MAIL_CONTEXT_LIMIT)throw new Error('Mail context invalid');
 }
 return message;
}
