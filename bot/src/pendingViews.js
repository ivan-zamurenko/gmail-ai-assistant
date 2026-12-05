import { validatePendingReviewSnapshot } from '../../shared/pendingReviewSnapshot.js';
import { AttachmentBuilder, MessageFlags } from 'discord.js';

const reasons = {
  'repeated-cad-days':'CAD у кілька різних днів',
  'previous-day-pending':'Залишилася з попереднього дня',
  'returned-after-attempt':'Повернулася після спроби доставки',
  'delivery-constraint-conflicts-with-ofd':'OFD суперечить утриманню або майбутній даті',
  'current-ofd':'Зараз на доставці',
  'stale-ofd':'Старий OFD — перевір актуальний стан',
  'goods-held-scan':'Утримання за останнім сканом',
  'confirmed-hold':'Підтверджене утримання',
  'agreed-future-date':'Погоджена майбутня доставка',
  'unverified-delivery-constraint':'Потрібно перевірити Notes / домовленості',
  'depot-return-unconfirmed':'Повернення в депо не підтверджено',
  'depot-location-unconfirmed':'Місцеперебування не підтверджено',
  'movement-after-delivery':'Є рух після Delivered — перевір історію',
  'unknown-latest-scan':'Невідомий останній скан',
  'conflicting-scans':'Суперечливі скани',
  'latest-scan-other-depot':'Останній скан в іншому депо',
  'local-cad-missing':'CAD нашого депо відсутній',
  'aggregate-status-needs-review':'Потрібно перевірити поточний статус',
  'source-unavailable':'Не вдалося прочитати історію',
  'invalid-scan-evidence':'Некоректна або неоднозначна дата/історія',
  'invalid-scan-identity':'Невизначена фізична посилка в історії',
  'missing-parcel-history':'Історія фізичної посилки відсутня',
  'missing-or-invalid-history':'Історія недоступна або завелика',
  'invalid-review-context':'Не вдалося перевірити контекст',
};
const labels = {attention:'🔴 Важлива',review:'⚠️ Перевірити',on_delivery:'🚚 На доставці',waiting:'⏳ Очікує'};
const safeText = value => String(value ?? '').replace(/[\r\n\t]/g,' ').replace(/([\\`*_~|>])/g,'\\$1').slice(0,100);

export function pendingReviewPayload(result) {
  if (result?.status !== 'done') {
    const failures = {
      PENDING_REVIEW_DEPOT:'Не вдалося однозначно визначити активне депо або почати перевірку на Dashboard.',
      PENDING_REVIEW_LINK:'Не знайдено обидва посилання Pending → My Depot. Онови Dashboard.',
      PENDING_REVIEW_LIST:'Не вдалося прочитати списки Pending → My Depot. Перевір активну сесію depot.',
      PENDING_REVIEW_HISTORY:'Не вдалося завершити перевірку історії посилок.',
    };
    const detail = Object.hasOwn(failures,result?.summary ?? '')
      ? `${failures[result.summary]} Код: ${result.summary}.`
      : 'Перевір авторизовану вкладку Dashboard та версію розширення.';
    return {content:`⚠️ Pending review не виконано. ${detail}`,allowedMentions:{parse:[]}};
  }
  const review = validatePendingReviewSnapshot(result.parcel?.pendingReview);
  const lines = review.rows.map(row => {
    if (!/^\d{9}$/.test(row.consNumber ?? '') || !(row.parcel === null || /^[1-9]\d{0,5}$/.test(row.parcel ?? ''))
        || !Object.hasOwn(labels,row.category) || !Object.hasOwn(reasons,row.reason)) throw new Error('Pending review result unavailable');
    const cadDates = Array.isArray(row.cadDates) && row.cadDates.every(date => /^\d{4}-\d{2}-\d{2}$/.test(date)) ? row.cadDates.join(', ') : '';
    const lastDate = /^\d{4}-\d{2}-\d{2}$/.test(row.latest?.date ?? '') ? row.latest.date : 'невідомо';
    const lastTime = /^\d{2}:\d{2}:\d{2}$/.test(row.latest?.time ?? '') ? row.latest.time : '';
    const lastType = safeText(row.latest?.type || 'невідомо');
    return `${labels[row.category]} | ${row.consNumber} · Parcel ${row.parcel ?? '?'} | ${reasons[row.reason]}\nCAD: ${cadDates || 'невідомо'} · Остання подія: ${lastType} · ${lastDate} ${lastTime}`;
  });
  const checkedAt = /^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$/.test(review.checkedAt ?? '') ? review.checkedAt : 'невідомо';
  const summary = `📋 Pending review\nПеревірено о ${checkedAt} (UTC)\nПеревірено відправлень: ${review.processed}/${review.total}`
    + `\n🔴 Важливі: ${review.counts.attention} · ⚠️ Перевірити: ${review.counts.review}`
    + `\n🚚 На доставці: ${review.counts.on_delivery} · ⏳ Очікують: ${review.counts.waiting}`
    + `\nНові: ${review.counts.ordinary} · Доставлені: ${review.counts.delivered}`
    + (review.unchecked || review.failed || review.omitted ? `\n⚠️ Неповний результат: не перевірено відправлень ${review.unchecked}; помилок читання ${review.failed}; не показано знахідок ${review.omitted}.` : '')
    + '\nДати доставки не змінено. Задачі не створено.';
  const preview = lines.slice(0,4).join('\n\n');
  const report = `${summary}\n\n${lines.join('\n\n')}`;
  return {content:summary+(preview ? '\n\n'+preview.slice(0,1100) : ''),allowedMentions:{parse:[]},
    files:lines.length ? [new AttachmentBuilder(Buffer.from(report,'utf8'),{name:'pending-review.txt'})] : []};
}

export function createPendingViews({enqueueAndWait,acknowledge,onReviewed=async()=>{}}) {
  async function deliver(result,interaction) {
    const payload=pendingReviewPayload(result);
    if(result?.status==='done') {
      const review=validatePendingReviewSnapshot(result.parcel?.pendingReview);
      await onReviewed({at:review.checkedAt,complete:!review.unchecked && !review.failed && !review.omitted}).catch(()=>{});
    }
    await interaction.editReply(payload);
    await acknowledge(interaction,result);
  }
  return {
    deliver,
    async command(interaction, action = interaction.options.getSubcommand()) {
      if (action !== 'review') return;
      if (!interaction.deferred) await interaction.deferReply({flags:MessageFlags.Ephemeral});
      try {
        const result = await enqueueAndWait({command:'pending_review',args:{reviewVersion:1},requestedBy:interaction.user.id,guildId:interaction.guildId}, {timeoutMs:5*60_000});
        await deliver(result,interaction);
      } catch (error) {
        if(error?.code==='CLIENT_NOT_READY'){await interaction.editReply(error.message);return;}
        await interaction.editReply({content:'⚠️ Результат перевірки недоступний. Перевір /result — команда не буде повторена автоматично.',allowedMentions:{parse:[]}});
      }
    },
  };
}
