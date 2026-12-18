import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { URL } from 'node:url';
import { composeChannelReportPdf } from '../../bot/src/channelReportPdf.js';

const sample = {title:'Pending parcels · 72 hours',checkedAt:'2026-12-18T10:30:00Z',
 summary:['Checked: 120 / 122 consignments','Priority: 120'],notice:'Partial result: 2 consignments were not checked.',
 columns:[{key:'con_id',label:'con_id',width:1.3},{key:'parcel',label:'Parcel',width:0.6},
  {key:'bay',label:'Bay',width:0.6},{key:'sequence',label:'Sequence today',width:0.9},
  {key:'arrival',label:'Date arrived',width:1.5},{key:'days',label:'Days at depot',width:0.8},
  {key:'status',label:'Last status scan',width:2}],
 rows:Array.from({length:120},(_,i)=>({con_id:String(123456000+i),parcel:'1',bay:'32',sequence:'none',
  arrival:'15/12/2026 08:10',days:'3.1',status:i===119?'FINAL ROW':'Returned to depot with a long synthetic status description that wraps'}))};

test('DPD table PDF repeats headings, retains every row and stays within page margins',async context=>{
 const PDF=createRequire(new URL('../../bot/package.json',import.meta.url))('pdfkit');
 const labels=[],fragments=[];
 const originalText=PDF.prototype.text,originalFragment=PDF.prototype._fragment;
 context.mock.method(PDF.prototype,'text',function(value,...args){labels.push(String(value));return originalText.call(this,value,...args);});
 context.mock.method(PDF.prototype,'_fragment',function(value,x,y,options){
  fragments.push({value,x,y,width:this.widthOfString(value),height:this._fontSize,pageWidth:this.page.width,pageHeight:this.page.height});
  return originalFragment.call(this,value,x,y,options);
 });
 const bytes=await composeChannelReportPdf(sample),raw=bytes.toString('latin1');
 assert.match(raw,/^%PDF-/);assert.match(raw,/\/ToUnicode/);assert.match(raw,/\/Subtype \/Image/);
 const pages=(raw.match(/\/Type \/Page\b/g)??[]).length;
 assert.ok(pages>1);assert.equal(labels.filter(value=>value==='con_id').length,pages);
 assert.equal(labels.filter(value=>value==='Powered by Ivan Zamurenko').length,pages);
 assert.equal((raw.match(/https:\/\/github.com\/ivan-zamurenko/g)??[]).length,pages);
 assert.ok(labels.includes('FINAL ROW'));assert.ok(labels.includes(sample.notice));
 assert.ok(labels.some(value=>value.includes('18/12/2026')&&value.includes('Europe/Dublin')));
 assert.ok(fragments.every(value=>value.x>=31&&value.x+value.width<=value.pageWidth-30), 'text stays within horizontal page bounds');
 assert.ok(fragments.every(value=>value.y>=24&&value.y+value.height<=value.pageHeight-17), 'text stays within vertical page bounds');
 assert.ok(bytes.length<8*1024*1024);
 const empty=await composeChannelReportPdf({...sample,rows:[],summary:[],notice:''});
 assert.equal((empty.toString('latin1').match(/\/Type \/Page\b/g)??[]).length,1);
 assert.ok(labels.includes('No saved rows in this report.'));
});

test('PDF renderer rejects invalid or unbounded reports without embedding raw input in errors',async()=>{
 for(const changed of [{checkedAt:'bad secret timestamp'},{checkedAt:'2026-02-31T12:00:00Z'},{rows:Array(5001).fill(sample.rows[0])},
  {rows:[{...sample.rows[0],status:'secret'.repeat(200)}]},
  {columns:[{key:'status',label:'Status',width:0}]},{columns:[{key:'status',label:'Status'},{key:'status',label:'Duplicate'}]},
  {rows:[{...sample.rows[0],status:{secret:'do not stringify'}}]}, {title:'secret'.repeat(30)}]) {
  await assert.rejects(composeChannelReportPdf({...sample,...changed}),error=>{
   assert.equal(error.message,'Channel report data unavailable');return true;
  });
 }
});
