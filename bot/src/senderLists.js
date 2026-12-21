import { readFile, mkdir, writeFile, rename, chmod } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { AttachmentBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { validateSenderRegistry, validateSenderSnapshot } from '../../shared/senderScan.js';
import { senderListPayload, SENDER_MARKER as marker, SENDER_PAGE_SIZE as pageSize } from './senderPresentation.js';
import { createSenderParcelViews } from './senderParcelViews.js';
import { senderCounts, orderSenderGroup } from '../../shared/senderStatus.js';
export { senderCounts, orderSenderGroup } from '../../shared/senderStatus.js';
export { senderListPayload } from './senderPresentation.js';
const lifetimeMs = 12*60*60*1000;
const snowflake = value => typeof value === 'string' && /^\d{17,20}$/.test(value);
const emptyGroup=group=>['total','processed','failed','excluded','unchecked'].every(key=>group[key]===0) && !group.rows.length;
/** Local retained view, with intent-before-send and restart-safe expiry. No depot port. */
export function createSenderLists({path,guildId,registry,resolveChannel,botId,now=()=>new Date(),
  renderReport=data=>import('./channelReportPdf.js').then(module=>module.composeChannelReportPdf(data))}) {
  const getSenders = () => validateSenderRegistry(typeof registry==='function'?registry():registry);
  let queue = Promise.resolve();
  const serial = operation => {const result=queue.then(operation);queue=result.catch(()=>{});return result;};
  const owned = (message,token) => message?.author?.id===botId() && message.embeds?.some(embed=>embed.footer?.text?.startsWith(`${marker} · ${token}\n`));
  async function load() {
    try {
      const state=JSON.parse(await readFile(path,'utf8'));
      if(state.version!==1 || state.guildId!==guildId || !Array.isArray(state.entries) || state.entries.length>10)throw new Error('Sender state invalid');
      const accounts=new Set();
      for(const entry of state.entries) {
        if(!/^[A-Z0-9]{1,16}$/.test(entry.account ?? '') || accounts.has(entry.account)
          || !Number.isFinite(Date.parse(entry.checkedAt)) || !Number.isFinite(Date.parse(entry.expiresAt)))throw new Error('Sender state invalid');
        accounts.add(entry.account);
        if(entry.status==='expired')continue;
        if(!['pending','posted'].includes(entry.status) || !snowflake(entry.channelId) || (Date.parse(entry.expiresAt)>now().getTime()&&!snowflake(entry.owner))
          || !/^[a-f0-9-]{36}$/.test(entry.token ?? '') || !/^[a-f0-9]{8}$/.test(entry.revision ?? '')
          || (entry.status==='posted'&&!snowflake(entry.messageId)))throw new Error('Sender publication invalid');
        if(Date.parse(entry.expiresAt)<=now().getTime())continue;
        entry.group=validateSenderSnapshot({version:1,depot:entry.depot,checkedAt:entry.checkedAt,accounts:[entry.group]}).accounts[0];
        if(entry.group.account!==entry.account || entry.group.error)throw new Error('Sender group invalid');
      }
      return state;
    } catch(error) {if(error.code==='ENOENT')return {version:1,guildId,entries:[]};throw error;}
  }
  async function save(state) {
    await mkdir(dirname(path),{recursive:true,mode:0o700});await chmod(dirname(path),0o700);
    await writeFile(path+'.tmp',JSON.stringify(state),{mode:0o600});await chmod(path+'.tmp',0o600);await rename(path+'.tmp',path);
  }
  async function messageFor(entry,channel) {
    if(entry.status==='posted') {
      try {
        const message=await channel.messages.fetch(entry.messageId);
        if(!owned(message,entry.token))throw new Error('Sender message mismatch');
        return message;
      } catch(error) {if(error.code===10008)return null;throw error;}
    }
    const recent=await channel.messages.fetch({limit:100});
    const matches=[...recent.values()].filter(message=>owned(message,entry.token));
    if(matches.length!==1)throw new Error('Sender publication uncertain; inspect channel before retry');
    entry.messageId=matches[0].id;entry.status='posted';return matches[0];
  }
  async function cleanupState(state) {
    let failures=0;
    if(state.observations?.length){
      const recent=state.observations.filter(value=>Date.parse(value.checkedAt)+lifetimeMs>now().getTime());
      if(recent.length!==state.observations.length){state.observations=recent;await save(state);}
    }
    for(const entry of state.entries) {
      if(entry.status==='expired' || Date.parse(entry.expiresAt)>now().getTime())continue;
      // Expiry removes local parcel facts even when Discord is temporarily unavailable.
      if(entry.group)entry.summary={...senderCounts(entry.group),unread:entry.group.failed+entry.group.unchecked};
      delete entry.group;delete entry.owner;await save(state);
      try {
      const sender=getSenders().find(value=>value.account===entry.account);
      // Resolve by saved ID even if the registry entry has since been removed.
      const channel=await resolveChannel(sender?.category,entry.channelId);
      if(channel.guildId!==guildId)throw new Error('Sender channel mismatch');
      const message=await messageFor(entry,channel);
      if(message)await message.delete();
      const tombstone={account:entry.account,checkedAt:entry.checkedAt,expiresAt:entry.expiresAt,status:'expired',...(entry.summary?{summary:entry.summary}:{})};
      Object.keys(entry).forEach(key=>delete entry[key]);Object.assign(entry,tombstone);await save(state);
      } catch {failures++;}
    }
    return failures;
  }
  function boundEntry(state,token,revision,interaction) {
    const entry = state.entries.find(value => value.token === token);
    if (!entry || entry.status !== 'posted' || entry.revision !== revision || entry.owner !== interaction.user.id
      || interaction.guildId !== guildId || interaction.channelId !== entry.channelId
      || Date.parse(entry.expiresAt) <= now().getTime()) throw new Error('Sender control expired');
    const sender = getSenders().find(value => value.account === entry.account && value.enabled);
    if (!sender) throw new Error('Sender disabled');
    return {...entry,sender};
  }
  const parcelViews = createSenderParcelViews({now:()=>now().getTime(),currentEntry:(binding,interaction)=>serial(async()=>
    boundEntry(await load(),binding.token,binding.revision,interaction))});
  return {
    async preflight(accounts) {
      for(const account of accounts) {
        const sender=getSenders().find(value=>value.account===account&&value.enabled);
        if(!sender)throw new Error('Sender disabled or unknown');
        const channel=await resolveChannel(sender.category);if(channel.guildId!==guildId)throw new Error('Sender channel mismatch');
      }
    },
    publish(snapshot,resultId,actor,refreshOrigin) {return serial(async()=>{
      const validated=validateSenderSnapshot(snapshot);
      if(actor.guildId!==guildId || !snowflake(actor.requestedBy) || typeof resultId!=='string' || resultId.length>80
        || Date.parse(validated.checkedAt)>now().getTime()+60000 || Date.parse(validated.checkedAt)+lifetimeMs<=now().getTime())throw new Error('Sender result expired or invalid');
      const state=await load();
      const guardRefresh=()=>{if(refreshOrigin) {
        const original=state.entries.find(entry=>entry.account===refreshOrigin.account);
        if(!original || original.status!=='posted' || original.token!==refreshOrigin.token || original.expiresAt!==refreshOrigin.expiresAt
          || Date.parse(original.expiresAt)<=now().getTime() || validated.accounts.length!==1 || validated.accounts[0].account!==original.account)
          throw Object.assign(new Error('This list has expired or been replaced. Run /senders scan for a new snapshot.'),{code:'SENDER_REFRESH_EXPIRED'});
      }};
      guardRefresh();
      await cleanupState(state);
      guardRefresh();
      let published=0,unavailable=0;
      for(const sourceGroup of validated.accounts) {
        const group=sourceGroup.error?sourceGroup:orderSenderGroup(sourceGroup);
        const sender=getSenders().find(value=>value.account===group.account&&value.enabled);
        if(!sender)throw new Error('Sender disabled or unknown');
        let entry=state.entries.find(value=>value.account===group.account);
        const latest=state.observations?.find(value=>value.account===group.account);
        if([entry,latest].some(value=>value && Date.parse(value.checkedAt)>Date.parse(validated.checkedAt)))throw new Error('A newer sender result is already displayed');
        // Keep the 12-hour report intact. A newer error or confirmed zero supersedes it only on the daily panel.
        const others=state.observations?.filter(value=>value.account!==group.account) ?? [];
        const empty=!group.error && emptyGroup(group);
        if(group.error || empty){
          state.observations=[...others,{account:group.account,checkedAt:validated.checkedAt,status:empty?'empty':'unknown'}];
          await save(state);
          if(group.error)unavailable++;
          continue;
        }
        if(entry && entry.status!=='expired' && Date.parse(entry.expiresAt)<=now().getTime()){unavailable++;continue;}
        if(entry?.status==='expired' && Date.parse(validated.checkedAt)<=Date.parse(entry.expiresAt))throw new Error('Sender publication expired');
        const channel=await resolveChannel(sender.category,entry?.status!=='expired'?entry?.channelId:undefined);
        if(channel.guildId!==guildId)throw new Error('Sender channel mismatch');
        let message=entry && entry.status!=='expired' ? await messageFor(entry,channel) : null;
        guardRefresh();
        if(entry && entry.status!=='expired' && !message)throw new Error('Sender message removed; wait for its expiry before republishing');
        if(!entry || entry.status==='expired') {
          const replacement={account:group.account,channelId:channel.id,token:randomUUID(),status:'pending',expiresAt:new Date(Date.parse(validated.checkedAt)+lifetimeMs).toISOString()};
          if(entry)Object.assign(entry,replacement);else {entry=replacement;state.entries.push(entry);}
        }
        entry.owner=actor.requestedBy;entry.depot=validated.depot;entry.group=group;entry.checkedAt=validated.checkedAt;
        entry.resultId=resultId;entry.revision=randomUUID().slice(0,8);
        await save(state); // Send failures leave a durable intent; recovery reconciles, never blindly resends.
        guardRefresh();
        const payload=senderListPayload({...entry,sender});
        if(message)await message.edit(payload);else message=await channel.send(payload);
        if(latest)state.observations=others;
        entry.messageId=message.id;entry.status='posted';await save(state);published++;
      }
      return {published,unavailable};
    });},
    cleanup() {return serial(async()=>{if(await cleanupState(await load()))throw new Error('Some sender messages could not be removed');});},
    workday() {return serial(async()=>{
      const state=await load();
      return getSenders().filter(sender=>sender.enabled).map(({account,name,category})=>{
        const latest=state.observations?.find(value=>value.account===account);
        const unknown={name,category,status:'unknown',total:null,ofd:null,depot:null,delivered:null,at:null};
        if(latest)return {...unknown,status:latest.status==='empty'?'empty':'unknown',at:latest.checkedAt};
        const entry=state.entries.find(value=>value.account===account);
        if(entry?.status!=='posted' || Date.parse(entry.expiresAt)<=now().getTime())return unknown;
        const {group}=entry;
        if(!group.rows.length && !emptyGroup(group))return {...unknown,status:'partial',at:entry.checkedAt};
        const {onDelivery,waiting,delivered}=senderCounts(group);
        const status=emptyGroup(group)?'empty':group.failed || group.unchecked || group.excluded || !group.rows.length?'partial':'ok';
        return {name,category,status,at:entry.checkedAt,total:group.rows.length,ofd:onDelivery,depot:waiting,delivered};
      });
    });},
    summary() {return serial(async()=>{
      const state=await load();
      return state.entries.filter(entry=>Date.parse(entry.expiresAt)<=now().getTime() && now().getTime()-Date.parse(entry.expiresAt)<86400000 && entry.summary)
        .flatMap(entry=>{
          const summary=entry.summary;
          if(!['delivered','onDelivery','waiting','attention','unknown','unread'].every(key=>Number.isInteger(summary[key])&&summary[key]>=0&&summary[key]<=10000))return [];
          const unresolved=summary.onDelivery+summary.waiting+summary.attention+summary.unknown;
          if(!unresolved&&!summary.unread)return [];
          const name=getSenders().find(sender=>sender.account===entry.account)?.name ?? entry.account;
          return [`**${String(name).replace(/([\\`*_~|>])/g,'\\$1')}**\n📦 Without Delivered: **${unresolved}** · 🔎 Unchecked: **${summary.unread}**\n🗓️ Snapshot: ${entry.checkedAt.slice(0,10).split('-').reverse().join('.')}`];
        });
    });},
    async handle(interaction,openDetails,refresh) {
      if (interaction.customId?.startsWith('senders:view:')) return parcelViews.handle(interaction,openDetails);
      const match=/^senders:(page|open|refresh|filter|pdf):([a-f0-9-]{36}):([a-f0-9]{8}):(-?\d{1,4}|all|ofd|delivered|failed|depot|cancelled|other|errors)$/.exec(interaction.customId ?? '');
      if(match?.[1]==='page')await interaction.deferUpdate();
      else await interaction.deferReply({flags:MessageFlags.Ephemeral});
      try {
        const selected=await serial(async()=>{
          const state=await load();
          const entry=boundEntry(state,match?.[2],match?.[3],interaction);
          if (interaction.message?.id !== entry.messageId || !owned(interaction.message,entry.token)) throw new Error('Sender control expired');
          const sender=entry.sender;
          if(match[1]==='pdf') {
            if(!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator))throw new Error('Report unavailable');
            // Preserve each sender's provenance: overlapping rows are not unique parcel totals.
            const entries=state.entries.filter(value=>value.status==='posted' && value.channelId===entry.channelId
              && value.owner===interaction.user.id && Date.parse(value.expiresAt)>now().getTime()
              && getSenders().some(source=>source.enabled && source.account===value.account && source.category===sender.category));
            const rows=entries.flatMap(value=>value.group.rows.map(row=>({sender:value.account,cons_id:row.consNumber,
              parcel:row.parcel,status:row.status,route:row.route||'none',bay:row.bay||'none',
              last_scan:`${row.date} ${row.time}`,snapshot:value.checkedAt})));
            const sum=key=>entries.reduce((total,value)=>total+value.group[key],0);
            const report={title:`DPD ${sender.category==='food'?'Food':'Pharma'} deliveries`,
              subtitle:'Retained sender snapshots',checkedAt:entries.map(value=>value.checkedAt).sort()[0],
              summary:[`Sender snapshots: ${entries.length} | Rows: ${rows.length} (not unique parcel totals)`,
                `Consignments checked: ${sum('processed')}/${sum('total')} | Read errors: ${sum('failed')} | Unchecked: ${sum('unchecked')}`],
              notice:'Only authorized owner snapshots still retained in this channel are included. Snapshot times may differ; no fresh depot lookup. Missing or expired senders are not evidence of completion. Repeated parcel rows preserve sender provenance. Times in last_scan are Europe/Dublin; snapshot values are UTC.',
              columns:[{key:'sender',label:'Sender',width:1.1},{key:'cons_id',label:'con_id',width:1.4},{key:'parcel',label:'Parcel',width:0.6},
                {key:'status',label:'Last scan',width:1.4},{key:'route',label:'Route',width:0.7},{key:'bay',label:'Bay',width:0.6},
                {key:'last_scan',label:'Scan time',width:1.3},{key:'snapshot',label:'Checked (UTC)',width:1.5}],rows};
            const buffer=await renderReport(report);
            boundEntry(state,match[2],match[3],interaction);
            if(entries.some(value=>Date.parse(value.expiresAt)<=now().getTime()))throw new Error('Report expired');
            await interaction.editReply({content:'📄 DPD report — saved snapshots, not a new scan.',allowedMentions:{parse:[]},
              files:[new AttachmentBuilder(buffer,{name:`dpd-${sender.category}-deliveries.pdf`})]});return null;
          }
          if(match[1]==='filter')return {view:entry,category:match[4]};
          if(match[1]==='refresh')return {refreshOrigin:{account:entry.account,token:entry.token,expiresAt:entry.expiresAt}};
          const page=Number(match[4]),pageCount=Math.max(1,Math.ceil(entry.group.rows.length/pageSize));
          if(!Number.isInteger(page)||page<0||page>=pageCount)throw new Error('Invalid sender page');
          if(match[1]==='page') {
            await interaction.editReply(senderListPayload({...entry,sender,page}));return null;
          }
          if(interaction.values?.length!==1 || !/^\d{1,4}$/.test(interaction.values[0]))throw new Error('Invalid parcel');
          const index=Number(interaction.values[0]);
          if(index<page*pageSize||index>=(page+1)*pageSize||!entry.group.rows[index])throw new Error('Invalid parcel');
          return entry.group.rows[index];
        });
        if(selected?.view)await parcelViews.open(selected.view,selected.category,interaction);
        else if(selected?.refreshOrigin)await refresh(selected.refreshOrigin,interaction);
        else if(selected)await openDetails(selected,interaction);
      } catch {
        const payload={content:'⚠️ This list changed, expired or its details are unavailable. Open the current list; saved results are in /result.',flags:MessageFlags.Ephemeral,allowedMentions:{parse:[]}};
        if(match?.[1]==='page')await interaction.followUp(payload);else await interaction.editReply(payload);
      }
    },
  };
}
