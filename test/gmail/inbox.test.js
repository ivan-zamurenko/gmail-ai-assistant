import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';

import { checkInbox, markHandled } from '../../src/gmail/inbox.js';

const body = text => Buffer.from(text).toString('base64url');
function gmail(routes) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null });
    const route = routes.find(([pattern]) => pattern.test(String(url)));
    return { ok: true, json: async () => route[1](String(url), init) };
  };
  return { calls, fetchImpl };
}

test('inbox check reads unread Inbox mail regardless of age and never changes it', async () => {
  const { calls, fetchImpl } = gmail([
    [/messages\?/, () => ({ messages: [{ id: 'm1' }] })],
    [/messages\/m1\?format=full/, () => ({ id: 'm1', labelIds:['INBOX','UNREAD'], threadId: 't1', internalDate: '1793900000000', payload: {
      mimeType: 'text/plain', headers: [{ name: 'From', value: 'Jane <jane@example.com>' }, { name: 'Subject', value: 'Parcel 123456789' }],
      body: { data: body('Where is my parcel 123456789?') } } })],
  ]);
  const mail = await checkInbox({ token: 't', fetchImpl });
  const query = new globalThis.URL(calls[0].url).searchParams.get('q');
  assert.match(query, /in:inbox/);
  assert.match(query, /is:unread/);
  assert.match(query, /-in:chats/);
  assert.doesNotMatch(query, /newer_than|after:|AI-Read/);
  assert.deepEqual(mail.map(message => [message.id, message.from, message.subject, message.text]), [['m1', 'Jane <jane@example.com>', 'Parcel 123456789', 'Where is my parcel 123456789?']]);
  assert.ok(calls.every(call => call.method === 'GET'));
});

test('handled mail only gets the AI-Read label (created once), never read/sent', async () => {
  const { calls, fetchImpl } = gmail([
    [/labels$/, (url, init) => (init.method === 'POST' ? { id: 'L9' } : { labels: [{ id: 'INBOX', name: 'INBOX' }] })],
    [/messages\/m1\/modify/, () => ({})],
  ]);
  await markHandled({ token: 't', messageId: 'm1', fetchImpl });
  assert.deepEqual(calls.filter(request => request.method === 'POST').map(request => [request.url.replace(/.*\/v1\/users\/me/, ''), request.body]), [
    ['/labels', { name: 'AI-Read', labelListVisibility: 'labelShow', messageListVisibility: 'show' }],
    ['/messages/m1/modify', { addLabelIds: ['L9'] }],
  ]);
  assert.ok(!calls.some(request => /send|drafts|trash/.test(request.url)));
});

test('versioned Inbox page includes only unread Inbox mail and exposes continuation without writes', async () => {
  const { readInboxPage } = await import('../../src/gmail/inbox.js');
  let labels=['INBOX','UNREAD'];
  const { calls,fetchImpl }=gmail([
    [/messages\?/,()=>({messages:[{id:'m1'},{id:'read'},{id:'archived'}],nextPageToken:'second'})],
    [/messages\/m1\?/,()=>({id:'m1',labelIds:labels,threadId:'t1',internalDate:'1000',payload:{mimeType:'text/plain',headers:[],body:{data:body('Hello')}}})],
    [/messages\/read\?/,()=>({id:'read',labelIds:['INBOX']})],
    [/messages\/archived\?/,()=>({id:'archived',labelIds:['UNREAD']})],
  ]);
  const result=await readInboxPage({token:'t',fetchImpl,args:{version:2,since:0,until:100,pageToken:'first'}});
  assert.equal(result.nextPageToken,'second');assert.equal(result.mail.length,1);
  const params=new globalThis.URL(calls[0].url).searchParams;
  assert.equal(params.get('pageToken'),'first');
  assert.match(params.get('q'),/in:inbox is:unread/);assert.match(params.get('q'),/-in:chats/);assert.doesNotMatch(params.get('q'),/before:|after:|newer_than:|older_than:|AI-Read/);
  assert.ok(calls.every(request=>request.method==='GET'));
  for(labels of [undefined,['INBOX',42]])await assert.rejects(readInboxPage({token:'t',fetchImpl,args:{version:2,since:0,until:100}}),/labels unavailable/);
});

test('Inbox display headers survive rejected MIME bodies and never use nested forwarded headers',async()=>{
 const {readInboxPage}=await import('../../src/gmail/inbox.js');
 const payload={mimeType:'multipart/mixed',headers:[{name:'Subject',value:'Parcel 123456789'},{name:'From',value:'Demo <sender@example.invalid>'}],
   parts:[{mimeType:'text/plain',headers:[{name:'Content-Type',value:'text/plain; charset=iso-8859-1'},{name:'Subject',value:'Nested unrelated subject'}],body:{data:body('Hello')}}]};
 const {fetchImpl}=gmail([
   [/messages\?/,()=>({messages:[{id:'m1'}]})],
   [/messages\/m1\?/,()=>({id:'m1',threadId:'t1',labelIds:['INBOX','UNREAD'],internalDate:'1000',payload})],
 ]);
 for(const read of [()=>checkInbox({token:'t',fetchImpl}),async()=>(await readInboxPage({token:'t',fetchImpl,args:{version:2,since:0,until:100}})).mail]) {
   const [message]=await read();
   assert.equal(message.subject,'Parcel 123456789');
   assert.equal(message.from,'Demo <sender@example.invalid>');
   assert.equal(message.text,'','do not relax strict MIME validation or return partial body');
   assert.equal(message.noText,true);
 }
 payload.headers=[];
 assert.equal((await checkInbox({token:'t',fetchImpl}))[0].subject,'','never borrow a forwarded Subject');
});

test('both Discord readers reject read mail and chats even when returned by the list endpoint', async () => {
  const { readInboxPage } = await import('../../src/gmail/inbox.js');
  const messages = [
    {id:'old',labelIds:['INBOX','UNREAD'],internalDate:'1000'},
    {id:'recent',labelIds:['INBOX','UNREAD'],internalDate:'200000'},
    {id:'read',labelIds:['INBOX']},
    {id:'chat',labelIds:['INBOX','UNREAD','CHAT']},
    {id:'archived',labelIds:['UNREAD']},
  ].map(item=>({...item,threadId:'sameThread',payload:{mimeType:'text/plain',headers:[],body:{data:body('Synthetic')}}}));
  const {calls,fetchImpl}=gmail([
    [/messages\?/,()=>({messages:messages.map(({id})=>({id}))})],
    [/messages\//,url=>messages.find(item=>url.includes(`/messages/${item.id}?`))],
  ]);
  for(const read of [()=>checkInbox({token:'t',fetchImpl}),async()=>(await readInboxPage({token:'t',fetchImpl,args:{version:2,since:0,until:100}})).mail]) {
    assert.deepEqual((await read()).map(item=>item.id),['old','recent']);
  }
  assert.ok(calls.every(call=>call.method==='GET'));
});
