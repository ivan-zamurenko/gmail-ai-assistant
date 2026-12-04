import { normEircode } from './geo.js';
/** Private, short-lived presentation snapshots. Format clicks never enqueue depot work. */
import { randomUUID } from 'node:crypto';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { renderDriverReport, prepareDriverReportMedia, reportDetails, reportFileStem, effectiveEircode } from './driverReport.js';

const SESSION_TTL_MS = 14 * 60_000, MAX_SESSIONS = 16;
async function pdfPayload(parcel, options) {
  const { composeReportPdf } = await import('./reportPdf.js');
  const { AttachmentBuilder } = await import('discord.js');
  return { content: '📄 Driver report · PDF', files: [new AttachmentBuilder(await composeReportPdf(parcel.report, options), { name: `${reportFileStem(parcel.report, options.generatedAt)}.pdf` })], allowedMentions: { parse: [] } };
}
export function createReportViews({ apiKey = '', now = Date.now, prepareMedia = prepareDriverReportMedia,
  renderImage = renderDriverReport, renderPdf = pdfPayload, lookupDriver, addTask } = {}) {
  const sessions = new Map();
  const drop = id => { clearTimeout(sessions.get(id)?.timer); sessions.delete(id); };
  const sweep = () => { for (const [id, state] of sessions) if (now() >= state.expires) drop(id); };
  const alternatives = (id, format) => [new ActionRowBuilder().addComponents(
    ...(format !== 'pdf' ? [new ButtonBuilder().setCustomId(`report:format:${id}:pdf`).setLabel('📄 PDF').setStyle(ButtonStyle.Primary)] : []),
    ...(format !== 'image' ? [new ButtonBuilder().setCustomId(`report:format:${id}:image`).setLabel('🖼 Картинка + текст').setStyle(ButtonStyle.Secondary)] : []),
    new ButtonBuilder().setCustomId(`report:format:${id}:address`).setLabel('📍 Змінити Eircode').setStyle(ButtonStyle.Secondary),
  )];
  async function renderFormat(id,state,format) {
    const options = { eircode:state.eircode, apiKey, generatedAt:new Date(now()) };
    if (!state.media) state.media = await prepareMedia(state.parcel,options);
    const payload = await (format === 'pdf' ? renderPdf : renderImage)(state.parcel,{...options,media:state.media});
    if (now() >= state.expires || sessions.get(id) !== state) throw new Error('Report expired');
    return {...payload,...(state.direct ? {components:alternatives(id,format)} : {})};
  }
  return {
    async open(parcel, interaction, options = {}) {
      if (parcel.report?.state !== 'ready') return renderDriverReport(parcel, options);
      if (Buffer.byteLength(JSON.stringify(parcel), 'utf8') > 1024 * 1024) throw new Error('Report too large');
      sweep();
      while (sessions.size >= MAX_SESSIONS) drop(sessions.keys().next().value);
      const id = randomUUID();
      const created = Number.isFinite(interaction.createdTimestamp) ? interaction.createdTimestamp : now();
      const state = { parcel: globalThis.structuredClone(parcel), eircode: options.eircode,
        owner: interaction.user.id, guild: interaction.guildId, channel: interaction.channelId,
        expires: Math.min(now(), created) + SESSION_TTL_MS, busy: false, media: null, direct:options.defaultFormat === 'pdf' };
      sessions.set(id, state);
      state.timer = setTimeout(() => drop(id), Math.max(0, state.expires - now())); state.timer.unref?.();
      if (parcel.report.version === 1 && ['Delivered','Carded'].includes(parcel.report.event?.type)
          && !effectiveEircode(parcel.report,options.eircode)) {
        state.direct=true;
        return {content:'📍 У даних посилки немає коректного Eircode для доставки. Натисни «Вказати Eircode» — підготую PDF із уже отриманих даних.',
          files:[],embeds:[],attachments:[],allowedMentions:{parse:[]},components:[new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`report:format:${id}:address`).setLabel('📍 Вказати Eircode').setStyle(ButtonStyle.Primary))]};
      }
      if (state.direct) {
        state.busy=true;
        try {return await renderFormat(id,state,'pdf');}
        catch {
          if(now()>=state.expires || sessions.get(id)!==state)throw new Error('Report expired');
          return {content:'⚠️ PDF не вдалося підготувати. Спробуй ще раз або обери картинку з текстом.',
            files:[],embeds:[],attachments:[],allowedMentions:{parse:[]},components:alternatives(id,null)};
        } finally {state.busy=false;}
      }
      const data = reportDetails(parcel.report, options);
      const clip = value => value.length > 900 ? `${value.slice(0, 897)}…` : value;
      const embed = new EmbedBuilder().setColor(0x5865f2).setTitle('📦 Parcel recovery & redelivery')
        .setDescription(`**Consignment:** ${data.consNumber} · **Parcel:** ${data.parcel}`)
        .addFields(
          { name: data.attempted ? '📍 Attempted delivery' : '📍 Delivery recorded', value: `${data.date} · ${data.time}\n\u200b` },
          { name: '🏠 Deliver to', value: clip([data.contact, data.company !== data.contact ? data.company : '', ...data.address,
            `Eircode: ${data.destination}`, data.mobile ? `Phone: ${data.mobile}` : ''].filter(Boolean).join('\n')) },
        ).setFooter({ text: 'Choose a format to share with the driver.' });
      if (lookupDriver) {
        let driver = null, unavailable = false;
        try { driver = await lookupDriver(parcel.report.event); } catch { unavailable = true; }
        const route = /^[A-Za-z0-9]{1,6}$/.test(parcel.report.event?.route ?? '') ? parcel.report.event.route : 'Not recorded';
        embed.addFields({ name:'Route / assigned driver', value:`Route: ${route}\n${unavailable ? 'Driver lookup unavailable' : driver ? `Assigned driver: ${driver}` : 'Driver not recorded'}` });
      }
      const button = (format, label, style) => new ButtonBuilder().setCustomId(`report:format:${id}:${format}`).setLabel(label).setStyle(style);
      return { content: '', embeds: [embed], files: [], attachments: [], allowedMentions: { parse: [] }, components: [new ActionRowBuilder().addComponents(
        button('pdf', '📄 PDF report', ButtonStyle.Primary), button('image', '📷 Image + text', ButtonStyle.Secondary),
        ...(addTask ? [button('task', '‼️ Додати задачу', ButtonStyle.Success)] : []))] };
    },
    async handle(interaction) {
      sweep();
      const match = /^report:format:([a-f0-9-]{36}):(pdf|image|task|address)$/.exec(interaction.customId ?? '');
      const addressForm = interaction.isModalSubmit?.() && /^report:address:([a-f0-9-]{36}):([a-f0-9-]{36})$/.exec(interaction.customId ?? '');
      const sessionId = match?.[1] ?? addressForm?.[1];
      const state = sessions.get(sessionId);
      if (!state || state.owner !== interaction.user?.id || state.guild !== interaction.guildId || state.channel !== interaction.channelId
          || !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        await interaction.reply({ content: 'Report view expired or unavailable. Use /report again.', flags: MessageFlags.Ephemeral }); return;
      }
      if (state.busy) {
        await interaction.reply({ content: 'A report is being prepared. Please wait.', flags: MessageFlags.Ephemeral }); return;
      }
      if(match?.[2]==='address' && state.direct) {
        const formId=randomUUID();state.addressFormId=formId;
        const input=new TextInputBuilder().setCustomId('eircode').setLabel('Новий Eircode (лише для цього звіту)')
          .setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(8);
        if(state.eircode)input.setValue(state.eircode);
        await interaction.showModal(new ModalBuilder().setCustomId(`report:address:${sessionId}:${formId}`)
          .setTitle('Адреса доставки у звіті').addComponents(new ActionRowBuilder().addComponents(input)));
        return;
      }
      if(addressForm) {
        const eircode=normEircode(interaction.fields.getTextInputValue('eircode'));
        if(!state.direct || state.addressFormId!==addressForm[2] || !eircode) {
          await interaction.reply({content:'Некоректний Eircode або форма вже недоступна.',flags:MessageFlags.Ephemeral});return;
        }
        state.addressFormId=null;state.eircode=eircode;state.media=null;
      }
      state.busy = true;
      try {
        if (match?.[2] === 'task' && addTask) { await addTask(state.parcel, interaction, { eircode: state.eircode }); return; }
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });
        const payload = await renderFormat(sessionId,state,addressForm ? 'pdf' : match[2]);
        await interaction.editReply(payload);
      } catch {
        console.warn('[report] FORMAT_UNAVAILABLE');
        try { await interaction.editReply({ content: 'Unable to prepare this format. Try Image + text, or use /report if the view expired.', files: [], attachments: [], embeds: [],
          components:state.direct && now()<state.expires && sessions.get(sessionId)===state ? alternatives(sessionId,null) : [] }); }
        catch { console.warn('[report] FORMAT_NOTICE_FAILED'); }
      } finally { state.busy = false; }
    },
    close() { for (const id of sessions.keys()) drop(id); },
  };
}
