/** Discord presentation only: no task transitions or source-data reads. */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown } from 'discord.js';
const states = {
  waiting:{label:'Waiting',icon:'⏳',color:0xf1c40f},
  working:{label:'In progress',icon:'🔵',color:0x3498db},
  problem:{label:'Problem',icon:'🔴',color:0xe74c3c},
  done:{label:'Closed by operator',icon:'✅',color:0x2ecc71},
};
const stateOf = task => states[task.status] ?? states.waiting;
const dateText = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value.split('-').reverse().join('.') : 'Not specified';
const kindText = task => task.kind === 'attention' ? '‼️ Parcel needs attention' : '🔁 Redelivery';
const driverText = task => task.assignee ? `\`${task.assignee.driver}\` · route **${task.assignee.route}**` : 'Not assigned';
const button = (id,label,style=ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
export function taskCard(task) {
  const state = stateOf(task);
  const history = task.kind === 'attention' ? null : [
    '🕘 **Previous event**',
    `Driver: ${task.previousDriver ? `\`${task.previousDriver}\`` : 'not in the archive'}`,
    [task.sourceRoute ? `Route **${task.sourceRoute}**` : '',task.sourceDate ? dateText(task.sourceDate) : ''].filter(Boolean).join(' · '),
  ].filter(Boolean).join('\n');
  const blocks = [
    `**${kindText(task)}**\n📦 **${task.consignment}** · Parcel **${task.parcel}**`,
    `${state.icon} **${state.label}**\n📅 Due by **${dateText(task.dueDate)}**`,
    task.kind === 'attention' ? `📝 **Reason**\n${escapeMarkdown(task.reason)}` : null,
    `🚚 **Assigned driver**\n${driverText(task)}${task.assignee ? `\nAssignments for ${dateText(task.assignee.date)}` : ''}`,
    history,
    '-# ✅ Close task · depot status remains unchanged.',
  ];
  const controls = [button(`delivery:assign:${task.id}`,'🚚 Driver')];
  if (task.status === 'waiting' || task.status === 'problem') {
    controls.push(button(`delivery:start:${task.id}`,task.status === 'problem' ? '▶️ Resume' : '▶️ Start work'));
  }
  controls.push(button(`delivery:report:${task.id}`,task.kind === 'attention' ? '🔎 Parcel details' : '📄 Driver report'),
    button(`delivery:problem:${task.id}`,'⚠️ Problem'),button(`delivery:done:${task.id}`,'✅ Done',ButtonStyle.Success));
  const embed = new EmbedBuilder().setColor(state.color)
    .setDescription(blocks.filter(Boolean).slice(0,-1).join('\n\n'))
    .setFooter({text:'✅ Close task · depot status remains unchanged.'});
  return {content:'',allowedMentions:{parse:[]},embeds:[embed],
    components:task.status === 'done' ? [] : [new ActionRowBuilder().addComponents(controls)]};
}
const PAGE_SIZE = 5;
export function taskListPayload(tasks,{owner,page=0}) {
  const pages = Math.max(1,Math.ceil(tasks.length/PAGE_SIZE));
  const currentPage = Math.min(Math.max(0,Number.isSafeInteger(page) ? page : 0),pages-1);
  const counts = Object.entries(states).filter(([key])=>key!=='done').map(([key,state])=>{
    const count=tasks.filter(task=>task.status===key).length;
    return count ? `${state.icon} ${state.label}: **${count}**` : null;
  }).filter(Boolean);
  const embeds = tasks.slice(currentPage*PAGE_SIZE,(currentPage+1)*PAGE_SIZE).map(task=>{
    const state=stateOf(task);
    const lines=[
      kindText(task),`${state.icon} **${state.label}**`,
      `📅 Due by **${dateText(task.dueDate)}**`,
      `🚚 ${driverText(task)}`,
      task.kind==='attention' ? `\n📝 ${escapeMarkdown(task.reason)}` : null,
      task.publication==='posted' && task.messageId
        ? `\n[↗ Open task](https://discord.com/channels/${task.guild}/${task.channel}/${task.messageId})`
        : '\n⚠️ Publication unconfirmed. Check the channel before adding again.',
    ];
    return new EmbedBuilder().setColor(state.color).setTitle(`📦 ${task.consignment} · Parcel ${task.parcel}`)
      .setDescription(lines.filter(Boolean).join('\n')).setFooter({text:`Manual close ID: ${task.id}`});
  });
  const navigation=[];
  if(currentPage>0)navigation.push(button(`delivery:list:${owner}:${currentPage-1}`,'← Back'));
  if(currentPage+1<pages)navigation.push(button(`delivery:list:${owner}:${currentPage+1}`,'Next →'));
  const content=tasks.length ? [
    `📋 **Delivery tasks — ${tasks.length}**`,counts.join(' · '),
    `Page **${currentPage+1}/${pages}** · open a task using its link.`,
    '-# If the card is unavailable: /delivery close task_id:<ID from the card footer>.',
  ].join('\n\n') : '✅ **No active tasks**\n\nAdd a task from /find or /report.';
  return {content,embeds,files:[],attachments:[],allowedMentions:{parse:[]},components:navigation.length?[new ActionRowBuilder().addComponents(navigation)]:[]};
}
