import { randomUUID } from 'node:crypto';
import { mkdir, chmod, lstat, open, readFile, rename, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';

const clone=value=>globalThis.structuredClone(value);
const identifier=value=>typeof value==='string' && /^[A-Za-z0-9_-]{1,256}$/.test(value);
const states=new Set(['inbox','marking_read','preparing','review','needs_input','checking','sending','sent','uncertain','dismissed']);
const mailbox=value=>typeof value==='string' && /^[^\s@]{1,128}@[^\s@]{1,125}$/.test(value);
function validSource(source){
  return source && identifier(source.id) && identifier(source.threadId) && mailbox(source.mailbox)
    && ['from','subject','text'].every(key=>typeof source[key]==='string' && source[key].length<=(key==='text'?65536:4096));
}
function validRecord(entry){
  return entry && identifier(entry.id) && identifier(entry.sourceMessageId) && mailbox(entry.mailbox)
    && validSource(entry.source) && entry.source.id===entry.sourceMessageId && entry.source.mailbox===entry.mailbox
    && states.has(entry.state) && Number.isSafeInteger(entry.revision) && entry.revision>=1
    && typeof entry.body==='string' && entry.body.length<=4000;
}

/** One process owns the file. Serialized atomic writes precede all external actions. */
export function createMailReplyStore({path,now=Date.now}){
  let state,initialization,pending=Promise.resolve();
  async function save(next){
    const temporary=`${path}.${randomUUID()}.tmp`;
    let file;
    try{
      file=await open(temporary,'wx',0o600);
      await file.writeFile(JSON.stringify(next));await file.sync();await file.close();file=null;
      await rename(temporary,path);
      const directory=await open(dirname(path),'r');
      try{await directory.sync();}finally{await directory.close();}
      state=next;
    }finally{if(file)await file.close();await unlink(temporary).catch(()=>{});}
  }
  async function initialize(){
    await mkdir(dirname(path),{recursive:true,mode:0o700});await chmod(dirname(path),0o700);
    let existing;
    try{
      if(!(await lstat(path)).isFile())throw new Error('Mail reply store invalid');
      await chmod(path,0o600);existing=JSON.parse(await readFile(path,'utf8'));
    }catch(error){if(error.code!=='ENOENT')throw new Error('Mail reply store invalid');existing={version:1,entries:{}};}
    if(existing.version!==1 || !existing.entries || Array.isArray(existing.entries) || typeof existing.entries!=='object'
      || !Object.entries(existing.entries).every(([key,value])=>key===value.id && validRecord(value)))throw new Error('Mail reply store invalid');
    state=existing;
    let changed=false;
    for(const entry of Object.values(existing.entries)){
      if(entry.state==='marking_read'){entry.state='inbox';entry.reason='mark_read_interrupted';entry.revision++;entry.updatedAt=now();changed=true;}
      if(entry.state==='sending' || entry.state==='preparing' || entry.state==='checking'){
        entry.reason=entry.state==='sending'?'send_interrupted':entry.state==='checking'?'preflight_interrupted':'preparation_interrupted';
        entry.state=entry.state==='sending'?'uncertain':'needs_input';
        entry.revision++;entry.updatedAt=now();changed=true;
      }
    }
    if(changed)await save(existing);
  }
  function serial(operation){
    const job=pending.then(async()=>{initialization ??= initialize();await initialization;return operation();});
    pending=job.catch(()=>{});return job;
  }
  return {
    get(id){return serial(()=>clone(state.entries[id]??null));},
    list(){return serial(()=>Object.values(state.entries).map(clone));},
    upsertInbox(summary,{snapshotStartedAt=0}={}){return serial(async()=>{
      if(!validSource(summary))throw new Error('Mail source invalid');
      const found=Object.values(state.entries).find(entry=>entry.sourceMessageId===summary.id && entry.mailbox===summary.mailbox);
      if(found){
        // A later short sync snapshot must never replace the full message or reviewed draft.
        if(found.state!=='dismissed')return clone(found);
        if(found.reason==='marked_read' && snapshotStartedAt<=(found.markedReadAt??Infinity))return clone(found);
        const reopened={...found,state:'inbox',revision:found.revision+1,reason:null,updatedAt:now()};
        await save({...state,entries:{...state.entries,[found.id]:reopened}});return clone(reopened);
      }
      const id=randomUUID();
      const entry={id,sourceMessageId:summary.id,mailbox:summary.mailbox,source:clone(summary),ownerId:null,
        state:'inbox',revision:1,body:'',reason:null,bindings:{},createdAt:now(),updatedAt:now()};
      await save({...state,entries:{...state.entries,[id]:entry}});return clone(entry);
    });},
    update(id,updater){return serial(async()=>{
      const previous=state.entries[id];if(!previous)throw new Error('Mail case unavailable');
      const next=await updater(clone(previous));
      if(!next || next.id!==previous.id || next.sourceMessageId!==previous.sourceMessageId || next.mailbox!==previous.mailbox
        || next.source?.id!==previous.source.id || next.source?.threadId!==previous.source.threadId || next.source?.mailbox!==previous.mailbox)throw new Error('Mail case identity changed');
      if(!validRecord(next))throw new Error('Mail case invalid');
      next.updatedAt=now();
      await save({...state,entries:{...state.entries,[id]:clone(next)}});return clone(next);
    });},
  };
}
