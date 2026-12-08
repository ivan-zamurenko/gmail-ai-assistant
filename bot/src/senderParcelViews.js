import { randomUUID } from 'node:crypto';
import { MessageFlags, PermissionFlagsBits } from 'discord.js';
import { selectSenderPage, senderParcelListPayload } from './senderPresentation.js';

const viewLifetimeMs = 5*60_000;
const maxViews = 16;
/** Short-lived private views; never enqueue a scan or mutate depot data. */
export function createSenderParcelViews({currentEntry,now=Date.now}) {
  const sessions = new Map();
  function prune() {
    for (const [id,session] of sessions) if (now() >= session.expiresAt) sessions.delete(id);
  }
  return {
    async open(entry,category,interaction) {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) throw new Error('Sender access denied');
      prune();
      while (sessions.size >= maxViews) sessions.delete(sessions.keys().next().value);
      const id = randomUUID();
      const session = {token:entry.token,revision:entry.revision,owner:interaction.user.id,guildId:interaction.guildId,
        channelId:interaction.channelId,expiresAt:Math.min(now()+viewLifetimeMs,Date.parse(entry.expiresAt))};
      const current = await currentEntry(session,interaction);
      if (now() >= session.expiresAt) throw new Error('Sender view expired');
      const message = await interaction.editReply(senderParcelListPayload(current,id,category,0));
      session.messageId = message.id;
      prune();
      while (sessions.size >= maxViews) sessions.delete(sessions.keys().next().value);
      sessions.set(id,session);
    },
    async handle(interaction,openDetails) {
      const match = /^senders:view:([a-f0-9-]{36}):(filter|page|open):(all|ofd|delivered|failed|depot|cancelled|other|errors):(-?\d{1,4})$/.exec(interaction.customId ?? '');
      const navigation = match && match[2] !== 'open';
      if (navigation) await interaction.deferUpdate();
      else await interaction.deferReply({flags:MessageFlags.Ephemeral});
      try {
        prune();
        const session = sessions.get(match?.[1]);
        if (!session || session.owner !== interaction.user.id || session.guildId !== interaction.guildId
          || session.channelId !== interaction.channelId || session.messageId !== interaction.message?.id
          || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) throw new Error('Sender view unavailable');
        const entry = await currentEntry(session,interaction);
        if (now() >= session.expiresAt) throw new Error('Sender view expired');
        const category = match[3], page = Number(match[4]);
        const selection = selectSenderPage(entry.group,category,page);
        if (navigation) {
          await interaction.editReply(senderParcelListPayload(entry,match[1],category,page));
        } else {
          if (interaction.values?.length !== 1 || !/^\d{1,4}$/.test(interaction.values[0])) throw new Error('Invalid sender parcel');
          const selected = selection.items.find(item => item.index === Number(interaction.values[0]));
          if (!selected || category === 'errors') throw new Error('Invalid sender parcel');
          await openDetails(selected.row,interaction);
        }
      } catch {
        const payload = {content:'⚠️ This view expired or the snapshot changed. Open a category from the current channel summary.',
          allowedMentions:{parse:[]},flags:MessageFlags.Ephemeral};
        if (navigation) await interaction.followUp(payload); else await interaction.editReply(payload);
      }
    },
  };
}
