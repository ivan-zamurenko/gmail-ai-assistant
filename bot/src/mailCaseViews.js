/** Private, owner-bound case UI; full-text read and existing AI workflow handoff. */
import { randomBytes } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder, MessageFlags, PermissionFlagsBits, escapeMarkdown } from 'discord.js';
import { consignmentsIn, preview, senderName, mailParcelSummary } from './mailViews.js';
const STATE={new:['📥 Unprocessed',0xfee75c],working:['🔵 In progress',0x3498db],waiting:['🕓 Waiting',0xe67e22],closed:['✅ Closed',0x57f287]};
const safe=value=>escapeMarkdown(String(value??'').replace(/@/g,'＠'));
const button=(id,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const row=(...components)=>new ActionRowBuilder().addComponents(...components);
export function createMailCaseViews({store,guildId,channelId,poll,refresh=async()=>{},matches=async()=>false,openFind,readMessage,openReply,now=Date.now}){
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
    const description=visible.map((entry,index)=>`**${offset+index+1}. ${safe(entry.subject).slice(0,160)||'No subject'}**\n${safe(senderName(entry.from)).slice(0,80)} · received <t:${Math.floor(entry.date/1000)}:f>\n${mailParcelSummary(entry)}`).join('\n\n');
    const components=[row(...Object.entries(STATE).map(([state,[label]])=>button(`mailq:${session.key}:filter:${state}`,label,state===session.status?ButtonStyle.Primary:ButtonStyle.Secondary)))];
    if(visible.length)components.push(row(new StringSelectMenuBuilder().setCustomId(`mailq:${session.key}:select`).setPlaceholder('Select a conversation').addOptions(visible.map((entry,index)=>({label:(entry.subject||'No subject').slice(0,95),value:String(offset+index)})))));
    components.push(row(button(`mailq:${session.key}:page:-1`,'← Back').setDisabled(session.page===0),button(`mailq:${session.key}:page:1`,'Next →').setDisabled(session.page===pages-1),button(`mailq:${session.key}:refresh`,'🔄 Refresh')));
    return {content:'',embeds:[new EmbedBuilder().setTitle(`📩 ${STATE[session.status][0]} · ${session.page+1}/${pages}`).setColor(STATE[session.status][1]).setDescription(description||'No conversations in this list.').setFooter({text:health?.error?'❌ Sync unavailable · showing last confirmed unread Inbox snapshot':sync?.nextPageToken?'⏳ Unread Inbox scan in progress · partial list':sync?.completedAt?'✅ Unread Inbox snapshot · all ages':'⏳ Unread Inbox has not been synced yet'})],components,allowedMentions:{parse:[]}};
  }
  function card(session,entry){
    session.selected={threadId:entry.threadId,messageId:entry.id};session.candidates=consignmentsIn(entry);
    const actions=[button(`mailq:${session.key}:find`,'Parcel',ButtonStyle.Primary).setDisabled(session.candidates.length!==1)];
    if(entry.status==='new')actions.push(button(`mailq:${session.key}:state:working`,'▶️ Start work'));
    if(entry.status!=='closed'&&entry.status!=='waiting')actions.push(button(`mailq:${session.key}:state:waiting`,'🕓 Waiting'));
    if(entry.status==='waiting')actions.push(button(`mailq:${session.key}:state:working`,'▶️ Resume work'));
    if(entry.status!=='closed')actions.push(button(`mailq:${session.key}:state:closed`,'✅ Close',ButtonStyle.Success));
    else actions.push(button(`mailq:${session.key}:state:new`,'↩️ Reopen'));
    actions.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('✉️ Gmail').setURL(session.mailbox?`https://mail.google.com/mail/?authuser=${encodeURIComponent(session.mailbox)}#all/${encodeURIComponent(entry.threadId)}`:`https://accounts.google.com/AccountChooser?continue=${encodeURIComponent('https://mail.google.com/mail/#all/'+entry.threadId)}`));
    const components=[row(...actions),row(button(`mailq:${session.key}:back`,'← Back to list'),button(`mailq:${session.key}:text`,'📖 Read email'),button(`mailq:${session.key}:reply`,'🤖 AI reply',ButtonStyle.Primary).setDisabled(entry.status==='closed'))];
    if(session.candidates.length>1)components.push(row(new StringSelectMenuBuilder().setCustomId(`mailq:${session.key}:parcel`).setPlaceholder('Select a parcel number to check').addOptions(session.candidates.slice(0,25).map(number=>({label:number,value:number})))));
    return {content:'',embeds:[new EmbedBuilder().setTitle((entry.subject||'No subject').slice(0,180)).setColor(STATE[entry.status][1]).setDescription(`**${STATE[entry.status][0]}**\n👤 ${safe(senderName(entry.from))}\n🕒 <t:${Math.floor(entry.date/1000)}:f>\n${mailParcelSummary(entry)}\n\n${safe(preview(entry.text,700))||'Email text unavailable — open Gmail.'}`).setFooter({text:'Closing updates this conversation only. Gmail and delivery status stay unchanged.'})],components,allowedMentions:{parse:[]}};
  }
  function textCard(session,entry,page=0){
    const full=session.fullText;
    if(!full || full.id!==entry.id || full.threadId!==entry.threadId)throw new Error('Email text unavailable');
    const text=full.noText || !full.text.trim()?'⚠️ Full email text could not be extracted. Open Gmail to read this message.':safe(full.text);
    const chunks=[];let chunk='';
    for(const character of text){if(chunk.length+character.length>3500){chunks.push(chunk);chunk='';}chunk+=character;}
    if(chunk)chunks.push(chunk);
    if(!Number.isInteger(page)||page<0||page>=chunks.length)throw new Error('Email page unavailable');
    const payload=card(session,{...entry,text:full.text});
    payload.embeds[0].setDescription(chunks[page]).setFooter({text:`Email text · ${page+1}/${chunks.length}`});
    if(chunks.length>1)payload.components.push(row(
      button(`mailq:${session.key}:textpage:${page-1}`,'← Previous text').setDisabled(page===0),
      button(`mailq:${session.key}:textpage:${page+1}`,'Next text →').setDisabled(page===chunks.length-1)));
    return payload;
  }
  async function selectedEntry(session){
    const entry=session.selected?await store.get(session.selected.threadId):null;
    if(!entry || entry.id!==session.selected.messageId || !session.mailbox || await store.meta('mailbox')!==session.mailbox)throw new Error('Email selection changed');
    return entry;
  }
  const allowed=interaction=>interaction.guildId===guildId && interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
  const unavailable=interaction=>interaction.reply({content:'Open /mail again — this view is unavailable.',flags:MessageFlags.Ephemeral});
  async function synchronize(interaction){
    await interaction.editReply({content:'⏳ Checking the work mailbox… The list will update when the check finishes.',embeds:[],components:[]});
    await poll();
  }
  async function command(interaction){
    if(!allowed(interaction))return unavailable(interaction);
    await interaction.deferReply({flags:MessageFlags.Ephemeral});
    try {
      await synchronize(interaction);
      // poll may retain a snapshot after a provider failure; verify panel publication separately.
      await refresh();
      const panel=await store.meta('panel');
      if(panel?.channelId!==channelId || ![guildId,channelId,panel?.messageId].every(id=>/^\d{17,20}$/.test(id ?? '')))throw new Error('Mail panel unavailable');
      const health=await store.meta('health');
      const sync=await store.meta('sync');
      const status=health?.error?'⚠️ Mail sync failed; the panel shows the last confirmed snapshot.':sync?.nextPageToken?'⏳ Mail scan is still in progress.':sync?.completedAt?'✅ Mail panel updated.':'⏳ Mail has not been synced yet.';
      await interaction.editReply({content:`${status}\n[Open emails](https://discord.com/channels/${guildId}/${channelId}/${panel.messageId})`,embeds:[],components:[],allowedMentions:{parse:[]}});
    } catch {
      await interaction.editReply({content:'⚠️ Mail result unavailable. Check the email channel and work-PC connection, then run /mail again.',embeds:[],components:[],allowedMentions:{parse:[]}});
    }
  }
  async function handle(interaction){
    if(!allowed(interaction) || interaction.channelId!==channelId)return unavailable(interaction);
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
    if(['text','textpage','reply'].includes(action)){
      if(session.busy)return interaction.reply({content:'⏳ This email action is still running.',flags:MessageFlags.Ephemeral});
      session.busy=true;
      try{
        await interaction.deferUpdate();
        const entry=await selectedEntry(session);
        if(action==='reply'){
          await interaction.editReply({content:'⏳ Opening the AI reply case…',embeds:[],components:[]});
          const url=await openReply(interaction,entry);
          const payload=card(session,await selectedEntry(session));
          payload.content=`🤖 [Open AI reply](${url})`;
          await interaction.editReply(payload);
        }else{
          if(action==='text'){
            delete session.fullText;
            await interaction.editReply({content:'⏳ Reading the complete email from Gmail…',embeds:[],components:[]});
            const full=await readMessage(entry.id);
            await selectedEntry(session);
            if(full?.id!==entry.id || full.threadId!==entry.threadId || full.mailbox!==session.mailbox
              || typeof full.text!=='string' || full.text.length>65536)throw new Error('Email source changed');
            session.fullText={id:full.id,threadId:full.threadId,text:full.text,noText:full.noText};
          }
          await interaction.editReply(textCard(session,entry,action==='textpage'?Number(value):0));
        }
      }catch(error){
        delete session.fullText;
        const privacyBlocked=action==='reply' && error.message==='Email channel must deny everyone access';
        const content=privacyBlocked?'⚠️ AI reply blocked: email channels must deny View Channel for @everyone. Ask the owner to update channel permissions, then reopen /mail.'
          :action==='reply'?'⚠️ AI reply unavailable or the conversation changed. Check the work-PC connection and private email channels, then reopen /mail.'
            :'⚠️ Full email text unavailable or the conversation changed. Check the work-PC connection and reopen /mail.';
        await interaction.editReply({content,embeds:[],components:[],allowedMentions:{parse:[]}});
      }finally{session.busy=false;}
      return;
    }
    if(session.busy)return interaction.reply({content:'⏳ This email action is still running.',flags:MessageFlags.Ephemeral});
    if(action==='find'||action==='parcel'){
      const current=session.selected?await store.get(session.selected.threadId):null;
      if(!current || current.id!==session.selected.messageId)return unavailable(interaction);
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
        delete session.fullText;
        await interaction.editReply(card(session,await store.get(selected.threadId)));return;
      }
      if(!session.selected)throw new Error('No selection');
      if(action==='state'){
        await store.transition(session.selected.threadId,value,session.selected.messageId);
        await refresh().catch(()=>{});
      }
      const entry=await store.get(session.selected.threadId);
      const payload=card(session,entry);
      await interaction.editReply(payload);
    }catch{await interaction.editReply({content:'⚠️ This conversation changed or is unavailable. Open /mail again.',embeds:[],components:[]});}
  }
  return {command,handle};
}
