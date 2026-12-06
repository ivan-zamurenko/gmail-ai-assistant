import test from 'node:test';
import assert from 'node:assert/strict';
import { createReportViews } from '../../bot/src/reportViews.js';
import { createInteractionHandler } from '../../bot/src/interactions.js';

const parcel = () => ({ report: { version: 1, state: 'ready', consNumber: '123456789',
  event: { parcel: '1', type: 'Delivered', date: '29/11/2026', time: '10:42', coords: { lat: 53, lng: -6 } },
  address: { contact: 'Synthetic recipient', mobile: '+353000000000', lines: ['1 Example Street'], postCode: 'D02AF30' } } });
const actor = { user: { id: 'owner' }, guildId: 'guild', channelId: 'channel', memberPermissions: { has: () => true } };
const ids = payload => payload.components.flatMap(row => row.toJSON().components.map(button => button.custom_id));

test('report formats share one private snapshot and media, with fixed expiry, ownership and no stale output', async () => {
  let clock = 1000, prepared = 0, payload, denied = 0, rendered = 0, expireDuringRender = false;
  const views = createReportViews({ now: () => clock, prepareMedia: async () => { prepared++; return { map: null, pod: null }; },
    renderImage: async (parcelResult, options) => { rendered++; assert.equal(parcelResult.report.address.contact, 'Synthetic recipient'); assert.equal(options.eircode, 'D01A1F2'); return { content: 'image' }; },
    renderPdf: async () => { rendered++; if (expireDuringRender) clock += 14*60_000; return { content: 'pdf' }; } });
  const source = parcel();
  const card = await views.open(source, actor, { eircode: 'D01A1F2' });
  assert.equal(prepared, 0, 'format picker does not call Maps');
  assert.match(JSON.stringify(card.embeds), /Synthetic recipient/);
  const [pdf, image] = ids(card);
  source.report.address.contact = 'changed source';
  const click = { ...actor, customId: image, deferReply: async () => {}, editReply: async requestPayload => { payload = requestPayload; }, reply: async () => { denied++; } };
  for (const override of [{ user: { id: 'other' } }, { channelId: 'other' }, { guildId: 'other' }, { memberPermissions: { has: () => false } }]) await views.handle({ ...click, ...override });
  assert.equal(denied, 4); assert.equal(rendered, 0);
  await views.handle(click); assert.equal(payload.content, 'image');
  await views.handle({ ...click, customId: pdf }); assert.equal(payload.content, 'pdf');
  assert.equal(prepared, 1); assert.equal(rendered, 2);
  expireDuringRender = true;
  await views.handle({ ...click, customId: pdf });
  assert.notEqual(payload.content, 'pdf', 'expiry during generation must not send the attachment');
  await views.handle(click); assert.equal(denied, 5);
  views.close();
});

test('report and recovered report show format picker; format clicks never enqueue or ACK depot again', async () => {
  let payload, queues = 0, ack = 0;
  const result = { id: 'synthetic-result', command: 'report', parcel: parcel(), args: {} };
  const handler = createInteractionHandler({ cfg: { guildId: 'guild' }, enqueueAndWait: async () => { queues++; return result; },
    acknowledgeResult: async () => { ack++; }, listResults: async () => [result] });
  const base = { ...actor, commandName: 'report', isChatInputCommand: () => true, isButton: () => false,
    options: { getString: key => key === 'con_id' ? '123456789' : null }, deferReply: async () => {}, editReply: async requestPayload => { payload = requestPayload; } };
  await handler(base);
  assert.equal(payload.files?.length ?? 0, 0); assert.equal(ids(payload).length, 2); assert.equal(ack, 1);
  const [pdf, image] = ids(payload);
  await handler({ ...base, isChatInputCommand: () => false, isButton: () => true, customId: image });
  assert.match(payload.files[0].name, /^123456789_\d{4}-\d{2}-\d{2}_\d{6}\.jpg$/); assert.match(payload.content, /Synthetic recipient/);
  await handler({ ...base, isChatInputCommand: () => false, isButton: () => true, customId: pdf });
  assert.match(payload.files[0].name, /^123456789_\d{4}-\d{2}-\d{2}_\d{6}\.pdf$/); assert.equal(payload.files.length, 1);
  assert.equal(queues, 1); assert.equal(ack, 1);
  await handler({ ...base, commandName: 'result' });
  assert.equal(ids(payload).length, 2); assert.equal(queues, 1); assert.equal(ack, 2);
});

test('private picker looks up driver using exact selected historic event and keeps exports unchanged', async () => {
  let event;
  const views = createReportViews({ lookupDriver: async deliveryEvent => { event=deliveryEvent; return 'DEMO_DRIVER'; } });
  const source=parcel(); source.report.event.route='03';source.report.event.depot='22';
  const payload=await views.open(source,actor);
  assert.equal(event.date,'29/11/2026'); assert.equal(event.route,'03'); assert.equal(event.depot,'22');
  assert.match(JSON.stringify(payload.embeds), /Assigned driver: DEMO_DRIVER/);
  assert.equal(source.report.driver,undefined);
  views.close();
});

test('add-task uses the selected private report snapshot and preserves destination override', async () => {
  let captured;
  const views=createReportViews({addTask:async (snapshot,interaction,options)=>{captured={snapshot,options};}});
  const source=parcel();
  const payload=await views.open(source,actor,{eircode:'D02AF30'});
  const taskButton=ids(payload).find(id=>id.endsWith(':task'));
  assert.ok(taskButton);
  source.report.event.parcel='2';
  await views.handle({...actor,customId:taskButton});
  assert.equal(captured.snapshot.report.event.parcel,'1');
  assert.equal(captured.options.eircode,'D02AF30');
  views.close();
});

