/** Discord presentation only: no task transitions or source-data reads. */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown } from 'discord.js';
const states = {
  waiting:{label:'Очікує роботи',icon:'⏳',color:0xf1c40f},
  working:{label:'У роботі',icon:'🔵',color:0x3498db},
  problem:{label:'Проблема',icon:'🔴',color:0xe74c3c},
  done:{label:'Закрито оператором',icon:'✅',color:0x2ecc71},
};
const stateOf = task => states[task.status] ?? states.waiting;
const dateText = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value.split('-').reverse().join('.') : 'Не вказано';
const kindText = task => task.kind === 'attention' ? '‼️ Проблемна посилка' : '🔁 Повторна доставка';
const driverText = task => task.assignee ? `\`${task.assignee.driver}\` · маршрут **${task.assignee.route}**` : 'Не призначено';
const button = (id,label,style=ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
export function taskCard(task) {
  const state = stateOf(task);
  const history = task.kind === 'attention' ? null : [
    '🕘 **Попередня подія**',
    `Водій: ${task.previousDriver ? `\`${task.previousDriver}\`` : 'немає в архіві'}`,
    [task.sourceRoute ? `Маршрут **${task.sourceRoute}**` : '',task.sourceDate ? dateText(task.sourceDate) : ''].filter(Boolean).join(' · '),
  ].filter(Boolean).join('\n');
  const blocks = [
    `**${kindText(task)}**\n📦 **${task.consignment}** · Посилка **${task.parcel}**`,
    `${state.icon} **${state.label}**\n📅 Виконати до **${dateText(task.dueDate)}**`,
    task.kind === 'attention' ? `📝 **Причина**\n${escapeMarkdown(task.reason)}` : null,
    `🚚 **Відповідальний водій**\n${driverText(task)}${task.assignee ? `\nПризначення за ${dateText(task.assignee.date)}` : ''}`,
    history,
    '-# ✅ Закрити задачу · статус у depot не змінюється.',
  ];
  const controls = [button(`delivery:assign:${task.id}`,'🚚 Водій')];
  if (task.status === 'waiting' || task.status === 'problem') {
    controls.push(button(`delivery:start:${task.id}`,task.status === 'problem' ? '▶️ Повернути в роботу' : '▶️ Взяти в роботу'));
  }
  controls.push(button(`delivery:report:${task.id}`,task.kind === 'attention' ? '🔎 Деталі посилки' : '📄 Звіт водію'),
    button(`delivery:problem:${task.id}`,'⚠️ Проблема'),button(`delivery:done:${task.id}`,'✅ Виконано',ButtonStyle.Success));
  const embed = new EmbedBuilder().setColor(state.color)
    .setDescription(blocks.filter(Boolean).slice(0,-1).join('\n\n'))
    .setFooter({text:'✅ Закрити задачу · статус у depot не змінюється.'});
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
      `📅 До **${dateText(task.dueDate)}**`,
      `🚚 ${driverText(task)}`,
      task.kind==='attention' ? `\n📝 ${escapeMarkdown(task.reason)}` : null,
      task.publication==='posted' && task.messageId
        ? `\n[↗ Відкрити задачу](https://discord.com/channels/${task.guild}/${task.channel}/${task.messageId})`
        : '\n⚠️ Публікацію не підтверджено. Перевір канал перед повторним додаванням.',
    ];
    return new EmbedBuilder().setColor(state.color).setTitle(`📦 ${task.consignment} · Посилка ${task.parcel}`)
      .setDescription(lines.filter(Boolean).join('\n')).setFooter({text:`ID для ручного закриття: ${task.id}`});
  });
  const navigation=[];
  if(currentPage>0)navigation.push(button(`delivery:list:${owner}:${currentPage-1}`,'← Назад'));
  if(currentPage+1<pages)navigation.push(button(`delivery:list:${owner}:${currentPage+1}`,'Далі →'));
  const content=tasks.length ? [
    `📋 **Задачі доставки — ${tasks.length}**`,counts.join(' · '),
    `Сторінка **${currentPage+1}/${pages}** · відкрий потрібну картку за посиланням.`,
    '-# Якщо картка недоступна: /delivery close task_id:<ID знизу картки>.',
  ].join('\n\n') : '✅ **Активних задач немає**\n\nНову задачу можна додати через /find або /report.';
  return {content,embeds,files:[],attachments:[],allowedMentions:{parse:[]},components:navigation.length?[new ActionRowBuilder().addComponents(navigation)]:[]};
}
