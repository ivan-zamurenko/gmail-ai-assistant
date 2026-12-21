import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { projectSenderScan } from '../../shared/senderScan.js';
import { depotSenderScan } from '../../src/depot/senderScan.js';
const node = (textContent='',extra={}) => ({textContent,getAttribute:()=>null,querySelector:()=>null,querySelectorAll:()=>[],...extra});
function fixture({wrongAccount=false,wrongIdentity=false,pending=false,identitiesOnly=false,includePending=false,wrongCount=false,listBytes=0,listNumber='123456789',parentAlerts=false,blueZero=false,accountAlerts=false,emptyAccount=false,zeroProof='valid',zeroLinks='',zeroChild=false,brokenPositiveLink=false}={}) {
 const calls=[],logs=[];
 const link=(count,token,type)=>node(String(count),{getAttribute:()=>`javascript:CL('${token}','${type}')`});
 const accountRow=node('',{cells:[node('DEMO01 - Demo'),node('0/0',{querySelectorAll:()=>[]}),...Array.from({length:4},()=>node()),node('1/0',{querySelectorAll:()=>[link(1,'900','T')]}),node(),node(),node()]});
 if(pending)accountRow.cells[1]=node('1/0',{querySelectorAll:()=>[link(1,'901','P')]});
 if(accountAlerts) {
  accountRow.cells[1]=node('1/1',{querySelectorAll:()=>[link(1,'901','P'),link(1,'907','PA')]});
  accountRow.cells[6]=node('1/1',{querySelectorAll:()=>[link(1,'900','T'),link(1,'908','TA')]});
 }
 if(zeroChild)for(const column of [1,6])accountRow.cells[column]=node('0/0');
 if(brokenPositiveLink)accountRow.cells[6]=node('1/0',{querySelectorAll:()=>[node('1',{getAttribute:()=> '#'} )]});
 if(wrongAccount)accountRow.cells[0].textContent='OTHER01 - Other';
 const group=node('',{querySelectorAll:selector=>selector.includes('tbody > tr')?(emptyAccount?[]:[accountRow]):selector.endsWith('tbody')&&zeroProof!=='missing-table'?[node()]:[]});
 const pendingRow=node('',{cells:[node('My Depot'),node(wrongCount?'2/0':'1/0',{querySelectorAll:()=>[link(wrongCount?2:1,'902','P')]}),...Array.from({length:8},()=>node())]});
 if(parentAlerts)pendingRow.cells[1]=node(blueZero?'0/2':'1/2',{querySelectorAll:()=>[link(blueZero?0:1,'902','P'),link(2,'903','PA')]});
 const alertsRow=node('',{cells:[node('Alerts'),node('3',{querySelectorAll:()=>[link(3,'904','PA')]}),...Array.from({length:8},()=>node())]});
 const otherRow=node('',{cells:[node('Other Depot'),node('1/2',{querySelectorAll:()=>[link(1,'905','P'),link(2,'906','PA')]}),...Array.from({length:8},()=>node())]});
 const unfilteredRow={...pendingRow,cells:[...pendingRow.cells]};
 if(emptyAccount) {
  pendingRow.cells[1]=node(zeroProof==='pending'?'1/0':'0/0');
  pendingRow.cells[6]=node(zeroProof==='total'?'1/0':zeroProof==='alerts'?'0/1':zeroProof==='malformed'?'No data':'0/0');
 }
 if(zeroLinks)for(const row of [accountRow,pendingRow])for(const column of [1,6]) {
  const cell=row.cells[column];
  if(cell?.textContent==='0/0')cell.querySelectorAll=()=>zeroLinks==='placeholder'?[node('0',{getAttribute:()=> '#'}),node('0',{getAttribute:()=> 'javascript:void(0)'})]:[link(0,'900',column===6?'T':'P'),link(0,'901',column===6?'TA':'PA')];
 }
 const dashboard={querySelectorAll:selector=>selector==='#MyDepot'?[group,...(zeroProof==='duplicate-group'?[group]:[])]:selector==='#fillByCS'||selector==='#viewNameCS'?(dashboard.querySelector(selector)?[dashboard.querySelector(selector),...(zeroProof==='duplicate-filter'?[dashboard.querySelector(selector)]:[])]:[]):selector==='tr'?[alertsRow,otherRow,...(zeroProof==='missing-parent'?[]:[pendingRow]),...(zeroProof==='duplicate-parent'?[pendingRow]:[])]:[],
  querySelector:selector=>!emptyAccount?null:selector==='#fillByCS'?(zeroProof==='missing-filter'?null:{value:zeroProof==='wrong-filter'?'OTHER01':'DEMO01'}):selector==='#viewNameCS'?{value:zeroProof==='wrong-mode'?'Depot':'Customer'}:null};
 const identityLink=node(listNumber,{getAttribute:()=>"javascript:chooseItem('123','PopUp')"});
 const listRow=node('',{cells:[node(),node('',{querySelectorAll:()=>[identityLink]}),...Array.from({length:8},()=>node())]});
 const list={querySelector:()=>null,getElementById:()=>node(),querySelectorAll:selector=>selector==='#MAINTABLE tbody tr'?[listRow]:[]};
 const detail={querySelector:()=>null,querySelectorAll:()=>[],getElementById:id=>({value:id==='hiddenConsBarcodeValue'?(wrongIdentity?'999999999':'123456789'):'123'})};
 const cells=[node(),node('V16'),node('22'),node('CAD',{getAttribute:name=>name==='title'?'CAD scan':null}),node('04/12/202608:00:00'),node(),node(),node('1'),node(),node(),node('Bay: 12'),node()];
 const history={querySelector:()=>null,getElementById:()=>node(),querySelectorAll:()=>[node('',{querySelectorAll:()=>cells})]};
 const documents={dashboard,unfiltered:{...dashboard,querySelectorAll:selector=>selector==='tr'?[unfilteredRow]:dashboard.querySelectorAll(selector)},list,detail,history};
 const script=node("function loadDataCS(pageName) { var url='/scripts/cgiip.exe/WService=wsInterlink/woCSDashBoard.p?session=DEMO&Index='+viewByCS+'&Page='+pageName+'&FillByCS='+fillByCS+'&rnd='+my_num+'&UID=DEMO'; } function lookupConsignmentList() { var url='/scripts/cgiip.exe/WService=wsInterlink/woConsignmentList.p?session=DEMO&UID=DEMO'; }");
 const context={console:{warn:(...args)=>logs.push(args)},URL:globalThis.URL,URLSearchParams:globalThis.URLSearchParams,TextDecoder:globalThis.TextDecoder,AbortController:globalThis.AbortController,setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout,Date,
  window:{location:{href:'http://demo.interlink.local/scripts/cgiip.exe/WService=wsInterlink/woIndex.p'}},
  document:{querySelectorAll:selector=>selector==='#menubar ul#depot > li'?[node('Depot 22')]:selector==='script'?[script]:[]},
  DOMParser:class {parseFromString(value){return documents[value.trim()];}},
  fetch:async(url,options)=>{calls.push({url:new globalThis.URL(url),options});const pathname=new globalThis.URL(url).pathname;
   const key=pathname.endsWith('woCSDashBoard.p')?(emptyAccount && new globalThis.URL(url).searchParams.get('FillByCS')===''?'unfiltered':'dashboard'):pathname.endsWith('woConsignmentList.p')?'list':pathname.endsWith('woConsignmentDetails.p')?'detail':'history';
   return new globalThis.Response(key+(key==='list'?' '.repeat(listBytes):''),{headers:{'content-type':'text/html; charset=ISO-8859-1'}});},
 };
 return {calls,logs,context,run:()=>vm.runInNewContext(`(${depotSenderScan.toString()})(['DEMO01'],'',${identitiesOnly},${includePending})`,context)};
}
test('serialized sender adapter follows own Total token, skips zero Pending, and verifies detail before history',async()=>{
 const fixtureData=fixture();const result=await fixtureData.run();
 assert.equal(result.ok,true);assert.equal(result.source.accounts[0].items[0].scans[0].type,'CAD scan');
 assert.equal(projectSenderScan({...result.source,checkedAt:'2026-12-05T12:00:00Z'}).accounts[0].rows.length,1);
 assert.equal(fixtureData.calls.length,4);
 const listCall=fixtureData.calls.find(call=>call.url.pathname.endsWith('woConsignmentList.p'));
 assert.equal(listCall.url.searchParams.get('RowNo'),'900');assert.equal(listCall.url.searchParams.get('Type'),'Total');
 assert.ok(fixtureData.calls.every(call=>call.options.method==='GET'));
 assert.doesNotMatch(JSON.stringify(result),/DEMO&|session|UID|ConsId/);
});
test('wrong account never follows list; wrong detail identity never reads history',async()=>{
 const other=fixture({wrongAccount:true});const otherResult=await other.run();
 assert.equal(otherResult.source.accounts[0].error,true);assert.equal(other.calls.length,1);
 const mismatch=fixture({wrongIdentity:true});const result=await mismatch.run();
 assert.equal(result.source.accounts[0].items[0].error,true);assert.equal(mismatch.calls.length,3);
});

