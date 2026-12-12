import { ActionRowBuilder,ButtonBuilder,ButtonStyle,EmbedBuilder } from 'discord.js';
const labels={inbox:'📩 EMAIL',preparing:'⏳ Preparing AI reply',review:'🤖 AI REPLY · 🟡 Awaiting review',needs_input:'⚠️ Needs your input',sending:'📤 Sending — do not retry',sent:'✅ Sent',uncertain:'⚠️ Send result unknown — check Gmail',dismissed:'📩 No longer in unread Inbox'};
const reasons={
 source_changed:'The conversation changed. Review the latest email in Gmail.',source_ineligible:'This email cannot be answered automatically. Open Gmail to review it.',
 source_text_unavailable:'The complete email text could not be read.',parcel_ambiguous:'More than one parcel or an ambiguous lookup needs your review.',parcel_missing:'No exact parcel number was found.',
 input_too_long:'This long email needs a manually written reply. The original text is available on these pages.',proposal_unavailable:'AI could not prepare a verified reply. You can write one with Edit.',
 preparation_failed:'Preparation failed. Check the work-PC connection and mailbox.',human_review_required:'Check the reply carefully: the depot facts do not fully answer the email.',
 send_refused:'Gmail sending was refused. Review the current conversation before preparing again.',send_uncertain:'Sending could not be confirmed. Check Gmail; automatic retry is disabled.',
 send_interrupted:'The bot restarted during sending. Check Gmail; automatic retry is disabled.',preparation_interrupted:'Preparation was interrupted. You can edit manually or return the email to the Inbox.',
};
const safe=value=>String(value??'').replace(/[\\`*_{}[\]()#+|>~<-]/g,'\\$&');
export function renderReplyCard(record,{page=0,confirmation=false,nonce}={}) {
  const source=record.source??{};
  const full=confirmation?`📤 **Confirm email send**\n\n👤 **To**\n${safe(source.to)}\n\n📌 **Subject**\n${safe(source.subject)}\n\n🤖 **Final reply**\n${safe(record.body)}`:
    `👤 **From**\n${safe(source.from)}\n\n📌 **Subject**\n${safe(source.subject)}\n\n📨 **Original message**\n${source.noText?'⚠️ Full text unavailable — open Gmail.':safe(source.text)}\n\n━━━━━━━━━━━━━━━━━━━━━━━━━\n\n🤖 **Suggested reply**\n${safe(record.body)||'Not prepared yet.'}${record.reason?`\n\n⚠️ ${safe(reasons[record.reason]??record.reason)}`:''}`;
  const chunks=[];let chunk='';
  for(const char of full){if(chunk.length+char.length>3500){chunks.push(chunk);chunk='';}chunk+=char;}
  if(chunk||!chunks.length)chunks.push(chunk);
  page=Math.min(Math.max(0,page),chunks.length-1);
  const key=`mailai:${record.id}:${record.revision}`;
  const button=(action,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId(`${key}:${action}`).setLabel(label).setStyle(style);
  const actions=[];
  if(confirmation)actions.push(button(`confirm:${nonce}`,'✅ Confirm send',ButtonStyle.Danger));
  else if(record.state==='inbox')actions.push(button('prepare','🤖 Prepare AI reply',ButtonStyle.Primary));
  else if(['review','needs_input'].includes(record.state)) {
    if(source.replyAllowed)actions.push(button('edit','✏️ Edit'));
    actions.push(button('refuse','❌ Refuse'));
    if(record.body && source.replyAllowed)actions.push(button('send','📤 Send',ButtonStyle.Primary));
  }
  if(!confirmation && source.threadId && source.mailbox)actions.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('✉️ Gmail').setURL(`https://mail.google.com/mail/?authuser=${encodeURIComponent(source.mailbox)}#all/${encodeURIComponent(source.threadId)}`));
  const components=[];
  if(actions.length)components.push(new ActionRowBuilder().addComponents(actions));
  if(chunks.length>1)components.push(new ActionRowBuilder().addComponents(
    button(`${confirmation?'preview':'page'}:${page-1}${confirmation?`:${nonce}`:''}`,'← Back').setDisabled(page===0),
    button(`${confirmation?'preview':'page'}:${page+1}${confirmation?`:${nonce}`:''}`,'Next →').setDisabled(page===chunks.length-1)));
  return {content:'',embeds:[new EmbedBuilder().setTitle(confirmation?'📤 Review before sending':labels[record.state]??'📩 EMAIL').setColor(record.state==='sent'?0x57f287:0x5865f2).setDescription(chunks[page]).setFooter({text:`Email case ${record.id} · ${page+1}/${chunks.length}`})],components,allowedMentions:{parse:[]},pageCount:chunks.length};
}
export function replyCardPayload(record,options) {const {pageCount:_,...payload}=renderReplyCard(record,options);return payload;}
