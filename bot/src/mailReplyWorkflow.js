import { randomUUID } from 'node:crypto';
import { consignmentsIn } from './mailViews.js';
import { exactConsignment, mailReplyEvidence } from './mailReplyEvidence.js';

const editable=new Set(['review','needs_input']);
const bodyValid=body=>typeof body==='string' && body.trim().length>0 && body.length<=4000 && !/[\x00]/.test(body);
function authorize(entry,{ownerId,revision},allowed){
  if(!ownerId || entry.ownerId!==ownerId)throw new Error('Mail case owner mismatch');
  if(entry.revision!==revision)throw new Error('Mail case changed; reopen the card');
  if(!allowed.has(entry.state))throw new Error('Mail case state does not allow this action');
}
function eligible(source){
  return source?.replyAllowed===true && typeof source.to==='string' && source.to.length>0
    && /^[a-f0-9]{64}$/.test(source.revision??'');
}

/** Domain only: ports perform read, exact depot lookup, local AI and one confirmed send. */
export function createMailReplyWorkflow({store,readMessage,lookup,propose,send,now=Date.now,onChange=async()=>{}}){
  async function prepare(id,ownerId,selectedConsignment){
    if(selectedConsignment!==undefined && !exactConsignment(selectedConsignment))throw new Error('Exact consignment required');
    if(typeof ownerId!=='string' || !ownerId)throw new Error('Mail case owner required');
    const started=await store.update(id,entry=>{
      if(!['inbox','needs_input','review'].includes(entry.state))throw new Error('Mail case state does not allow preparation');
      if(entry.ownerId && entry.ownerId!==ownerId)throw new Error('Mail case owner mismatch');
      return {...entry,ownerId,state:'preparing',revision:entry.revision+1,body:'',reason:null,evidence:null,selectedConsignment:selectedConsignment??null};
    });
    await onChange(started);
    let full,evidence=null,body='',reason=null,state='needs_input',manualReview=false;
    try{
      full=await readMessage(started.sourceMessageId);
      if(!full || full.id!==started.sourceMessageId || full.threadId!==started.source.threadId || full.mailbox!==started.mailbox){
        full=null;reason='source_changed';
      }else if(!full.context || full.context.unavailable){reason='context_unavailable';}
      else if(!eligible(full)){reason='source_ineligible';}
      else if(typeof full.text!=='string' || !full.text.trim() || full.noText){reason='source_text_unavailable';}
      else{
        const numbers=[...new Set([full,...(full.context?.messages??[])].flatMap(consignmentsIn))];
        const selected=selectedConsignment ?? (numbers.length===1?numbers[0]:null);
        if(!selected)reason=numbers.length?'parcel_ambiguous':'parcel_missing';
        else{
          const parcel=await lookup(selected);
          if(!parcel || parcel.consNumber!==selected)reason='parcel_ambiguous';
          else{
            evidence=mailReplyEvidence(parcel,selected,now());
            const proposal=full.text.length>12000?{status:'error',reason:'input_too_long'}:await propose({parcel,query:selected,text:full.text,subject:full.subject,context:full.context});
            if(proposal?.status!=='ok' || !bodyValid(proposal.replyText))reason=proposal?.reason==='input_too_long'?'input_too_long':'proposal_unavailable';
            else {body=proposal.replyText;manualReview=Boolean(proposal.needsHuman || full.context?.truncated || !evidence.facts.length || new Set(evidence.facts.map(fact=>fact.parcel)).size>1);state='review';reason=manualReview?'human_review_required':null;}
          }
        }
      }
    }catch{reason='preparation_failed';}
    const updated=await store.update(id,entry=>{
      authorize(entry,{ownerId,revision:started.revision},new Set(['preparing']));
      return {...entry,...(full?{source:full}:{}),state,body,reason,manualReview,evidence,selectedConsignment:evidence?.consignment??selectedConsignment??null,requestSummary:full?.text?.trim().slice(0,280)??'',revision:entry.revision+1};
    });
    await onChange(updated);return updated;
  }
  async function edit(id,approval){
    if(!bodyValid(approval.body))throw new Error('Reply must contain 1 to 4000 characters');
    const updated=await store.update(id,entry=>{
      authorize(entry,approval,editable);
      if(!eligible(entry.source))throw new Error('Source email is not eligible for a reply');
      return {...entry,body:approval.body,state:'review',reason:null,manualReview:true,revision:entry.revision+1};
    });
    await onChange(updated);return updated;
  }
  async function refuse(id,approval){
    const updated=await store.update(id,entry=>{
      authorize(entry,approval,editable);
      return {...entry,state:'inbox',body:'',reason:null,revision:entry.revision+1};
    });
    await onChange(updated);return updated;
  }
  async function confirm(id,approval){
    const checking=await store.update(id,entry=>{
      authorize(entry,approval,new Set(['review']));
      if(!eligible(entry.source) || !bodyValid(entry.body))throw new Error('Source email is not eligible for a reply');
      return {...entry,state:'checking',reason:null,revision:entry.revision+1};
    });
    await onChange(checking);
    let reason=null,evidence=checking.evidence;
    if(!evidence || !exactConsignment(evidence.consignment) || !/^[a-f0-9]{64}$/.test(evidence.revision??''))reason='evidence_missing';
    else try {
      const current=await readMessage(checking.sourceMessageId);
      if(!eligible(current) || !current.context || current.context.unavailable || current.id!==checking.sourceMessageId || current.threadId!==checking.source.threadId
        || current.mailbox!==checking.mailbox || current.revision!==checking.source.revision || current.to!==checking.source.to)reason='source_changed';
      else {
        evidence=mailReplyEvidence(await lookup(evidence.consignment),evidence.consignment,now());
        if(evidence.revision!==checking.evidence.revision)reason='depot_changed';
      }
    } catch {reason='preflight_unavailable';}
    if(reason) {
      const stopped=await store.update(id,entry=>{
        authorize(entry,{ownerId:approval.ownerId,revision:checking.revision},new Set(['checking']));
        return {...entry,state:'needs_input',body:'',reason,evidence,revision:entry.revision+1};
      });
      await onChange(stopped);return stopped;
    }
    const operationId=randomUUID();
    const started=await store.update(id,entry=>{
      authorize(entry,{ownerId:approval.ownerId,revision:checking.revision},new Set(['checking']));
      return {...entry,state:'sending',operationId,sendStartedAt:now(),evidence,reason:null,revision:entry.revision+1};
    });
    await onChange(started);
    let result;
    try{
      result=await send({version:1,operationId,messageId:started.sourceMessageId,threadId:started.source.threadId,
        mailbox:started.mailbox,to:started.source.to,body:started.body,confirmed:true,expectedRevision:started.source.revision});
    }catch{result={status:'uncertain'};}
    const updated=await store.update(id,entry=>{
      authorize(entry,{ownerId:approval.ownerId,revision:started.revision},new Set(['sending']));
      const sent=result?.status==='sent';
      const refused=result?.status==='refused';
      return {...entry,state:sent?'sent':refused?'needs_input':'uncertain',
        reason:sent?null:refused?'send_refused':'send_uncertain',
        ...(sent?{sentAt:now(),sentMessageId:typeof result.messageId==='string'?result.messageId:null}:{}),
        revision:entry.revision+1};
    });
    await onChange(updated);return updated;
  }
  return {prepare,edit,refuse,confirm};
}
