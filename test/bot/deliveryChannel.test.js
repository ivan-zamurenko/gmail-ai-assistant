import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { PermissionFlagsBits } = createRequire(new globalThis.URL('../../bot/package.json', import.meta.url))('discord.js');
import { resolveDeliveryChannel, resolveReportsChannel } from '../../bot/src/deliveryChannel.js';
test('board resolves one exact approved text channel and requires bot permissions',async()=>{
 let publicChannel=false,botAllowed=true,embedsAllowed=true;
 const everyone={id:'everyone'},bot={id:'bot'};
 const channel={name:'delivery-tasks-‼️',type:0,permissionsFor:member=>({has:permissions=>member===everyone?publicChannel:botAllowed && (embedsAllowed || !permissions.includes(PermissionFlagsBits.EmbedLinks))})};
 let channels=[channel];
 const guild={roles:{everyone},members:{me:bot},channels:{fetch:async()=>new Map(channels.map((value,index)=>[index,value]))}};
 const client={guilds:{fetch:async()=>guild}};
 assert.equal(await resolveDeliveryChannel(client,'guild'),channel);
 publicChannel=true;assert.equal(await resolveDeliveryChannel(client,'guild'),channel,'owner allows everyone to view the named board');
 embedsAllowed=false;await assert.rejects(resolveDeliveryChannel(client,'guild'));embedsAllowed=true;
 publicChannel=false;botAllowed=false;await assert.rejects(resolveDeliveryChannel(client,'guild'));
 botAllowed=true;channels=[channel,{...channel}];await assert.rejects(resolveDeliveryChannel(client,'guild'));
});

test('reports resolve only one deliveries text channel with attachment and embed permissions',async()=>{
 let allowed=true;
 const channel={name:'deliveries-🚚',type:0,permissionsFor:()=>({has:permissions=>allowed && permissions.includes(PermissionFlagsBits.AttachFiles) && permissions.includes(PermissionFlagsBits.EmbedLinks)})};
 let channels=[channel];
 const client={guilds:{fetch:async()=>({members:{me:{}},channels:{fetch:async()=>new Map(channels.map((value,index)=>[index,value]))}})}};
 assert.equal(await resolveReportsChannel(client,'guild'),channel);
 allowed=false;await assert.rejects(resolveReportsChannel(client,'guild'));allowed=true;
 channels=[channel,{...channel,name:'deliveries'}];await assert.rejects(resolveReportsChannel(client,'guild'));
 channels=[{...channel,name:'deliveries-archive'}];await assert.rejects(resolveReportsChannel(client,'guild'));
});

test('reschedule reports resolve only exact rescheduled calendar channel, including saved-ID recovery',async()=>{
 const {resolveRescheduledChannel}=await import('../../bot/src/deliveryChannel.js');
 let allowed=true;
 const channel={id:'channel',guildId:'guild',name:'rescheduled-📅',type:0,permissionsFor:()=>({has:()=>allowed})};
 let channels=[channel];
 const client={guilds:{fetch:async()=>({members:{me:{}},channels:{fetch:async id=>id?channels.find(item=>item.id===id):new Map(channels.map((item,index)=>[index,item]))}})}};
 assert.equal(await resolveRescheduledChannel(client,'guild'),channel);
 assert.equal(await resolveRescheduledChannel(client,'guild','channel'),channel);
 channels=[channel,{...channel}];await assert.rejects(resolveRescheduledChannel(client,'guild'));
 channels=[{...channel,name:'rescheduled-other'}];await assert.rejects(resolveRescheduledChannel(client,'guild'));
 channels=[channel];allowed=false;await assert.rejects(resolveRescheduledChannel(client,'guild'));
});

test('pending resolves exact channel and refuses public visibility or missing attachment permission',async()=>{
 const {resolvePendingChannel}=await import('../../bot/src/deliveryChannel.js');
 let publicView=false,allowed=true;
 const everyone={id:'everyone'},bot={id:'bot'};
 const channel={id:'channel',guildId:'guild',name:'pending-📦',type:0,permissionsFor:member=>({has:()=>member===everyone?publicView:allowed})};
 let channels=[channel];
 const client={guilds:{fetch:async()=>({roles:{everyone},members:{me:bot},channels:{fetch:async id=>id?channels.find(item=>item.id===id):new Map(channels.map((item,index)=>[index,item]))}})}};
 assert.equal(await resolvePendingChannel(client,'guild'),channel);
 publicView=true;await assert.rejects(resolvePendingChannel(client,'guild'));publicView=false;
 channels=[{...channel,name:'pending-old'}];await assert.rejects(resolvePendingChannel(client,'guild'));
 channels=[channel];allowed=false;await assert.rejects(resolvePendingChannel(client,'guild'));
});
