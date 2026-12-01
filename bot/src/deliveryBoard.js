/** Operator task workflow. Cards contain minimal facts; full reports remain private. */
import { randomUUID } from 'node:crypto';
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits, StringSelectMenuBuilder, escapeMarkdown } from 'discord.js';
import { irishDay } from '../../shared/depotCalendar.js';
import { problemTaskFromFind } from './problemParcel.js';
import { assignmentDay } from '../../shared/driverAssignments.js';
const states = {waiting:'Очікує роботи',working:'У роботі',problem:'Проблема',done:'Закрито оператором'};
const button = (id,label,style=ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const notice = content => ({content,allowedMentions:{parse:[]},components:[]});
export function taskCard(task) {
  return {...notice([
    `‼️ **${task.kind === 'attention' ? 'Проблемна посилка' : 'Повторна доставка'} · до ${task.dueDate}**`,
    `Посилка: **${task.consignment} · Parcel ${task.parcel}**`,
    task.kind === 'attention' ? `Причина: ${escapeMarkdown(task.reason)}` : 'Причина: повторну доставку додано оператором',
    task.kind === 'attention' ? null : `Попередній водій: ${task.previousDriver || 'не записаний'}${task.sourceRoute ? ` · route ${task.sourceRoute}` : ''}${task.sourceDate ? ` · ${task.sourceDate}` : ''}`,
    `Відповідальний: ${task.assignee ? `${task.assignee.driver} · route ${task.assignee.route} · ${task.assignee.date}` : 'ще не призначений'}`,
    `Стан: **${states[task.status]}**`,
    '✅ від оператора закриває задачу, а не змінює статус у depot.',
  ].filter(Boolean).join('\n')),components:[new ActionRowBuilder().addComponents(
    button(`delivery:assign:${task.id}`,'Водій'),button(`delivery:start:${task.id}`,'Взяти в роботу'),
    button(`delivery:report:${task.id}`,task.kind === 'attention' ? 'Картка посилки' : 'Звіт'),button(`delivery:problem:${task.id}`,'Проблема'),
    button(`delivery:done:${task.id}`,'Виконано',ButtonStyle.Success))]};
}
export function createDeliveryBoard({store,driverStore,resolveChannel,guildId,now=()=>new Date()}) {
  const pickers = new Map();
  let pending = Promise.resolve();
  const serial = operation => {const result=pending.then(operation);pending=result.catch(()=>{});return result;};
  const authorized = interaction => interaction.guildId === guildId && interaction.user?.id && interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
  const deny = interaction => interaction.reply({...notice('Задача недоступна: перевір права або відкрий /delivery list.'),flags:MessageFlags.Ephemeral});
  const fail = interaction => interaction.editReply(notice('Не вдалося виконати дію. Перевір канал delivery-tasks-‼️ та /delivery list. Повторної публікації автоматично не буде.'));
  async function refresh(task, channel) {
    if (!task.messageId) return;
    try {
      const message = await channel.messages.fetch(task.messageId);
      if (task.status === 'done') await message.delete(); else await message.edit(taskCard(task));
    } catch (error) {
      if (error?.code === 10008 && task.status === 'done') return;
      throw new Error('Task saved; card refresh failed');
    }
  }
  function pickerPayload(task,pickerId,page) {
    const picker=pickers.get(pickerId),offset=page*25;
    const options=picker.rows.slice(offset,offset+25).map((row,index)=>({label:`${row.driver} · route ${row.route} · depot ${row.depot}`.slice(0,100),value:String(offset+index)}));
    if (!options.length) throw new Error('Roster page unavailable');
    const menu=new StringSelectMenuBuilder().setCustomId(`delivery:choose:${pickerId}`).setPlaceholder('Обери відповідального водія').addOptions(options);
    const controls=[];
    if(page>0)controls.push(button(`delivery:roster:${pickerId}:${page-1}`,'Назад'));
    if(offset+25<picker.rows.length)controls.push(button(`delivery:roster:${pickerId}:${page+1}`,'Далі'));
    return {...notice(`Водій для ${task.consignment} · Parcel ${task.parcel}\nПризначення за ${picker.date} · сторінка ${page+1}/${Math.ceil(picker.rows.length/25)}`),
      components:[new ActionRowBuilder().addComponents(menu),...(controls.length?[new ActionRowBuilder().addComponents(controls)]:[])]};
  }
  async function publishTask(fields, channel, interaction) {
    const { task, created } = await store.add({ ...fields, guild:guildId, owner:interaction.user.id,
      channel:channel.id, dueDate:irishDay(now()) });
    if (!created) {
      await interaction.editReply(notice(task.publication === 'posted'
        ? 'Ця посилка вже є у списку задач.'
        : 'Задача вже збережена; публікація не підтверджена. Перевір канал та /delivery list.'));
      return;
    }
    try {
      // Persistent task cards intentionally bypass five-minute response cleanup.
      const posted = await channel.send(taskCard(task));
      await store.change(task.id, task.owner, 'posted', { messageId:posted.id });
    } catch {
      await store.change(task.id, task.owner, 'uncertain').catch(() => {});
      throw new Error('Publication uncertain');
    }
    await interaction.editReply(notice('Додано до delivery-tasks-‼️. Обери відповідального кнопкою «Водій».'));
  }
  async function addFromReport(parcel, interaction, options = {}) {
    if (!authorized(interaction)) return deny(interaction);
    await interaction.deferReply({ flags:MessageFlags.Ephemeral });
    return serial(async () => {
      try {
        if (parcel.report?.state !== 'ready') throw new Error('Exact report required');
        const channel = await resolveChannel(), report = parcel.report, event = report.event;
        let previousDriver = null;
        try { previousDriver = await driverStore?.lookup(event); } catch { /* Missing archive never invents a driver. */ }
        await publishTask({ consignment:report.consNumber, parcel:event.parcel, previousDriver, event,
          eircode:options.eircode, sourceDate:assignmentDay(event.date), sourceRoute:event.route, sourceDepot:event.depot }, channel, interaction);
      } catch { await fail(interaction); }
    });
  }
  async function addFromFind(snapshot, parcelNumber, reason, interaction) {
    if (!authorized(interaction)) return deny(interaction);
    await interaction.deferReply({ flags:MessageFlags.Ephemeral });
    return serial(async () => {
      try {
        const fields = problemTaskFromFind(snapshot, parcelNumber, reason);
        await publishTask(fields, await resolveChannel(), interaction);
      } catch { await fail(interaction); }
    });
  }
  async function handle(interaction,onReport) {
    if(!authorized(interaction))return deny(interaction);
    await interaction.deferReply({flags:MessageFlags.Ephemeral});
    const reportTask = await serial(async()=>{
      try {
        for(const [id,picker] of pickers)if(now().getTime()>=picker.expires)pickers.delete(id);
        const channel=await resolveChannel();
        const match=/^delivery:(assign|start|report|problem|done|choose|roster):([a-f0-9-]{36})(?::(\d{1,2}))?$/.exec(interaction.customId ?? '');
        if(!match)throw new Error('Unknown control');
        const action=match[1],picker=['choose','roster'].includes(action)?pickers.get(match[2]):null;
        const task=await store.get(picker?.taskId ?? match[2]);
        if(!task || task.owner!==interaction.user.id || task.guild!==guildId || task.channel!==channel.id || interaction.channelId!==task.channel)throw new Error('Unavailable');
        if(picker) {
          if(picker.owner!==interaction.user.id || picker.messageId!==task.messageId || picker.revision!==task.revision || picker.date!==irishDay(now()))throw new Error('Picker expired');
        } else if(task.messageId!==interaction.message?.id || ['choose','roster'].includes(action))throw new Error('Wrong message');
        if(task.status==='done' && action!=='done')throw new Error('Task closed');
        if(action==='report') {if(!onReport)throw new Error('Report unavailable');return task;}
        if(action==='assign') {
          const date=irishDay(now());
          const rows=(await driverStore.list(date)).filter(row=>!task.sourceDepot || row.depot===task.sourceDepot);
          if(!rows.length) {await interaction.editReply(notice('Немає призначень на сьогодні. Виконай /drivers sync, потім знову натисни «Водій».'));return;}
          while(pickers.size>=32)pickers.delete(pickers.keys().next().value);
          const pickerId=randomUUID();
          pickers.set(pickerId,{taskId:task.id,owner:task.owner,messageId:task.messageId,revision:task.revision,date,rows:globalThis.structuredClone(rows),expires:now().getTime()+5*60_000});
          await interaction.editReply(pickerPayload(task,pickerId,0));return;
        }
        if(action==='roster') {await interaction.editReply(pickerPayload(task,match[2],Number(match[3])));return;}
        let updated;
        if(action==='choose') {
          if(interaction.values?.length!==1 || !/^\d{1,3}$/.test(interaction.values[0]))throw new Error('Invalid choice');
          const selected=picker.rows[Number(interaction.values[0])];
          if(!selected)throw new Error('Invalid choice');
          const fresh=await driverStore.list(picker.date);
          if(!fresh.some(row=>row.depot===selected.depot && row.route===selected.route && row.driver===selected.driver))throw new Error('Roster changed');
          if(picker.date!==irishDay(now()))throw new Error('Date changed');
          updated=await store.change(task.id,task.owner,'assign',{...selected,date:picker.date});pickers.delete(match[2]);
        } else updated=await store.change(task.id,task.owner,action);
        await refresh(updated,channel);
        await interaction.editReply(notice(updated.status==='done'?'Задачу закрито оператором. Статус у depot не змінено.':'Задачу оновлено.'));
      } catch {await fail(interaction);}
    });
    if (reportTask) await onReport(reportTask,interaction);
  }
  async function reaction(reaction,user) {
    if(user?.bot || reaction.emoji?.name!=='✅' || reaction.message?.guildId!==guildId)return;
    return serial(async()=>{
      try {
        const task=await store.findMessage(guildId,reaction.message.channelId,reaction.message.id);
        if(!task || task.owner!==user.id)return;
        const channel=await resolveChannel();if(channel.id!==task.channel)return;
        const member=await reaction.message.guild.members.fetch(user.id);
        if(!member.permissions.has(PermissionFlagsBits.Administrator))return;
        const updated=await store.change(task.id,task.owner,'done');await refresh(updated,channel);
      } catch {console.warn('[delivery] REACTION_FAILED');}
    });
  }
  async function command(interaction) {
    if(!authorized(interaction))return deny(interaction);
    await interaction.deferReply({flags:MessageFlags.Ephemeral});
    return serial(async()=>{
      try {
        const channel=await resolveChannel();
        if(interaction.options.getSubcommand()==='close') {
          const task=await store.get(interaction.options.getString('task_id'));
          if(!task || task.owner!==interaction.user.id || task.guild!==guildId || task.channel!==channel.id)throw new Error('Unavailable');
          const updated=await store.change(task.id,task.owner,'done');await refresh(updated,channel);
          await interaction.editReply(notice('Задачу закрито оператором; depot не змінено.'));return;
        }
        const tasks=(await store.list(interaction.user.id)).filter(task=>task.guild===guildId);
        const lines=tasks.map(task=>`${task.id} | ${task.consignment} · Parcel ${task.parcel} | до ${task.dueDate} | ${states[task.status]} | ${task.assignee?.driver || 'не призначений'} | ${task.publication==='posted'?`https://discord.com/channels/${task.guild}/${task.channel}/${task.messageId}`:'Публікація не підтверджена — перевір канал; повтору не буде'}`);
        await interaction.editReply({...notice(`Активних задач: ${tasks.length}. Картки зберігаються до завершення.\nЯкщо картка недоступна: /delivery close task_id:<ID зі списку> закриє задачу вручну.`),
          ...(lines.length?{files:[new AttachmentBuilder(Buffer.from(lines.join('\n'),'utf8'),{name:'delivery-tasks.txt'})]}:{})});
      } catch {await fail(interaction);}
    });
  }
  return {addFromReport,addFromFind,handle,reaction,command};
}
