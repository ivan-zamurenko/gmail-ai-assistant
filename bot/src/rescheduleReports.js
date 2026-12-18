import { readFile, mkdir, writeFile, rename, chmod } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AttachmentBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { rescheduleLines } from './rescheduleViews.js';
import { formatRow, formatSummary } from './messageFormat.js';

const lifetimeMs=12*60*60*1000;
const marker='DPD reschedule report';
const snowflake=value=>typeof value==='string' && /^\d{17,20}$/.test(value);
const uuid=value=>typeof value==='string' && /^[a-f0-9-]{36}$/.test(value);
const resultId=value=>typeof value==='string' && /^[A-Za-z0-9-]{1,80}$/.test(value);
const categories=['changed','skipped','review','errors','all'];
const labels=(dryRun)=>({changed:dryRun?'🔎 Will reschedule':'✅ Rescheduled',skipped:'⏭️ Skipped',review:'⚠️ Review',errors:'❌ Errors',all:'📋 All'});
const category=line=>({CHANGE_DATE:'changed',SKIP:'skipped',REVIEW:'review',ERROR:'errors'})[/^\d{8,14}\s+\S+\s+([A-Z_]+)/u.exec(line)?.[1]] ?? 'other';
const duration=value=>Number.isFinite(value)&&value>=0&&value<=24*60*60*1000;
const seconds=value=>`${(value/1000).toFixed(1)} s`;
const timestamp=value=>`<t:${Math.floor(Date.parse(value)/1000)}:f>`;
function timingFor(result){
 const value=result.rescheduleTiming;
 if(value && ['totalMs','preparationMs','executionMs'].every(key=>duration(value[key])))return {totalMs:value.totalMs,preparationMs:value.preparationMs,executionMs:value.executionMs};
 return duration(result.execMs)?{depotMs:result.execMs}:{};
}
function publicPayload(entry){
 const counts=Object.fromEntries(categories.map(key=>[key,key==='all'?entry.lines.length:entry.lines.filter(line=>category(line)===key).length]));
 const text=labels(entry.dryRun),timing=entry.timing;
 const timingText='totalMs' in timing
  ? `Total: **${seconds(timing.totalMs)}**\nPreparation: **${seconds(timing.preparationMs)}**\nExecution: **${seconds(timing.executionMs)}**\nIncludes queue waiting; excludes report publication.`
  : `Total: **unavailable**${'depotMs' in timing?`\nExtension execution: **${seconds(timing.depotMs)}**`:''}`;
 // Provider summaries are private by default. Keep only the known aggregate
 // vocabulary; arbitrary errors and parcel-specific messages stay in private views.
 const aggregate=entry.summary.split(' | ').map(segment=>/^Date: \d{2}\/\d{2}\/\d{4}(?: \([^\n]*\))?$/.test(segment)?segment.slice(0,16):segment).filter(segment=>/^(?:No label photos in the Drive folder|No unprotected Pending consignments to reschedule|(?:Dry run — )?Photos: \d+(?:\/\d+)?|🛡️ Protected skipped: \d+ \(🥑 Food: \d+, 💊 Pharma: \d+\)|Done — Changed: \d+|Dry run: checked \d+ batches|(?:Eligible|Skipped|Review|Errors|Protected food|Protected pharma|Food|Pharma|Recognized|Changed|Reschedule|File errors|Depot errors|Exact targets|Saved targets|Photos to review|Retry|For retry|Unresolved): \d+|Date: \d{2}\/\d{2}\/\d{4})$/.test(segment));
 const description=[aggregate.length?formatSummary(aggregate.join(' | ')):`Result: **${entry.resultStatus.toUpperCase()}**`,
  '',entry.dryRun?'**DRY RUN — no dates changed.**':'**LIVE operation result.**','',
  '**Saved result details**',...categories.slice(0,4).map(key=>`${text[key]}: **${counts[key]}**`),
  '', 'Buttons count saved detail rows. Aggregate totals may also include protected senders or rows omitted by the result limit.',
  'Choose a category to open a private list.'].join('\n');
 return {content:'',allowedMentions:{parse:[]},embeds:[{title:`📅 Reschedule · ${entry.dryRun?'DRY RUN':'LIVE'}`,
  color:entry.dryRun?0x3498DB:entry.resultStatus==='done'?0x43A047:0xE53935,description,
  fields:[{name:'⏱️ Operation time',value:timingText},{name:'🕒 Completed',value:`${timestamp(entry.completedAt)}\nClears at ${timestamp(entry.expiresAt)}`}],
  footer:{text:`${marker} · ${entry.token}\nSaved result, not a new operation. Details are private.`}}],
  components:[{type:1,components:categories.map(key=>({type:2,style:2,label:`${text[key]} · ${counts[key]}`,custom_id:`rescheduled:open:${entry.token}:${key}`}))},
   {type:1,components:[{type:2,style:2,label:'📄 Download DPD Report',custom_id:`rescheduled:pdf:${entry.token}`}]}]};
}
function privatePayload(entry,id,filter,page){
 const rows=entry.lines.filter(line=>filter==='all'||category(line)===filter),pages=[];let current='';
 for(const line of rows){const row=formatRow(line);if(current && current.length+row.length+2>3300){pages.push(current);current='';}current+=(current?'\n\n':'')+row;}
 if(current)pages.push(current);if(!pages.length)pages.push('No saved rows in this category.');
 if(!Number.isInteger(page)||page<0||page>=pages.length)throw new Error('Invalid report page');
 const text=labels(entry.dryRun);
 const components=[{type:1,components:categories.map(key=>({type:2,style:key===filter?1:2,label:text[key],custom_id:`rescheduled:view:${id}:${key}:0`}))}];
 if(pages.length>1)components.push({type:1,components:[{type:2,style:2,label:'← Back',custom_id:`rescheduled:view:${id}:${filter}:${page-1}`,disabled:page===0},
  {type:2,style:2,label:'Next →',custom_id:`rescheduled:view:${id}:${filter}:${page+1}`,disabled:page===pages.length-1}]});
 return {content:'',allowedMentions:{parse:[]},embeds:[{title:`📅 ${entry.dryRun?'DRY RUN · ':''}${text[filter]}`,
  color:0x5865F2,description:pages[page],...(filter==='all'?{fields:[{name:'Operation summary',value:formatSummary(entry.summary).slice(0,1000)||'No summary available.'}]}:{}),footer:{text:`Page ${page+1}/${pages.length} · Saved result · Private view`}}],components};
}
/** Durable reports only. This module has no queue/depot port and cannot repeat work. */
export function createRescheduleReports({path,guildId,resolveChannel,botId,now=()=>new Date(),
 renderReport=data=>import('./channelReportPdf.js').then(module=>module.composeChannelReportPdf(data))}){
 let queue=Promise.resolve();const sessions=new Map();
 const serial=operation=>{const result=queue.then(operation);queue=result.catch(()=>{});return result;};
 const owned=(message,token)=>message?.author?.id===botId()&&message.embeds?.some(embed=>embed.footer?.text?.startsWith(`${marker} · ${token}\n`));
 const validChannel=channel=>{if(channel?.guildId!==guildId||!snowflake(channel.id))throw new Error('Reschedule channel unavailable');return channel;};
 async function load(){
  try{
   const state=JSON.parse(await readFile(path,'utf8'));
   if(state.version!==1||state.guildId!==guildId||!Array.isArray(state.entries)||state.entries.length>64)throw new Error('Invalid report state');
   const ids=new Set();
   for(const entry of state.entries){
    if(!resultId(entry.resultId)||ids.has(entry.resultId)||!uuid(entry.token)||!snowflake(entry.channelId)
      ||!['pending','posted'].includes(entry.status)||entry.status==='posted'&&!snowflake(entry.messageId)
      ||!Number.isFinite(Date.parse(entry.completedAt))||Date.parse(entry.expiresAt)!==Date.parse(entry.completedAt)+lifetimeMs)throw new Error('Invalid report entry');
    ids.add(entry.resultId);
    if(Date.parse(entry.expiresAt)<=now().getTime())continue;
    if(!snowflake(entry.owner)||typeof entry.dryRun!=='boolean'||!['done','error','cancelled'].includes(entry.resultStatus)
      ||typeof entry.summary!=='string'||entry.summary.length>1000||!entry.timing||Object.values(entry.timing).some(value=>!duration(value))
      ||!Array.isArray(entry.lines)||entry.lines.length>4001||entry.lines.some(line=>typeof line!=='string'||line.length>600)
      ||Buffer.byteLength(JSON.stringify(entry.lines))>850000)throw new Error('Invalid report snapshot');
   }
   return state;
  }catch(error){if(error.code==='ENOENT')return {version:1,guildId,entries:[]};throw error;}
 }
 async function save(state){await mkdir(dirname(path),{recursive:true,mode:0o700});await chmod(dirname(path),0o700);
  await writeFile(path+'.tmp',JSON.stringify(state),{mode:0o600});await chmod(path+'.tmp',0o600);await rename(path+'.tmp',path);}
 async function messageFor(entry,channel){
  if(entry.status==='posted'){
   try{const message=await channel.messages.fetch(entry.messageId);if(!owned(message,entry.token))throw new Error('Report message mismatch');return message;}
   catch(error){if(error.code===10008)return null;throw error;}
  }
  const recent=await channel.messages.fetch({limit:100});const matches=[...recent.values()].filter(message=>owned(message,entry.token));
  if(matches.length!==1)throw new Error('Report publication uncertain; no automatic resend');
  entry.messageId=matches[0].id;entry.status='posted';return matches[0];
 }
 async function cleanupState(state){let failures=0;
  for(const entry of [...state.entries]){
   if(Date.parse(entry.expiresAt)>now().getTime())continue;
   delete entry.lines;delete entry.summary;delete entry.owner;await save(state);
   try{const channel=validChannel(await resolveChannel(entry.channelId));const message=await messageFor(entry,channel);if(message)await message.delete();
    state.entries.splice(state.entries.indexOf(entry),1);await save(state);
   }catch{failures++;}
  }
  return failures;
 }
 function bound(state,token,interaction){const entry=state.entries.find(value=>value.token===token);
  if(!entry||entry.status!=='posted'||entry.owner!==interaction.user.id||interaction.guildId!==guildId||interaction.channelId!==entry.channelId
   ||!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)||Date.parse(entry.expiresAt)<=now().getTime())throw new Error('Report unavailable');return entry;}
 return {
  preflight(){return serial(async()=>{const state=await load();await cleanupState(state);if(state.entries.length>=64)throw new Error('Report retention capacity reached');validChannel(await resolveChannel());});},
  publish(result,actor){return serial(async()=>{
   if(actor?.guildId!==guildId||!snowflake(actor.requestedBy)||!resultId(result?.id)||!['reschedule','reschedule_apply'].includes(result.command)
    ||!['done','error','cancelled'].includes(result.status))throw new Error('Invalid reschedule result');
   const state=await load();await cleanupState(state);let entry=state.entries.find(value=>value.resultId===result.id);
   if(entry){
    if(entry.owner!==actor.requestedBy||Date.parse(entry.expiresAt)<=now().getTime())throw new Error('Report expired');
    const channel=validChannel(await resolveChannel(entry.channelId));const message=await messageFor(entry,channel);
    if(!message)throw new Error('Report message removed');await save(state);return {channelId:entry.channelId,messageId:entry.messageId};
   }
   const completedMs=result.completedAt?.toMillis?.() ?? Date.parse(result.rescheduleTiming?.completedAt);
   if(!Number.isFinite(completedMs)||completedMs>now().getTime()+60000||completedMs+lifetimeMs<=now().getTime()||state.entries.length>=64)throw new Error('Reschedule result expired or invalid');
   const lines=rescheduleLines(result);
   if(result.parcel?.rescheduleResults&&!lines)throw new Error('Invalid reschedule details');
   const channel=validChannel(await resolveChannel());
   entry={resultId:result.id,token:randomUUID(),channelId:channel.id,status:'pending',owner:actor.requestedBy,
    completedAt:new Date(completedMs).toISOString(),expiresAt:new Date(completedMs+lifetimeMs).toISOString(),dryRun:result.args?.dryRun!==false,
    resultStatus:result.status,summary:String(result.summary??'Reschedule result').slice(0,1000),lines:lines??[],timing:timingFor(result)};
   state.entries.push(entry);await save(state);
   if(Date.parse(entry.expiresAt)<=now().getTime())throw new Error('Report expired before publication');
   const message=await channel.send(publicPayload(entry));if(!snowflake(message?.id))throw new Error('Invalid report publication');
   entry.messageId=message.id;entry.status='posted';await save(state);return {channelId:entry.channelId,messageId:entry.messageId};
  });},
  cleanup(){return serial(async()=>{if(await cleanupState(await load()))throw new Error('Some reschedule reports could not be removed');});},
  async handle(interaction){
   const pdf=/^rescheduled:pdf:([a-f0-9-]{36})$/.exec(interaction.customId??'');
   const open=/^rescheduled:open:([a-f0-9-]{36}):(changed|skipped|review|errors|all)$/.exec(interaction.customId??'');
   const view=/^rescheduled:view:([a-f0-9-]{36}):(changed|skipped|review|errors|all):(-?\d{1,4})$/.exec(interaction.customId??'');
   if(view)await interaction.deferUpdate();else await interaction.deferReply({flags:MessageFlags.Ephemeral});
   try{
    for(const [id,session]of sessions)if(session.expiresAt<=now().getTime())sessions.delete(id);
    await serial(async()=>{
     const state=await load();
     if(pdf) {
      const entry=bound(state,pdf[1],interaction);
      if(interaction.message?.id!==entry.messageId||!owned(interaction.message,entry.token))throw new Error('Report source mismatch');
      const entries=state.entries.filter(value=>value.status==='posted' && value.channelId===entry.channelId
       && value.owner===interaction.user.id && Date.parse(value.expiresAt)>now().getTime());
      const rows=entries.flatMap((value,index)=>value.lines.length?value.lines.map(line=>({operation:String(index+1),mode:value.dryRun?'DRY RUN':'LIVE',
       completed:value.completedAt,result:value.resultStatus,detail:line})): [{operation:String(index+1),mode:value.dryRun?'DRY RUN':'LIVE',completed:value.completedAt,result:value.resultStatus,detail:'No retained detail rows. See operation summary.'}]);
      const data={title:'DPD Rescheduled',subtitle:'Retained operation results',checkedAt:entries.map(value=>value.completedAt).sort()[0],
       summary:entries.map((value,index)=>`Operation ${index+1} | ${value.dryRun?'DRY RUN — no dates changed':'LIVE'} | ${value.completedAt} UTC | ${value.resultStatus}: ${value.summary}`),
       notice:'Only authorized owner operations still retained in this channel are included. No depot operation is repeated. DRY RUN is a preview, not a completed change. Rows are saved result details, not current parcel status; upstream limits may have omitted details. Repeated consignments refer to separate operations. Completion timestamps are UTC.',
       columns:[{key:'operation',label:'Run',width:0.5},{key:'mode',label:'Mode',width:0.9},{key:'completed',label:'Completed (UTC)',width:1.4},{key:'result',label:'Result',width:0.8},{key:'detail',label:'Saved detail',width:4}],rows};
      const buffer=await renderReport(data);
      bound(state,pdf[1],interaction);
      if(entries.some(value=>Date.parse(value.expiresAt)<=now().getTime()))throw new Error('Report expired');
      await interaction.editReply({content:'📄 DPD report — saved results, not a new operation.',allowedMentions:{parse:[]},files:[new AttachmentBuilder(buffer,{name:'dpd-rescheduled.pdf'})]});
     }else if(open){const entry=bound(state,open[1],interaction);
      if(interaction.message?.id!==entry.messageId||!owned(interaction.message,entry.token))throw new Error('Report source mismatch');
      const id=randomUUID();const message=await interaction.editReply(privatePayload(entry,id,open[2],0));
      while(sessions.size>=16)sessions.delete(sessions.keys().next().value);
      sessions.set(id,{token:entry.token,owner:interaction.user.id,guildId:interaction.guildId,channelId:interaction.channelId,messageId:message.id,expiresAt:Math.min(now().getTime()+5*60_000,Date.parse(entry.expiresAt))});
     }else if(view){const session=sessions.get(view[1]);
      if(!session||session.owner!==interaction.user.id||session.guildId!==interaction.guildId||session.channelId!==interaction.channelId||session.messageId!==interaction.message?.id)throw new Error('Private view unavailable');
      const entry=bound(state,session.token,interaction);await interaction.editReply(privatePayload(entry,view[1],view[2],Number(view[3])));
     }else throw new Error('Invalid report control');
    });
   }catch{
    const payload={content:'⚠️ This report is unavailable or expired. Use /result to open a retained result; the depot operation was not repeated.',allowedMentions:{parse:[]},flags:MessageFlags.Ephemeral};
    if(view)await interaction.followUp(payload);else await interaction.editReply(payload);
   }
  },
 };
}
