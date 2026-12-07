import { safeErrorMessage } from './errors.js';
import { MessageFlags } from 'discord.js';
/** Administrator/guild access is checked by the interaction boundary. */
export async function senderRegistryCommand(interaction,store) {
  const action=interaction.options.getSubcommand();
  if(action==='scan')return false;
  await interaction.deferReply({flags:MessageFlags.Ephemeral});
  try {
    if(action==='add') {
      store.update(interaction.options.getString('account').trim().toUpperCase(),{
        name:interaction.options.getString('name').trim(),category:interaction.options.getString('category'),enabled:true,excludeFromReschedule:true,
      });
    } else if(action==='disable') {
      const account=interaction.options.getString('account').trim().toUpperCase();
      if(!store.list().some(sender=>sender.account===account))throw new Error('Account not found.');
      store.update(account,{enabled:false});
    } else if(action!=='list')throw new Error('Unknown sender command.');
    const content='**Sender registry**\n\n'+store.list().map(sender=>
      `${sender.category==='food'?'🥑':'🏥'} **${sender.name}** · \`${sender.account}\`\n${sender.enabled?'✅ Monitoring enabled':'⏸️ Monitoring disabled'} · ${sender.excludeFromReschedule?'🛡️ No reschedule':'Reschedule allowed'}`
    ).join('\n\n')+'\n\nDisabling monitoring keeps reschedule protection. Adding an existing account updates it.';
    await interaction.editReply({content,allowedMentions:{parse:[]}});
  } catch(error) {await interaction.editReply({content:`⚠️ ${safeErrorMessage(error,'Sender registry could not be updated')}`,allowedMentions:{parse:[]}});}
  return true;
}
