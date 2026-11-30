/** Driver-facing presentation; pure text with optional bounded Maps enrichment. */
import { AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } from 'discord.js';
import { fileURLToPath, URL, URLSearchParams } from 'node:url';
import { normEircode, geocode, mapImage } from './geo.js';
import { composeReportImage } from './reportImage.js';

const PLACEHOLDER = fileURLToPath(new URL('../assets/pod-unavailable.png', import.meta.url));
const clean = value => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, ' ')
  .replace(/[`*~<>[\]\\]/g, "'").replace(/@(everyone|here)\b/gi, '＠$1').trim() : '';
const point = value => value && Number.isFinite(value.lat) && Math.abs(value.lat) <= 90
  && Number.isFinite(value.lng) && Math.abs(value.lng) <= 180 ? `${value.lat},${value.lng}` : null;
const maps = (path, args) => `https://www.google.com/maps/${path}/?${new URLSearchParams({ api: '1', ...args })}`;
const button = (id, label) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary);

export async function renderDriverReport(parcel, { resultId, offset = 0, eircode, apiKey, media, generatedAt = new Date() } = {}) {
  const report = parcel?.report;
  if (report?.version !== 1) throw new Error('Unsupported driver report');
  const common = { allowedMentions: { parse: [] }, flags: MessageFlags.SuppressEmbeds };
  if (report.state === 'choose') {
    if (!/^[A-Za-z0-9-]{1,80}$/.test(resultId ?? '') || !Array.isArray(report.candidates)
        || report.candidates.length > 25 || !report.candidates.length) throw new Error('Report selection unavailable');
    offset = Math.max(0, Math.min(Math.floor(offset / 4) * 4, Math.floor((report.candidates.length - 1) / 4) * 4));
    const components = report.candidates.slice(offset, offset + 4).map((event, index) => new ActionRowBuilder().addComponents(
      button(`report:select:${resultId}:${offset + index}`, `Parcel ${clean(event.parcel)} · ${clean(event.type)} · ${clean(event.date)} ${clean(event.time)}`.slice(0, 80)),
    ));
    const navigationRow = new ActionRowBuilder();
    if (offset > 0) navigationRow.addComponents(button(`report:page:${resultId}:${offset - 4}`, 'Previous'));
    if (offset + 4 < report.candidates.length) navigationRow.addComponents(button(`report:page:${resultId}:${offset + 4}`, 'Next'));
    if (navigationRow.components.length) components.push(navigationRow);
    return { ...common, content: 'Choose the parcel and recorded delivery event for the driver report.', components };
  }
  if (report.state !== 'ready') throw new Error('Driver report unavailable');
  const destination = effectiveEircode(report, eircode);
  if (!destination) return { ...common,
    content: `Destination Eircode is missing or invalid. Run /report con_id:${clean(report.consNumber)} eircode:<correct Eircode>.`, components: [] };
  const stem = reportFileStem(report, generatedAt);
  const text = buildDriverReportText(report, { eircode });
  const { map, pod } = media ?? await prepareDriverReportMedia(parcel, { eircode, apiKey });
  let image;
  try {
    image = new AttachmentBuilder(await composeReportImage({ map, pod }), { name: `${stem}.jpg` });
  } catch {
    console.warn('[report] IMAGE_COMPOSITION_UNAVAILABLE');
    image = new AttachmentBuilder(PLACEHOLDER, { name: `${stem}.png` });
  }
  const files = [image];
  if (text.length > 1900) files.push(new AttachmentBuilder(Buffer.from(text), { name: `${stem}.txt` }));
  return { ...common, content: text.length <= 1900 ? text : 'Driver report attached as text to preserve the complete address and links.', files, components: [] };

}

/** A manual value wins; invalid explicit input never silently falls back. */
export function effectiveEircode(report, override) {
  return normEircode(override === undefined ? report?.address?.postCode : override);
}

/** Pure driver text, without operator-only notes or provider state. */
export function buildDriverReportText(report, { eircode } = {}) {
  if (report.state !== 'ready') throw new Error('Driver report unavailable');
  const event = report.event ?? {};
  if (!['Delivered', 'Carded'].includes(event.type)) throw new Error('Unsupported report event');
  const destination = effectiveEircode(report, eircode);
  if (!destination) throw new Error('Correct destination Eircode required');
  const recipientAddress = report.address ?? {};
  const attempted = event.type === 'Carded';
  const gps = point(event.coords);
  const address = [...(Array.isArray(recipientAddress.lines) ? recipientAddress.lines : []), recipientAddress.town, recipientAddress.county].filter(value => typeof value === 'string' && value.trim());
  const navigate = destination => maps('dir', { destination, travelmode: 'driving', dir_action: 'navigate' });
  const lines = [
    'Parcel recovery & redelivery',
    `Consignment: ${clean(report.consNumber)} · Parcel ${clean(event.parcel)}`, '',
    attempted ? '📦 Attempted delivery' : '📦 Delivery recorded',
    `${attempted ? 'Attempted' : 'Delivered'}: ${clean(event.date)} ${clean(event.time)}`,
    ...(!attempted && event.signature ? [`Signed for by: ${clean(event.signature)}`] : []),
    ...(attempted ? ['Parcel not confirmed at this location.'] : []),
    ...(gps ? ['', `👉 Navigate to ${attempted ? 'attempted delivery' : 'collection'} point:`, navigate(gps)] : ['Location unavailable']), '',
    '🏠 Deliver to',
    ...[...new Set([recipientAddress.contact, recipientAddress.company].filter(Boolean)), ...address].filter(Boolean).map(clean),
    `Eircode: ${destination}`,
    ...(recipientAddress.mobile ? [`Phone: ${clean(recipientAddress.mobile)}`] : []),
    ...(recipientAddress.truncated ? ['Address incomplete; verify before redelivery.'] : []),
    '', '👉 Navigate to delivery address:', navigate(destination),
  ];
  return lines.join('\n');
}

/** Optional media is fetched once per private report snapshot, not per output format. */
export async function prepareDriverReportMedia(parcel, { eircode, apiKey } = {}) {
  const report = parcel.report;
  const destination = effectiveEircode(report, eircode);
  const body = parcel.pod?.body;
  const pod = typeof body === 'string' && body.length <= 700000 && /^[A-Za-z0-9+/=]+$/.test(body)
    ? Buffer.from(body, 'base64') : undefined;
  let map;
  if (point(report.event?.coords) && typeof apiKey === 'string' && apiKey.trim()) {
    try {
      const target = await geocode(destination, apiKey);
      map = target ? await mapImage(report.event.coords, target, apiKey) : null;
    } catch { console.warn('[report] MAP_UNAVAILABLE'); }
  }
  return { map, pod };
}

/** One normalized presentation model for the picker and PDF. No guessed contact data. */
export function reportDetails(report, { eircode } = {}) {
  if (report?.version !== 1 || report.state !== 'ready' || !['Delivered', 'Carded'].includes(report.event?.type)) throw new Error('Report unavailable');
  const destination = effectiveEircode(report, eircode);
  if (!destination) throw new Error('Correct destination Eircode required');
  const recipientAddress = report.address ?? {}, event = report.event;
  const navigate = target => maps('dir', { destination: target, travelmode: 'driving', dir_action: 'navigate' });
  const gps = point(event.coords);
  return {
    consNumber: clean(report.consNumber), parcel: clean(event.parcel), attempted: event.type === 'Carded',
    date: clean(event.date), time: clean(event.time), signature: clean(event.signature),
    contact: clean(recipientAddress.contact), company: clean(recipientAddress.company), mobile: clean(recipientAddress.mobile),
    address: [...(Array.isArray(recipientAddress.lines) ? recipientAddress.lines : []), recipientAddress.town, recipientAddress.county].map(clean).filter(Boolean),
    incomplete: recipientAddress.truncated === true, destination,
    pointUrl: gps ? navigate(gps) : null, destinationUrl: navigate(destination),
  };
}


/** Filesystem-safe identifier and generation time, independent of the host timezone. */
export function reportFileStem(report, generatedAt = new Date()) {
  const id = String(report?.consNumber ?? '').trim();
  const safeId = /^[A-Za-z0-9-]{1,80}$/.test(id) ? id : 'unknown';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Dublin', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(generatedAt).map(({ type, value }) => [type, value]));
  return `${safeId}_${parts.year}-${parts.month}-${parts.day}_${parts.hour}${parts.minute}${parts.second}`;
}
