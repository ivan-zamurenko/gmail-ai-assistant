import test from 'node:test';
import assert from 'node:assert/strict';

import { maskContacts, proposeReply } from '../../bot/src/aiReply.js';

const parcel = { consNumber: '123456789', scans: [
  { parcel: '1', type: 'At Depot', date: '01/11/2026', time: '06:00:00' },
  { parcel: '1', type: 'Delivered', date: '02/11/2026', time: '12:30:00', route: 'R1', signature: 'PRIVATE' },
] };
const ollama = content => async (url, init) => {
  const body = JSON.parse(init.body);
  ollama.last = { url, body };
  return { ok: true, json: async () => ({ message: { content: JSON.stringify(content) } }) };
};

test('contacts are masked before the prompt; the consignment number is kept', () => {
  const text = 'Parcel 123456789. Call me 087 123 4567 or +353 87 765 4321, mail jane.doe@example.com, D02 X285.';
  const masked = maskContacts(text, ['123456789']);
  assert.match(masked, /123456789/);
  assert.doesNotMatch(masked, /087|765 4321|jane\.doe|X285/);
});

test('grounded reply passes; false date, wrong number or a promise is rejected', async () => {
  const good = await proposeReply({ parcel, query: '123456789', text: 'Where is it? jane@example.com',
    fetch: ollama({ reply_text: 'Your parcel 123456789 was delivered on 02/11/2026.', needs_human: false }) });
  assert.equal(good.status, 'ok');
  const sent = JSON.stringify(ollama.last.body);
  assert.doesNotMatch(sent, /jane@example\.com|PRIVATE|R1/);
  assert.match(sent, /02\/11\/2026/);

  for (const [reply, reason] of [
    ['Delivered on 03/11/2026.', 'unsupported_date'],
    ['Parcel 987654321 was delivered.', 'unsupported_number'],
    ['We guarantee delivery tomorrow.', 'unsupported_commitment'],
    ['It is scheduled to be delivered soon.', 'unsupported_commitment'],
    ['We have rescheduled your parcel.', 'action_claim'],
  ]) {
    const result = await proposeReply({ parcel, query: '123456789', text: 'Hi', fetch: ollama({ reply_text: reply, needs_human: false }) });
    assert.deepEqual([result.status, result.reason], ['rejected', reason], reply);
  }
  const down = await proposeReply({ parcel, query: '123456789', text: 'Hi', fetch: async () => { throw new Error('ECONNREFUSED secret'); } });
  assert.deepEqual([down.status, down.reason], ['error', 'model_unavailable']);
});

test('/reply view marks rejected proposals and never claims a send', async () => {
  const { renderReply } = await import('../../bot/src/interactions.js');
  const view = renderReply({ status: 'rejected', reason: 'unsupported_date', model: 'm', factCount: 2, replyText: 'x' }, parcel);
  assert.match(view, /Rejected by validation/);
  assert.match(view, /Nothing was sent/);
});

test('AI reads the complete supported email and refuses oversized input without a partial prompt', async()=>{
 const text='a'.repeat(5000)+' final question';
 await proposeReply({parcel,query:'123456789',text,fetch:ollama({reply_text:'Please review.',needs_human:true})});
 assert.ok(ollama.last.body.messages[1].content.includes('final question'));
 let called=false;
 const result=await proposeReply({parcel,query:'123456789',text:'a'.repeat(12001),fetch:async()=>{called=true;}});
 assert.equal(result.reason,'input_too_long');assert.equal(called,false);
});

test('AI receives bounded masked conversation context with exact parcel-specific facts',async()=>{
  const context={messages:[{id:'prior',from:'jane@example.com',date:1000,text:'Call 087 123 4567. Is parcel 123456789 delayed?'}],truncated:true};
  const multi={...parcel,scans:[...parcel.scans,{parcel:'2',type:'At Depot',date:'02/11/2026',time:'13:00:00'}]};
  await proposeReply({parcel:multi,query:'123456789',text:'Yes, that is correct.',subject:'Re: delivery',context,fetch:ollama({reply_text:'Please review.',needs_human:true})});
  const payload=JSON.parse(ollama.last.body.messages[1].content);
  assert.equal(payload.subject,'Re: delivery');assert.equal(payload.conversation_context.truncated,true);
  assert.match(payload.conversation_context.messages[0].text,/123456789/);
  assert.doesNotMatch(JSON.stringify(payload),/jane@example.com|087 123 4567/);
  assert.deepEqual([...new Set(payload.depot_facts.map(fact=>fact.parcel))],['1','2']);
  assert.match(ollama.last.body.messages[0].content,/physical parcel/i);
  let called=false;
  const oversized=await proposeReply({parcel,query:'123456789',text:'a'.repeat(10000),context:{messages:[{id:'x',from:'Sender',date:1000,text:'b'.repeat(3000)}],truncated:false},fetch:async()=>{called=true;}});
  assert.equal(oversized.reason,'input_too_long');assert.equal(called,false);
});

test('all tied latest scan facts survive model selection or the model call is refused',async()=>{
 const scans=Array.from({length:39},(_,index)=>({parcel:String(index+1),type:'At Depot',date:'15/12/2026',time:'10:00'}));
 const {mailReplyEvidence}=await import('../../bot/src/mailReplyEvidence.js');
 assert.equal(mailReplyEvidence({consNumber:'123456789',scans},'123456789',1000).revision,mailReplyEvidence({consNumber:'123456789',scans:[...scans].reverse()},'123456789',2000).revision,'source ordering and check time do not invent a depot change');
 scans.push({...scans[0],type:'Delivered',time:'10:00:00'});
 await proposeReply({parcel:{consNumber:'123456789',scans},query:'123456789',text:'Question',fetch:ollama({reply_text:'Please review.',needs_human:true})});
 const facts=JSON.parse(ollama.last.body.messages[1].content).depot_facts;
 assert.equal(facts.length,40);assert.deepEqual(facts.filter(fact=>fact.parcel==='1').map(fact=>fact.type),['At Depot','Delivered']);
 let called=false;
 const refused=await proposeReply({parcel:{consNumber:'123456789',scans:[...scans,{...scans[0],parcel:'40'}]},query:'123456789',text:'Question',fetch:async()=>{called=true;}});
 assert.equal(refused.reason,'depot_facts_unavailable');assert.equal(called,false);
});
