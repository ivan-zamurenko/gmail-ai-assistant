/** Private response to an already authorized, deferred overview interaction. */
export async function showWorkdayTasks(interaction,{store,day,boardUrl,details,actions=[]}) {
  const {guildId,user}=interaction;
  const tasks=(await store.list(user.id))
    .filter(task=>task.guild===guildId && task.owner===user.id && task.status!=='done')
    .sort((a,b)=>Number(b.status==='problem')-Number(a.status==='problem') || a.dueDate.localeCompare(b.dueDate));
  const labels={problem:'🔴 Проблема',working:'🔵 У роботі',waiting:'⏳ Очікує'};
  const visible=tasks.slice(0,8);
  const lines=visible.map((task,index)=>{
    const label=task.kind==='attention'?'Перевірити посилку':'Повторна доставка';
    const posted=task.publication==='posted' && /^\d{17,20}$/.test(task.messageId)
      && boardUrl===`https://discord.com/channels/${guildId}/${task.channel}`;
    const link=posted?`[${label}](${boardUrl}/${task.messageId})`:`${label} · картка недоступна`;
    const date=task.dueDate.split('-').reverse().join('.');
    const due=task.dueDate<day?'прострочено з '+date:task.dueDate===day?'на сьогодні':'до '+date;
    return `**${index+1}.** ${link}\n${labels[task.status]} · ${due}${task.assignee?'':' · без водія'}`;
  });
  if(!tasks.length)lines.push('✅ У тебе немає активних задач.');
  if(tasks.length>visible.length)lines.push(`Ще ${tasks.length-visible.length} · повний список у /delivery list`);
  return interaction.editReply({
    content:[`🎯 **Мої задачі · ${tasks.length}**`,...lines].join('\n\n'),
    embeds:details?[details]:[],allowedMentions:{parse:[]},
    components:[{type:1,components:[{type:2,style:5,label:'📋 Open tasks',url:boardUrl},...actions]}],
  });
}
