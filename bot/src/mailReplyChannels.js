import { ChannelType, PermissionFlagsBits as P } from 'discord.js';
/** Persistent email content requires explicit owner-only channel overwrites. */
export function assertPrivateMailChannel(channel,{guildId,ownerId,botId,botRoleIds=[]}) {
  if(channel?.guildId!==guildId || channel.type!==ChannelType.GuildText)throw new Error('Private email channel unavailable');
  const overwrites=channel.permissionOverwrites.cache;
  if(!overwrites.get(guildId)?.deny.has(P.ViewChannel))throw new Error('Email channel must deny everyone access');
  for(const item of overwrites.values()) {
    if(!item.allow.has(P.ViewChannel))continue;
    if(item.type===1 && [ownerId,botId].includes(item.id))continue;
    if(item.type===0 && botRoleIds.includes(item.id))continue;
    throw new Error('Email channel has access for another member or role');
  }
  if(!channel.permissionsFor(botId)?.has([P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.EmbedLinks]))throw new Error('Email channel bot permissions unavailable');
  return channel;
}
export function createMailChannelResolver(client,guildId) {
  return async kind=>{
    const guild=await client.guilds.fetch(guildId);
    const channels=await guild.channels.fetch();
    const names=kind==='reply'?['emails-ai-reply','emails-ai-reply-🤖']:['emails','emails-📩'];
    const matches=[...channels.values()].filter(channel=>names.includes(channel?.name) && channel.type===ChannelType.GuildText);
    if(matches.length!==1)throw new Error('Exactly one private email channel is required');
    const me=await guild.members.fetchMe();
    const roles=await guild.roles.fetch();
    const botRoleIds=[...me.roles.cache.values()].filter(role=>role.managed && role.tags?.botId===client.user.id).map(role=>role.id);
    // Administrators bypass all channel overwrites; do not claim owner-only privacy otherwise.
    if([...roles.values()].some(role=>role.permissions.has(P.Administrator) && !botRoleIds.includes(role.id)))throw new Error('Other administrator roles can access email channels');
    return {channel:assertPrivateMailChannel(matches[0],{guildId,ownerId:guild.ownerId,botId:client.user.id,botRoleIds}),ownerId:guild.ownerId};
  };
}
