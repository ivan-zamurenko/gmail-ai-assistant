import { AttachmentBuilder } from 'discord.js';
import { composeChannelReportPdf } from './channelReportPdf.js';

const clock=new Intl.DateTimeFormat('uk-UA',{timeZone:'Europe/Dublin',hour:'2-digit',minute:'2-digit'});
const number=value=>Number.isSafeInteger(value)&&value>=0?String(value):'—';
const checked=source=>source.status==='ok'||source.status==='partial';
function stamp(source) {
  if(!checked(source))return 'не перевірено';
  const time=Number.isFinite(Date.parse(source.at))?clock.format(new Date(source.at)):'час невідомий';
  return source.status==='partial'?'частково · '+time:time;
}
function line(label,source,details) {
  return [label,checked(source)?details:null,stamp(source)].filter(Boolean).join(' · ');
}

/** The caller verifies the admin and private reply binding. Only projected counts reach Discord or PDF. */
export async function showWorkdayReport(interaction,model,{pdf=false,pdfId='overview:pdf'}={}) {
  const {day,now,counts,mail,pending,senders}=model;
  const title='Підсумок дня · '+day.split('-').reverse().join('.');
  const metric=(source,key)=>source.status==='partial'&&source[key]===0?'—':number(source[key]);
  const summary=[
    `Завершено сьогодні — ${number(counts.completed)} · Відкрито — ${number(counts.total)}`,
    `Очікують — ${number(counts.waiting)} · У роботі — ${number(counts.working)} · Проблемні — ${number(counts.problem)}`,
    `З минулих днів — ${number(counts.previous)} · Прострочені — ${number(counts.overdue)} · Без виконавця — ${number(counts.unassigned)}`,
    line('Пошта',mail,`Непрочитані — ${metric(mail,'unread')} · Час повернутися — ${metric(mail,'due')}`),
    line('Pending',pending,`У депо · перший CAD понад 48 год тому — ${metric(pending,'count')}`+(pending.missingCad>0?` · Без CAD після повернення — ${metric(pending,'missingCad')}`:'')),
  ];
  if(senders===null)summary.push('Відправники · не перевірено');
  const rows=(senders??[]).map(sender=>{
    const value=key=>checked(sender)?number(sender[key]):'—';
    return {name:sender.name,total:value('total'),ofd:value('ofd'),depot:value('depot'),
      delivered:value('delivered'),check:stamp(sender)};
  });
  const allowedMentions={parse:[]};
  if(!pdf) {
    const lines=rows.map(({name,total,ofd,depot,delivered,check})=>
      `**${name}** · ${check}`+(total==='—'?'':`\nУсього — ${total} · На доставці — ${ofd} · У депо — ${depot} · Доставлено — ${delivered}`));
    const description=['📋  **Задачі депо**',summary.slice(0,3).join('\n'),...summary.slice(3),
      ...(lines.length?['🚚  **Відправники**',...lines]:[])].join('\n\n');
    return interaction.editReply({allowedMentions,embeds:[{title:'🌙  '+title,color:0x3498DB,description,
      footer:{text:'Збережені результати · Час Дубліна'}}],components:[{type:1,components:[
      {type:2,style:1,custom_id:pdfId,label:'📄 Завантажити DPD PDF'},
    ]}]});
  }
  const bytes=await composeChannelReportPdf({
    title,checkedAt:now.toISOString(),subtitle:'Задачі депо й результати перевірок',summary,
    notice:senders===null||[mail,pending,...senders].some(item=>item.status!=='ok')?'Є неповні або неперевірені дані.':'',
    columns:[{key:'name',label:'Відправник',width:2},{key:'total',label:'Усього'},
      {key:'ofd',label:'На доставці'},{key:'depot',label:'У депо'},{key:'delivered',label:'Доставлено'},
      {key:'check',label:'Перевірка · Дублін',width:1.6}],rows,
  });
  return interaction.editReply({allowedMentions,files:[new AttachmentBuilder(bytes,{name:`dpd-workday-${day}.pdf`})]});
}