test('Pending uses its own token and overlap with Total is inspected only once',async()=>{
 const fixtureData=fixture({pending:true,accountAlerts:true});const result=await fixtureData.run();
 assert.equal(result.source.accounts[0].total,1);assert.equal(result.source.accounts[0].items.length,1);
 const calls=fixtureData.calls.filter(call=>call.url.pathname.endsWith('woConsignmentList.p'));
 assert.deepEqual(calls.map(call=>[call.url.searchParams.get('Type'),call.url.searchParams.get('RowNo')]),[['Total','900'],['TotalAlert','908'],['Pending','901'],['PendingAlert','907']]);
 assert.equal(fixtureData.calls.length,7);
});

test('identity-only sender read performs no detail or history requests',async()=>{
 const data=fixture({identitiesOnly:true});const result=await data.run();
 assert.equal(result.ok,true);
 assert.deepEqual(JSON.parse(JSON.stringify(result.source.accounts[0].items)),[{consId:'123',consNumber:'123456789'}]);
 assert.equal(data.calls.length,2);
});

test('bulk preparation reads fresh My Depot Pending and protected lists only; count mismatch refuses source',async()=>{
 const data=fixture({identitiesOnly:true,includePending:true});const result=await data.run();
 assert.equal(result.ok,true);assert.equal(result.source.pending.length,1);assert.equal(data.calls.length,4);
 assert.ok(data.calls.every(call=>!/(Details|History)/.test(call.url.pathname)));
 assert.equal(data.calls[0].url.searchParams.get('FillByCS'),'');
 const wrong=fixture({identitiesOnly:true,includePending:true,wrongCount:true});
 assert.equal((await wrong.run()).ok,false);
});


