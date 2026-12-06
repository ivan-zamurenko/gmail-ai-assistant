import { readFile, mkdir, writeFile, rename, chmod } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { MessageFlags } from 'discord.js';
import { validateSenderRegistry, validateSenderSnapshot } from '../../shared/senderScan.js';
const lifetimeMs = 12*60*60*1000;
const pageSize = 10;
const marker = 'DPD sender list';
const snowflake = value => typeof value === 'string' && /^\d{17,20}$/.test(value);
const discordTime = value => `<t:${Math.floor(Date.parse(value)/1000)}:t>`;
const labels = {CAD:'📦 CAD',Delivered:'✅ Delivered','Out for delivery':'🚚 OFD',Carded:'⚠️ Carded','Returned to depot':'↩️ Returned','Incorrect Address':'⚠️ Address','Failed Delivery':'❌ Failed',Cancelled:'⛔ Cancelled',Other:'❔ Other scan'};
const escapeText = text => String(text).replace(/([\\`*_~|>])/g,'\\$1');
export function senderCounts(group) {
  const counts={delivered:0,onDelivery:0,waiting:0,attention:0,unknown:0};
  for(const row of group.rows)counts[row.status==='Delivered'?'delivered':row.status==='Out for delivery'?'onDelivery':row.status==='CAD'?'waiting':row.status==='Other'?'unknown':'attention']++;
  return counts;
}
export function orderSenderGroup(group) {
  const priority=row=>row.status==='Other'?0:row.status==='Delivered'?4:row.status==='Out for delivery'?3:row.status==='CAD'?2:1;
  return {...group,rows:[...group.rows].sort((left,right)=>priority(left)-priority(right)||left.date.localeCompare(right.date)||left.time.localeCompare(right.time)||left.consNumber.localeCompare(right.consNumber)||Number(left.parcel)-Number(right.parcel))};
}
export function senderListPayload({sender,group,checkedAt,depot,token,revision,expiresAt,page=0}) {
  const pageCount = Math.max(1,Math.ceil(group.rows.length/pageSize));
  const currentPage = Math.max(0,Math.min(page,pageCount-1));
  const offset = currentPage*pageSize, rows = group.rows.slice(offset,offset+pageSize);
  const partial = group.failed+group.unchecked;
  const lines = rows.map(row=>`**${row.consNumber}** · P${row.parcel} · ${labels[row.status]}\n${row.date.slice(5).split('-').reverse().join('/')} ${row.time.slice(0,5)} · Route **${escapeText(row.route || '—')}** · Bay ${escapeText(row.bay || '—')}`);
  const counts=senderCounts(group);
  const description = `✅ ${counts.delivered} · 🚚 ${counts.onDelivery} · 📦 ${counts.waiting} · ⚠️ ${counts.attention} · ❔ ${counts.unknown}\nDepot **${depot}** · With CAD at our depot: **${group.rows.length}**\nConsignments checked: ${group.processed}/${group.total}`
    + (partial ? `\n⚠️ **Partial result**: errors ${group.failed}, unchecked ${group.unchecked}.` : '')
    + `\n\n${lines.join('\n\n') || 'No confirmed parcels with a CAD scan at our depot.'}`;
  const components = [];
  if(rows.length)components.push({type:1,components:[{type:3,custom_id:`senders:open:${token}:${revision}:${currentPage}`,placeholder:'🔎 Select a parcel — private details',min_values:1,max_values:1,
    options:rows.map((row,index)=>({label:`${row.consNumber} · Parcel ${row.parcel}`,description:`${labels[row.status]} · Route ${row.route || '—'}`,value:String(offset+index)}))}]});
  if(pageCount>1)components.push({type:1,components:[
    {type:2,style:2,label:'← Back',custom_id:`senders:page:${token}:${revision}:${currentPage-1}`,disabled:currentPage===0},
    {type:2,style:2,label:'Next →',custom_id:`senders:page:${token}:${revision}:${currentPage+1}`,disabled:currentPage===pageCount-1},
  ]});
  components.push({type:1,components:[{type:2,style:2,label:'🔄 Refresh statuses',custom_id:`senders:refresh:${token}:${revision}:0`}]});
  return {content:'',allowedMentions:{parse:[]},embeds:[{title:`${sender.category==='food'?'🥑':'🏥'} ${sender.name} · ${sender.account}`,
    color:sender.category==='food'?0x43A047:0xE53935,description,
    fields:[{name:'🕒 Snapshot',value:`<t:${Math.floor(Date.parse(checkedAt)/1000)}:f> · not refreshed automatically\nClears at ${discordTime(expiresAt)} · ${currentPage+1}/${pageCount}`}],
    footer:{text:`${marker} · ${token}\nLatest scan snapshot, not live status. Details are private to the operator.`}}],components};
}
/** Local retained view, with intent-before-send and restart-safe expiry. No depot port. */
export function createSenderLists({path,guildId,registry,resolveChannel,botId,now=()=>new Date()}) {
  const senders = validateSenderRegistry(registry);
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
    for(const entry of state.entries) {
      if(entry.status==='expired' || Date.parse(entry.expiresAt)>now().getTime())continue;
      // Expiry removes local parcel facts even when Discord is temporarily unavailable.
      if(entry.group)entry.summary={...senderCounts(entry.group),unread:entry.group.failed+entry.group.unchecked};
      delete entry.group;delete entry.owner;await save(state);
      try {
      const sender=senders.find(value=>value.account===entry.account);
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
  return {
    async preflight(accounts) {
      for(const account of accounts) {
        const sender=senders.find(value=>value.account===account&&value.enabled);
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
        const sender=senders.find(value=>value.account===group.account&&value.enabled);
        if(!sender)throw new Error('Sender disabled or unknown');
        if(group.error){unavailable++;continue;}
        let entry=state.entries.find(value=>value.account===group.account);
        if(entry && Date.parse(entry.checkedAt)>Date.parse(validated.checkedAt))throw new Error('A newer sender result is already displayed');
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
        entry.messageId=message.id;entry.status='posted';await save(state);published++;
      }
      return {published,unavailable};
    });},
    cleanup() {return serial(async()=>{if(await cleanupState(await load()))throw new Error('Some sender messages could not be removed');});},
    summary() {return serial(async()=>{
      const state=await load();
      return state.entries.filter(entry=>Date.parse(entry.expiresAt)<=now().getTime() && now().getTime()-Date.parse(entry.expiresAt)<86400000 && entry.summary)
        .flatMap(entry=>{
          const summary=entry.summary;
          if(!['delivered','onDelivery','waiting','attention','unknown','unread'].every(key=>Number.isInteger(summary[key])&&summary[key]>=0&&summary[key]<=10000))return [];
          const unresolved=summary.onDelivery+summary.waiting+summary.attention+summary.unknown;
          if(!unresolved&&!summary.unread)return [];
          const name=senders.find(sender=>sender.account===entry.account)?.name ?? entry.account;
          return [`${name}: **${unresolved}** without Delivered · unchecked **${summary.unread}** (snapshot ${entry.checkedAt.slice(0,10)})`];
        });
    });},
    async handle(interaction,openDetails,refresh) {
      const match=/^senders:(page|open|refresh):([a-f0-9-]{36}):([a-f0-9]{8}):(-?\d{1,4})$/.exec(interaction.customId ?? '');
      if(match?.[1]==='page')await interaction.deferUpdate();
      else await interaction.deferReply({flags:MessageFlags.Ephemeral});
      try {
        const selected=await serial(async()=>{
          const state=await load();const entry=state.entries.find(value=>value.token===match?.[2]);
          if(!entry || entry.status!=='posted' || entry.revision!==match[3] || entry.owner!==interaction.user.id
            || interaction.guildId!==guildId || interaction.channelId!==entry.channelId || interaction.message?.id!==entry.messageId
            || Date.parse(entry.expiresAt)<=now().getTime() || !owned(interaction.message,entry.token))throw new Error('Sender control expired');
          const sender=senders.find(value=>value.account===entry.account&&value.enabled);if(!sender)throw new Error('Sender disabled');
          if(match[1]==='refresh')return {refreshOrigin:{account:entry.account,token:entry.token,expiresAt:entry.expiresAt}};
          const page=Number(match[4]),pageCount=Math.max(1,Math.ceil(entry.group.rows.length/pageSize));
          if(page<0||page>=pageCount)throw new Error('Invalid sender page');
          if(match[1]==='page') {
            await interaction.editReply(senderListPayload({...entry,sender,page}));return null;
          }
          if(interaction.values?.length!==1 || !/^\d{1,4}$/.test(interaction.values[0]))throw new Error('Invalid parcel');
          const index=Number(interaction.values[0]);
          if(index<page*pageSize||index>=(page+1)*pageSize||!entry.group.rows[index])throw new Error('Invalid parcel');
          return entry.group.rows[index];
        });
        if(selected?.refreshOrigin)await refresh(selected.refreshOrigin,interaction);
        else if(selected)await openDetails(selected,interaction);
      } catch {
        const payload={content:'⚠️ This list changed, expired or its details are unavailable. Open the current list; saved results are in /result.',flags:MessageFlags.Ephemeral,allowedMentions:{parse:[]}};
        if(match?.[1]==='page')await interaction.followUp(payload);else await interaction.editReply(payload);
      }
    },
  };
}
