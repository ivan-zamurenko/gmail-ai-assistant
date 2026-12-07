/**
 * Mail channel (owner decision MAIL-IN-DISCORD 2026-11-05): cards for new
 * depot22 mail, read/reply/handled buttons and /mail. Nothing here sends email.
 */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { COMMANDS } from './contract.js';
import { safeErrorMessage } from './errors.js';

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const stamp = ms => `<t:${Math.floor(ms / 1000)}:f>`;
const line = value => String(value ?? '').replace(/\s+/g, ' ').trim();

/** Distinct 9/14-digit consignment candidates in subject + text. */
export function consignmentsIn(entry) {
  return [...new Set(`${entry.subject ?? ''}\n${entry.text ?? ''}`.match(/\b(?:\d{14}|\d{9})\b/g) ?? [])];
}

/** Show unsupported subject numbers honestly without turning them into lookup targets. */
export function mailParcelSummary(entry) {
  const supported=consignmentsIn(entry);
  if(supported.length)return `📦 ${supported.slice(0,5).join(', ')}`;
  const subjectNumbers=[...new Set(String(entry.subject ?? '').match(/\b\d{8,14}\b/g) ?? [])];
  return subjectNumbers.length?`🔎 Number in subject: ${subjectNumbers.slice(0,3).join(', ')} · check number format`
    :'📦 No parcel number found';
}

/** Display name only ("Jane <j@x>" → "Jane"); the address shows when expanded. */
export function senderName(from) {
  const value = line(from);
  const name = value.replace(/<[^>]*>/g, '').replace(/^"|"$/g, '').trim();
  return name || value || '—';
}

/** First sentences without quoted history or links. */
export function preview(text, max = 220) {
  const body = String(text ?? '').split('\n').filter(row => !/^\s*>/.test(row) && !/^On .+wrote:$/.test(row.trim()))
    .join(' ').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').trim();
  if (!body) return '';
  const sentences = body.match(/[^.!?]+[.!?]+/g) ?? [body];
  let summaryText = '';
  for (const sentence of sentences) { if ((summaryText + sentence).length > max) break; summaryText += sentence; }
  summaryText = (summaryText || body.slice(0, max)).trim();
  return summaryText.length < body.length ? `${summaryText.replace(/[.!?]*$/, '')}…` : summaryText;
}

/** Removes the bot message from the channel only; Gmail is untouched. */
export function hideButton(id = '-') {
  return new ButtonBuilder().setCustomId(`mail:hide:${id}`).setEmoji('🗑️').setStyle(ButtonStyle.Secondary);
}

/** Service notice with its own hide button. */
export function renderNotice(content) {
  return { content, components: [new ActionRowBuilder().addComponents(hideButton())] };
}

export function renderMailCard(entry, { handled = null, expanded = false } = {}) {
  const numbers = consignmentsIn(entry);
  const head = `📨 **${senderName(entry.from)}** · <t:${Math.floor((entry.date || entry.seenAt) / 1000)}:R>`;
  const subject = `**${line(entry.subject) || '(no subject)'}**${numbers.length ? ` · 📦 ${numbers.join(', ')}` : ''}`;
  const body = expanded
    ? [`✉️ ${line(entry.from)}`, '', String(entry.text ?? '').trim().slice(0, 1600) || '_(HTML-only email — open in Gmail)_'].join('\n')
    : `> ${preview(entry.text) || '_(HTML-only email — open in Gmail)_'}`;
  const content = [head, subject, body, ...(handled ? [`✅ Handled · ${stamp(handled)}`] : [])].join('\n').slice(0, 1990);
  const toggle = new ButtonBuilder().setCustomId(`mail:${expanded ? 'less' : 'more'}:${entry.id}`)
    .setLabel(expanded ? 'Collapse' : 'Expand').setEmoji(expanded ? '🔼' : '📖').setStyle(ButtonStyle.Secondary);
  if (handled) return { content, components: [new ActionRowBuilder().addComponents(toggle, hideButton(entry.id))] };
  const row = new ActionRowBuilder().addComponents(
    toggle,
    new ButtonBuilder().setCustomId(`mail:reply:${entry.id}`).setLabel('AI reply').setEmoji('✉️').setStyle(ButtonStyle.Primary)
      .setDisabled(numbers.length !== 1),
    new ButtonBuilder().setCustomId(`mail:done:${entry.id}`).setLabel('Handled').setEmoji('✅').setStyle(ButtonStyle.Success),
    hideButton(entry.id),
  );
  return { content, components: [row] };
}

export function createMailViews({ store, enqueueAndWait, acknowledge, propose, renderReply, poll, guildId, channelId }) {
  async function handle(interaction) {
    const [, action, id] = interaction.customId.split(':');
    if (action === 'hide') {
      if (ID.test(id ?? '')) store.update(id, { hidden: true });
      await interaction.deferUpdate().catch(() => {});
      await interaction.message?.delete().catch(() => {});
      return;
    }
    const entry = ID.test(id ?? '') ? store.get(id) : null;
    if (!entry) {
      await interaction.reply({ content: '⚠️ This email is no longer cached (7-day retention). Open it in Gmail.', flags: MessageFlags.Ephemeral });
      return;
    }
    if (action === 'more' || action === 'less') {
      await interaction.update(renderMailCard(entry, { handled: entry.handled ?? null, expanded: action === 'more' }));
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    try {
      if (action === 'reply') {
        const numbers = consignmentsIn(entry);
        if (numbers.length !== 1) { await interaction.editReply('⚠️ Exactly one parcel number is required — use `/reply`.'); return; }
        const result = await enqueueAndWait({ command: COMMANDS.FIND, args: { conId: numbers[0] }, requestedBy: interaction.user.id });
        await acknowledge(interaction, result);
        if (!result.parcel) { await interaction.editReply(`⚠️ ${result.summary || 'Parcel not found'}`); return; }
        await interaction.editReply(renderReply(await propose({ parcel: result.parcel, query: numbers[0], text: entry.text ?? '' }), result.parcel));
        return;
      }
      if (action === 'done') {
        const result = await enqueueAndWait({ command: COMMANDS.MAIL_MARK, args: { messageId: entry.id }, requestedBy: interaction.user.id },
          { timeoutMs: 90_000 });
        await acknowledge(interaction, result);
        if (result.status !== 'done') { await interaction.editReply(`⚠️ ${result.summary || 'Label not added'}`); return; }
        const handled = Date.now();
        store.update(entry.id, { handled });
        await interaction.message?.edit(renderMailCard(entry, { handled })).catch(() => {});
        await interaction.editReply('✅ Added the **AI-Read** label in Gmail.');
      }
    } catch (error) {
      await interaction.editReply(`⚠️ ${safeErrorMessage(error, 'Operation failed')}`).catch(() => {});
    }
  }

  async function command(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await poll().catch(() => {});
    const open = store.open().slice(0, 10);
    if (!open.length) { await interaction.editReply('📭 No unprocessed emails.'); return; }
    const rows = open.map(entry => `• **${senderName(entry.from).slice(0, 40)}** — ${line(entry.subject).slice(0, 70) || '(no subject)'}`
      + (entry.postedId ? ` · [↗](https://discord.com/channels/${guildId}/${channelId}/${entry.postedId})` : ''));
    await interaction.editReply([`📬 **Unprocessed emails: ${store.open().length}**`, '', ...rows].join('\n').slice(0, 1990));
  }

  return { handle, command };
}