test('bulk identity lists above 2MB remain readable; bounded oversized and incomplete sources fail explicitly',async()=>{
 const large=await fixture({identitiesOnly:true,includePending:true,listBytes:2100000}).run();
 assert.equal(large.ok,true);
 assert.equal(large.source.pending.length,1);
 const oversized=await fixture({identitiesOnly:true,includePending:true,listBytes:12000001}).run();
 assert.equal(oversized.ok,false);assert.equal(oversized.diagnostic,'LIST_SIZE');
 const mismatch=await fixture({identitiesOnly:true,includePending:true,wrongCount:true}).run();
 assert.equal(mismatch.ok,false);assert.equal(mismatch.diagnostic,'LIST_COUNT');
});


test('legacy eight-digit depot list ID uses existing zero marker and is excluded by exact protected identity',async()=>{
 const {planReschedule}=await import('../../bot/src/reschedulePlan.js');
 const result=await fixture({identitiesOnly:true,includePending:true,listNumber:'12345678'}).run();
 assert.equal(result.ok,true);
 assert.equal(result.source.pending[0].consNumber,'012345678');
 assert.equal(result.source.accounts[0].items[0].consNumber,'012345678');
 const now=Date.now();
 const plan=planReschedule(result.source,{version:2,revision:1,issuedAt:now,expiresAt:now+60000,senders:[{account:'DEMO01',category:'food'}]},now);
 assert.equal(plan.targets.length,0);assert.equal(plan.protectedSkipped.food,1);
 const ordinary=planReschedule({...result.source,accounts:[{account:'DEMO01',items:[]}]},
  {version:2,revision:1,issuedAt:now,expiresAt:now+60000,senders:[{account:'DEMO01',category:'food'}]},now);
 assert.equal(ordinary.targets[0].consNumber,'012345678');assert.equal(ordinary.targets[0].consId,'123');
 for(const invalid of ['1234567','1234567890','12345678X']) {
  assert.equal((await fixture({identitiesOnly:true,includePending:true,listNumber:invalid}).run()).ok,false);
 }
});


test('bulk candidates use only blue My Depot Pending, including blue zero with nonzero alerts',async()=>{
 for(const blueZero of [false,true]) {
  const data=fixture({identitiesOnly:true,includePending:true,parentAlerts:true,blueZero});
  const result=await data.run();
  assert.equal(result.ok,true);
  assert.equal(result.source.pending.length,blueZero?0:1);
  const lists=data.calls.filter(call=>call.url.pathname.endsWith('woConsignmentList.p'));
  assert.deepEqual(lists.map(call=>[call.url.searchParams.get('RowNo'),call.url.searchParams.get('Type')]),
   blueZero?[['900','Total']]:[['902','Pending'],['900','Total']]);
 }
});


