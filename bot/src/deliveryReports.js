/** Durable neutral handoff; report/customer data are returned only to an authorized interaction. */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits } from 'discord.js';
const notice = content => ({content,allowedMentions:{parse:[]},components:[]});
export function createDeliveryReports({store,guildId,resolveChannel}) {
  let pending=Promise.resolve();
  const serial=operation=>{const job=pending.then(operation);pending=job.catch(()=>{});return job;};
  const authorized=interaction=>interaction.guildId===guildId && interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
  function matches(message,task,channel) {
    const controls=(message.components??[]).flatMap(row=>(row.toJSON?.()??row).components??[]);
    return message.author?.id===channel.client.user.id && controls.some(control=>control.custom_id===`delivery:open:${task.id}`);
  }
  return {
    open(input,interaction) {return serial(async()=>{
      try {
        const task=await store.get(input.id);
        if(!authorized(interaction) || !task || task.guild!==guildId || task.owner!==interaction.user.id || task.channel!==interaction.channelId || task.status==='done')throw new Error('Unavailable');
        const channel=await resolveChannel();
        let link=task.reportLink;
        if(link?.status==='pending') {
          await interaction.editReply(notice('Публікацію переходу не підтверджено. Перевір deliveries; скористайся /report або /find там. Автоматичного повтору не буде.'));return;
        }
        if(link) {
          if(link.channel!==channel.id)throw new Error('Destination changed');
          try {
            const message=await channel.messages.fetch(link.messageId);
            if(!matches(message,task,channel))throw new Error('Wrong message');
          } catch(error) {
            if(error.code!==10008)throw error;
            link=null; // Only confirmed deletion permits replacement.
          }
        }
        if(!link) {
          await store.change(task.id,task.owner,'report-link-start',{channel:channel.id,previousMessageId:task.reportLink?.messageId});
          const message=await channel.send({content:'📄 **Приватний перегляд задачі**\nВідкрити може лише оператор, який створив задачу.',allowedMentions:{parse:[]},
            components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`delivery:open:${task.id}`).setLabel('📄 Відкрити звіт / картку').setStyle(ButtonStyle.Primary))]});
          try {
            const saved=await store.change(task.id,task.owner,'report-link-posted',{channel:channel.id,messageId:message.id});
            link=saved.reportLink;
          } catch(error) {
            const current=await store.get(task.id);
            if(current?.status==='done')await message.delete().catch(()=>{});
            throw error;
          }
        }
        await interaction.editReply(notice(`[📄 Відкрити в deliveries](https://discord.com/channels/${guildId}/${link.channel}/${link.messageId})`));
      } catch {await interaction.editReply(notice('Не вдалося відкрити deliveries. Перевір канал і права бота. Звіт у delivery-tasks не опубліковано.'));}
    });},
    async handle(interaction,onOpen) {
      if(!authorized(interaction)) {await interaction.reply({...notice('Перегляд недоступний.'),flags:MessageFlags.Ephemeral});return;}
      await interaction.deferReply({flags:MessageFlags.Ephemeral});
      let task;
      try {
        const id=/^delivery:open:([a-f0-9-]{36})$/.exec(interaction.customId??'')?.[1];
        task=id && await store.get(id);
        if(!task || task.guild!==guildId || task.owner!==interaction.user.id || task.status==='done' || task.reportLink?.status!=='posted'
            || task.reportLink.channel!==interaction.channelId || task.reportLink.messageId!==interaction.message?.id)throw new Error('Unavailable');
        const channel=await resolveChannel();
        if(channel.id!==interaction.channelId || !matches(interaction.message,task,channel))throw new Error('Unavailable');
      } catch {await interaction.editReply(notice('Задачу закрито або перегляд недоступний.'));return;}
      await onOpen(task,interaction);
    },
    async remove(task) {
      if(task.reportLink?.status!=='posted')return;
      try {
        const channel=await resolveChannel();
        if(channel.id!==task.reportLink.channel)return;
        const message=await channel.messages.fetch(task.reportLink.messageId);
        if(matches(message,task,channel))await message.delete();
      } catch { /* Neutral stale link remains harmless: handle refuses closed tasks. */ }
    },
  };
}
