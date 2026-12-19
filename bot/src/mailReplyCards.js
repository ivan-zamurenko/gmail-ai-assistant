export const MAIL_REPLY_CARD_VERSION = 3;
import { ActionRowBuilder,ButtonBuilder,ButtonStyle,EmbedBuilder } from 'discord.js';
const labels={inbox:'📩 EMAIL',marking_read:'⏳ Marking email as read',preparing:'⏳ Preparing AI reply',review:'🤖 AI REPLY · 🟡 Awaiting review',needs_input:'⚠️ Needs your input',checking:'🔎 Checking latest Gmail and depot data',sending:'📤 Sending — do not retry',sent:'✅ Sent',uncertain:'⚠️ Send result unknown — check Gmail',dismissed:'📩 No longer in unread Inbox'};
const reasons={
 mark_read_client_update:'Update the work-PC extension to 6.3.0.153 or newer to mark email read.',
 mark_read_interrupted:'Marking as read was interrupted. Check Gmail before trying again.',
 mark_read_uncertain:'Read status was not confirmed. Check Gmail before trying again.',
 mark_read_refused:'The email was not marked read. Check the work-PC client and mailbox.',
 depot_changed:'Depot facts changed. Prepare a new reply before sending.',
 evidence_missing:'This draft has no saved depot evidence. Prepare it again.',
 preflight_unavailable:'Latest Gmail or depot data could not be checked. Nothing was sent.',
 preflight_interrupted:'The latest-data check was interrupted. Nothing was sent; prepare again.',
 context_unavailable:'Conversation context could not be read completely. Check Gmail and prepare again.',

 source_changed:'The conversation changed. Review the latest email in Gmail.',source_ineligible:'This email cannot be answered automatically. Open Gmail to review it.',
 source_text_unavailable:'The complete email text could not be read.',parcel_ambiguous:'More than one parcel or an ambiguous lookup needs your review.',parcel_missing:'No exact parcel number was found.',
 input_too_long:'This long email needs a manually written reply. The original text is available on these pages.',proposal_unavailable:'AI could not prepare a verified reply. You can write one with Edit.',
 preparation_failed:'Preparation failed. Check the work-PC connection and mailbox.',human_review_required:'Check the reply carefully: the depot facts do not fully answer the email.',
 send_refused:'Gmail sending was refused. Review the current conversation before preparing again.',send_uncertain:'Sending could not be confirmed. Check Gmail; automatic retry is disabled.',
 send_interrupted:'The bot restarted during sending. Check Gmail; automatic retry is disabled.',preparation_interrupted:'Preparation was interrupted. You can edit manually or return the email to the Inbox.',
};
const safe=value=>String(value??'').replace(/[\\`*_{}[\]()#+|>~<-]/g,'\\$&');
function evidenceText(record) {
  const evidence=record.evidence;
  if(!evidence)return '';
  const latest=new Map();
  const key=fact=>`${fact.date.split('/').reverse().join('-')} ${fact.time.length===5?fact.time+':00':fact.time}`;
  for(const fact of evidence.facts ?? []) {
    const prior=latest.get(fact.parcel);
    if(!prior || key(fact)>key(prior[0]))latest.set(fact.parcel,[fact]);
    else if(key(fact)===key(prior[0]))prior.push(fact);
  }
  const lines=[`🔎 **Scanning History · ${safe(evidence.consignment)}**`,
    `Checked <t:${Math.floor(evidence.checkedAt/1000)}:f>`,
    ...[...latest.values()].flat().map(fact=>`Parcel ${safe(fact.parcel)} · ${safe(fact.type)} · ${safe(fact.date)} ${safe(fact.time)}`)];
  if(!latest.size)lines.push('No verified scan facts — manual review required.');
  if(latest.size>1)lines.push('Each physical parcel has its own status.');
  return lines.join('\n')+'\n\n';
}
function contextText(source) {
  if(!source.context)return '';
  const context=source.context;
  const entries=context.messages.map(item=>`**${safe(item.from)} · <t:${Math.floor(item.date/1000)}:f>**\n${safe(item.subject)}\n${safe(item.text)}`);
  return `\n\n💬 **Recent conversation · ${entries.length} earlier message(s)**\n${entries.join('\n\n') || 'No earlier messages.'}${context.truncated?'\n⚠️ Context shortened — review the conversation in Gmail.':''}${context.unavailable?'\n⚠️ Some context could not be read.':''}`;
}
export function renderReplyCard(record,{page=0,confirmation=false,original=false,nonce}={}) {
  const source=record.source??{};
  const evidence=evidenceText(record);
  const request=record.requestSummary?`💬 **Request excerpt**\n${safe(record.requestSummary)}\n\n`:'';
  const originalText=`👤 **From**\n${safe(source.from)}\n\n📌 **Subject**\n${safe(source.subject)}\n\n📨 **Original message**\n${source.noText?'⚠️ Full text unavailable — open Gmail.':safe(source.text)}${contextText(source)}`;
  const full=confirmation?`📤 **Confirm email send**\n\n${evidence}Gmail and depot facts will be checked again before sending.\n\n👤 **To**\n${safe(source.to)}\n\n📌 **Subject**\n${safe(source.subject)}\n\n🤖 **Final reply**\n${safe(record.body)}`
    :original?originalText
      :`📌 **${safe(source.subject).slice(0,240)}**\n\n${request}${evidence}${record.body?`🤖 **Suggested reply**\n${safe(record.body)}`:''}${record.reason?`\n\n⚠️ ${safe(reasons[record.reason]??record.reason)}`:''}`.trim();
  const chunks=[];let chunk='';
  for(const char of full){if(chunk.length+char.length>3500){chunks.push(chunk);chunk='';}chunk+=char;}
  if(chunk||!chunks.length)chunks.push(chunk);
  page=Math.min(Math.max(0,page),chunks.length-1);
  const key=`mailai:${record.id}:${record.revision}`;
  const button=(action,label,style=ButtonStyle.Secondary)=>new ButtonBuilder().setCustomId(`${key}:${action}`).setLabel(label).setStyle(style);
  const actions=[];
  if(confirmation)actions.push(button(`confirm:${nonce}`,'✅ Confirm send',ButtonStyle.Danger));
  else if(!original && record.state==='inbox')actions.push(button('prepare','🤖 Prepare AI reply',ButtonStyle.Primary),button('mark_read','✅ Close · mark read',ButtonStyle.Success));
  else if(!original && ['review','needs_input'].includes(record.state)) {
    actions.push(button('prepare','🔄 Prepare again'));
    if(source.replyAllowed)actions.push(button('parcel','🔎 Choose parcel'));
    if(source.replyAllowed)actions.push(button('edit','✏️ Edit'));
    actions.push(button('refuse','❌ Refuse'));
    if(record.body && source.replyAllowed)actions.push(button('send','📤 Send',ButtonStyle.Primary));
  }
  if(!confirmation && !original)actions.push(button('original','📖 Original email'));
  if(!confirmation && source.threadId && source.mailbox)actions.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('✉️ Gmail').setURL(`https://mail.google.com/mail/?authuser=${encodeURIComponent(source.mailbox)}#all/${encodeURIComponent(source.threadId)}`));
  const components=[];
  for(let offset=0;offset<actions.length;offset+=5)components.push(new ActionRowBuilder().addComponents(actions.slice(offset,offset+5)));
  if(chunks.length>1)components.push(new ActionRowBuilder().addComponents(
    button(`${confirmation?'preview':original?'original_page':'page'}:${page-1}${confirmation||original?`:${nonce}`:''}`,'← Back').setDisabled(page===0),
    button(`${confirmation?'preview':original?'original_page':'page'}:${page+1}${confirmation||original?`:${nonce}`:''}`,'Next →').setDisabled(page===chunks.length-1)));
  return {content:'',embeds:[new EmbedBuilder().setTitle(confirmation?'📤 Review before sending':original?'📨 Original email':labels[record.state]??'📩 EMAIL').setColor(record.state==='sent'?0x57f287:0x5865f2).setDescription(chunks[page]).setFooter({text:`Email case ${record.id} · ${page+1}/${chunks.length}`})],components,allowedMentions:{parse:[]},pageCount:chunks.length};
}
export function replyCardPayload(record,options) {const {pageCount:_,...payload}=renderReplyCard(record,options);return payload;}
