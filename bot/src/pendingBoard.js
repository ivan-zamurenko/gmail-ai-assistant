import { readFile, mkdir, writeFile, rename, chmod } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AttachmentBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { validatePendingReviewSnapshot } from '../../shared/pendingReviewSnapshot.js';
import { composeChannelReportPdf } from './channelReportPdf.js';
import { irishDay } from '../../shared/depotCalendar.js';
const lifetime=12*60*60*1000, marker='DPD pending', pageSize=8;
const snowflake=value=>/^\d{17,20}$/.test(value ?? '');
const uuid=value=>/^[a-f0-9-]{36}$/.test(value ?? '');
const localTime=value=>value?new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Dublin',dateStyle:'short',timeStyle:'short'}).format(new Date(value)):'none';
const text=value=>String(value ?? 'none').replace(/[\r\n`*_~|>]/g,' ').slice(0,120);
const columns=[{key:'consNumber',label:'con_id',width:1.2},{key:'parcel',label:'Parcel',width:0.5},{key:'bay',label:'Bay',width:0.5},
 {key:'sequence_for_today',label:'Seq today',width:0.7},{key:'date_arrive',label:'First CAD (Ireland)',width:1.3},
 {key:'days_at_depot',label:'Days since CAD',width:0.6},{key:'Last_status_scan',label:'Last status scan',width:1.3},{key:'check',label:'Check',width:1.0}];
const isCadAlert=row=>Boolean(row.cadAlert);
const isAged=row=>!isCadAlert(row) && row.depotConfirmed===true && Number.isFinite(row.days_at_depot) && row.days_at_depot>2 && row.category!=='on_delivery';
const rowsFor=review=>review.rows.filter(row=>isCadAlert(row)||isAged(row)).sort((a,b)=>Number(isCadAlert(b))-Number(isCadAlert(a)));
const agedCount=review=>review.rows.filter(isAged).length;
const alertCount=review=>review.rows.filter(isCadAlert).length;
const displayRow=row=>({...row,check:isCadAlert(row)?'MISSING CAD after return':'At depot',parcel:row.parcel ?? 'unknown',date_arrive:localTime(row.date_arrive),days_at_depot:row.days_at_depot===null?'unknown':row.days_at_depot.toFixed(2)});
const completeness=review=>review.unchecked || review.failed || review.omitted
 ? `⚠️ Partial check · unchecked: ${review.unchecked} · read errors: ${review.failed} · omitted: ${review.omitted}`
 : '✅ All listed consignments checked';
const summary=review=>[`At depot, first CAD over 48 hours ago: ${agedCount(review)}`,
 `Consignments checked: ${review.processed}/${review.total}`,
 completeness(review).replace(/^[^A-Za-z]+/,''),
 `Missing CAD after return: ${alertCount(review)} (all ages; locate and verify)`,
 'Ordinary Pending only. Age starts at the earliest CAD at this depot, including delivery attempts; saved snapshot.'];
function panel(entry){
 const review=entry.review;
 return {content:'',allowedMentions:{parse:[]},embeds:[{title:'📦 Pending · Over 2 days & CAD alerts',color:0xDC0032,
 description:[`🔴 **At depot · First CAD over 48h: ${agedCount(review)}**`,'',
 `🚩 **Missing CAD after return: ${alertCount(review)}**`,
 'Locate and verify these parcels, regardless of age.','',
 '⏱️ Age starts at the **first CAD at our depot**; delivery attempts do not reset it.',
 `🔎 Consignments checked: **${review.processed}/${review.total}**`,'',completeness(review),'',
 '📋 Open the list or select a parcel below. Details and PDF are private.'].join('\n'),
 fields:[{name:'🕒 Checked · Ireland',value:localTime(review.checkedAt)},{name:'⌛ Snapshot expires',value:localTime(entry.expiresAt)}],footer:{text:`${marker} · ${entry.token}`}}],
 components:[{type:1,components:[['list','📋 Parcel list'],['parcel','📦 Individual parcel'],['pdf','📄 Download DPD Report'],['refresh','🔄 Refresh']].map(([action,label])=>({type:2,style:2,label,custom_id:`pendingboard:${action}:${entry.token}:${entry.revision}`}))}]};
}
function privatePage(entry,sessionId,page,mode){
 const rows=rowsFor(entry.review),pages=Math.max(1,Math.ceil(rows.length/pageSize));
 if(!Number.isInteger(page)||page<0||page>=pages)throw new Error('Invalid page');
 const current=rows.slice(page*pageSize,(page+1)*pageSize);
 const content=current.map(row=>{const value=displayRow(row);return `${isCadAlert(row)?'🔴':'📦'} **${value.consNumber} · P${value.parcel}**${isCadAlert(row)?'\n🚩 Missing CAD after return — locate parcel':''}\n📍 Bay: ${text(value.bay)} · 🔢 Seq today: ${text(value.sequence_for_today)}\n📅 First CAD: ${value.date_arrive} · ⏱️ ${value.days_at_depot} days\n🔎 ${text(value.Last_status_scan)}`;}).join('\n\n');
 const components=[];
 if(current.length)components.push({type:1,components:[{type:3,custom_id:`pendingview:item:${sessionId}:${page}`,placeholder:'Select a physical parcel',
 options:current.map((row,index)=>({label:`${row.consNumber} · Parcel ${row.parcel ?? '?'}`,value:String(page*pageSize+index)}))}]});
 if(pages>1)components.push({type:1,components:[{type:2,style:2,label:'← Back',custom_id:`pendingview:page:${sessionId}:${page-1}`,disabled:page===0},
 {type:2,style:2,label:'Next →',custom_id:`pendingview:page:${sessionId}:${page+1}`,disabled:page===pages-1}]});
 return {content:'Pending snapshot · private view',embeds:[{color:0xDC0032,description:`**${mode==='parcel'?'Select a parcel':'Compact list'} · Pending · Over 2 days & CAD alerts**\ncon_id · parcel · bay · sequence_for_today\ndate_arrive · days_at_depot · Last_status_scan\n\n${content || 'No aged parcels or missing-CAD alerts in this snapshot.'}\n\nPage ${page+1}/${pages} · Ireland · Snapshot ${localTime(entry.review.checkedAt)}\n${summary(entry.review)[2]}`}],
 allowedMentions:{parse:[]},components};
}
/** One durable neutral channel panel; all exact rows/files are ephemeral. No depot IO. */
export function createPendingBoard({path,guildId,resolveChannel,botId,now=Date.now,renderPdf=composeChannelReportPdf}){
 let queue=Promise.resolve();const sessions=new Map();
 const serial=fn=>{const next=queue.then(fn);queue=next.catch(()=>{});return next;};
 const owned=(message,entry)=>message?.author?.id===botId()&&message.embeds?.some(embed=>[`${marker} · ${entry.token}`,`DPD pending 72h · ${entry.token}`].includes(embed.footer?.text));
 async function load(){try {const entry=JSON.parse(await readFile(path,'utf8'));
  if(entry.guildId!==guildId||!uuid(entry.token)||!uuid(entry.revision)||!snowflake(entry.channelId)||!Number.isFinite(Date.parse(entry.expiresAt)))throw new Error('Invalid pending state');
  if(entry.review)validatePendingReviewSnapshot(entry.review);return entry;
 }catch(error){if(error.code==='ENOENT')return null;throw error;}}
 async function save(entry){await mkdir(dirname(path),{recursive:true,mode:0o700});await chmod(dirname(path),0o700);
  await writeFile(path+'.tmp',JSON.stringify(entry),{mode:0o600});await rename(path+'.tmp',path);}
 async function boundMessage(channel,entry){
  if(entry.messageId){try{const message=await channel.messages.fetch(entry.messageId);if(!owned(message,entry))throw new Error('Pending author mismatch');return message;}
   catch(error){if(error.code===10008)return null;throw error;}}
  const messages=await channel.messages.fetch({limit:100});const matches=[...messages.values()].filter(message=>owned(message,entry));
  if(matches.length!==1)throw new Error('Pending publication uncertain');return matches[0];
 }
 async function ready(channelId){const channel=await resolveChannel(channelId);if(channel?.guildId!==guildId||!snowflake(channel.id))throw new Error('Pending channel unavailable');return channel;}
 async function current(){
  const entry=await load(),time=now();
  if(entry?.review?.version!==4 || !snowflake(entry.messageId) || entry.expiredCleaned || entry.legacyRetirement
    || Date.parse(entry.expiresAt)<=time || irishDay(new Date(entry.review.checkedAt))!==irishDay(new Date(time)))return null;
  return entry;
 }
 return {
  workday(){return serial(async()=>{
   const review=(await current())?.review;
   return review?{status:review.unchecked || review.failed || review.omitted?'partial':'ok',
    count:agedCount(review),missingCad:alertCount(review),at:review.checkedAt}:null;
  });},
  currentUrl(){return serial(async()=>{
   const entry=await current();
   return entry?`https://discord.com/channels/${guildId}/${entry.channelId}/${entry.messageId}`:null;
  });},
  preflight:()=>ready(),
  publish(result,actor){return serial(async()=>{
   const review=validatePendingReviewSnapshot(result.parcel?.pendingReview);
   if(review.version!==4||actor.guildId!==guildId||!snowflake(actor.requestedBy)||typeof result.id!=='string'
    ||Date.parse(review.checkedAt)>now()+60000||Date.parse(review.checkedAt)+lifetime<=now())throw new Error('Pending result incompatible or expired');
   let entry=await load();const channel=await ready(entry?.channelId);let message=null;
   if(entry){
    if(entry.review&&Date.parse(entry.review.checkedAt)>Date.parse(review.checkedAt))throw new Error('Newer pending result exists');
    message=await boundMessage(channel,entry);
   }
   if(!message)entry={guildId,channelId:channel.id,token:randomUUID()};
   Object.assign(entry,{review,expiredCleaned:false,legacyRetirement:false,resultId:result.id,revision:randomUUID(),expiresAt:new Date(Date.parse(review.checkedAt)+lifetime).toISOString()});
   await save(entry); // Persist intent before send; uncertain send is recovered by the marker.
   const payload=panel(entry);message=message?await message.edit(payload):await channel.send(payload);
   entry.messageId=message.id;await save(entry);
   return `https://discord.com/channels/${guildId}/${channel.id}/${message.id}`;
  });},
  cleanup(){return serial(async()=>{for(const [id,session] of sessions)if(session.expiresAt<=now())sessions.delete(id);
   const entry=await load();if(!entry||entry.expiredCleaned)return;
   const legacy=entry.legacyRetirement || (entry.review && entry.review.version!==4);
   if(!legacy && Date.parse(entry.expiresAt)>now())return;
   entry.legacyRetirement=Boolean(legacy);delete entry.review;await save(entry);
   const channel=await ready(entry.channelId),message=await boundMessage(channel,entry);
   if(message)await message.edit({content:legacy?'📦 Pending rules changed: first CAD over 48 hours and missing-CAD alerts, ordinary Pending only. Update the extension to 6.3.0.155+ and run /pending review.':'Pending snapshot expired. Run /pending review to refresh.',embeds:[{footer:{text:`${marker} · ${entry.token}`},description:legacy?'🔄 New check required.':'Snapshot expired.'}],components:[]});
   entry.expiredCleaned=true;await save(entry);
  });},
  async handle(interaction,refresh){
   await interaction.deferReply({flags:MessageFlags.Ephemeral});
   try{
    const action=await serial(async()=>{
     if(interaction.guildId!==guildId||!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator))throw new Error('Pending access denied');
     const entry=await load();if(!entry?.review||entry.review.version!==4||entry.channelId!==interaction.channelId||Date.parse(entry.expiresAt)<=now())throw new Error('Pending expired');
     let match=/^pendingboard:(list|parcel|pdf|refresh):([a-f0-9-]{36}):([a-f0-9-]{36})$/.exec(interaction.customId ?? '');
     if(match){
      if(match[2]!==entry.token||match[3]!==entry.revision||interaction.message?.id!==entry.messageId||!owned(interaction.message,entry))throw new Error('Pending control replaced');
      if(match[1]==='refresh')return {refresh:true};
      if(match[1]==='pdf')return {pdf:entry.review,revision:entry.revision};
      for(const [id,session] of sessions)if(session.expiresAt<=now())sessions.delete(id);
      if(sessions.size>=100)sessions.delete(sessions.keys().next().value);
      const id=randomUUID();sessions.set(id,{userId:interaction.user.id,revision:entry.revision,expiresAt:Math.min(now()+14*60*1000,Date.parse(entry.expiresAt)),mode:match[1]});
      return {payload:privatePage(entry,id,0,match[1])};
     }
     match=/^pendingview:(page|item):([a-f0-9-]{36}):(-?\d{1,4})$/.exec(interaction.customId ?? '');
     const session=sessions.get(match?.[2]);
     if(!session||session.userId!==interaction.user.id||session.revision!==entry.revision||session.expiresAt<=now())throw new Error('Pending view expired');
     const page=Number(match[3]);
     if(match[1]==='page')return {payload:privatePage(entry,match[2],page,session.mode)};
     const index=Number(interaction.values?.[0]),rows=rowsFor(entry.review);
     if(interaction.values?.length!==1||!/^\d{1,4}$/.test(interaction.values[0])||index<page*pageSize||index>=(page+1)*pageSize||!rows[index])throw new Error('Invalid parcel');
     const row=displayRow(rows[index]);
     return {payload:{content:`${isCadAlert(row)?'🔴':'📦'} **Parcel ${row.parcel} · ${isCadAlert(row)?'Missing CAD after return — locate parcel':'First CAD over 2 days ago'}**\n`+[['con_id',row.consNumber],['bay',row.bay],['sequence_for_today',row.sequence_for_today],['date_arrive',row.date_arrive],['days_at_depot',row.days_at_depot],['Last_status_scan',row.Last_status_scan],...(row.cadAlert?[['CAD required after',localTime(row.cadAlert.at)],['Trigger',row.cadAlert.type]]:[])].map(([key,value])=>`**${key}:** ${text(value)}`).join('\n')+`\nSnapshot: ${localTime(entry.review.checkedAt)} · Ireland`,allowedMentions:{parse:[]}}};
    });
    if(action.refresh){if(!refresh)throw new Error('Refresh unavailable');return await refresh(interaction);}
    if(action.pdf){const review=action.pdf;
     const file=await renderPdf({title:'Pending · First CAD age and missing-CAD alerts',checkedAt:review.checkedAt,summary:summary(review),columns,rows:rowsFor(review).map(displayRow),notice:'Ordinary Pending only. Age starts at the earliest CAD at our depot, without resetting after delivery attempts. MISSING CAD after return: locate and verify; not proof of loss. Today sequence: none when absent.'});
     await serial(async()=>{const current=await load();if(!current?.review||current.revision!==action.revision||Date.parse(current.expiresAt)<=now())throw new Error('Pending export expired');});
     await interaction.editReply({content:'Saved pending snapshot · DPD report',files:[new AttachmentBuilder(file,{name:'dpd-pending-report.pdf'})],allowedMentions:{parse:[]}});
    }else await interaction.editReply(action.payload);
   }catch{await interaction.editReply({content:'⚠️ Pending view unavailable or expired. Open the current panel or run /pending review.',allowedMentions:{parse:[]}});}
  },
 };
}
