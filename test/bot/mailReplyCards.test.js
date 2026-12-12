import test from 'node:test';
import assert from 'node:assert/strict';
import { renderReplyCard } from '../../bot/src/mailReplyCards.js';
import { assertPrivateMailChannel } from '../../bot/src/mailReplyChannels.js';
import { ChannelType, PermissionFlagsBits as P } from '../../bot/node_modules/discord.js/src/index.js';
test('email card pages retain entire original and reply in required order with bound actions',()=>{
 const record={id:'case-1',revision:3,state:'review',source:{from:'A <a@example.com>',subject:'Hello',text:'Original '.repeat(2000),to:'a@example.com',replyAllowed:true},body:'Draft end'};
 const pages=[];let page=0,render;
 do {render=renderReplyCard(record,{page});pages.push(render.embeds[0].data.description);page++;}while(page<render.pageCount);
 const joined=pages.join('');assert.ok(joined.includes(record.source.text));assert.ok(joined.includes('Draft end'));
 assert.ok(joined.indexOf('Original')<joined.indexOf('Draft end'));
 assert.ok(pages.every(text=>text.length<=3800));
 assert.ok(render.components.flatMap(row=>row.components).some(button=>button.data.custom_id?.includes(':3:send')));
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
 do {result=renderReplyCard(record,{page});joined+=result.embeds[0].data.description;assert.ok(result.embeds[0].data.description.length<=3500);page++;}while(page<result.pageCount);
 assert.ok(joined.includes(record.source.text));
});
