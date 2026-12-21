import { MessageFlags } from 'discord.js';
import { validateSenderRegistry, validateSenderSnapshot } from '../../shared/senderScan.js';
/** Command/recovery orchestration. Publication has no ability to repeat depot work. */
export function createSenderViews({registry,lists,enqueueAndWait,acknowledge,onScanned=async()=>{},requireReady=async()=>{}}) {
  const getSenders=()=>validateSenderRegistry(typeof registry==='function'?registry():registry);let running=false;
  async function deliver(result,interaction) {
    if(result?.status!=='done') {
      await interaction.editReply('⚠️ Unable to read the lists. Open Dashboard, check your sign-in and update the extension.');
      await acknowledge(interaction,result);return;
    }
    const snapshot=validateSenderSnapshot(result.parcel?.senderScan);
    const expected=result.args?.accounts;
    if(!Array.isArray(expected) || expected.length!==snapshot.accounts.length
      || snapshot.accounts.some(group=>!expected.includes(group.account)))throw new Error('Sender result request mismatch');
    const outcome=await lists.publish(snapshot,result.id,{requestedBy:interaction.user.id,guildId:interaction.guildId},result.args?.refreshOrigin);
    if(getSenders().every(sender=>!sender.enabled||expected.includes(sender.account)))await onScanned(snapshot.checkedAt);
    await interaction.editReply({content:`${outcome.unavailable?'⚠️':'✅'} Lists updated: **${outcome.published}**.`
      +(outcome.unavailable?` Unable to read: **${outcome.unavailable}**. Existing lists were kept.`:'')
      +'\nSnapshots are kept for 12 hours. Refreshing does not extend their expiry.',allowedMentions:{parse:[]}});
    await acknowledge(interaction,result);
    return true;
  }
  return {deliver,
    async command(interaction,refreshOrigin,categoryOverride) {
      const account=refreshOrigin?.account;
      if(!interaction.deferred)await interaction.deferReply({flags:MessageFlags.Ephemeral});
      if(running){await interaction.editReply('⏳ A check is already running. Wait for the result.');return;}
      running=true;
      try {
        const category=account?'all':categoryOverride ?? interaction.options.getString('category') ?? 'all';
        if(!['all','food','pharma'].includes(category))throw new Error('Invalid sender category');
        const accounts=getSenders().filter(sender=>sender.enabled&&(!account||sender.account===account)&&(category==='all'||sender.category===category)).map(sender=>sender.account);
        if(!accounts.length){await interaction.editReply('No enabled senders in this category.');return true;}
        await requireReady('sender_scan');
        await lists.preflight(accounts);
        let active=true,lastWrite=0,updates=Promise.resolve();
        const onProgress=progress=>{
          if(!active || Date.now()-lastWrite<2500)return;
          lastWrite=Date.now();
          const content=progress.stage==='listing'
            ? `🔎 History checked: **${progress.current} of ${progress.total} found so far**.\nThe list will update when the check finishes.`
            : '🔎 Reading sender lists in My Depot…';
          updates=updates.then(()=>active?interaction.editReply({content,allowedMentions:{parse:[]}}):undefined).catch(()=>{});
        };
        let result;
        try {result=await enqueueAndWait({command:'sender_scan',args:{senderVersion:1,accounts,...(refreshOrigin?{refreshOrigin}:{})},requestedBy:interaction.user.id,guildId:interaction.guildId},{timeoutMs:5*60_000,onProgress});}
        finally {active=false;await updates;}
        return await deliver(result,interaction);
      } catch (error) {
        if(['CLIENT_NOT_READY','SENDER_REFRESH_EXPIRED'].includes(error?.code)){await interaction.editReply(error.message);return;}
        await interaction.editReply('⚠️ Lists were not published. Check the channels and bot permissions. If the check already started, use /result; it will not run again automatically.');
      } finally {running=false;}
    },
  };
}
