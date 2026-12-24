const clock=new Intl.DateTimeFormat('uk-UA',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Dublin'});
const divider='━━━━━━━━━━━━━━━━━━━━━━';
const section=(label,value)=>({name:divider+'\n'+label,value});
const button=(emoji,label,action,style=2)=>({type:2,emoji:{name:emoji},label,style,custom_id:'overview:'+action});
const row=(...components)=>({type:1,components});
const time=source=>source.at?clock.format(new Date(source.at)):'';
function check(label,source) {
  if(!source || source.status==='unknown')return '⚠️ '+label+' · не перевірено';
  return (source.status==='partial'?'⚠️ '+label+' · частково':'✅ '+label)+' · '+time(source);
}
function senderLine(source) {
  const name=(source.category==='food'?'🥑':'🏥')+'  **'+source.name+'**';
  if(source.status==='unknown')return name+' · ⚠️ не перевірено';
  if(source.total==null)return name+' · ⚠️ частково · кількість невідома';
  const rest=source.total-source.ofd-source.depot-source.delivered;
  const details=[source.ofd+' на доставці',source.depot+' у депо'];
  if(source.delivered)details.push(source.delivered+' доставлено');
  if(rest>0)details.push(rest+' інші');
  return name+' · '+(source.status==='partial'?'⚠️ частково · ':'')+time(source)
    +'\n'+(source.status==='partial'?'Підтверджено':'Усього')+' **'+source.total+'** · '+details.join(' · ');
}
function connection(client) {
  if(client?.state==='outdated')return '🟠  Онови розширення на робочому ПК';
  if(client?.state!=='ready')return '⚪  Немає підтвердження зв’язку з робочим ПК';
  return (client.dashboardReady?'🟢  Робочий ПК підключено · Dashboard готовий':'🟠  Робочий ПК підключено · відкрий Dashboard')
    +' · v'+client.extensionVersion;
}
export function workdayPayload({day,mail,pending,senders,counts},client,marker) {
  const number=(source,key)=>{
    if(source.status==='unknown'||source[key]==null)return '—';
    if(source.status==='partial' && source[key]===0)return '⚠️ —';
    return (source.status==='partial'?'щонайменше ':'')+'**'+source[key]+'**';
  };
  const fields=[section('🎯  Потребує уваги',[
    '📩  '+number(mail,'unread')+' непрочитаних листів',
    '📦  '+number(pending,'count')+' у депо · перший CAD понад 48 год тому',
    ...(pending.missingCad>0?['🚩  '+number(pending,'missingCad')+' без CAD після повернення']:[]),
    '⏰  '+number(mail,'due')+' листів, до яких час повернутися',
    '📋  **'+counts.previous+'** незавершених задач із минулих днів',
  ].join('\n\n'))];
  for(let i=0;i<(senders?.length??0);i+=4) {
    fields.push(section('🚚  Контроль відправників',senders.slice(i,i+4).map(senderLine).join('\n\n')));
  }
  const checks=[check('Пошта',mail),check('Pending',pending)];
  if(senders===null)checks.push('⚠️ Відправники · не перевірено');
  else if(!senders.length)checks.push('Відправники · немає списків для показу');
  fields.push(section('🕒  Перевірки · Дублін',checks.join('\n')));
  return {content:'',allowedMentions:{parse:[]},embeds:[{
    title:'🌅  Мій робочий день · '+day.split('-').reverse().join('.'),color:0x3498DB,
    description:connection(client)+'\n\nАктивні задачі **'+counts.total+'** · Проблемні **'+counts.problem+'** · Прострочені **'+counts.overdue+'**',
    fields,footer:{text:marker+'\nЧас показано для кожної перевірки окремо.'},
  }],components:[
    row(button('🌅','Почати день','start',1),button('🎯','Мої задачі','tasks'),button('🔄','Оновити','refresh')),
    row(button('📩','Пошта','mail'),button('📦','Pending','pending'),button('🌙','Підсумок дня','summary')),
  ]};
}
