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
