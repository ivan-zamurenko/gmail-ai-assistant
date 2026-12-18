import { countSenderStatuses, senderCategory, SENDER_CATEGORIES } from '../../shared/senderStatus.js';

export const SENDER_PAGE_SIZE = 10;
export const SENDER_MARKER = 'DPD sender list';
const categoryLabels = {
  errors:'⚠️ Read errors', all:'📋 All', ofd:'🚚 Out for delivery', delivered:'✅ Delivered', failed:'❌ Failed',
  depot:'📦 At depot', cancelled:'⛔ Cancelled', other:'❔ Other',
};
const statusLabels = {
  CAD:'📦 At depot', Delivered:'✅ Delivered', 'Out for delivery':'🚚 OFD',
  Carded:'❌ Carded', 'Incorrect Address':'❌ Incorrect address', 'Failed Delivery':'❌ Failed',
  'Returned to depot':'↩️ Returned to depot', Cancelled:'⛔ Cancelled', Other:'❔ Other scan',
};
const escapeText = text => String(text).replace(/([\\`*_~|>])/g,'\\$1');
const timestamp = (value, format = 'f') => `<t:${Math.floor(Date.parse(value)/1000)}:${format}>`;

export function selectSenderPage(group, category = 'all', page = 0) {
  if (![...SENDER_CATEGORIES,'errors'].includes(category) || !Number.isInteger(page) || page < 0) throw new Error('Invalid sender filter');
  const matching = category === 'errors' ? (group.readErrors ?? []).map((consNumber,index)=>({row:{consNumber},index})) : group.rows.map((row,index) => ({row,index}))
    .filter(({row}) => category === 'all' || senderCategory(row.status) === category);
  const pages = Math.max(1,Math.ceil(matching.length/SENDER_PAGE_SIZE));
  if (page >= pages) throw new Error('Invalid sender page');
  return {items:matching.slice(page*SENDER_PAGE_SIZE,(page+1)*SENDER_PAGE_SIZE),pages,total:matching.length};
}

function categoryButtons(counts, customId, selected) {
  const button = category => ({type:2,style:category === selected ? 1 : 2,
    label:`${categoryLabels[category]} · ${counts[category]}`,custom_id:customId(category)});
  const errorButtons = counts.errors ? [button('errors')] : [];
  return [
    {type:1,components:['ofd','delivered','failed','depot'].map(button)},
    {type:1,components:[...['all','cancelled','other'].map(button),...errorButtons]},
  ];
}

export function senderListPayload({sender,group,checkedAt,depot,token,revision,expiresAt}) {
  const counts = {...countSenderStatuses(group.rows),errors:group.failed};
  const partial = group.failed+group.unchecked;
  const description = [
    '**Parcel status**',
    '',
    `🚚 Out for delivery: **${counts.ofd}**`,
    `✅ Delivered: **${counts.delivered}**`,
    `❌ Failed: **${counts.failed}**`,
    `📦 At depot: **${counts.depot}**`,
    `⛔ Cancelled: **${counts.cancelled}**`,
    `❔ Other: **${counts.other}**`,
    '',
    '**Scan summary**',
    `Depot: **${depot}**`,
    `Confirmed local CAD: **${counts.all} parcels**`,
    `Consignments checked: **${group.processed}/${group.total}**`,
    ...(group.excluded ? [`Excluded — no confirmed local CAD: **${group.excluded} parcels**`] : []),
    ...(partial ? [`⚠️ **Partial result** — read errors: ${group.failed}; unchecked: ${group.unchecked}.`] : []),
    '',
    counts.all ? 'Choose a status below to open a compact private list.'
      : 'No parcels passed the local CAD check. This does not confirm that all deliveries are complete.',
  ].join('\n');
  const components = categoryButtons(counts,category => `senders:filter:${token}:${revision}:${category}`);
  components[1].components.push({type:2,style:2,label:'🔄 Refresh statuses',custom_id:`senders:refresh:${token}:${revision}:0`});
  components.push({type:1,components:[{type:2,style:2,label:'📄 Download DPD Report',custom_id:`senders:pdf:${token}:${revision}:0`}]});
  return {content:'',allowedMentions:{parse:[]},embeds:[{
    title:`${sender.category === 'food' ? '🥑' : '🏥'} ${sender.name} · ${sender.account}`,
    color:sender.category === 'food' ? 0x43A047 : 0xE53935,description,
    fields:[{name:'🕒 Snapshot',value:`${timestamp(checkedAt)}\nClears at ${timestamp(expiresAt,'t')}\n\nUse **Refresh statuses** to update.`}],
    footer:{text:`${SENDER_MARKER} · ${token}\nSnapshot, not live status. Parcel details are private.`},
  }],components};
}

export function senderParcelListPayload(entry, sessionId, category, page) {
  const {items,pages,total} = selectSenderPage(entry.group,category,page);
  const counts = {...countSenderStatuses(entry.group.rows),errors:entry.group.failed};
  const customId = (action,filter=category,targetPage=0) => `senders:view:${sessionId}:${action}:${filter}:${targetPage}`;
  const lines = items.map(({row}) => category === 'errors' ? `**${row.consNumber}** · ⚠️ Could not read scan history` : `**${row.consNumber}** · P${row.parcel} · ${statusLabels[row.status]}\n`
    + `${row.date.slice(5).split('-').reverse().join('/')} ${row.time.slice(0,5)} · Route **${escapeText(row.route || '—')}** · Bay ${escapeText(row.bay || '—')}`);
  const components = categoryButtons(counts,filter => customId('filter',filter),category);
  const missingErrorIds = category === 'errors' ? entry.group.failed-(entry.group.readErrors?.length ?? 0) : 0;
  if (missingErrorIds) lines.push(`⚠️ ${missingErrorIds} read error(s) have no saved number. Update the client and use **Refresh statuses**.`);
  if (category === 'errors') lines.push('Read errors are not failed deliveries. Status and physical parcel could not be confirmed.');
  if (items.length && category !== 'errors') components.push({type:1,components:[{
    type:3,custom_id:customId('open',category,page),placeholder:'🔎 Select a parcel — details / report',min_values:1,max_values:1,
    options:items.map(({row,index}) => ({label:`${row.consNumber} · Parcel ${row.parcel}`,
      description:`${statusLabels[row.status]} · Route ${row.route || '—'}`,value:String(index)})),
  }]});
  if (pages > 1) components.push({type:1,components:[
    {type:2,style:2,label:'← Back',custom_id:customId('page',category,page-1),disabled:page===0},
    {type:2,style:2,label:'Next →',custom_id:customId('page',category,page+1),disabled:page===pages-1},
  ]});
  return {content:'',allowedMentions:{parse:[]},embeds:[{
    title:`${entry.sender.category === 'food' ? '🥑' : '🏥'} ${entry.sender.name} · ${categoryLabels[category]} · ${category === 'errors' ? entry.group.failed : total}`,
    color:{failed:0xE53935,delivered:0x43A047,ofd:0x3498DB,depot:0xF1C40F}[category] ?? 0x5865F2,
    description:`**${categoryLabels[category]}**\n\n${lines.join('\n\n') || 'No parcels in this category.'}`,
    footer:{text:`Page ${page+1}/${pages} · Snapshot ${entry.checkedAt.slice(0,16).replace('T',' ')} UTC · private view`},
  }],components};
}
