import test from 'node:test';
import assert from 'node:assert/strict';
import { renderReplyCard } from '../../bot/src/mailReplyCards.js';
import { assertPrivateMailChannel } from '../../bot/src/mailReplyChannels.js';
import { ChannelType, PermissionFlagsBits as P } from '../../bot/node_modules/discord.js/src/index.js';
test('private original pages retain the complete source while draft controls stay on the compact card',()=>{
 const record={id:'case-1',revision:3,state:'review',source:{from:'A <a@example.com>',subject:'Hello',text:'Original '.repeat(2000),to:'a@example.com',replyAllowed:true},body:'Draft end'};
 const pages=[];let page=0,render;
 do {render=renderReplyCard(record,{page,original:true,nonce:'demo'});pages.push(render.embeds[0].data.description);page++;}while(page<render.pageCount);
 const joined=pages.join('');assert.ok(joined.includes(record.source.text));assert.ok(!joined.includes('Draft end'));

 assert.ok(pages.every(text=>text.length<=3800));
 assert.ok(renderReplyCard(record).components.flatMap(row=>row.components).some(button=>button.data.custom_id?.includes(':3:send')));
 assert.deepEqual(render.allowedMentions,{parse:[]});
});
test('private mail channel rejects role visibility and wrong channel, accepts owner and bot only',()=>{
 const channel={type:ChannelType.GuildText,guildId:'guild',permissionOverwrites:{cache:new Map([['guild',{id:'guild',type:0,allow:{has:()=>false},deny:{has:bit=>bit===P.ViewChannel}}]])},permissionsFor:()=>({has:()=>true})};
 assert.doesNotThrow(()=>assertPrivateMailChannel(channel,{guildId:'guild',ownerId:'owner',botId:'bot',botRoleIds:[]}));
 channel.permissionOverwrites.cache.set('outsider',{id:'outsider',type:1,allow:{has:()=>true},deny:{has:()=>false}});
 assert.throws(()=>assertPrivateMailChannel(channel,{guildId:'guild',ownerId:'owner',botId:'bot',botRoleIds:[]}));
});

test('emoji-rich emails respect UTF-16 embed limits without losing text',()=>{
 const record={id:'case',revision:1,state:'inbox',source:{from:'A',subject:'Test',text:'😀'.repeat(3500)}};
 let joined='',page=0,result;
 do {result=renderReplyCard(record,{page,original:true,nonce:'demo'});joined+=result.embeds[0].data.description;assert.ok(result.embeds[0].data.description.length<=3500);page++;}while(page<result.pageCount);
 assert.ok(joined.includes(record.source.text));
});

test('review card exposes per-parcel evidence and check time; stale draft offers refresh instead of send',()=>{
 const evidence={consignment:'123456789',checkedAt:1797332400000,revision:'b'.repeat(64),facts:[
  {parcel:'1',type:'At depot',date:'14/12/2026',time:'09:00'},
  {parcel:'1',type:'Delivered',date:'15/12/2026',time:'10:00'},
  {parcel:'1',type:'Exception',date:'15/12/2026',time:'10:00:00'},
  {parcel:'2',type:'At depot',date:'15/12/2026',time:'09:00'},
 ]};
 const record={id:'case',revision:2,state:'review',source:{from:'Demo',subject:'Question',text:'Where are both parcels?',replyAllowed:true},body:'Draft',evidence,requestSummary:'Where are both parcels?',selectedConsignment:'123456789'};
 const render=renderReplyCard(record);
 const text=render.embeds[0].data.description;
 assert.match(text,/Scanning History/);assert.match(text,/<t:1797332400:f>/);
 assert.match(text,/Parcel 1.*Delivered/);assert.match(text,/Parcel 1.*Exception/);assert.match(text,/Parcel 2.*At depot/);
 assert.doesNotMatch(text,/Parcel 1.*At depot/);
 const stale=renderReplyCard({...record,state:'needs_input',body:'',reason:'depot_changed'});
 const buttons=stale.components.flatMap(row=>row.components).map(button=>button.data.label);
 assert.ok(buttons.includes('🔄 Prepare again'));assert.ok(buttons.includes('🔎 Choose parcel'));assert.ok(!buttons.includes('📤 Send'));
 assert.match(stale.embeds[0].data.description,/depot.*changed/i);
 assert.ok(stale.components.every(row=>row.components.length<=5));
});


test('compact reply omits original/context, exposes private original control and exact draft',()=>{
 const record={id:'case',revision:2,state:'review',source:{from:'Demo <sender@example.test>',subject:'Delivery question',text:'PRIVATE_FULL_ORIGINAL',replyAllowed:true,context:{messages:[{from:'Other',subject:'Earlier',date:1000,text:'PRIVATE_HISTORY'}]}},requestSummary:'Where is my parcel?',body:'Checked draft'};
 const card=renderReplyCard(record);const text=card.embeds[0].data.description;
 assert.match(text,/Where is my parcel/);assert.match(text,/Checked draft/);
 assert.doesNotMatch(text,/PRIVATE_FULL_ORIGINAL|PRIVATE_HISTORY|sender@example/);
 assert.ok(card.components.flatMap(row=>row.components).some(button=>button.data.label==='📖 Original email'));
 assert.doesNotMatch(renderReplyCard({...record,state:'inbox',body:''}).embeds[0].data.description,/Not prepared yet|Suggested reply/);
});