test('delivery controls route through admission and task report reuses exact event and destination without mutation', async () => {
  const requests=[];let handled=0,listed=0,routed=0;
  const task={consignment:'123456789',event:{parcel:'1',type:'Delivered',date:'29/11/2026',time:'10:42'},eircode:'D02AF30'};
  const handler=createInteractionHandler({cfg:{guildId:'guild'},enqueueAndWait:async request=>{requests.push(request);return {parcel:parcel()};},
    deliveryReports:{open:async()=>{routed++;},handle:async(interaction,show)=>show(task,interaction)},
    deliveryBoard:{addFromReport:async()=>{},command:async()=>{listed++;},handle:async(interaction,openReport)=>{handled++;if(interaction.customId==='delivery:report:demo')await openReport(task,interaction);}}});
  const base={...actor,isChatInputCommand:()=>false,isButton:()=>false,isStringSelectMenu:()=>true,
    customId:'delivery:choose:demo',editReply:async()=>{},reply:async()=>{}};
  await handler(base);assert.equal(handled,1);
  await handler({...base,memberPermissions:{has:()=>false}});assert.equal(handled,1);
  await handler({...base,isStringSelectMenu:()=>false,isButton:()=>true,customId:'delivery:report:demo'});
  assert.equal(requests.length,1);assert.equal(routed,0);
  await handler({...base,isStringSelectMenu:()=>false,isButton:()=>true,customId:'delivery:open:demo'});
  assert.equal(requests.length,2);
  assert.deepEqual(requests[0].args,{conId:task.consignment,selection:task.event,eircode:task.eircode});
  assert.equal(requests[0].command,'report');
  await handler({...base,isStringSelectMenu:()=>false,isChatInputCommand:()=>true,commandName:'delivery'});
  assert.equal(listed,1);
});

 test('task report opens PDF immediately with image/address alternatives and no format picker',async()=>{
  let prepared=0,rendered=0;
  const views=createReportViews({prepareMedia:async()=>{prepared++;return {};},renderPdf:async()=>{rendered++;return {content:'pdf',files:['synthetic.pdf']};}});
  const payload=await views.open(parcel(),actor,{defaultFormat:'pdf'});
  assert.equal(payload.content,'pdf');assert.equal(prepared,1);assert.equal(rendered,1);
  assert.ok(ids(payload).some(id=>id.endsWith(':image')));
  assert.ok(ids(payload).some(id=>id.endsWith(':address')));
  assert.ok(!ids(payload).some(id=>id.endsWith(':pdf')));
  views.close();
});

test('direct PDF missing destination can be corrected by one owner-bound modal without changing source or replaying depot',async()=>{
  const {reportDetails}=await import('../../bot/src/driverReport.js');
  let clock=1000,prepared=0,rendered=0,modal,payload,denied=0;
  const views=createReportViews({now:()=>clock,prepareMedia:async()=>{prepared++;return {};},renderPdf:async(source,options)=>{
    const details=reportDetails(source.report,options);rendered++;return {content:details.destination};
  }});
  const source=parcel();delete source.report.address.postCode;
  const initial=await views.open(source,actor,{defaultFormat:'pdf'});
  assert.match(initial.content,/no valid delivery Eircode/);
  const edit={...actor,isButton:()=>true,customId:ids(initial).find(id=>id.endsWith(':address')),showModal:async value=>{modal=value.toJSON();},reply:async()=>{denied++;}};
  await views.handle({...edit,user:{id:'other'}});assert.equal(modal,undefined);
  await views.handle(edit);
  const submit={...actor,isModalSubmit:()=>true,customId:modal.custom_id,fields:{getTextInputValue:()=> 'D01 A1F2'},
    deferReply:async payload=>assert.equal(payload.flags,64),editReply:async value=>{payload=value;},reply:async()=>{denied++;}};
  await views.handle(submit);assert.equal(payload.content,'D01A1F2');assert.equal(prepared,1);assert.equal(rendered,1);
  assert.equal(source.report.address.postCode,undefined);
  await views.handle(submit);assert.equal(rendered,1);
  await views.handle(edit);
  await views.handle({...submit,customId:modal.custom_id,fields:{getTextInputValue:()=> 'D02AF30'}});
  assert.equal(payload.content,'D02AF30');assert.equal(prepared,2,'destination change must invalidate cached map');
  assert.equal(source.report.address.postCode,undefined);
  clock+=14*60_000;await views.handle(edit);assert.equal(denied,3);
  views.close();
});

test('standalone report and retained recovery expose an Eircode correction instead of a generic failure',async()=>{
  const source=parcel();delete source.report.address.postCode;
  let requests=0,payload;
  const result={id:'synthetic-missing-destination',command:'report',status:'done',parcel:source,args:{conId:'123456789'}};
  const handler=createInteractionHandler({cfg:{guildId:'guild'},enqueueAndWait:async()=>{requests++;return result;},getResult:async()=>result});
  const interaction={...actor,isChatInputCommand:()=>true,isButton:()=>false,commandName:'report',
    options:{getString:name=>name==='con_id'?'123456789':null},deferReply:async()=>{},editReply:async value=>{payload=value;}};
  await handler(interaction);
  assert.match(payload.content,/Eircode/);assert.ok(ids(payload).some(id=>id.endsWith(':address')));
  await handler({...interaction,isChatInputCommand:()=>false,isButton:()=>true,customId:'result:show:synthetic-missing-destination'});
  assert.match(payload.content,/Eircode/);assert.ok(ids(payload).some(id=>id.endsWith(':address')));
  assert.equal(requests,1,'result recovery must reuse the snapshot without depot replay');
});
