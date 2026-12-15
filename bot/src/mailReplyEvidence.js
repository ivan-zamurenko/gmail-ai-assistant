import { createHash } from 'node:crypto';

export const exactConsignment=value=>typeof value==='string' && /^(?:\d{9}|\d{14})$/.test(value);
const stamp=fact=>`${fact.date.slice(6)}-${fact.date.slice(3,5)}-${fact.date.slice(0,2)}T${fact.time.length===5?fact.time+':00':fact.time}`;
/** Only Scanning History facts are used; recipient, address, notes and signatures stay out. */
export function mailReplyFacts(parcel) {
  if(!Array.isArray(parcel?.scans) || parcel.scans.length>10000)throw new Error('Depot facts unavailable');
  const facts=parcel.scans.map(scan=>{
    const fact={parcel:String(scan?.parcel??''),type:scan?.type,date:scan?.date,time:scan?.time};
    if(!/^\d{1,6}$/.test(fact.parcel) || typeof fact.type!=='string' || !fact.type.trim() || fact.type.length>120
      || !/^\d{2}\/\d{2}\/\d{4}$/.test(fact.date??'') || !/^\d{2}:\d{2}(?::\d{2})?$/.test(fact.time??''))throw new Error('Depot facts unavailable');
    return fact;
  });
  return facts.sort((a,b)=>a.parcel.localeCompare(b.parcel,undefined,{numeric:true}) || stamp(a).localeCompare(stamp(b)) || a.type.localeCompare(b.type));
}
export function mailReplyEvidence(parcel,consignment,checkedAt) {
  if(!exactConsignment(consignment) || parcel?.consNumber!==consignment || !Number.isSafeInteger(checkedAt) || checkedAt<0)throw new Error('Depot facts unavailable');
  const facts=mailReplyFacts(parcel);
  const revision=createHash('sha256').update(JSON.stringify({consignment,facts})).digest('hex');
  return {consignment,checkedAt,revision,facts};
}
/** Include the latest fact of every physical parcel before adding recent history. */
export function modelMailFacts(parcel) {
  const all=mailReplyFacts(parcel),latest=new Map();
  for(const fact of all)latest.set(fact.parcel,stamp(fact));
  const selected=new Set(all.filter(fact=>stamp(fact)===latest.get(fact.parcel)));
  if(selected.size>40)throw new Error('Too many latest parcel facts');
  for(const fact of [...all].sort((a,b)=>stamp(b).localeCompare(stamp(a)))) {
    if(selected.size>=40)break;
    selected.add(fact);
  }
  return {facts:all.filter(fact=>selected.has(fact)),truncated:selected.size<all.length};
}
