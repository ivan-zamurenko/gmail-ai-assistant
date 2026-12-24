import { validatePendingReviewSnapshot } from '../../shared/pendingReviewSnapshot.js';
import { AttachmentBuilder, MessageFlags } from 'discord.js';

const reasons = {
  'missing-cad-after-return':'Missing CAD after return — locate and verify parcel',
  'within-48-hours':'First CAD at this depot was 48 hours ago or less',
  'under-72-hours':'Less than 72 hours in the current depot stay',
  'repeated-cad-days':'CAD scans on multiple days',
  'previous-day-pending':'Still pending from a previous day',
  'returned-after-attempt':'Returned after a delivery attempt',
  'delivery-constraint-conflicts-with-ofd':'OFD conflicts with a hold or future delivery date',
  'current-ofd':'Currently out for delivery',
  'stale-ofd':'Old OFD scan — check the current status',
  'goods-held-scan':'Latest scan indicates a hold',
  'confirmed-hold':'Confirmed hold',
  'agreed-future-date':'Agreed future delivery',
  'unverified-delivery-constraint':'Check notes / delivery arrangements',
  'depot-return-unconfirmed':'Return to depot not confirmed',
  'depot-location-unconfirmed':'Location not confirmed',
  'movement-after-delivery':'Movement after Delivered — check history',
  'unknown-latest-scan':'Unknown latest scan',
  'conflicting-scans':'Conflicting scans',
  'latest-scan-other-depot':'Latest scan is at another depot',
  'local-cad-missing':'No CAD scan at our depot',
  'aggregate-status-needs-review':'Check the current status',
  'source-unavailable':'Unable to read scan history',
  'invalid-scan-evidence':'Invalid or ambiguous date / history',
  'invalid-scan-identity':'Physical parcel identity is unclear in scan history',
  'missing-parcel-history':'No history for this physical parcel',
  'missing-or-invalid-history':'History unavailable or too large',
  'invalid-review-context':'Unable to verify review context',
};
const labels = {attention:'🔴 Priority',review:'⚠️ Review',on_delivery:'🚚 Out for delivery',waiting:'⏳ Waiting'};
const safeText = value => String(value ?? '').replace(/[\r\n\t]/g,' ').replace(/([\\`*_~|>])/g,'\\$1').slice(0,100);

export function pendingReviewPayload(result) {
  if (result?.status !== 'done') {
    const failures = {
      PENDING_REVIEW_DEPOT:'Unable to identify one active depot or start the review from Dashboard.',
      PENDING_REVIEW_LINK:'The ordinary Pending → My Depot link could not be found. Refresh Dashboard.',
      PENDING_REVIEW_LIST:'Unable to read Pending → My Depot lists. Check your active depot session.',
      PENDING_REVIEW_HISTORY:'Unable to finish reviewing parcel history.',
    };
    const detail = Object.hasOwn(failures,result?.summary ?? '')
      ? `${failures[result.summary]} Code: ${result.summary}.`
      : 'Check the signed-in Dashboard tab and extension version.';
    return {content:`⚠️ Pending review failed. ${detail}`,allowedMentions:{parse:[]}};
  }
  const review = validatePendingReviewSnapshot(result.parcel?.pendingReview);
  const lines = review.rows.map(row => {
    if (!/^\d{9}$/.test(row.consNumber ?? '') || !(row.parcel === null || /^[1-9]\d{0,5}$/.test(row.parcel ?? ''))
        || !Object.hasOwn(labels,row.category) || !Object.hasOwn(reasons,row.reason)) throw new Error('Pending review result unavailable');
    const cadDates = Array.isArray(row.cadDates) && row.cadDates.every(date => /^\d{4}-\d{2}-\d{2}$/.test(date)) ? row.cadDates.join(', ') : '';
    const lastDate = /^\d{4}-\d{2}-\d{2}$/.test(row.latest?.date ?? '') ? row.latest.date : 'unknown';
    const lastTime = /^\d{2}:\d{2}:\d{2}$/.test(row.latest?.time ?? '') ? row.latest.time : '';
    const lastType = safeText(row.latest?.type || 'unknown');
    return `${row.cadAlert?'🔴 Missing CAD':labels[row.category]} | ${row.consNumber} · Parcel ${row.parcel ?? '?'} | ${reasons[row.reason]}\nCAD: ${cadDates || 'unknown'} · Latest event: ${lastType} · ${lastDate} ${lastTime}`;
  });
  const checkedAt = /^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/.test(review.checkedAt ?? '') ? review.checkedAt : 'unknown';
  const summary = `📋 Pending review\nChecked at ${checkedAt} (UTC)\nConsignments checked: ${review.processed}/${review.total}`
    + `\n🔴 Priority: ${review.counts.attention} · ⚠️ Review: ${review.counts.review}`
    + `\n🚚 Out for delivery: ${review.counts.on_delivery} · ⏳ Waiting: ${review.counts.waiting}`
    + `\nNew arrivals: ${review.counts.ordinary} · Delivered: ${review.counts.delivered}`
    + (review.unchecked || review.failed || review.omitted ? `\n⚠️ Partial result: unchecked consignments ${review.unchecked}; read errors ${review.failed}; findings omitted ${review.omitted}.` : '')
    + '\nDelivery dates unchanged. No tasks created.';
  const preview = lines.slice(0,4).join('\n\n');
  const report = `${summary}\n\n${lines.join('\n\n')}`;
  return {content:summary+(preview ? '\n\n'+preview.slice(0,1100) : ''),allowedMentions:{parse:[]},
    files:lines.length ? [new AttachmentBuilder(Buffer.from(report,'utf8'),{name:'pending-review.txt'})] : []};
}

export function createPendingViews({enqueueAndWait,acknowledge,onReviewed=async()=>{},board=null}) {
  async function deliver(result,interaction) {
    let payload=pendingReviewPayload(result);
    if(result?.status==='done' && board){
      const link=await board.publish(result,{requestedBy:interaction.user.id,guildId:interaction.guildId});
      payload={content:`✅ Pending review updated: ${link}`,allowedMentions:{parse:[]}};
    }
    if(result?.status==='done') {
      const review=validatePendingReviewSnapshot(result.parcel?.pendingReview);
      await onReviewed({at:review.checkedAt,complete:!review.unchecked && !review.failed && !review.omitted}).catch(()=>{});
    }
    await interaction.editReply(payload);
    await acknowledge(interaction,result);
    return result.status==='done';
  }
  return {
    deliver,
    async command(interaction, action = interaction.options.getSubcommand()) {
      if (action !== 'review') return;
      if (!interaction.deferred) await interaction.deferReply({flags:MessageFlags.Ephemeral});
      try {
        try{await board?.preflight();}catch{
          await interaction.editReply('⚠️ Pending channel unavailable. A private pending-📦 text channel with bot view/send/history/embed/attachment permissions is required. Review has not started.');return;
        }
        const result = await enqueueAndWait({command:'pending_review',args:{reviewVersion:1},requestedBy:interaction.user.id,guildId:interaction.guildId}, {timeoutMs:5*60_000});
        return await deliver(result,interaction);
      } catch (error) {
        if(error?.code==='CLIENT_NOT_READY'){await interaction.editReply(error.message);return;}
        await interaction.editReply({content:'⚠️ Review result unavailable. Check /result — the command will not run again automatically.',allowedMentions:{parse:[]}});
      }
    },
  };
}
