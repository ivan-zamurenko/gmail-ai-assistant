import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { URL, URLSearchParams } from 'node:url';

test('standalone reschedule snippet only fetches blue My Depot P; zero/missing/ambiguous never fall back to Alerts',async()=>{
 const source=readFileSync(new URL('../../snippets/depot_script_v2.js',import.meta.url),'utf8');
 const declaration=source.slice(source.indexOf('async function getCADConsignments()'),source.indexOf('// FETCH CONSIGNMENT'));
 for(const kind of ['blue','zero','missing','ambiguous']) {
  const calls=[];
  const link=type=>({textContent:type==='P'?(kind==='zero'?'0':'444'):'1082',getAttribute:()=>`javascript:CL('123', '${type}')`});
  const rows=[{cells:[{textContent:'Other Depot'},{querySelectorAll:()=>[link('P')]}]},
   {cells:[{textContent:'My Depot'},{querySelectorAll:()=>kind==='missing'?[link('PA')]:kind==='ambiguous'?[link('P'),link('P')]:[link('P'),link('PA')]}]}];
  const context={URLSearchParams,document:{querySelectorAll:()=>rows,querySelector:()=>({click(){throw new Error('Global Alerts clicked');}})},
   getSessionParams:()=>({session:'synthetic',uid:'synthetic'}),fetchDoc:async url=>{calls.push(url);return {querySelectorAll:()=>[]};}};
  const run=vm.runInNewContext(`${declaration}\ngetCADConsignments`,context);
  if(['missing','ambiguous'].includes(kind))await assert.rejects(run());else await run();
  assert.equal(calls.length,kind==='blue'?1:0);
  if(calls.length){const url=new URL(calls[0],'http://synthetic.interlink.local');assert.equal(url.searchParams.get('Type'),'Pending');assert.equal(url.searchParams.get('RowNo'),'123');}
 }
});
