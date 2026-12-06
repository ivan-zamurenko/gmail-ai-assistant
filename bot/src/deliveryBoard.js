/** Operator task workflow. Cards contain minimal facts; full reports remain private. */
import { taskCard, taskListPayload } from './deliveryPresentation.js';
export { taskCard } from './deliveryPresentation.js';
import { randomUUID } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { irishDay } from '../../shared/depotCalendar.js';
import { problemTaskFromFind } from './problemParcel.js';
import { assignmentDay } from '../../shared/driverAssignments.js';
const button = (id,label,style=ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const notice = content => ({content,allowedMentions:{parse:[]},components:[]});
export function createDeliveryBoard({store,driverStore,resolveChannel,guildId,onClosed=async()=>{},now=()=>new Date()}) {
  const pickers = new Map();
  const reportsInProgress = new Set();
  let pending = Promise.resolve();
  const serial = operation => {const result=pending.then(operation);pending=result.catch(()=>{});return result;};
  const authorized = interaction => interaction.guildId === guildId && interaction.user?.id && interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
  const deny = interaction => interaction.reply({...notice('Task unavailable: check your permissions or open /delivery list.'),flags:MessageFlags.Ephemeral});
  const fail = interaction => interaction.editReply(notice('Action failed. Check delivery-tasks-‼️ and /delivery list. The bot will not publish a duplicate automatically.'));
  async function refresh(task, channel) {
    if (!task.messageId) return;
    try {
      const message = await channel.messages.fetch(task.messageId);
      if (task.status === 'done') await message.delete(); else await message.edit(taskCard(task));
    } catch (error) {
      if (error?.code === 10008 && task.status === 'done') return;
      throw new Error('Task saved; card refresh failed');
    } finally {
      if (task.status === 'done') await onClosed(task).catch(()=>{});
    }
  }
  const pickerChoices=picker=>picker.rows.map((row,index)=>({row,index})).filter(({row})=>
    !picker.query || `${row.route} ${row.driver}`.toLowerCase().includes(picker.query.toLowerCase()));
  function pickerPayload(task,pickerId,page) {
    const picker=pickers.get(pickerId),choices=pickerChoices(picker);
    const currentPage=Math.max(0,Math.min(page,Math.max(0,Math.ceil(choices.length/25)-1))),offset=currentPage*25;
    const options=choices.slice(offset,offset+25).map(({row,index})=>({label:`${row.driver} · route ${row.route} · depot ${row.depot}`.slice(0,100),value:String(index)}));
    const components=[];
    if(options.length)components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`delivery:choose:${pickerId}`).setPlaceholder('Select the assigned driver').addOptions(options)));
    const controls=[];
    if(currentPage>0)controls.push(button(`delivery:roster:${pickerId}:${currentPage-1}`,'Back'));
    if(offset+25<choices.length)controls.push(button(`delivery:roster:${pickerId}:${currentPage+1}`,'Next'));
    if(controls.length)components.push(new ActionRowBuilder().addComponents(controls));
    components.push(new ActionRowBuilder().addComponents(button(`delivery:search:${pickerId}`,'🔎 Search driver / route')));
    return {...notice(`Driver for ${task.consignment} · Parcel ${task.parcel}\nAssignments for ${picker.date} · ${choices.length} matches · page ${currentPage+1}/${Math.max(1,Math.ceil(choices.length/25))}`
      +(picker.query?`\nFilter: ${picker.query}`:'')+(!options.length?'\nNo matches. Change the search or leave it blank.':'')),components};
  }
  async function publishTask(fields, channel, interaction) {
    const { task, created } = await store.add({ ...fields, guild:guildId, owner:interaction.user.id,
      channel:channel.id, dueDate:irishDay(now()) });
    if (!created) {
      await interaction.editReply(notice(task.publication === 'posted'
        ? 'This parcel is already on the task board.'
        : 'The task is saved, but publication is unconfirmed. Check the channel and /delivery list.'));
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
    await interaction.editReply(notice('Added to delivery-tasks-‼️. Select the assigned driver using the Driver button.'));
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
    const search=/^delivery:search:([a-f0-9-]{36})$/.exec(interaction.customId ?? '');
    if(search) {
      const picker=pickers.get(search[1]);
      if(!picker || picker.owner!==interaction.user.id || picker.channel!==interaction.channelId || now().getTime()>=picker.expires)return deny(interaction);
      const input=new TextInputBuilder().setCustomId('query').setLabel('Route or driver code; leave blank for all').setStyle(TextInputStyle.Short).setMaxLength(64).setRequired(false);
      if(picker.query)input.setValue(picker.query);
      await interaction.showModal(new ModalBuilder().setCustomId(`delivery:filter:${search[1]}`).setTitle('Find a driver').addComponents(new ActionRowBuilder().addComponents(input)));return;
    }
    const pickerControl = /^delivery:(?:roster|choose|filter):([a-f0-9-]{36})(?::\d{1,2})?$/.exec(interaction.customId ?? '');
    if (pickerControl) {
      const picker = pickers.get(pickerControl[1]);
      // Reject foreign/expired controls privately without editing someone else's picker.
      if (!picker || picker.owner !== interaction.user.id || now().getTime() >= picker.expires) return deny(interaction);
      await interaction.deferUpdate();
    } else await interaction.deferReply({flags:MessageFlags.Ephemeral});
    const reportTask = await serial(async()=>{
      try {
        for(const [id,picker] of pickers)if(now().getTime()>=picker.expires)pickers.delete(id);
        const listPage = /^delivery:list:(\d{17,20}):(\d{1,6})$/.exec(interaction.customId ?? '');
        if (listPage) {
          if (listPage[1] !== interaction.user.id) throw new Error('List belongs to another operator');
          await resolveChannel();
          const tasks = (await store.list(interaction.user.id)).filter(task => task.guild === guildId);
          await interaction.editReply(taskListPayload(tasks,{owner:interaction.user.id,page:Number(listPage[2])}));
          return;
        }
        const channel=await resolveChannel();
        const match=/^delivery:(assign|start|report|problem|done|choose|roster|filter):([a-f0-9-]{36})(?::(\d{1,2}))?$/.exec(interaction.customId ?? '');
        if(!match)throw new Error('Unknown control');
        const action=match[1],picker=['choose','roster','filter'].includes(action)?pickers.get(match[2]):null;
        const task=await store.get(picker?.taskId ?? match[2]);
        if(!task || task.owner!==interaction.user.id || task.guild!==guildId || task.channel!==channel.id || interaction.channelId!==task.channel)throw new Error('Unavailable');
        if(picker) {
          if(picker.owner!==interaction.user.id || picker.messageId!==task.messageId || picker.revision!==task.revision || picker.date!==irishDay(now()))throw new Error('Picker expired');
        } else if(task.messageId!==interaction.message?.id || ['choose','roster'].includes(action))throw new Error('Wrong message');
        if(task.status==='done' && action!=='done')throw new Error('Task closed');
        if(action==='report') {
          if(!onReport)throw new Error('Report unavailable');
          if(reportsInProgress.has(task.id)) {await interaction.editReply(notice('⏳ A report is already being prepared. Wait for the previous request.'));return;}
          reportsInProgress.add(task.id);return task;
        }
        if(action==='assign') {
          const date=irishDay(now());
          const rows=(await driverStore.list(date)).filter(row=>!task.sourceDepot || row.depot===task.sourceDepot);
          if(!rows.length) {await interaction.editReply(notice('No assignments for today. Run /drivers sync, then select Driver again.'));return;}
          while(pickers.size>=32)pickers.delete(pickers.keys().next().value);
          const pickerId=randomUUID();
          pickers.set(pickerId,{taskId:task.id,owner:task.owner,messageId:task.messageId,revision:task.revision,channel:task.channel,date,query:'',rows:globalThis.structuredClone(rows),expires:now().getTime()+5*60_000});
          await interaction.editReply(pickerPayload(task,pickerId,0));return;
        }
        if(action==='filter') {
          const query=interaction.fields.getTextInputValue('query').trim();
          if(!/^[A-Za-z0-9 ._-]{0,64}$/.test(query))throw new Error('Invalid search');
          picker.query=query;await interaction.editReply(pickerPayload(task,match[2],0));return;
        }
        if(action==='roster') {await interaction.editReply(pickerPayload(task,match[2],Number(match[3])));return;}
        let updated;
        if(action==='choose') {
          if(interaction.values?.length!==1 || !/^\d{1,3}$/.test(interaction.values[0]))throw new Error('Invalid choice');
          const selected=picker.rows[Number(interaction.values[0])];
          if(!selected || !pickerChoices(picker).some(value=>value.index===Number(interaction.values[0])))throw new Error('Invalid choice');
          const fresh=await driverStore.list(picker.date);
          if(!fresh.some(row=>row.depot===selected.depot && row.route===selected.route && row.driver===selected.driver))throw new Error('Roster changed');
          if(picker.date!==irishDay(now()))throw new Error('Date changed');
          updated=await store.change(task.id,task.owner,'assign',{...selected,date:picker.date});pickers.delete(match[2]);
        } else updated=await store.change(task.id,task.owner,action);
        await refresh(updated,channel);
        await interaction.editReply(notice(updated.status==='done'?'Task closed by the operator. Depot status is unchanged.':'Task updated.'));
      } catch {await fail(interaction);}
    });
    if (reportTask) {
      try {await onReport(reportTask,interaction);}
      finally {reportsInProgress.delete(reportTask.id);}
    }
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
          await interaction.editReply(notice('Task closed by the operator; depot status is unchanged.'));return;
        }
        const tasks=(await store.list(interaction.user.id)).filter(task=>task.guild===guildId);
        await interaction.editReply(taskListPayload(tasks,{owner:interaction.user.id}));
      } catch {await fail(interaction);}
    });
  }
  return {addFromReport,addFromFind,handle,reaction,command};
}
