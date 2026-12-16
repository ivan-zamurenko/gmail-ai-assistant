/** Read-only page orchestration; persistence precedes ACK and publication. */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { randomUUID } from 'node:crypto';
import { COMMANDS } from './contract.js';
import { MAIL_SYNC_VERSION, validateMailPage } from '../../shared/mailSync.js';
export const MAIL_ACTOR='mail-watch';
export function renderMailPanel(counts,health,sync,marker){
  const content=[`📥 Unprocessed: **${counts.new}** · 🔵 In progress: **${counts.working}**`,
    `🕓 Waiting: **${counts.waiting}** · ✅ Closed: **${counts.closed}**`,
    '',health?.reason==='client_update'?'❌ Update the work-PC extension to 6.3.0.137.':health?.error?'❌ Mail sync failed. Check mailbox sign-in and work-PC client 6.3.0.137 or newer.':sync?.nextPageToken?'⏳ Import in progress; some emails are already available.':sync?.completedAt?`✅ Checked through <t:${sync.completedAt}:f>`:'⏳ Not synced yet.',
    'Unread Inbox only · all ages · local case statuses do not change Gmail.'];
  return {content:'',embeds:[new EmbedBuilder().setColor(health?.error?0xed4245:0x5865f2).setTitle('📬 Unread Inbox').setDescription(content.join('\n')).setFooter({text:`Mail queue · ${marker}`})],
    components:[new ActionRowBuilder().addComponents(
      ...[['new','📥 Unprocessed'],['working','🔵 In progress'],['waiting','🕓 Waiting'],['closed','✅ Closed'],['refresh','🔄 Refresh']].map(([action,label])=>new ButtonBuilder().setCustomId(`mailq:panel:${action}`).setLabel(label).setStyle(ButtonStyle.Secondary)))],allowedMentions:{parse:[]}};
}
export function createMailQueue({store,enqueueAndWait,acknowledgeResult,guildId,getChannel,now=Date.now}){
  let running;let publication=Promise.resolve();
  async function publish(){
    if(!getChannel)return;
    const channel=await getChannel();
    if(!channel?.isTextBased?.() || channel.guildId!==guildId)throw new Error('Mail channel unavailable');
    let binding=await store.meta('panel');
    if(!binding){binding={channelId:channel.id,marker:randomUUID(),pending:true};await store.setMeta('panel',binding);}
    if(binding.channelId!==channel.id)throw new Error('Mail channel changed');
    const render=async()=>renderMailPanel(await store.summary(),await store.meta('health'),await store.meta('sync'),binding.marker);
    let payload=await render();
    if(binding.messageId){
      try {
        const message=await channel.messages.fetch(binding.messageId);
        if(message.author?.id!==channel.client.user.id)throw new Error('Mail panel mismatch');
        await message.edit(payload);return;
      } catch(error) {
        // Only a definitive Unknown Message permits replacing this exact bound panel.
        if(error.code!==10008)throw error;
        binding={channelId:channel.id,marker:randomUUID(),pending:true};
        await store.setMeta('panel',binding);
        payload=await render();
      }
    }
    if(binding.attempted){
      const recent=await channel.messages.fetch({limit:100});
      const matches=[...recent.values()].filter(message=>message.author?.id===channel.client.user.id && message.embeds?.some(embed=>embed.footer?.text===`Mail queue · ${binding.marker}`));
      if(matches.length!==1)throw new Error('Mail panel delivery uncertain; inspect channel');
      binding={...binding,messageId:matches[0].id,pending:false};await store.setMeta('panel',binding);await matches[0].edit(payload);return;
    }
    await store.setMeta('panel',{...binding,attempted:true});
    const message=await channel.send(payload);
    await store.setMeta('panel',{...binding,attempted:true,pending:false,messageId:message.id});
  }
  function refresh(){const job=publication.then(publish);publication=job.catch(()=>{});return job;}
  async function run(){
    const startedAt=now();
    try{
      for(let pageIndex=0;pageIndex<5;pageIndex++){
        // Leave time to update the private Discord reply before its cleanup deadline.
        if(pageIndex>0 && now()-startedAt>=120000)break;
        const previous=await store.meta('sync');
        const until=Math.floor(now()/1000);
        const window=previous?.version===MAIL_SYNC_VERSION && (previous.inProgress||previous.nextPageToken)?previous:{version:MAIL_SYNC_VERSION,runId:randomUUID(),since:0,until,seenTokens:[]};
        if(window.until<=window.since)break;
        const result=await enqueueAndWait({command:COMMANDS.MAIL_CHECK,requestedBy:MAIL_ACTOR,args:{version:MAIL_SYNC_VERSION,since:window.since,until:window.until,pageToken:window.nextPageToken ?? null}},{timeoutMs:90000});
        if(result.parcel?.mailSyncError==='cursor_invalid'){
          await store.setMeta('sync',{...window,runId:randomUUID(),nextPageToken:null,seenTokens:[],inProgress:true});
          if(result.id)await acknowledgeResult(result.id,{requestedBy:MAIL_ACTOR,guildId});
          throw new Error('Mail cursor restarted');
        }
        if(result.status!=='done'){
          if(result.id)await acknowledgeResult(result.id,{requestedBy:MAIL_ACTOR,guildId});
          throw new Error('Mail sync failed');
        }
        if(result.parcel?.mailPage?.version!==MAIL_SYNC_VERSION){
          if(result.id)await acknowledgeResult(result.id,{requestedBy:MAIL_ACTOR,guildId});
          throw Object.assign(new Error('Mail client update required'),{code:'client_update'});
        }
        const page=validateMailPage(result.parcel.mailPage);
        await store.ingest(page,window);
        if(result.id)await acknowledgeResult(result.id,{requestedBy:MAIL_ACTOR,guildId});
        await store.setMeta('health',{error:false,contactAt:now()});
        if(!page.nextPageToken)break;
      }
    }catch(error){await store.setMeta('health',{error:true,reason:error.code==='client_update'?'client_update':'sync_failed',contactAt:now()});}
    await refresh().catch(()=>{});
  }
  function poll(){running ??= run().finally(()=>{running=null;});return running;}
  async function matches(interaction){const binding=await store.meta('panel');return binding?.messageId===interaction.message?.id && binding?.channelId===interaction.channelId;}
  return {poll,refresh,matches};
}
