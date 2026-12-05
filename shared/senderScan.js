/** Minimal sender-list boundary: no addresses, names of recipients or depot notes. */
import { irishDay } from './depotCalendar.js';
const accountPattern = /^[A-Z0-9]{1,16}$/;
const numberPattern = /^\d{9}(?:\d{5})?$/;
const operationalPattern = /^[A-Za-z0-9][A-Za-z0-9 ._/-]{0,23}$/;
const statuses = new Set(['CAD', 'Out for delivery', 'Delivered', 'Carded', 'Returned to depot', 'Incorrect Address', 'Failed Delivery', 'Cancelled', 'Other']);
const invalid = () => { throw new Error('Sender data invalid or incomplete'); };
const count = value => Number.isInteger(value) && value >= 0 && value <= 10000;
function calendarDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
function scanDate(value) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value ?? '');
  const date = match && `${match[3]}-${match[2]}-${match[1]}`;
  return calendarDate(date) ? date : invalid();
}
const timeValid = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(value);
export function validateSenderRegistry(registry) {
  if (!Array.isArray(registry) || !registry.length || registry.length > 10) invalid();
  const accounts = new Set();
  return registry.map(sender => {
    if (!accountPattern.test(sender?.account ?? '') || accounts.has(sender.account)
      || !['food','pharma'].includes(sender.category) || typeof sender.enabled !== 'boolean'
      || typeof sender.name !== 'string' || !/^[\p{L}\p{N} ()&.-]{1,64}$/u.test(sender.name)) invalid();
    accounts.add(sender.account);
    return {account:sender.account,name:sender.name,category:sender.category,enabled:sender.enabled};
  });
}
export function validateSenderSnapshot(snapshot) {
  if (snapshot?.version !== 1 || !/^\d{1,4}$/.test(snapshot.depot ?? '')
    || typeof snapshot.checkedAt !== 'string' || !Number.isFinite(Date.parse(snapshot.checkedAt))
    || !Array.isArray(snapshot.accounts) || !snapshot.accounts.length || snapshot.accounts.length > 10) invalid();
  const seenAccounts = new Set(); let totalRows = 0;
  const accounts = snapshot.accounts.map(group => {
    if (!accountPattern.test(group?.account ?? '') || seenAccounts.has(group.account)) invalid();
    seenAccounts.add(group.account);
    if (group.error === true) return {account:group.account,error:true};
    for (const field of ['total','processed','failed','excluded','unchecked']) if (!count(group[field])) invalid();
    if (group.processed + group.unchecked !== group.total || group.failed > group.processed
      || !Array.isArray(group.rows) || (totalRows += group.rows.length) > 2000) invalid();
    const identities = new Set();
    const rows = group.rows.map(row => {
      const identity = `${row.consNumber}:${row.parcel}`;
      if (!numberPattern.test(row.consNumber ?? '') || !/^[1-9]\d{0,3}$/.test(row.parcel ?? '')
        || identities.has(identity) || !calendarDate(row.date) || !calendarDate(row.cadDate)
        || row.date < row.cadDate || row.date > irishDay(new Date(snapshot.checkedAt))
        || !timeValid(row.time) || !statuses.has(row.status)
        || ![row.route,row.bay].every(value => value === '' || (typeof value === 'string' && operationalPattern.test(value)))) invalid();
      identities.add(identity);
      return {consNumber:row.consNumber,parcel:row.parcel,cadDate:row.cadDate,date:row.date,time:row.time,status:row.status,route:row.route,bay:row.bay};
    });
    return {account:group.account,total:group.total,processed:group.processed,failed:group.failed,excluded:group.excluded,unchecked:group.unchecked,rows};
  });
  return {version:1,depot:snapshot.depot,checkedAt:snapshot.checkedAt,accounts};
}
export function projectSenderScan(source) {
  if (!source || !/^\d{1,4}$/.test(source.depot ?? '') || !Number.isFinite(Date.parse(source.checkedAt))
    || !Array.isArray(source.accounts) || source.accounts.length > 10) invalid();
  const today = irishDay(new Date(source.checkedAt));
  const clock = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Dublin',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(source.checkedAt));
  const accounts = source.accounts.map(group => {
    if (group.error) return {account:group.account,error:true};
    if (!count(group.total) || !Array.isArray(group.items) || group.items.length > group.total) invalid();
    const result = {account:group.account,total:group.total,processed:group.items.length,failed:0,excluded:0,unchecked:group.total-group.items.length,rows:[]};
    const seen = new Set();
    for (const item of group.items) {
      try {
        if (!numberPattern.test(item.consNumber ?? '') || seen.has(item.consNumber)) invalid();
        seen.add(item.consNumber);
        if (item.error || !Array.isArray(item.scans) || !item.scans.length || item.scans.length > 1000) invalid();
        const parcels = new Map();
        for (const scan of item.scans) {
          if (String(scan.parcel) === '0') continue;
          if (!/^\d{1,4}$/.test(scan.parcel ?? '') || Number(scan.parcel) === 0 || !/^\d{1,4}$/.test(scan.depot ?? '')) invalid();
          const date = scanDate(scan.date), time = /^\d{2}:\d{2}$/.test(scan.time ?? '') ? scan.time+':00' : scan.time;
          if (!timeValid(time) || date > today || (date === today && time > clock)) invalid();
          const status = statuses.has(scan.type) ? scan.type : scan.type === 'OFD' ? 'Out for delivery' : 'Other';
          const parcel = String(Number(scan.parcel));
          if (!parcels.has(parcel)) parcels.set(parcel,[]);
          parcels.get(parcel).push({date,time,status,rawType:scan.type,depot:String(Number(scan.depot)),
            route:operationalPattern.test(scan.route ?? '') ? scan.route : '',bay:operationalPattern.test(scan.bay ?? '') ? scan.bay : ''});
        }
        if (!parcels.size) invalid();
        const rows = []; let excluded = 0;
        for (const [parcel,scans] of parcels) {
          scans.sort((left,right) => `${right.date} ${right.time}`.localeCompare(`${left.date} ${left.time}`));
          const latest = scans[0];
          const cad = scans.find(scan => scan.status === 'CAD' && scan.depot === String(Number(source.depot)));
          if (!cad) { excluded++; continue; }
          const tied = scans.filter(scan => scan.date === latest.date && scan.time === latest.time);
          if (new Set(tied.map(scan => JSON.stringify([scan.rawType,scan.depot,scan.route,scan.bay]))).size !== 1) invalid();
          rows.push({consNumber:item.consNumber,parcel,cadDate:cad.date,date:latest.date,time:latest.time,status:latest.status,route:latest.route,bay:latest.bay});
        }
        result.rows.push(...rows); result.excluded += excluded;
      } catch { result.failed++; }
    }
    return result;
  });
  return validateSenderSnapshot({version:1,depot:source.depot,checkedAt:source.checkedAt,accounts});
}
