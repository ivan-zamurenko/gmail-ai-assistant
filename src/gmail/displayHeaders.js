/** Display metadata is independent of strict body validation used by reply logic. */
export function mailDisplayHeaders(raw) {
  const headers=raw?.payload?.headers;
  if(!Array.isArray(headers) || headers.length>1000)throw new Error('Gmail display headers unavailable');
  const selected={subject:new Set(),from:new Set()};
  for(const header of headers) {
    if(typeof header?.name!=='string')throw new Error('Gmail display headers invalid');
    const name=header.name.trim().toLowerCase();
    if(!Object.hasOwn(selected,name))continue;
    if(typeof header.value!=='string' || header.value.length>4096)throw new Error('Gmail display headers invalid');
    const value=header.value.replace(/\s+/g,' ').trim();
    if(value)selected[name].add(value);
  }
  if(selected.subject.size>1 || selected.from.size>1)throw new Error('Gmail display headers ambiguous');
  return {subject:[...selected.subject][0] ?? '',from:[...selected.from][0] ?? ''};
}
