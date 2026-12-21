/** Minimal local task archive. One writer; SQLite uniqueness/CAS also reject stale writes. */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, open, chmod, lstat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { problemReason } from './problemParcel.js';
import { normEircode } from './geo.js';
import { assignmentDay } from '../../shared/driverAssignments.js';
import { irishDay } from '../../shared/depotCalendar.js';
const literal = value => `CAST(X'${Buffer.from(String(value)).toString('hex')}' AS TEXT)`;
const snowflake = value => typeof value === 'string' && /^\d{17,20}$/.test(value);
const code = value => typeof value === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(value);
const route = value => typeof value === 'string' && /^[A-Za-z0-9]{1,6}$/.test(value);
const validParcel = value => typeof value === 'string' && /^\d{1,6}$/.test(value) && Number(value) > 0;
const validEvent = (event, parcel) => event && validParcel(event.parcel) && Number(event.parcel) === Number(parcel)
  && ['Delivered','Carded'].includes(event.type) && /^\d{2}\/\d{2}\/\d{4}$/.test(event.date ?? '')
  && assignmentDay(event.date) && /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(event.time ?? '');
const unavailable = () => new Error('Delivery task unavailable or changed; refresh the list');
// Dublin midnight is 00:00 UTC or 23:00 UTC the previous evening. Check
// each boundary separately because a clock change can shorten or extend a day.
function dublinMidnight(utcMidnight) {
  const date=new Date(utcMidnight),earlier=new Date(utcMidnight-3600000);
  return (irishDay(earlier)===date.toISOString().slice(0,10)?earlier:date).toISOString();
}
export function createDeliveryTasks({ path, now = () => new Date() }) {
  let pending = Promise.resolve(), initialized;
  const query = sql => new Promise((resolve, reject) => {
    const child = execFile('/usr/bin/sqlite3', ['-init','/dev/null','-batch','-bail','-json',path],
      {timeout:5000,maxBuffer:4*1024*1024}, (error, stdout) => {
        if (error) return reject(unavailable());
        try { resolve(stdout.trim() ? JSON.parse(stdout) : []); } catch { reject(unavailable()); }
      });
    child.stdin.on('error', () => {}); child.stdin.end('.timeout 3000\n'+sql);
  });
  const ready = () => initialized ??= (async () => {
    await mkdir(dirname(path),{recursive:true,mode:0o700});
    await chmod(dirname(path),0o700);
    try { const file = await open(path,'wx',0o600); await file.close(); }
    catch (error) { if (error.code !== 'EEXIST') throw unavailable(); }
    if (!(await lstat(path)).isFile()) throw unavailable();
    await chmod(path,0o600);
    await query(`CREATE TABLE IF NOT EXISTS delivery_tasks(id TEXT PRIMARY KEY,guild TEXT NOT NULL,owner TEXT NOT NULL,consignment TEXT NOT NULL,parcel TEXT NOT NULL,status TEXT NOT NULL,revision INTEGER NOT NULL,data TEXT NOT NULL);
      CREATE UNIQUE INDEX IF NOT EXISTS one_active_parcel ON delivery_tasks(guild,consignment,parcel) WHERE status!='done';`);
  })().catch(error => { initialized = null; throw error; });
  const serial = operation => {
    const result = pending.then(async () => { await ready(); return operation(); });
    pending = result.catch(() => {}); return result;
  };
  const rows = async condition => (await query(`SELECT data FROM delivery_tasks WHERE ${condition};`)).map(row => JSON.parse(row.data));
  const read = async id => (await rows(`id=${literal(id)}`))[0] ?? null;
  return {
    add(input) { return serial(async () => {
      const kind = input.kind ?? 'redelivery';
      if (!['redelivery','attention'].includes(kind)) throw unavailable();
      const attention = kind === 'attention';
      const reason = attention ? problemReason(input.reason) : null;
      if ((input.eircode && !normEircode(input.eircode)) || ![input.guild,input.owner,input.channel].every(snowflake)
          || !/^(?:\d{9}|\d{14})$/.test(input.consignment ?? '') || !validParcel(input.parcel) || (attention ? input.event != null : !validEvent(input.event,input.parcel))
          || !assignmentDay(input.dueDate) || (input.previousDriver && !code(input.previousDriver))
          || (input.sourceDate && !assignmentDay(input.sourceDate)) || (input.sourceRoute && !route(input.sourceRoute))
          || (input.sourceDepot && !/^\d{1,4}$/.test(input.sourceDepot))) throw unavailable();
      const task = { id:randomUUID(),guild:input.guild,owner:input.owner,channel:input.channel,
        consignment:input.consignment,parcel:String(Number(input.parcel)),dueDate:input.dueDate,
        kind, reason,
        event:attention ? null : {parcel:String(Number(input.parcel)),type:input.event.type,date:input.event.date,time:input.event.time},
        previousDriver:attention ? null : input.previousDriver || null,sourceDate:attention ? null : input.sourceDate || null,
        sourceRoute:attention ? null : input.sourceRoute || null,sourceDepot:attention ? null : input.sourceDepot || null,
        eircode:!attention && input.eircode ? normEircode(input.eircode) : null,
        status:'waiting',assignee:null,publication:'pending',messageId:null,revision:0,
        history:[{action:'created',at:now().toISOString()}] };
      await query(`INSERT OR IGNORE INTO delivery_tasks VALUES(${literal(task.id)},${literal(task.guild)},${literal(task.owner)},${literal(task.consignment)},${literal(task.parcel)},'waiting',0,${literal(JSON.stringify(task))});`);
      const saved = (await rows(`guild=${literal(task.guild)} AND consignment=${literal(task.consignment)} AND parcel=${literal(task.parcel)} AND status!='done'`))[0];
      if (!saved || saved.owner !== input.owner) throw unavailable();
      return {task:saved,created:saved.id === task.id};
    }); },
    summary(guild, day) { return serial(async () => {
      if (!snowflake(guild) || !assignmentDay(day)) throw unavailable();
      const [counts] = await query(`SELECT COUNT(*) AS total,
        COALESCE(SUM(status='waiting'),0) AS waiting,
        COALESCE(SUM(status='working'),0) AS working,
        COALESCE(SUM(status='problem'),0) AS problem,
        COALESCE(SUM(json_extract(data,'$.dueDate')<${literal(day)}),0) AS overdue,
        COALESCE(SUM(json_extract(data,'$.assignee') IS NULL),0) AS unassigned
        FROM delivery_tasks WHERE guild=${literal(guild)} AND status!='done';`);
      return counts;
    }); },
    workday(guild, day) { return serial(async () => {
      if (!snowflake(guild) || !assignmentDay(day)) throw unavailable();
      const utc=Date.parse(assignmentDay(day)+'T00:00:00Z');
      const start=literal(dublinMidnight(utc)),end=literal(dublinMidnight(utc+86400000));
      // Creation is the first event and operator closure is terminal.
      const [counts]=await query(`SELECT
        COUNT(CASE WHEN status!='done' AND json_extract(data,'$.history[0].at')<${start} THEN 1 END) AS previous,
        COUNT(CASE WHEN status='done' AND json_extract(data,'$.history[#-1].at')>=${start}
          AND json_extract(data,'$.history[#-1].at')<${end} THEN 1 END) AS completed
        FROM delivery_tasks WHERE guild=${literal(guild)};`);
      return counts;
    }); },
    get(id) { return serial(() => read(id)); },
    list(owner) { return serial(() => rows(`owner=${literal(owner)} AND status!='done' ORDER BY rowid`)); },
    findMessage(guild,channel,messageId) { return serial(async () => (await rows(`guild=${literal(guild)} AND json_extract(data,'$.channel')=${literal(channel)} AND json_extract(data,'$.messageId')=${literal(messageId)}`))[0] ?? null); },
    change(id,owner,action,details = {}) { return serial(async () => {
      const task = await read(id);
      if (!task || task.owner !== owner) throw unavailable();
      if (task.status === 'done') { if (action === 'done') return task; throw unavailable(); }
      const revision = task.revision;
      if (['start','problem','done'].includes(action)) {
        const nextStatus = {start:'working',problem:'problem',done:'done'}[action];
        if (task.status === nextStatus) return task;
        task.status = nextStatus;
      }
      else if (action === 'assign') {
        if (!code(details.driver) || !route(details.route) || !/^\d{1,4}$/.test(details.depot ?? '') || !assignmentDay(details.date)) throw unavailable();
        task.assignee = {driver:details.driver,route:details.route,depot:details.depot,date:details.date};
      } else if (action === 'posted') {
        if (task.publication !== 'pending' || !snowflake(details.messageId)) throw unavailable();
        task.publication = 'posted'; task.messageId = details.messageId;
      } else if (action === 'uncertain') {
        if (task.publication !== 'pending') throw unavailable();
        task.publication = 'uncertain';
      } else if (action === 'report-link-start') {
        if (!snowflake(details.channel) || task.reportLink?.status === 'pending'
            || (task.reportLink && (task.reportLink.status !== 'posted' || task.reportLink.messageId !== details.previousMessageId))) throw unavailable();
        task.reportLink = {status:'pending',channel:details.channel};
      } else if (action === 'report-link-posted') {
        if (task.reportLink?.status !== 'pending' || task.reportLink.channel !== details.channel || !snowflake(details.messageId)) throw unavailable();
        task.reportLink = {status:'posted',channel:details.channel,messageId:details.messageId};
      } else throw unavailable();
      task.history.push({action,at:now().toISOString(),...(action === 'assign' ? {assignee:task.assignee} : {})});
      if (task.history.length > 200 && action !== 'done') throw new Error('Task history limit reached; review manually');
      task.revision++;
      const result = await query(`UPDATE delivery_tasks SET status=${literal(task.status)},revision=${task.revision},data=${literal(JSON.stringify(task))} WHERE id=${literal(id)} AND revision=${revision}; SELECT changes() AS changed;`);
      if (result[0]?.changed !== 1) throw unavailable();
      return task;
    }); },
  };
}
