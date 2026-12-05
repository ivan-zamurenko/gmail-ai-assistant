/** Private, owner-bound case UI; no email generation or Gmail mutations. */
import { randomBytes } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder, MessageFlags, PermissionFlagsBits, escapeMarkdown } from 'discord.js';
import { consignmentsIn, preview, senderName } from './mailViews.js';
const STATE={new:['📥 Неопрацьовані',0xfee75c],working:['🔵 У роботі',0x3498db],waiting:['🕓 Очікуємо',0xe67e22],closed:['✅ Закрито',0x57f287]};
const safe=value=>escapeMarkdown(String(value??'').replace(/@/g,'＠'));
const button=(id,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const row=(...components)=>new ActionRowBuilder().addComponents(...components);
export function createMailCaseViews({store,guildId,poll,refresh=async()=>{},matches=async()=>false,openFind,now=Date.now}){
  const sessions=new Map();
  function sessionFor(interaction){
    for(const [key,session]of sessions)if(session.expiresAt<=now())sessions.delete(key);
    if(sessions.size>=32)sessions.delete(sessions.keys().next().value);
    const key=randomBytes(8).toString('hex');
    const session={key,owner:interaction.user.id,channel:interaction.channelId,expiresAt:now()+14*60000,status:'new',page:0};sessions.set(key,session);return session;
  }
  async function list(session){
    session.mailbox=await store.meta('mailbox');
    const counts=await store.summary();
    const pages=Math.max(1,Math.ceil(counts[session.status]/5));session.page=Math.min(Math.max(0,session.page),pages-1);
    const offset=session.page*5;const visible=await store.list(session.status,{offset,limit:5});session.entries=visible;
    const sync=await store.meta('sync');const health=await store.meta('health');
    const description=visible.map((entry,index)=>`**${offset+index+1}. ${safe(entry.subject).slice(0,160)||'Без теми'}**\n${safe(senderName(entry.from)).slice(0,80)} · отримано <t:${Math.floor(entry.date/1000)}:f>\n📦 ${consignmentsIn(entry).slice(0,3).join(', ')||'Номер не знайдено'}`).join('\n\n');
    const components=[row(...Object.entries(STATE).map(([state,[label]])=>button(`mailq:${session.key}:filter:${state}`,label,state===session.status?ButtonStyle.Primary:ButtonStyle.Secondary)))];
    if(visible.length)components.push(row(new StringSelectMenuBuilder().setCustomId(`mailq:${session.key}:select`).setPlaceholder('Обрати звернення').addOptions(visible.map((entry,index)=>({label:(entry.subject||'Без теми').slice(0,95),value:String(offset+index)})))));
    components.push(row(button(`mailq:${session.key}:page:-1`,'← Назад').setDisabled(session.page===0),button(`mailq:${session.key}:page:1`,'Далі →').setDisabled(session.page===pages-1),button(`mailq:${session.key}:refresh`,'🔄 Оновити')));
    return {content:'',embeds:[new EmbedBuilder().setTitle(`📩 ${STATE[session.status][0]} · ${session.page+1}/${pages}`).setColor(STATE[session.status][1]).setDescription(description||'Звернень у цьому списку немає.').setFooter({text:health?.error?'❌ Синхронізація недоступна · показано збережені звернення':sync?.nextPageToken?'⏳ Імпорт триває':sync?.completedAt?'✅ Збережена черга · початковий імпорт 7 днів':'⏳ Свіжий імпорт не завершено · показано збережений кеш'})],components,allowedMentions:{parse:[]}};
  }
  function card(session,entry){
    session.selected={threadId:entry.threadId,messageId:entry.id};session.candidates=consignmentsIn(entry);
    const actions=[button(`mailq:${session.key}:find`,'Посилка',ButtonStyle.Primary).setDisabled(session.candidates.length!==1)];
    if(entry.status==='new')actions.push(button(`mailq:${session.key}:state:working`,'▶️ У роботу'));
    if(entry.status!=='closed'&&entry.status!=='waiting')actions.push(button(`mailq:${session.key}:state:waiting`,'🕓 Очікуємо'));
    if(entry.status==='waiting')actions.push(button(`mailq:${session.key}:state:working`,'▶️ Повернути в роботу'));
    if(entry.status!=='closed')actions.push(button(`mailq:${session.key}:state:closed`,'✅ Закрити',ButtonStyle.Success));
    else actions.push(button(`mailq:${session.key}:state:new`,'↩️ Відкрити знову'));
    actions.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('✉️ Gmail').setURL(session.mailbox?`https://mail.google.com/mail/?authuser=${encodeURIComponent(session.mailbox)}#all/${encodeURIComponent(entry.threadId)}`:`https://accounts.google.com/AccountChooser?continue=${encodeURIComponent('https://mail.google.com/mail/#all/'+entry.threadId)}`));
    const components=[row(...actions),row(button(`mailq:${session.key}:back`,'← До списку'),button(`mailq:${session.key}:text`,'📖 Текст'))];
    if(session.candidates.length>1)components.push(row(new StringSelectMenuBuilder().setCustomId(`mailq:${session.key}:parcel`).setPlaceholder('Обрати номер для перевірки').addOptions(session.candidates.slice(0,25).map(number=>({label:number,value:number})))));
    return {content:'',embeds:[new EmbedBuilder().setTitle((entry.subject||'Без теми').slice(0,180)).setColor(STATE[entry.status][1]).setDescription(`**${STATE[entry.status][0]}**\n👤 ${safe(senderName(entry.from))}\n🕒 <t:${Math.floor(entry.date/1000)}:f>\n📦 ${session.candidates.slice(0,5).join(', ')||'Номер не знайдено — скористайся /find'}\n\n${safe(preview(entry.text,700))||'Текст недоступний — відкрий Gmail.'}`).setFooter({text:'Закриття — лише стан звернення. Gmail і доставка не змінюються.'})],components,allowedMentions:{parse:[]}};
  }
  const allowed=interaction=>interaction.guildId===guildId && interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
  const unavailable=interaction=>interaction.reply({content:'Відкрий /mail заново — цей перегляд недоступний.',flags:MessageFlags.Ephemeral});
  async function synchronize(interaction){
    await interaction.editReply({content:'⏳ Перевіряю робочу пошту… Список оновиться після перевірки.',embeds:[],components:[]});
    await poll();
  }
  async function command(interaction){
    if(!allowed(interaction))return unavailable(interaction);
    await interaction.deferReply({flags:MessageFlags.Ephemeral});
    await synchronize(interaction);
    await interaction.editReply(await list(sessionFor(interaction)));
  }
  async function handle(interaction){
    if(!allowed(interaction))return unavailable(interaction);
    const [,key,action,value]=interaction.customId.split(':');
    if(key==='panel'){
      if(!await matches(interaction))return unavailable(interaction);
      await interaction.deferReply({flags:MessageFlags.Ephemeral});
      const session=sessionFor(interaction);if(STATE[action])session.status=action;
      if(action==='refresh')await synchronize(interaction);
      await interaction.editReply(await list(session));return;
    }
    const session=sessions.get(key);
    if(!session||session.owner!==interaction.user.id||session.channel!==interaction.channelId||session.expiresAt<=now())return unavailable(interaction);
    if(action==='find'||action==='parcel'){
      const number=action==='parcel'?interaction.values?.[0]:session.candidates?.length===1?session.candidates[0]:null;
      if(!number||!session.candidates?.includes(number))return unavailable(interaction);
      await interaction.deferReply({flags:MessageFlags.Ephemeral});await openFind(interaction,number);return;
    }
    await interaction.deferUpdate();
    try{
      if(action==='filter'&&STATE[value]){session.status=value;session.page=0;}
      if(action==='page'&&['-1','1'].includes(value))session.page+=Number(value);
      if(action==='refresh')await synchronize(interaction);
      if(['filter','page','refresh','back'].includes(action)){await interaction.editReply(await list(session));return;}
      if(action==='select'){
        const index=Number(interaction.values?.[0]);
        if(!Number.isInteger(index)||index<session.page*5||index>=session.page*5+5)throw new Error('Invalid selection');
        const selected=session.entries[index-session.page*5];if(!selected)throw new Error('Invalid selection');
        await interaction.editReply(card(session,await store.get(selected.threadId)));return;
      }
      if(!session.selected)throw new Error('No selection');
      if(action==='state'){
        await store.transition(session.selected.threadId,value,session.selected.messageId);
        await refresh().catch(()=>{});
      }
      const entry=await store.get(session.selected.threadId);
      const payload=card(session,entry);
      if(action==='text')payload.embeds[0].setDescription(safe(entry.text).slice(0,3900)||'Відкрий Gmail для перегляду листа.');
      await interaction.editReply(payload);
    }catch{await interaction.editReply({content:'⚠️ Звернення змінилося або недоступне. Відкрий /mail заново.',embeds:[],components:[]});}
  }
  return {command,handle};
}
