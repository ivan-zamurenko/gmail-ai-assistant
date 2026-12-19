/** Explicit exact-message read action; never a thread-wide update or send. */
export const MAIL_READ_STATE_VERSION = 1;
const id=value=>typeof value==='string' && /^[A-Za-z0-9_-]{1,256}$/.test(value);
const address=value=>typeof value==='string' && value.length<=254 && /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(value);
function identity(value){return id(value?.messageId) && id(value?.threadId) && address(value?.mailbox);}
export function validateMailMarkRead(args){
 if(args?.version!==MAIL_READ_STATE_VERSION || !identity(args) || args.confirmed!==true)throw new Error('Mail read-state request invalid');
 return args;
}
export function validateMailReadState(value){
 if(value?.version!==MAIL_READ_STATE_VERSION || !identity(value) || !['read','refused','uncertain'].includes(value.status))throw new Error('Mail read-state result invalid');
 return value;
}
