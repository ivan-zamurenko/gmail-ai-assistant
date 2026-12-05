import { MessageFlags } from 'discord.js';
import { validateSenderRegistry, validateSenderSnapshot } from '../../shared/senderScan.js';
/** Command/recovery orchestration. Publication has no ability to repeat depot work. */
export function createSenderViews({registry,lists,enqueueAndWait,acknowledge}) {
  const senders=validateSenderRegistry(registry);let running=false;
  async function deliver(result,interaction) {
    if(result?.status!=='done') {
      await interaction.editReply('⚠️ Списки не прочитано. Відкрий Dashboard, перевір авторизацію та онови розширення.');
      await acknowledge(interaction,result);return;
    }
    const snapshot=validateSenderSnapshot(result.parcel?.senderScan);
    const expected=result.args?.accounts;
    if(!Array.isArray(expected) || expected.length!==snapshot.accounts.length
      || snapshot.accounts.some(group=>!expected.includes(group.account)))throw new Error('Sender result request mismatch');
    const outcome=await lists.publish(snapshot,result.id,{requestedBy:interaction.user.id,guildId:interaction.guildId});
    await interaction.editReply({content:`${outcome.unavailable?'⚠️':'✅'} Оновлено списків: **${outcome.published}**.`
      +(outcome.unavailable?` Не вдалося прочитати: **${outcome.unavailable}**. Попередні списки не замінено порожніми.`:'')
      +'\nЗнімки зберігаються 12 годин. Оновлення списку не подовжує час очищення.',allowedMentions:{parse:[]}});
    await acknowledge(interaction,result);
  }
  return {deliver,
    async command(interaction) {
      await interaction.deferReply({flags:MessageFlags.Ephemeral});
      if(running){await interaction.editReply('⏳ Перевірка вже триває. Дочекайся результату.');return;}
      running=true;
      try {
        const category=interaction.options.getString('category') ?? 'all';
        if(!['all','food','pharma'].includes(category))throw new Error('Invalid sender category');
        const accounts=senders.filter(sender=>sender.enabled&&(category==='all'||sender.category===category)).map(sender=>sender.account);
        if(!accounts.length){await interaction.editReply('Немає увімкнених відправників у цій категорії.');return;}
        await lists.preflight(accounts);
        const result=await enqueueAndWait({command:'sender_scan',args:{senderVersion:1,accounts},requestedBy:interaction.user.id,guildId:interaction.guildId},{timeoutMs:5*60_000});
        await deliver(result,interaction);
      } catch {
        await interaction.editReply('⚠️ Списки не опубліковано. Перевір канали й доступ бота. Якщо перевірка вже почалася, результат шукай у /result; автоматичного повтору немає.');
      } finally {running=false;}
    },
  };
}
