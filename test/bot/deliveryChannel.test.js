import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { PermissionFlagsBits } = createRequire(new globalThis.URL('../../bot/package.json', import.meta.url))('discord.js');
import { resolveDeliveryChannel } from '../../bot/src/deliveryChannel.js';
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
