/** Private roster sync and explicit conflict approval; no replay of depot during recovery. */
import { randomUUID } from 'node:crypto';
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { irishDay } from '../../shared/depotCalendar.js';
import { assignmentDay, validateDriverSnapshot } from '../../shared/driverAssignments.js';
const SESSION_TTL_MS = 14 * 60_000;
export function createDriverViews({ store, enqueueAndWait, acknowledge, onSynced = async () => {}, now = Date.now }) {
  const pending = new Map();
  const drop = id => { clearTimeout(pending.get(id)?.timer); pending.delete(id); };
  const common = { allowedMentions:{parse:[]} };
  const file = (text, name) => new AttachmentBuilder(Buffer.from(text), { name });
  async function deliver(result, interaction) {
    if (result.status !== 'done') { await interaction.editReply({ ...common, content:'Could not read the driver roster. Check the signed-in depot Dashboard tab.'
      + (/^ROSTER_(REQUEST|LINK|METADATA|TABLE|ROWS|COUNT)$/.test(result.summary ?? '') ? ` Code: ${result.summary}` : '')
      + (result.summary === 'ROSTER_LINK' ? ' No unique Drivers Routes link was found on the Dashboard. Reload the Dashboard and run /drivers sync again.' : '') }); return; }
    const snapshot = validateDriverSnapshot(result.parcel?.driverAssignments);
    const saved = await store.sync(snapshot);
    if (!saved.conflicts.length) {
      await onSynced({at:new Date(now()).toISOString(),date:snapshot.date}).catch(()=>{});
      await interaction.editReply({ ...common, content:`Assignments for ${snapshot.date}, depot ${snapshot.depot}: ${snapshot.rows.length} read, ${saved.saved} changes saved.`, components:[], files:[] });
      await acknowledge(interaction, result); return;
    }
    while (pending.size >= 16) drop(pending.keys().next().value);
    const id = randomUUID();
    const state = { snapshot, expected:saved.current, result, owner:interaction.user.id, guild:interaction.guildId, channel:interaction.channelId, expires:now()+SESSION_TTL_MS, busy:false };
    state.timer = setTimeout(() => drop(id), SESSION_TTL_MS); state.timer.unref?.(); pending.set(id,state);
    const changes = saved.conflicts.map(row => `${row.route}\t${saved.current.find(old=>old.route===row.route)?.driver}\t${row.driver}`);
    const button = new ButtonBuilder().setCustomId(`drivers:confirm:${id}`).setLabel('Confirm driver changes').setStyle(ButtonStyle.Primary);
    await interaction.editReply({ ...common, content:`${changes.length} assignments changed for ${snapshot.date}. Review the file before confirming. The database is unchanged.`,
      files:[file('Route\tPrevious driver\tNew driver\n'+changes.join('\n'), 'driver-changes.txt')], components:[new ActionRowBuilder().addComponents(button)] });
  }
  return {
    deliver,
    async command(interaction, action = interaction.options.getSubcommand()) {
      if (!interaction.deferred) await interaction.deferReply({ flags:MessageFlags.Ephemeral });
      try {
        if (!store) throw new Error('Unavailable');
        const sub = action;
        if (sub === 'list') {
          const date = assignmentDay(interaction.options.getString('date') || irishDay(new Date(now())));
          if (!date) { await interaction.editReply('Use a date in YYYY-MM-DD format.'); return; }
          const rows = await store.list(date);
          await interaction.editReply({ ...common, content:`Assignments for ${date}: ${rows.length}.`, files:rows.length ? [file('Depot\tRoute\tDriver\n'+rows.map(row=>`${row.depot}\t${row.route}\t${row.driver}`).join('\n'),`drivers_${date}.txt`)] : [] }); return;
        }
        if (sub !== 'sync') throw new Error('Unavailable');
        const result = await enqueueAndWait({ command:'drivers_sync', args:{snapshotVersion:1}, requestedBy:interaction.user.id, guildId:interaction.guildId });
        await deliver(result,interaction);
      } catch (error) { if(error?.code==='CLIENT_NOT_READY'){await interaction.editReply(error.message);return;} await interaction.editReply('Driver sync failed. Open the saved result using /result; depot data is unchanged.'); }
    },
    async handle(interaction) {
      const id = /^drivers:confirm:([a-f0-9-]{36})$/.exec(interaction.customId ?? '')?.[1];
      const state = pending.get(id);
      if (!state || state.expires<=now() || state.busy || state.owner!==interaction.user.id || state.guild!==interaction.guildId || state.channel!==interaction.channelId || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        await interaction.reply({ content:'Confirmation unavailable or expired. Run /drivers sync.', flags:MessageFlags.Ephemeral }); return;
      }
      state.busy=true;
      if (!interaction.deferred) await interaction.deferReply({ flags:MessageFlags.Ephemeral });
      try {
        const saved=await store.sync(state.snapshot,{expected:state.expected});
        await onSynced({at:new Date(now()).toISOString(),date:state.snapshot.date}).catch(()=>{});
        await interaction.editReply({...common,content:`Assignments updated for ${state.snapshot.date}: ${saved.saved}.`});
        await acknowledge(interaction,state.result); drop(id);
      } catch { await interaction.editReply('Could not confirm: the data may have changed. Open /result or run /drivers sync again.'); }
      finally { state.busy=false; }
    },
    close() { for (const id of pending.keys()) drop(id); },
  };
}
