import { ChannelType, PermissionFlagsBits } from 'discord.js';
/** Resolve only the explicitly named board; never create or choose a public fallback. */
export async function resolveDeliveryChannel(client,guildId) {
  const guild=await client.guilds.fetch(guildId);
  const channels=await guild.channels.fetch();
  const matches=[...channels.values()].filter(channel=>channel?.type===ChannelType.GuildText
    && channel.name.replace(/\uFE0F/g,'')==='delivery-tasks-‼');
  if(matches.length!==1)throw new Error('One private delivery-tasks channel is required');
  const channel=matches[0];
  const everyone=channel.permissionsFor(guild.roles.everyone);
  const bot=channel.permissionsFor(guild.members.me ?? await guild.members.fetchMe());
  if(!everyone || everyone.has(PermissionFlagsBits.ViewChannel) || !bot?.has([
    PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,
  ]))throw new Error('Private delivery channel or bot permissions unavailable');
  return channel;
}
