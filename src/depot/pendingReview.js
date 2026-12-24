/** Read-only parcel policy. No depot IO, customer notes, persistence or rescheduling. */
export const PENDING_REVIEW_POLICY = 'IE-pending-review-2026-12-24.1';
const normalize = value => String(value ?? '').trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
const parcelIdentity = value => typeof value === 'string' && /^[1-9]\d{0,5}$/.test(value);
const depotIdentity = value => typeof value === 'string' && /^\d{1,4}$/.test(value);
const DAY_MS = 86_400_000;
const irishFormatter=new Intl.DateTimeFormat('en-GB', {
  timeZone:'Europe/Dublin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',
});
const operationalValue = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,23}$/.test(value) ? value : 'none';

function calendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === value ? value : null;
}

function irishClock(checkedAt) {
  if (typeof checkedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(checkedAt)
      || !calendarDate(checkedAt.slice(0,10))) return null;
  const instant = new Date(checkedAt);
  if (!Number.isFinite(instant.getTime()) || Number(checkedAt.slice(11,13)) > 23
      || Number(checkedAt.slice(14,16)) > 59 || Number(checkedAt.slice(17,19)) > 59) return null;
  const parts = irishFormatter.formatToParts(instant);
  const part = name => parts.find(datePart => datePart.type === name).value;
  return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}:${part('second')}`;
}

function scanKind(scan) {
  const type = normalize(scan.type);
  if (['cad','cad scan'].includes(type)) return 'cad';
  if (type === 'out for delivery') return 'ofd';
  if (type === 'delivered') return 'delivered';
  if (['return to depot','returned to depot'].includes(type)) return 'returned';
  if (['optimized for next day','optimised for next day'].includes(type)) return 'nextday';
  if (['carded','incorrect address','failed delivery'].includes(type)) return 'failed';
  if (type === 'pending') return 'pending';
  if (type === 'goods held') return 'held';
  if (type === 'nearest route assigned' && normalize(scan.route) === 'nearroute') return 'nearroute';
  // Cancelled OFD is not a verified depot-location event. Review it explicitly.
  return 'unknown';
}

function parseScan(scan, checkedStamp) {
  const dateMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(scan.date ?? '');
  const date = dateMatch && calendarDate(`${dateMatch[3]}-${dateMatch[2]}-${dateMatch[1]}`);
  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(scan.time ?? '');
  if (!date || !timeMatch || Number(timeMatch[1]) > 23 || Number(timeMatch[2]) > 59 || Number(timeMatch[3] ?? 0) > 59
      || typeof scan.type !== 'string' || !scan.type.trim() || scan.type.length > 120 || !depotIdentity(scan.depot)) return null;
  const time = `${timeMatch[1]}:${timeMatch[2]}:${timeMatch[3] ?? '00'}`;
  const stamp = `${date}T${time}`;
  if (stamp > checkedStamp) return null;
  // Depot provides Irish wall time without an offset. Only a unique instant is
  // evidence: reject the spring gap and autumn overlap instead of guessing.
  const wallMs=Date.parse(stamp+'Z');
  const instants=[wallMs,wallMs-3600000].filter(value=>irishClock(new Date(value).toISOString())===stamp);
  if(instants.length!==1)return null;
  return {type:scan.type.trim(),kind:scanKind(scan),date,time,stamp,instant:instants[0],depot:scan.depot,
    bay:operationalValue(scan.bay),sequence:operationalValue(scan.sequence)};
}

/**
 * Classify one exact physical parcel using the full consignment scan history.
 * status is only the consignment-level hint, never a substitute for parcel scans.
 * deliveryConstraint must be verified by the caller: none, held, scheduled(date)
 * or unknown. An arbitrary arrangedDate is not evidence of customer agreement.
 * checkedAt is an explicit UTC ISO instant; aging uses elapsed time from the earliest CAD at this depot, across all movement cycles.
 * Returns evidence, not an instruction to mutate depot or an automatic task.
 */
export function classifyPendingParcel(input = {}) {
  const {parcel,status,depot,scans,deliveryConstraint,checkedAt} = input ?? {};
  const checkedStamp = irishClock(checkedAt);
  const reviewDate = checkedStamp?.slice(0,10) ?? null;
  const evidence = {policyVersion:PENDING_REVIEW_POLICY,parcel:parcelIdentity(parcel) ? parcel : null,
    checkedAt:checkedStamp ? checkedAt : null,reviewDate,cadDates:[],waitingDays:null,latest:null,agreedDeliveryDate:null,
    bay:'none',sequence_for_today:'none',date_arrive:null,days_at_depot:null,Last_status_scan:'none',depotConfirmed:false,cadAlert:null};
  const result = (category,reason) => ({...evidence,category,reason});
  if (!checkedStamp || !parcelIdentity(parcel) || !depotIdentity(depot)) return result('review','invalid-review-context');
  if (!Array.isArray(scans) || !scans.length || scans.length > 10000) return result('review','missing-or-invalid-history');
  // Without an identity an event could belong to the requested parcel. Do not ignore it.
  if (scans.some(scan => !scan || (scan.parcel !== '0' && !parcelIdentity(scan.parcel)))) return result('review','invalid-scan-identity');
  const selected = scans.filter(scan => scan.parcel === parcel);
  if (!selected.length) return result('review','missing-parcel-history');
  const parsed = selected.map(scan => parseScan(scan,checkedStamp));
  if (parsed.some(scan => !scan)) return result('review','invalid-scan-evidence');
  parsed.sort((left,right) => left.stamp.localeCompare(right.stamp) || left.type.localeCompare(right.type) || left.depot.localeCompare(right.depot));
  const latest = parsed.at(-1);
  const lastStatus=parsed.findLast(scan=>!['nearest route','nearest route assigned'].includes(normalize(scan.type)));
  if(lastStatus) {
    evidence.latest = {type:lastStatus.type,date:lastStatus.date,time:lastStatus.time,depot:lastStatus.depot};
    evidence.Last_status_scan=lastStatus.type;
  }
  // Conflicts anywhere in the timeline can invalidate a claimed delivery/attempt cycle.
  const eventsByStamp = new Map();
  for (const scan of parsed) {
    const events = eventsByStamp.get(scan.stamp) ?? new Set();
    events.add(`${scan.kind}:${scan.depot}${scan.kind==='cad'?`:${scan.bay}:${scan.sequence}`:''}`); eventsByStamp.set(scan.stamp,events);
  }
  if ([...eventsByStamp.values()].some(events => events.size > 1)) {
    evidence.latest=null;evidence.Last_status_scan='none';
    return result('review','conflicting-scans');
  }
  // This is today's recorded CAD sequence, not a claim that the parcel still
  // occupies that position. Keep it even after a later delivery departure.
  const todayCad=parsed.findLast(scan=>scan.kind==='cad' && scan.depot===depot && scan.date===reviewDate);
  evidence.sequence_for_today=todayCad?.sequence ?? 'none';
  // Age and current location are independent: departures never reset the
  // first known local CAD, but must still invalidate stale presence evidence.
  const allLocalCads=parsed.filter(scan=>scan.kind==='cad' && scan.depot===depot);
  const firstCad=allLocalCads[0];
  evidence.cadDates=[...new Set(allLocalCads.map(scan=>scan.date))];
  if(firstCad) {
    evidence.date_arrive=new Date(firstCad.instant).toISOString();
    evidence.days_at_depot=(Date.parse(checkedAt)-firstCad.instant)/DAY_MS;
    evidence.waitingDays=evidence.days_at_depot;
    evidence.bay=allLocalCads.at(-1).bay;
  }
  if (latest.kind === 'delivered') return result('delivered','confirmed-parcel-delivery');
  const returnIndex=parsed.findLastIndex(scan=>scan.depot===depot && ['returned','nextday'].includes(scan.kind));
  if(returnIndex>=0) {
    const afterReturn=parsed.slice(returnIndex+1);
    const superseded=afterReturn.some(scan=>scan.depot!==depot || ['ofd','delivered'].includes(scan.kind));
    const subsequentCad=afterReturn.some(scan=>scan.kind==='cad' && scan.depot===depot);
    if(!superseded && !subsequentCad && latest.depot===depot) {
      const trigger=parsed[returnIndex];
      evidence.cadAlert={type:trigger.type,at:new Date(trigger.instant).toISOString()};
      return result('review','missing-cad-after-return');
    }
  }

  if (parsed.some(scan => scan.kind === 'delivered')) return result('review','movement-after-delivery');
  if (latest.kind === 'unknown') return result('review','unknown-latest-scan');
  // A location segment still starts after movement; it does not reset age.
  const lastStayBoundary = parsed.findLastIndex(scan => scan.depot !== depot || ['ofd','failed','returned','nextday'].includes(scan.kind));
  const boundary=parsed[lastStayBoundary];
  const localScans = parsed.slice(lastStayBoundary + (boundary?.kind==='returned' && boundary.depot===depot ? 0 : 1));
  if (latest.depot !== depot) return result('review','latest-scan-other-depot');
  // Location and customer arrangements are separate facts. A verified local
  // physical scan can establish presence even when delivery notes are unknown.
  const physicalKinds=['cad','returned','held'];
  const administrativeKinds=['pending','nearroute'];
  const lastPhysicalOrMovement=localScans.findLast(scan=>!administrativeKinds.includes(scan.kind));
  evidence.depotConfirmed=physicalKinds.includes(latest.kind)
    || (administrativeKinds.includes(latest.kind) && physicalKinds.includes(lastPhysicalOrMovement?.kind));
  if (latest.kind === 'held') return result('waiting','goods-held-scan');
  const constraintKnown = deliveryConstraint && ['none','held','scheduled'].includes(deliveryConstraint.kind)
    && (deliveryConstraint.kind !== 'scheduled' || Boolean(calendarDate(deliveryConstraint.date)));
  if (constraintKnown && deliveryConstraint.kind === 'scheduled') evidence.agreedDeliveryDate = deliveryConstraint.date;
  const deferred = constraintKnown && (deliveryConstraint.kind === 'held'
    || (deliveryConstraint.kind === 'scheduled' && deliveryConstraint.date > reviewDate));
  if (latest.kind === 'ofd') {
    if (deferred) return result('review','delivery-constraint-conflicts-with-ofd');
    return latest.date === reviewDate ? result('on_delivery','current-ofd') : result('review','stale-ofd');
  }
  if (deferred) return result('waiting',deliveryConstraint.kind === 'held' ? 'confirmed-hold' : 'agreed-future-date');
  // Neither factual current OFD nor a new CAD-only day demands dispatch. Unknown
  // agreements need review only before promoting an aged parcel to attention.
  if (normalize(status) === 'pending' && latest.kind === 'cad' && firstCad?.date === reviewDate) return result('ordinary','within-48-hours');
  if (!constraintKnown) return result('review','unverified-delivery-constraint');
  if (!['cad','returned','pending','nearroute'].includes(latest.kind)) return result('review','depot-return-unconfirmed');
  if (['nearroute','pending'].includes(latest.kind)) {
    const movementIndex = localScans.findLastIndex(scan => !['cad','returned','held','pending','nearroute'].includes(scan.kind));
    const returnIndex = localScans.findLastIndex(scan => ['cad','returned','held'].includes(scan.kind));
    // Administrative events cannot restore a location invalidated by an attempt.
    if (returnIndex <= movementIndex) return result('review','depot-location-unconfirmed');
  }
  if (!evidence.cadDates.length) return result('review','local-cad-missing');
  // A stale aggregate Delivered headline must not hide another parcel's CAD.
  if (!['pending','delivered'].includes(normalize(status))) return result('review','aggregate-status-needs-review');
  if (evidence.days_at_depot <= 2) return result('ordinary','within-48-hours');
  const attempted = ['ofd','failed','returned'].includes(boundary?.kind);
  if (attempted) return result('attention','returned-after-attempt');
  return result('attention',evidence.cadDates.length > 1 ? 'repeated-cad-days' : 'previous-day-pending');
}
