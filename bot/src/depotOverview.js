import { workdayPayload } from './workdayPanel.js';
import { clientHealthText } from './clientHealth.js';
/** One persistent aggregate message. Publication intent is saved before Discord send. */
import { readFile, mkdir, writeFile, rename, chmod } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { irishDay } from '../../shared/depotCalendar.js';
const marker = 'DPD depot overview';
const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const snowflake = value => typeof value === 'string' && /^\d{17,20}$/.test(value);
const discordTime = value => {const seconds=Math.floor(Date.parse(value)/1000);return `<t:${seconds}:d> · <t:${seconds}:t>`;};
const divider='────────────────────────';
function statusTable(counts) {
  const labels=['⏳ Waiting','🚚 In progress','⚠️ Problem'];
  const values=[counts.waiting,counts.working,counts.problem].map(String);
  const width=Math.max(15,...values.map(value=>value.length));
  const visualWidth=value=>Array.from(value).reduce((total,character)=>total+(character==='\uFE0F'?0:/\p{Extended_Pictographic}/u.test(character)?2:1),0);
  const center=value=>{const padding=width-visualWidth(value);return ' '.repeat(Math.floor(padding/2))+value+' '.repeat(Math.ceil(padding/2));};
  return '```\n'+labels.map(center).join('│')+'\n'+Array(3).fill('─'.repeat(width)).join('┼')+'\n'+values.map(center).join('│')+'\n```';
}
export function overviewPayload({counts,state,day,boardUrl,now,clientStatus,senderSummary=[]}) {
  const freshness = (value, pending=false) => !value ? 'Not recorded'
    : `${discordTime(value.at)}${pending ? (value.complete ? '\n✅ Complete check' : '\n⚠️ Partial result — open the Pending report') : ''}`;
  return {content:'',allowedMentions:{parse:[]},embeds:[{
    title:`🔖 Depot overview · ${day.split('-').reverse().join('.')}`,color:0x3498DB,
    description:`**Active tasks: ${counts.total}**\nUnfinished work, including previous days.`,
    fields:[
      {name:'📊 Task status',value:statusTable(counts)},
      {name:'📌 Task attention',value:`📅 Overdue: **${counts.overdue}**\n👤 Unassigned: **${counts.unassigned}**`},
      ...(senderSummary.length?[{name:'⚠️ Previous sender lists',value:senderSummary.join('\n\n').slice(0,930)+'\n\nPrevious snapshot — check the latest scans.'}]:[]),
      ...(clientStatus?[{name:'🖥️ Work-PC connection',value:clientHealthText(clientStatus)}]:[]),
      {name:'🚚 Last driver import',value:freshness(state.drivers)+(state.drivers?.date && state.drivers.date!==day ? '\nArchive: '+state.drivers.date : '')},
      {name:'🔎 Last Pending review',value:freshness(state.pending,true)},
    ].map((field,index)=>index?{...field,name:divider+'\n'+field.name}:field),
    footer:{text:`${marker} · ${state.publication?.token ?? ''}\nOverdue / unassigned are included above · Europe/Dublin.`},
    timestamp:now.toISOString(),
  }],components:[{type:1,components:[
    {type:2,style:5,label:'📋 Open tasks',url:boardUrl},
    {type:2,style:1,label:'🔎 Review Pending',custom_id:'overview:pending'},
    {type:2,style:2,label:'🚚 Sync drivers',custom_id:'overview:drivers'},
    {type:2,style:2,label:'🔄 Refresh overview',custom_id:'overview:refresh'},
  ]}]};
}
export function createDepotOverview({path,guildId,botId,resolveChannel,resolveBoardChannel,taskStore,clientStatus,readSources,senderSummary=async()=>[],now=()=>new Date()}) {
  let queue=Promise.resolve();
  const serial = operation => {const result=queue.then(operation);queue=result.catch(()=>{});return result;};
  async function load() {
    try {
      const state=JSON.parse(await readFile(path,'utf8'));
      if(state.guild!==guildId || state.version!==1)throw new Error('Overview state invalid');
      const publication=state.publication;
      if(publication && (!snowflake(publication.channel) || !/^[a-f0-9-]{36}$/.test(publication.token ?? '')
        || !['pending','posted'].includes(publication.status) || (publication.status==='posted'&&!snowflake(publication.messageId))))throw new Error('Overview publication invalid');
      for(const type of ['drivers','pending'])if(state[type] && !timestamp(state[type].at))throw new Error('Overview timestamp invalid');
      return state;
    } catch(error) {if(error.code==='ENOENT')return {version:1,guild:guildId};throw error;}
  }
  async function save(state) {
    await mkdir(dirname(path),{recursive:true,mode:0o700});
    await chmod(dirname(path),0o700);
    await writeFile(path+'.tmp',JSON.stringify(state),{mode:0o600});
    await chmod(path+'.tmp',0o600);await rename(path+'.tmp',path);
  }
  const owned = (message,token) => message.author?.id===botId()
    && message.embeds?.some(embed=>embed.footer?.text?.startsWith(`${marker} · ${token}`));
  const boardUrl=async()=>`https://discord.com/channels/${guildId}/${(await resolveBoardChannel()).id}`;
  async function snapshot(state) {
    const current=now(),day=irishDay(current);
    const [counts,extra,sources]=await Promise.all([
      taskStore.summary(guildId,day),taskStore.workday?.(guildId,day),readSources?.({day,now:current}),
    ]);
    const result={...sources,day,now:current,counts:{...counts,...extra}};
    // A previous successful snapshot must not hide a later failed attempt.
    if(state.failed?.pending && Date.parse(result.pending?.at)<=Date.parse(state.failed.pending))
      result.pending={status:'unknown',at:null,count:null};
    if(state.failed?.senders) {
      const failedAt=Date.parse(state.failed.senders);
      result.senders=result.senders?.length?result.senders.map(sender=>Date.parse(sender.at)>failedAt?sender:{
        name:sender.name,category:sender.category,status:'unknown',at:null,total:null,ofd:null,depot:null,delivered:null,
      }):null;
    }
    return result;
  }
  async function details(state,model) {
    const url=await boardUrl();
    const payload=overviewPayload({...model,state,clientStatus:clientStatus?.(),senderSummary:await senderSummary(),boardUrl:url});
    return {boardUrl:url,details:payload.embeds[0],day:model.day,store:taskStore};
  }
  return {
    snapshot:()=>serial(async()=>snapshot(await load())),
    taskView:()=>serial(async()=>{const state=await load();return details(state,await snapshot(state));}),
    failed(key) {return serial(async()=>{
      if(!['pending','senders'].includes(key))throw new Error('Invalid check');
      const state=await load();
      state.failed={...state.failed,[key]:now().toISOString()};
      await save(state);
    });},
    sendersChecked(at) {return serial(async()=>{
      const state=await load();
      if(state.failed?.senders && Date.parse(at)>Date.parse(state.failed.senders)){
        delete state.failed.senders;await save(state);
      }
    });},
    record(type,value) {return serial(async()=>{
      if(!['drivers','pending'].includes(type)||!timestamp(value.at))throw new Error('Overview result invalid');
      const state=await load();
      if(state[type] && Date.parse(state[type].at)>=Date.parse(value.at))return;
      state[type]={at:value.at,...(type==='pending'?{complete:value.complete===true}:(/^\d{4}-\d{2}-\d{2}$/.test(value.date ?? '')?{date:value.date}:{}))};
      await save(state);
    });},
    isCurrent(channel,messageId) {return serial(async()=>{
      const {publication}=await load();
      return publication?.status==='posted' && publication.channel===channel && publication.messageId===messageId;
    });},
    matches(interaction) {return serial(async()=>{
      const {publication}=await load();
      return publication?.status==='posted' && interaction.guildId===guildId
        && interaction.channelId===publication.channel && interaction.message?.id===publication.messageId
        && owned(interaction.message,publication.token);
    });},
    refresh() {return serial(async()=>{
      const state=await load();
      const channel=await resolveChannel(state.publication?.channel);
      if(channel.guildId!==guildId)throw new Error('Overview guild mismatch');
      const model=await snapshot(state);
      let message;
      if(state.publication?.status==='posted') {
        try {message=await channel.messages.fetch(state.publication.messageId);}
        catch(error) {if(error.code!==10008)throw error;}
        if(message && !owned(message,state.publication.token))throw new Error('Overview message mismatch');
      } else {
        const recent=await channel.messages.fetch({limit:100});
        const matches=[...recent.values()].filter(item=>state.publication
          ? owned(item,state.publication.token)
          : item.author?.id===botId() && item.embeds?.some(embed=>embed.footer?.text?.startsWith(marker+' · ')));
        if(matches.length>1)throw new Error('Multiple overview messages');
        if(matches.length===1) {
          message=matches[0];
          const token=message.embeds.find(embed=>embed.footer?.text?.startsWith(marker+' · ')).footer.text.slice(marker.length+3).split('\n')[0];
          if(!/^[a-f0-9-]{36}$/.test(token))throw new Error('Overview marker invalid');
          state.publication={status:'posted',channel:channel.id,messageId:message.id,token};await save(state);
        } else if(state.publication || recent.size===100)throw new Error('Overview publication uncertain; inspect channel');
      }
      if(!message) {
        state.publication={status:'pending',channel:channel.id,token:randomUUID()};await save(state);
      }
      const payload=readSources
        ? workdayPayload(model,clientStatus?.(),marker+' · '+state.publication.token)
        : overviewPayload({...model,state,clientStatus:clientStatus?.(),senderSummary:await senderSummary(),boardUrl:await boardUrl()});
      if(message)await message.edit(payload);
      else {
        message=await channel.send(payload);
        state.publication={...state.publication,status:'posted',messageId:message.id};await save(state);
      }
      return message.id;
    });},
  };
}
