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

/** Resolve the owner-approved overview once by name, then keep its durable ID. */
export async function resolveOverviewChannel(client,guildId,channelId) {
  const guild=await client.guilds.fetch(guildId);
  let channel;
  if(channelId)channel=await guild.channels.fetch(channelId);
  else {
    const channels=await guild.channels.fetch();
    const matches=[...channels.values()].filter(item=>item?.type===ChannelType.GuildText
      && item.name.replace(/\uFE0F/g,'')==='depot-overview-🔖');
    if(matches.length!==1)throw new Error('One depot overview channel is required');
    channel=matches[0];
  }
  if(!channel || channel.guildId!==guildId || channel.type!==ChannelType.GuildText)throw new Error('Overview channel unavailable');
  const permissions=channel.permissionsFor(guild.members.me ?? await guild.members.fetchMe());
  if(!permissions?.has([PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.EmbedLinks]))throw new Error('Overview permissions unavailable');
  return channel;
}

/** Only the two owner-selected category channels; no generic fallback. */
export async function resolveSenderChannel(client,guildId,category,channelId) {
  const guild=await client.guilds.fetch(guildId);
  let channel;
  if(channelId)channel=await guild.channels.fetch(channelId);
  else {
    const names={food:'food-deliveries-🥑',pharma:'pharma-deliveries-🏥'};
    if(!Object.hasOwn(names,category))throw new Error('Unknown sender category');
    const channels=await guild.channels.fetch();
    const matches=[...channels.values()].filter(item=>item?.type===ChannelType.GuildText
      && item.name.replace(/\uFE0F/g,'')===names[category]);
    if(matches.length!==1)throw new Error('One sender category channel is required');
    channel=matches[0];
  }
  if(!channel || channel.guildId!==guildId || channel.type!==ChannelType.GuildText)throw new Error('Sender channel unavailable');
  const permissions=channel.permissionsFor(guild.members.me ?? await guild.members.fetchMe());
  if(!permissions?.has([PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.AttachFiles]))throw new Error('Sender channel permissions unavailable');
  return channel;
}

/** Owner-selected aggregate report channel; parcel details remain private. */
export async function resolveRescheduledChannel(client,guildId,channelId) {
  const guild=await client.guilds.fetch(guildId);
  let channel;
  if(channelId)channel=await guild.channels.fetch(channelId);
  else {
    const channels=await guild.channels.fetch();
    const matches=[...channels.values()].filter(item=>item?.type===ChannelType.GuildText
      && item.name.replace(/\uFE0F/g,'')==='rescheduled-📅');
    if(matches.length!==1)throw new Error('One rescheduled report channel is required');
    channel=matches[0];
  }
  if(!channel || channel.guildId!==guildId || channel.type!==ChannelType.GuildText)throw new Error('Rescheduled channel unavailable');
  const permissions=channel.permissionsFor(guild.members.me ?? await guild.members.fetchMe());
  if(!permissions?.has([PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory,PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.AttachFiles]))throw new Error('Rescheduled channel permissions unavailable');
  return channel;
}

/** Dedicated private pending channel; never create a channel or change its ACL. */
export async function resolvePendingChannel(client,guildId,channelId){
  const guild=await client.guilds.fetch(guildId);
  let channel;
  if(channelId)channel=await guild.channels.fetch(channelId);
  else {
    const channels=await guild.channels.fetch();
    const matches=[...channels.values()].filter(item=>item?.type===ChannelType.GuildText && item.name.replace(/\uFE0F/g,'')==='pending-📦');
    if(matches.length!==1)throw new Error('One pending channel is required');
    channel=matches[0];
  }
  if(!channel||channel.guildId!==guildId||channel.type!==ChannelType.GuildText)throw new Error('Pending channel unavailable');
  if(channel.permissionsFor(guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)!==false)throw new Error('Pending channel must be private');
  const permissions=channel.permissionsFor(guild.members.me ?? await guild.members.fetchMe());
  if(!permissions?.has([PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.ReadMessageHistory,
    PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.AttachFiles]))throw new Error('Pending permissions unavailable');
  return channel;
}
