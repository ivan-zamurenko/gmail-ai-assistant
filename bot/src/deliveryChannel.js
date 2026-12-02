import { ChannelType, PermissionFlagsBits } from 'discord.js';
/** Resolve only the explicitly named board; visibility is owner-approved; never choose another channel. */
export async function resolveDeliveryChannel(client,guildId) {
  const guild=await client.guilds.fetch(guildId);
  const channels=await guild.channels.fetch();
  const matches=[...channels.values()].filter(channel=>channel?.type===ChannelType.GuildText
    && channel.name.replace(/\uFE0F/g,'')==='delivery-tasks-‼');
  if(matches.length!==1)throw new Error('One delivery-tasks channel is required');
  const channel=matches[0];
  const bot=channel.permissionsFor(guild.members.me ?? await guild.members.fetchMe());
  if(!bot?.has([
    PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.EmbedLinks,
  ]))throw new Error('Delivery channel bot permissions unavailable');
  return channel;
}

/** Neutral entry points only; full reports remain private interaction responses. */
export async function resolveReportsChannel(client,guildId) {
  const guild=await client.guilds.fetch(guildId);
  const channels=await guild.channels.fetch();
  const matches=[...channels.values()].filter(channel=>channel?.type===ChannelType.GuildText
    && channel.name.toLowerCase().replace(/[^a-z]/g,'')==='deliveries');
  if(matches.length!==1)throw new Error('One deliveries channel is required');
  const channel=matches[0];
  const permissions=channel.permissionsFor(guild.members.me ?? await guild.members.fetchMe());
  if(!permissions?.has([PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,
    PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.AttachFiles]))throw new Error('Report channel permissions unavailable');
  return channel;
}
