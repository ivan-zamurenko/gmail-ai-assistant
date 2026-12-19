import { randomBytes } from 'node:crypto';
import { ActionRowBuilder,ModalBuilder,TextInputBuilder,TextInputStyle,MessageFlags } from 'discord.js';
import { replyCardPayload } from './mailReplyCards.js';
/** Persistent cards are sent through raw channels, never the temporary-response lifecycle. */
export function createMailReplyBoard({store,workflow,mailStore,readMessage,resolveChannel,guildId,now=Date.now}) {
  const issued=new Map(),opening=new Map();let publishing=Promise.resolve();let syncing;
  const serial=operation=>{const job=publishing.then(operation);publishing=job.catch(()=>{});return job;};
  async function publish(record,page) {
    if(!record || record.state==='dismissed')return;
    const kind=record.state==='inbox'?'inbox':'reply';
    const {channel}=await resolveChannel(kind);
    let binding=record.bindings?.[kind];
    const payload=replyCardPayload(record,{page});
    if(binding?.messageId) {
      if(binding.channelId!==channel.id)throw new Error('Email channel changed');
      const message=await channel.messages.fetch(binding.messageId);
      if(message.author.id!==channel.client.user.id)throw new Error('Email card mismatch');
      if(binding.renderedRevision!==record.revision || page!==undefined)await message.edit(payload);
      if(binding.renderedRevision!==record.revision)await store.update(record.id,current=>({...current,bindings:{...current.bindings,[kind]:{...binding,renderedRevision:record.revision}}}));
    } else {
      if(binding?.attempted) {
        const recent=await channel.messages.fetch({limit:100});
        const found=[...recent.values()].filter(message=>message.author.id===channel.client.user.id && message.embeds?.some(embed=>embed.footer?.text?.startsWith(`Email case ${record.id} ·`)));
        if(found.length!==1)throw new Error('Email card publication uncertain; inspect channel');
        binding={channelId:channel.id,messageId:found[0].id,attempted:true,renderedRevision:record.revision};
        await found[0].edit(payload);
      } else {
        binding={channelId:channel.id,attempted:true};
        await store.update(record.id,current=>({...current,bindings:{...current.bindings,[kind]:binding}}));
        const message=await channel.send(payload);binding={...binding,messageId:message.id,renderedRevision:record.revision};
      }
      await store.update(record.id,current=>({...current,bindings:{...current.bindings,[kind]:binding}}));
    }
    const oldKind=kind==='inbox'?'reply':'inbox';
    const old=record.bindings?.[oldKind];
    if(old?.messageId) {
      const {channel:oldChannel}=await resolveChannel(oldKind);
      if(oldChannel.id!==old.channelId)throw new Error('Email channel changed');
      const previous=await oldChannel.messages.fetch(old.messageId).catch(error=>{if(error.code===10008)return null;throw error;});
      if(previous && previous.author.id!==oldChannel.client.user.id)throw new Error('Email card mismatch');
      if(previous)await previous.delete();
      await store.update(record.id,current=>({...current,bindings:{...current.bindings,[oldKind]:null}}));
    }
  }
  const refresh=(id,page)=>serial(async()=>publish(await store.get(id),page));
  async function synchronize() {
    // Resolve both before reading/posting customer content.
    await resolveChannel('inbox');await resolveChannel('reply');
    const mailbox=await mailStore.meta('mailbox');if(!mailbox)return;
    const initialSnapshot=await mailStore.meta('sync');
    const active=new Set();let reads=0;const deferred=[];
    for(const state of ['new','working','waiting']) {
      for(let offset=0;;offset+=50) {
        const entries=await mailStore.list(state,{offset,limit:50});
        for(const entry of entries) {
          active.add(entry.id);
          let record=await store.upsertInbox({...entry,mailbox});
          if(record.state==='inbox' && !record.source?.revision)deferred.push(record);
          else await refresh(record.id);
        }
        if(entries.length<50)break;
      }
    }
    deferred.sort((a,b)=>(a.sourceReadAttemptAt??0)-(b.sourceReadAttemptAt??0));
    for(let record of deferred) {
      if(reads++>=10)break;
      try {
        const full=await readMessage(record.sourceMessageId);
        record=await store.update(record.id,current=>current.state==='inbox'&&current.revision===record.revision?({...current,source:full,sourceReadAttemptAt:now(),reason:null,revision:current.revision+1}):current);
      } catch {
        record=await store.update(record.id,current=>current.state==='inbox'&&current.revision===record.revision?({...current,sourceReadAttemptAt:now(),source:{...current.source,text:'',noText:true,replyAllowed:false},reason:'Full source unavailable — refresh after checking the work-PC client.',revision:current.revision+1}):current);
      }
      await refresh(record.id);
    }
    const snapshot=await mailStore.meta('sync'),health=await mailStore.meta('health');
    if(snapshot?.completedAt && snapshot.runId===initialSnapshot?.runId && !snapshot.nextPageToken && !health?.error) {
      for(const entry of await store.list())if(['inbox','dismissed'].includes(entry.state) && entry.mailbox===mailbox && !active.has(entry.sourceMessageId)) {
        const reserved=await store.update(entry.id,current=>current.state==='inbox'&&current.revision===entry.revision?({...current,state:'dismissed',revision:current.revision+1}):current);
        if(reserved.state!=='dismissed')continue;
        const binding=reserved.bindings?.inbox;
        if(binding?.messageId) {
          const {channel}=await resolveChannel('inbox');
          if(channel.id!==binding.channelId)throw new Error('Email channel changed');
          const message=await channel.messages.fetch(binding.messageId).catch(error=>{if(error.code===10008)return null;throw error;});
          if(message){if(message.author.id!==channel.client.user.id)throw new Error('Email card mismatch');await message.delete();}
        }
        await store.update(entry.id,current=>({...current,bindings:{...current.bindings,inbox:null}}));
      }
    }
    // Keep review/sent/uncertain cards usable after restart even if source is now read.
    for(const record of await store.list())if(!['inbox','dismissed'].includes(record.state))await refresh(record.id);
  }
  function sync(){syncing ??= synchronize().finally(()=>{syncing=null;});return syncing;}
  /** Bridge owner-bound queue selections into the existing draft workflow. */
  async function openReply(interaction,entry) {
    // Resolve both private destinations before touching message content.
    const inbox=await resolveChannel('inbox'),reply=await resolveChannel('reply');
    const ownerId=inbox.ownerId;
    if(interaction.guildId!==guildId || interaction.channelId!==inbox.channel.id
      || !ownerId || interaction.user.id!==ownerId || reply.ownerId!==ownerId)throw new Error('Email action unavailable');
    const mailbox=await mailStore.meta('mailbox');
    const current=entry?.threadId?await mailStore.get(entry.threadId):null;
    if(!mailbox || !current || current.id!==entry.id || current.threadId!==entry.threadId
      || !['new','working','waiting'].includes(current.status))throw new Error('Email conversation changed');
    const key=JSON.stringify([mailbox,current.id]);
    if(opening.has(key))return opening.get(key);
    const work=(async()=>{
      let record=await store.upsertInbox({...current,mailbox});
      if(record.ownerId && record.ownerId!==ownerId)throw new Error('Email action unavailable');
      // A repeated queue click opens reviewed/in-flight/uncertain work as-is.
      // Only a new Inbox case may start preparation; this bridge never sends.
      if(record.state==='inbox')await workflow.prepare(record.id,ownerId);
      await refresh(record.id);
      record=await store.get(record.id);
      const binding=record.bindings?.reply;
      if(!binding?.messageId || binding.channelId!==reply.channel.id
        || record.state==='inbox' || record.state==='dismissed')throw new Error('Email card unavailable');
      return `https://discord.com/channels/${encodeURIComponent(guildId)}/${encodeURIComponent(reply.channel.id)}/${encodeURIComponent(binding.messageId)}`;
    })();
    opening.set(key,work);
    try{return await work;}finally{if(opening.get(key)===work)opening.delete(key);}
  }
  function issue(record,interaction,kind) {
    for(const [key,item]of issued)if(item.expiresAt<=now())issued.delete(key);
    const nonce=randomBytes(12).toString('hex');
    issued.set(nonce,{id:record.id,revision:record.revision,owner:interaction.user.id,channel:interaction.channelId,message:interaction.message.id,kind,expiresAt:now()+5*60000});return nonce;
  }
  function ticket(nonce,record,interaction,kind,consume=false) {
    const item=issued.get(nonce);
    if(!item||item.expiresAt<=now()||item.kind!==kind||item.id!==record.id||item.revision!==record.revision||item.owner!==interaction.user.id||item.channel!==interaction.channelId)throw new Error('Email approval expired or changed');
    if(consume)issued.delete(nonce);return item;
  }
  async function handle(interaction) {
    const [,id,revisionText,action,value,extra]=interaction.customId.split(':');
    const revision=Number(revisionText);
    let record=await store.get(id);
    const kind=record?.state==='inbox'?'inbox':'reply';
    const {channel,ownerId}=await resolveChannel(kind);
    if(interaction.guildId!==guildId || interaction.user.id!==ownerId || interaction.channelId!==channel.id || !record || record.revision!==revision)throw new Error('Email action unavailable or changed');
    const binding=record.bindings?.[kind];
    if(!binding?.messageId)throw new Error('Email card unavailable');
    if(['edit_save','parcel_save','confirm','preview'].includes(action)) {
      const approval=ticket(action==='preview'?extra:value,record,interaction,action==='edit_save'?'edit':action==='parcel_save'?'parcel':'send',action!=='preview');
      if(approval.message!==binding.messageId)throw new Error('Email card changed');
    } else if(interaction.message?.id!==binding.messageId || interaction.message?.author?.id!==channel.client.user.id)throw new Error('Email card mismatch');
    if(action==='parcel') {
      if(!['review','needs_input'].includes(record.state)||!record.source.replyAllowed)throw new Error('Parcel cannot be selected');
      const nonce=issue(record,interaction,'parcel');
      const input=new TextInputBuilder().setCustomId('consignment').setLabel('Exact consignment number (9 or 14 digits)').setStyle(TextInputStyle.Short).setRequired(true).setMinLength(9).setMaxLength(14);
      if(record.selectedConsignment)input.setValue(record.selectedConsignment);
      await interaction.showModal(new ModalBuilder().setCustomId(`mailai:${id}:${revision}:parcel_save:${nonce}`).setTitle('Choose the parcel for this reply').addComponents(new ActionRowBuilder().addComponents(input)));return;
    }
    if(action==='edit') {
      if(!['review','needs_input'].includes(record.state)||!record.source.replyAllowed)throw new Error('Email cannot be edited');
      const nonce=issue(record,interaction,'edit');
      const input=new TextInputBuilder().setCustomId('body').setLabel('Final email reply').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(4000);
      if(record.body)input.setValue(record.body);
      await interaction.showModal(new ModalBuilder().setCustomId(`mailai:${id}:${revision}:edit_save:${nonce}`).setTitle('Edit email reply').addComponents(new ActionRowBuilder().addComponents(input)));return;
    }
    if(action==='send') {
      if(!record.body||record.state!=='review')throw new Error('Email reply is not ready');
      const nonce=issue(record,interaction,'send');
      await interaction.reply({...replyCardPayload(record,{confirmation:true,nonce}),flags:MessageFlags.Ephemeral});return;
    }
    if(action==='preview') {await interaction.update(replyCardPayload(record,{confirmation:true,nonce:extra,page:Number(value)}));return;}
    await interaction.deferReply({flags:MessageFlags.Ephemeral});
    if(action==='page')await refresh(id,Number(value));
    else if(action==='prepare') {
      // Publish progress after the domain reserves this case; only a human click calls prepare.
      const work=workflow.prepare(id,ownerId,record.selectedConsignment ?? undefined);
      await work;await refresh(id);
    } else if(action==='parcel_save') {
      await workflow.prepare(id,ownerId,interaction.fields.getTextInputValue('consignment').trim());await refresh(id);
    } else if(action==='edit_save') {await workflow.edit(id,{ownerId,revision,body:interaction.fields.getTextInputValue('body')});await refresh(id);}
    else if(action==='refuse') {await workflow.refuse(id,{ownerId,revision});await refresh(id);}
    else if(action==='confirm') {await workflow.confirm(id,{ownerId,revision});await refresh(id);}
    else throw new Error('Unknown email action');
    record=await store.get(id);
    await interaction.editReply({content:action==='confirm'?(record.state==='sent'?'✅ Email sent.':'⚠️ Email was not confirmed sent. Check the card and Gmail; do not retry an uncertain send.'):'✅ Email card updated.',embeds:[],components:[],allowedMentions:{parse:[]}});
  }
  return {sync,handle,refresh,openReply};
}
