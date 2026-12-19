/** Durable thread cases. SQLite CLI matches the existing Mac deployment adapter. */
import { execFile } from 'node:child_process';
import { mkdir, open, chmod, lstat, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { MAIL_SYNC_VERSION, validateMailPage, mailIdentifier } from '../../shared/mailSync.js';
const sqlText = value => `CAST(X'${Buffer.from(String(value)).toString('hex')}' AS TEXT)`;
const STATES = new Set(['new','working','waiting','closed']);
export function createMailCases({path,legacyPath,now=Date.now,binary='/usr/bin/sqlite3'}) {
  let pending=Promise.resolve();let initialization;
  const query=sql=>new Promise((resolve,reject)=>{
    const process=execFile(binary,['-init','/dev/null','-batch','-bail','-json',path],{timeout:10000,maxBuffer:4*1024*1024},(error,stdout)=>{
      if(error)return reject(new Error('Mail database unavailable or case changed'));
      try{resolve(stdout.trim()?JSON.parse(stdout):[]);}catch{reject(new Error('Mail database response invalid'));}
    });
    process.stdin.on('error',()=>{});process.stdin.end('.timeout 3000\n'+sql);
  });
  const metadataSql=(key,value)=>`INSERT INTO metadata VALUES(${sqlText(key)},${sqlText(JSON.stringify(value))}) ON CONFLICT(key) DO UPDATE SET value=excluded.value;`;
  const metaRead=async key=>{const rows=await query(`SELECT value FROM metadata WHERE key=${sqlText(key)};`);return rows.length?JSON.parse(rows[0].value):null;};
  const ingestSql=messages=>messages.map(message=>{
    const threadId=message.threadId || message.id;
    const snapshot=JSON.stringify({id:message.id,threadId,date:message.date,from:message.from,subject:message.subject,text:message.text,noText:Boolean(message.noText)});
    return `INSERT INTO cases(thread_id,message_id,message_date,snapshot,status,updated_at) SELECT ${sqlText(threadId)},${sqlText(message.id)},${message.date},${sqlText(snapshot)},'new',${now()}
      WHERE NOT EXISTS(SELECT 1 FROM seen WHERE message_id=${sqlText(message.id)})
      ON CONFLICT(thread_id) DO UPDATE SET message_id=excluded.message_id,message_date=excluded.message_date,snapshot=excluded.snapshot,
      status='new',updated_at=excluded.updated_at WHERE excluded.message_date >= cases.message_date;
      INSERT OR IGNORE INTO seen VALUES(${sqlText(message.id)});`;
  }).join('\n');
  async function initialize(){
    await mkdir(dirname(path),{recursive:true,mode:0o700});await chmod(dirname(path),0o700);
    try{const file=await open(path,'wx',0o600);await file.close();}catch(error){if(error.code!=='EEXIST')throw new Error('Mail database unavailable');}
    if(!(await lstat(path)).isFile())throw new Error('Mail database unavailable');await chmod(path,0o600);
    await query(`CREATE TABLE IF NOT EXISTS cases(thread_id TEXT PRIMARY KEY,message_id TEXT NOT NULL,message_date INTEGER NOT NULL,snapshot TEXT NOT NULL,status TEXT NOT NULL,updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS seen(message_id TEXT PRIMARY KEY);CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS unread_inbox(run_id TEXT NOT NULL,message_id TEXT NOT NULL,thread_id TEXT NOT NULL,message_date INTEGER NOT NULL,snapshot TEXT NOT NULL,PRIMARY KEY(run_id,message_id));
      CREATE TABLE IF NOT EXISTS read_receipts(message_id TEXT PRIMARY KEY,marked_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS unread_inbox_thread ON unread_inbox(run_id,thread_id,message_date);
      CREATE VIEW IF NOT EXISTS unread_inbox_cases AS
        SELECT cases.thread_id,inbox.message_id,inbox.message_date,inbox.snapshot,cases.status,cases.updated_at
        FROM cases JOIN unread_inbox inbox ON inbox.thread_id=cases.thread_id
        WHERE inbox.run_id=(SELECT json_extract(value,'$.runId') FROM metadata WHERE key='sync')
          AND NOT EXISTS(SELECT 1 FROM unread_inbox newer WHERE newer.run_id=inbox.run_id AND newer.thread_id=inbox.thread_id
            AND (newer.message_date>inbox.message_date OR (newer.message_date=inbox.message_date AND newer.message_id>inbox.message_id)));`);
    if(legacyPath && !await metaRead('legacyImported')){
      let legacy={};
      try{legacy=JSON.parse(await readFile(legacyPath,'utf8'));}catch(error){if(error.code!=='ENOENT')throw new Error('Legacy mail cache invalid; migration stopped');}
      if(!legacy || typeof legacy!=='object' || Array.isArray(legacy))throw new Error('Legacy mail cache invalid');
      const entries=Object.values(legacy).sort((first,second)=>first.date-second.date);
      const messages=entries.map(entry=>({...entry,threadId:entry.threadId || entry.id,date:entry.date || entry.seenAt}));
      for(const message of messages)validateMailPage({version:MAIL_SYNC_VERSION,mail:[message],nextPageToken:null});
      await query(`BEGIN IMMEDIATE;${ingestSql(messages)}${messages.filter(entry=>entry.handled).map(entry=>`UPDATE cases SET status='closed' WHERE message_id=${sqlText(entry.id)};`).join('')}${metadataSql('legacyImported',true)}COMMIT;`);
    }
  }
  const serial=operation=>{const job=pending.then(async()=>{initialization ??= initialize().catch(error=>{initialization=null;throw error;});await initialization;return operation();});pending=job.catch(()=>{});return job;};
  const project=row=>row?{...JSON.parse(row.snapshot),threadId:row.thread_id,id:row.message_id,date:row.message_date,status:row.status,updatedAt:row.updated_at}:null;
  return {
    meta(key){return serial(()=>metaRead(key));},
    setMeta(key,value){return serial(()=>query(metadataSql(key,value)));},
    ingest(page,window){return serial(async()=>{
      validateMailPage(page);
      if(!mailIdentifier(window.runId))throw new Error('Mail snapshot identity missing');
      if(!Number.isSafeInteger(window.until) || window.until<=0 || !Number.isSafeInteger(window.until*1000))throw new Error('Mail snapshot time invalid');
      const current=await metaRead('sync');
      const mailbox=await metaRead('mailbox');
      if(mailbox && page.mailbox && mailbox!==page.mailbox)throw new Error('Mail account changed; separate queue required');
      const sync={...window,version:MAIL_SYNC_VERSION,inProgress:Boolean(page.nextPageToken),nextPageToken:page.nextPageToken,seenTokens:window.seenTokens ?? []};
      if(page.nextPageToken){
        if(sync.seenTokens.includes(page.nextPageToken))throw new Error('Mail pagination loop');
        sync.seenTokens=[...sync.seenTokens,page.nextPageToken];
      }else{sync.completedAt=window.until;sync.seenTokens=[];}
      if(current?.completedAt && !sync.completedAt)sync.previousCompletedAt=current.completedAt;
      // A page may have started before an explicit mark-as-read completed. Keep
      // its stale membership out until a fresh scan can confirm Gmail's state.
      const membershipSql=page.mail.map(message=>`INSERT OR REPLACE INTO unread_inbox SELECT ${sqlText(window.runId)},${sqlText(message.id)},${sqlText(message.threadId)},${message.date},${sqlText(JSON.stringify(message))}
        WHERE NOT EXISTS(SELECT 1 FROM read_receipts WHERE message_id=${sqlText(message.id)} AND marked_at>=${window.until*1000});`).join('');
      const cleanup=page.nextPageToken?'':`DELETE FROM unread_inbox WHERE run_id<>${sqlText(window.runId)};DELETE FROM read_receipts WHERE marked_at<${window.until*1000};`;
      await query(`BEGIN IMMEDIATE;${ingestSql(page.mail)}${membershipSql}${cleanup}${metadataSql('sync',sync)}${page.mailbox?metadataSql('mailbox',page.mailbox):''}COMMIT;`);
    });},
    // Call only after Gmail confirms the exact message is read. Never close an
    // entire conversation: a newer message in it may still be unread.
    recordRead({messageId,mailbox}){return serial(async()=>{
      if(!mailIdentifier(messageId))throw new Error('Mail read receipt invalid');
      if(typeof mailbox!=='string' || !mailbox || await metaRead('mailbox')!==mailbox)throw new Error('Mail account changed');
      const markedAt=now();
      if(!Number.isSafeInteger(markedAt) || markedAt<0)throw new Error('Mail read receipt time invalid');
      await query(`BEGIN IMMEDIATE;
        INSERT INTO read_receipts VALUES(${sqlText(messageId)},${markedAt}) ON CONFLICT(message_id) DO UPDATE SET marked_at=MAX(read_receipts.marked_at,excluded.marked_at);
        DELETE FROM unread_inbox WHERE message_id=${sqlText(messageId)};COMMIT;`);
    });},
    get(threadId){return serial(async()=>project((await query(`SELECT * FROM unread_inbox_cases WHERE thread_id=${sqlText(threadId)};`))[0]));},
    list(status='new',{offset=0,limit=50}={}){return serial(async()=>{
      if(!STATES.has(status)||!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>50)throw new Error('Invalid mail status');
      return (await query(`SELECT * FROM unread_inbox_cases WHERE status=${sqlText(status)} ORDER BY message_date DESC,thread_id LIMIT ${limit} OFFSET ${offset};`)).map(project);
    });},
    summary(){return serial(async()=>{
      const rows=await query('SELECT status,COUNT(*) AS count FROM unread_inbox_cases GROUP BY status;');
      return Object.fromEntries([...STATES].map(status=>[status,rows.find(row=>row.status===status)?.count ?? 0]));
    });},
    transition(threadId,status,expectedMessageId){return serial(async()=>{
      if(!STATES.has(status)||!mailIdentifier(threadId)||!mailIdentifier(expectedMessageId))throw new Error('Invalid mail transition');
      await query(`BEGIN IMMEDIATE;CREATE TEMP TABLE guard(ok INTEGER CHECK(ok=1));INSERT INTO guard VALUES(CASE WHEN EXISTS(SELECT 1 FROM unread_inbox_cases WHERE thread_id=${sqlText(threadId)} AND message_id=${sqlText(expectedMessageId)}) THEN 1 ELSE 0 END);
        UPDATE cases SET status=${sqlText(status)},updated_at=${now()} WHERE thread_id=${sqlText(threadId)};COMMIT;`);
    });},
  };
}
