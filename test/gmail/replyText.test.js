import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeReplyText } from '../../src/gmail/replyText.js';
const encode=value=>globalThis.Buffer.from(value,'utf8').toString('base64url');
const message=payload=>({id:'source',threadId:'thread',payload:{headers:[{name:'From',value:'Demo <sender@example.invalid>'}],...payload}});
test('HTML-only full text uses inert HTML parser, decodes entities and paragraphs without hidden/executable markup',async()=>{
 const raw=message({mimeType:'text/html',body:{data:encode('<html><head><title>not body</title><style>body{}</style></head><body><p>Hi &amp; welcome &#x1F4E6;<p>Parcel <b>123456789</b><br>Next line<script>fetch("https://example.invalid")</script><template>hidden</template><div hidden>secret</div><div style="display: none">hide</div><img src="https://example.invalid/pixel" alt="Parcel photo"></body>')}});
 const normalized=await normalizeReplyText(raw,{fetchAttachment:()=>assert.fail('No attachment fetch')});
 assert.equal(normalized.status,'ready');assert.match(normalized.text,/Hi & welcome 📦\n/);assert.match(normalized.text,/Parcel 123456789\nNext line/);assert.match(normalized.text,/Parcel photo/);assert.doesNotMatch(normalized.text,/fetch|secret|hidden|hide|not body|https/);
});
test('inline text body attachment is read fully; actual attachments and alternate HTML are never fetched',async()=>{
 const calls=[];const raw=message({mimeType:'multipart/mixed',parts:[{mimeType:'multipart/alternative',parts:[
  {mimeType:'text/plain',body:{attachmentId:'inline',size:5000}},
  {mimeType:'text/html',body:{attachmentId:'alternate',size:5000}}]},
  {mimeType:'text/plain',filename:'notes.txt',body:{attachmentId:'file'}},
  {mimeType:'text/html',headers:[{name:'Content-Disposition',value:'attachment'}],body:{attachmentId:'html-file'}}]});
 const text='Full text '.repeat(500);const result=await normalizeReplyText(raw,{fetchAttachment:async id=>{calls.push(id);return {data:encode(text),size:text.length};}});
 assert.equal(result.text,text);assert.deepEqual(calls,['inline']);
});
test('oversized inline body fails explicitly and never returns partial content',async()=>{
 const raw=message({mimeType:'text/plain',body:{attachmentId:'inline',size:1000000}});
 const result=await normalizeReplyText(raw,{fetchAttachment:()=>assert.fail('Oversized fetch refused')});
 assert.equal(result.status,'needs_review');assert.equal(result.text,'');assert.equal(result.reason,'payload_too_large');
});
