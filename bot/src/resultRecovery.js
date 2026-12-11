import { renderDriverReport } from './driverReport.js';
/** Recovery displays retained results only: there is deliberately no enqueue port. */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { validateConsignmentNumber } from './validation.js';
import { safeErrorMessage } from './errors.js';

const PAGE_SIZE = 4;
const button = (id, label) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary);

export function createResultRecovery({ listResults, getResult, acknowledgeResult, buildParcelEmbed, renderFind, renderReschedule, renderReport, resultMessage, cfg: config, recoverDrivers, recoverPending, recoverSenders, recoverReschedule }) {
  return async function recover(interaction) {
    const actor = { requestedBy: interaction.user.id, guildId: interaction.guildId };
    let id;
    let offset = 0;
    let consignment;
    try {
      if (interaction.isButton?.()) {
        const show = /^result:show:([a-zA-Z0-9-]{1,80})$/.exec(interaction.customId);
        const page = /^result:page:(\d{1,8}):(\d{9}|\d{14})?$/.exec(interaction.customId);
        if (show) id = show[1];
        else if (page) { offset = Number(page[1]); consignment = page[2]; }
        else throw new Error('Invalid recovery request');
      } else {
        consignment = interaction.options.getString('con_id') ?? undefined;
        if (consignment !== undefined && (typeof consignment !== 'string' || validateConsignmentNumber(consignment))) throw new Error('Invalid recovery request');
      }
    } catch {
      await interaction.reply({ content: '⚠️ Invalid result request.', flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      let result;
      if (id) result = await getResult(id, actor);
      else {
        const matches = await listResults(actor, consignment);
        if (consignment && matches.length === 1) result = matches[0];
        else if (matches.length) {
          offset = Math.min(Math.floor(offset / PAGE_SIZE) * PAGE_SIZE, Math.floor((matches.length - 1) / PAGE_SIZE) * PAGE_SIZE);
          const components = matches.slice(offset, offset + PAGE_SIZE).map(record => {
            const number = record.args?.conId ?? record.parcel?.consNumber ?? record.parcel?.report?.consNumber ?? '';
            const mode = ['reschedule','reschedule_apply'].includes(record.command) ? `${record.args?.mode ?? ''} ${record.args?.dryRun === false ? 'LIVE' : 'preview'}` : '';
            const label = `${record.command} ${mode} ${number} · ${new Date(record.completedAt.toMillis()).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
            return new ActionRowBuilder().addComponents(button(`result:show:${record.id}`, label.slice(0, 80)));
          });
          const navigation = new ActionRowBuilder();
          if (offset > 0) navigation.addComponents(button(`result:page:${offset - PAGE_SIZE}:${consignment ?? ''}`, 'Back'));
          if (offset + PAGE_SIZE < matches.length) navigation.addComponents(button(`result:page:${offset + PAGE_SIZE}:${consignment ?? ''}`, 'Next'));
          if (navigation.components.length) components.push(navigation);
          await interaction.editReply({ content: `Saved results ${offset + 1}–${Math.min(offset + PAGE_SIZE, matches.length)} of ${matches.length}. Select a result:`, components });
          return;
        }
      }
      if (!result) {
        await interaction.editReply('No saved result is available, or its 24-hour retention expired. The depot command was not repeated.');
        return;
      }
      if (result.command === 'sender_scan') {
        if (!recoverSenders) throw new Error('Sender recovery unavailable');
        await recoverSenders(result, interaction); return;
      }
      if (result.command === 'pending_review' && recoverPending) { await recoverPending(result, interaction); return; }
      if (result.command === 'drivers_sync' && recoverDrivers) { await recoverDrivers(result, interaction); return; }
      if(result.command==='reschedule_read') {
        await interaction.editReply('Read-only reschedule preparation. This result cannot change dates. Start a new /reschedule only if no apply operation is still running.');
        await acknowledgeResult(result.id,actor);return;
      }
      if(['reschedule','reschedule_apply'].includes(result.command) && recoverReschedule) {
        await recoverReschedule(result,interaction);return;
      }
      const report = result.parcel?.report;
      const reschedule = ['reschedule','reschedule_apply'].includes(result.command) && result.parcel?.rescheduleResults;
      const payload = reschedule ? (renderReschedule?.(result, interaction) ?? resultMessage(result)) : report ? await (renderReport ? renderReport(result, interaction) : renderDriverReport(result.parcel, { resultId: result.id, eircode: result.args?.eircode, apiKey: config.googleMapsApiKey }))
        : result.parcel ? await (renderFind ? renderFind(result.parcel, interaction) : buildParcelEmbed(result.parcel, config.googleMapsApiKey)) : resultMessage(result);
      await interaction.editReply(payload);
      if (report?.state === 'choose') return;
      // A failed ACK must not overwrite the successfully delivered card.
      try {
        await acknowledgeResult(result.id, actor);
        if (report?.state === 'ready' && result.args?.choiceTaskId) await acknowledgeResult(result.args.choiceTaskId, actor);
      }
      catch (error) { console.error('Recovery acknowledgement failed:', safeErrorMessage(error, 'Queue acknowledgement failed')); }
    } catch (error) {
      try { await interaction.editReply(`⚠️ ${safeErrorMessage(error, 'Result recovery failed')}. Result delivery is unconfirmed; the depot command was not repeated.`); }
      catch (failure) { console.error('Recovery delivery failed:', safeErrorMessage(failure, 'Discord operation failed')); }
    }
  };
}