test('sender browser diagnostics identify safe failure reasons without source data',async()=>{
 for(const [options,reason,scope] of [
  [{wrongAccount:true},'ACCOUNT_FORMAT','account'],
  [{wrongIdentity:true},'DETAIL_IDENTITY','item'],
  [{listBytes:2000001},'LIST_SIZE','account'],
  [{includePending:true,identitiesOnly:true,wrongCount:true},'LIST_COUNT','scan'],
 ]) {
  const data=fixture(options);await data.run();
  assert.equal(data.logs.length,1);
  assert.equal(data.logs[0][0],'[DPD sender scan]');
  assert.equal(data.logs[0][1].reason,reason);assert.equal(data.logs[0][1].scope,scope);
  assert.doesNotMatch(JSON.stringify(data.logs),/DEMO|123456789|session=|UID|interlink|ConsId|stack/);
 }
 for(const kind of ['http','timeout','network','budget']) {
  const data=fixture({identitiesOnly:true,includePending:true});
  if(kind==='budget') {let ticks=0;data.context.Date=class extends Date {static now(){return ticks++===0?0:240000;}};}
  else data.context.fetch=async()=>{
   if(kind==='http')return new globalThis.Response('private response',{status:503});
   if(kind==='timeout')throw Object.assign(new Error('private session=secret'),{name:'AbortError'});
   throw new Error('private session=secret');
  };
  const result=await data.run();
  assert.equal(result.diagnostic,'FETCH','shared reschedule diagnostic remains compatible');
  assert.equal(data.logs.length,1);
  assert.equal(data.logs[0][1].reason,{http:'HTTP',timeout:'TIMEOUT',network:'NETWORK',budget:'SCAN_TIMEOUT'}[kind]);
  if(kind==='http')assert.equal(data.logs[0][1].httpStatus,503);
  assert.doesNotMatch(JSON.stringify(data.logs),/private|secret|DEMO|session=/);
 }
 const success=fixture();await success.run();assert.deepEqual(success.logs,[]);
});


test('confirmed account-bound empty depot accepts zero; missing or conflicting proof stays blocked',async()=>{
 for(const identitiesOnly of [false,true]) {
  const data=fixture({emptyAccount:true,identitiesOnly});const result=await data.run();
  assert.deepEqual(JSON.parse(JSON.stringify(result.source.accounts[0])),identitiesOnly?{account:'DEMO01',items:[]}:{account:'DEMO01',total:0,items:[]});
  assert.equal(data.calls.length,1);assert.deepEqual(data.logs,[]);
 }
 for(const zeroProof of ['missing-filter','wrong-filter','wrong-mode','missing-table','duplicate-parent','missing-parent','duplicate-filter','duplicate-group','malformed','pending','total','alerts']) {
  const data=fixture({emptyAccount:true,identitiesOnly:true,zeroProof});const result=await data.run();
  assert.equal(result.source.accounts[0].error,true,zeroProof);
  assert.equal(data.calls.length,1);assert.equal(data.logs[0][1].reason,'ACCOUNT_FORMAT');
 }
});


test('bulk plan continues with ordinary Pending when protected sender is confirmed empty',async()=>{
 const {planReschedule}=await import('../../bot/src/reschedulePlan.js');
 const data=fixture({emptyAccount:true,identitiesOnly:true,includePending:true});
 const result=await data.run();const now=Date.now();
 const plan=planReschedule(result.source,{version:2,revision:1,issuedAt:now,expiresAt:now+60000,senders:[{account:'DEMO01',category:'food'}]},now);
 assert.deepEqual(plan.targets,[{consId:'123',consNumber:'123456789',type:'PopUp'}]);
 assert.deepEqual(plan.protectedSkipped,{food:0,pharma:0});
 assert.equal(data.calls.length,3);assert.deepEqual(data.logs,[]);
});


test('confirmed zero counters skip unused link formats; positive counts still require valid links',async()=>{
 for(const emptyAccount of [false,true])for(const zeroLinks of ['placeholder','row-token'])for(const identitiesOnly of [false,true]) {
  const data=fixture({emptyAccount,zeroChild:!emptyAccount,zeroLinks,identitiesOnly});
  const result=await data.run();
  assert.deepEqual(JSON.parse(JSON.stringify(result.source.accounts[0])),identitiesOnly?{account:'DEMO01',items:[]}:{account:'DEMO01',total:0,items:[]});
  assert.equal(data.calls.length,1,'no empty list request');assert.deepEqual(data.logs,[]);
 }
 const broken=fixture({brokenPositiveLink:true,identitiesOnly:true});
 assert.equal((await broken.run()).source.accounts[0].error,true);
 assert.equal(broken.calls.length,1);
 const {planReschedule}=await import('../../bot/src/reschedulePlan.js');
 const data=fixture({emptyAccount:true,zeroLinks:'placeholder',includePending:true,identitiesOnly:true});
 const result=await data.run(),now=Date.now();
 const plan=planReschedule(result.source,{version:2,revision:1,issuedAt:now,expiresAt:now+60000,senders:[{account:'DEMO01',category:'food'}]},now);
 assert.deepEqual(plan.targets,[{consId:'123',consNumber:'123456789',type:'PopUp'}]);
 assert.equal(data.calls.length,3,'only unfiltered Pending is loaded');
});
