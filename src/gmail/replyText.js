/** Full textual MIME body for owner review. Inert HTML parsing never loads resources. */
import { parse } from 'parse5';
import { normalizeMessage } from './mime.js';
const LIMIT=65536;
const fail=reason=>{throw new Error(reason);};
const omit=new Set(['head','script','style','template','noscript','iframe','object']);
const blocks=new Set(['p','div','section','article','header','footer','blockquote','ul','ol','li','table','tr','h1','h2','h3','h4','h5','h6','pre']);
function htmlText(html) {
 const root=parse(html,{scriptingEnabled:false});let nodes=0;
 function walk(node,depth=0,pre=false) {
  if(++nodes>50000 || depth>512)fail('payload_too_large');
  const tag=node.tagName;
  const attrs=Object.fromEntries((node.attrs??[]).map(attr=>[attr.name,attr.value]));
  if(omit.has(tag) || Object.hasOwn(attrs,'hidden') || attrs['aria-hidden']==='true'
   || /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)\s*(?:!important)?\s*(?:;|$)/i.test(attrs.style??''))return '';
  if(node.nodeName==='#text')return pre?node.value:node.value.replace(/\s+/g,' ');
  if(tag==='br')return '\n';
  if(tag==='img')return attrs.alt??'';
  const text=(node.childNodes??[]).map(child=>walk(child,depth+1,pre||tag==='pre')).join('');
  return blocks.has(tag)?`\n${text}\n`:['td','th'].includes(tag)?`${text}\t`:text;
 }
 return walk(root).replace(/[ \t]+\n/g,'\n').replace(/\n[ \t]+/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
const encode=value=>globalThis.btoa(Array.from(new TextEncoder().encode(value),byte=>String.fromCharCode(byte)).join('')).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
/** Only inline textual attachmentId bodies are hydrated; file attachments stay untouched. */
export async function normalizeReplyText(raw,{fetchAttachment}) {
 const original=normalizeMessage(raw);
 if(['invalid_message','invalid_mime','invalid_headers','payload_too_large','invalid_encoding'].includes(original.reason))return original;
 let parts=0,headersSize=0,encodedSize=0;
 function headers(part) {
  if(part.headers===undefined)return [];
  if(!Array.isArray(part.headers)||part.headers.length>100)fail('invalid_headers');
  for(const entry of part.headers){
   if(typeof entry?.name!=='string'||typeof entry.value!=='string'||entry.name.length>256||entry.value.length>4096)fail('invalid_headers');
   headersSize+=entry.name.length+entry.value.length;if(headersSize>16384)fail('payload_too_large');
  }
  return part.headers;
 }
 const attached=part=>Boolean(part.filename || (part.headers??[]).some(header=>header.name?.toLowerCase()==='content-disposition' && /^\s*attachment(?:;|\s|$)/i.test(header.value)));
 function hasPlain(part){return !attached(part) && (part.mimeType==='text/plain' || part.parts?.some(hasPlain));}
 async function walk(part,depth=0) {
  if(++parts>100 || depth>12)fail('payload_too_large');
  if(!part || typeof part!=='object' || typeof part.mimeType!=='string' || part.mimeType.length>256)fail('invalid_mime');
  const partHeaders=headers(part);
  if(part.filename!==undefined && typeof part.filename!=='string')fail('invalid_mime');
  if(attached(part))return '';
  if(part.mimeType.startsWith('multipart/')){
   if(!Array.isArray(part.parts)||part.parts.length>100)fail('invalid_mime');
   let selected=part.parts;
   if(part.mimeType==='multipart/alternative'){
    const plain=selected.find(hasPlain);
    if(plain){const text=await walk(plain,depth+1);if(text.trim())return text;selected=selected.filter(child=>child!==plain);}
    selected=selected.slice(-1);
   }
   const values=[];for(const child of selected){const text=await walk(child,depth+1);if(text)values.push(text);}
   return values.join('\n\n');
  }
  if(!['text/plain','text/html'].includes(part.mimeType))return '';
  let body=part.body??{};
  if(typeof body!=='object'||Array.isArray(body))fail('invalid_mime');
  if(body.size!==undefined && (!Number.isSafeInteger(body.size)||body.size<0||body.size>LIMIT))fail('payload_too_large');
  if(body.attachmentId!==undefined){
   if(typeof body.attachmentId!=='string'||!body.attachmentId||body.attachmentId.length>4096)fail('invalid_mime');
   body=await fetchAttachment(body.attachmentId);
  }
  const data=body.data??'';
  if(typeof data!=='string'||!/^[A-Za-z0-9_-]*={0,2}$/.test(data)||data.replace(/=+$/,'').length%4===1)fail('invalid_encoding');
  encodedSize+=data.length;if(encodedSize>131072)fail('payload_too_large');
  const charsets=partHeaders.filter(header=>header.name.toLowerCase()==='content-type').map(header=>/\bcharset\s*=\s*"?([^";\s]+)/i.exec(header.value)?.[1]?.toLowerCase()).filter(Boolean);
  if(new Set(charsets).size>1)fail('unsupported_charset');
  const charset=charsets[0]??'utf-8';
  if(!['utf-8','utf8','us-ascii','iso-8859-1','windows-1252'].includes(charset))fail('unsupported_charset');
  let text;
  try {const bytes=Uint8Array.from(globalThis.atob(data.replace(/-/g,'+').replace(/_/g,'/')),char=>char.charCodeAt(0));
   if(bytes.length>LIMIT)fail('payload_too_large');
   if(charset==='us-ascii' && bytes.some(byte=>byte>127))fail('invalid_encoding');
   text=new TextDecoder(charset,{fatal:true}).decode(bytes).replace(/\r\n?/g,'\n');
  } catch(error){if(['payload_too_large','invalid_encoding'].includes(error.message))throw error;fail('invalid_encoding');}
  return part.mimeType==='text/html'?htmlText(text):text;
 }
 try {
  if(!raw?.payload || !original.messageId || !original.threadId)fail('invalid_message');
  const text=await walk(raw.payload);
  if(text.length>LIMIT)fail('payload_too_large');
  const rootHeaders=(raw.payload.headers??[]).filter(header=>header.name.toLowerCase()!=='content-type');
  return normalizeMessage({...raw,payload:{mimeType:'text/plain',headers:rootHeaders,body:{data:encode(text)}}});
 } catch(error) {
  const reasons=new Set(['invalid_message','invalid_mime','invalid_headers','payload_too_large','invalid_encoding','unsupported_charset']);
  return {...original,status:'needs_review',reason:reasons.has(error.message)?error.message:'body_unavailable',text:''};
 }
}
