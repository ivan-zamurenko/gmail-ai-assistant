import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { URL } from 'node:url';
import { workdayPayload } from '../../bot/src/workdayPanel.js';
import { showWorkdayReport } from '../../bot/src/workdayReport.js';

test('workday preview and local PDF distinguish unknown, partial and true zero without exporting customer data',async context=>{
  const at='2026-06-11T08:15:00Z';
  const model={
    day:'2026-06-11',now:new Date('2026-06-11T14:00:00Z'),
    counts:{total:3,waiting:1,working:2,problem:0,overdue:1,unassigned:0,previous:2,completed:8},
    mail:{status:'unknown',unread:0,due:0,at:null,subject:'PRIVATE'},
    pending:{status:'partial',count:3,missingCad:2,at,rows:[{recipient:'PRIVATE'}]},
    senders:[{name:'Sample',category:'food',status:'ok',total:7,ofd:0,depot:2,delivered:5,at,account:'PRIVATE'},
      {name:'Example',category:'pharma',status:'unknown',total:0,ofd:0,depot:0,delivered:0,at:null}],
  };
  const panel=workdayPayload(model,{state:'unknown'},'demo');
  assert.match(JSON.stringify(panel),/без CAD після повернення/);
  let payload;
  const interaction={editReply:async value=>{payload=value;}};
  await showWorkdayReport(interaction,model);
  assert.equal(payload.components[0].components[0].custom_id,'overview:pdf');
  assert.deepEqual(payload.allowedMentions,{parse:[]});
  const preview=payload.embeds[0].description;
  assert.match(preview,/Пошта[^\n]*не перевірено/i);
  assert.doesNotMatch(preview,/Пошта[^\n]*0|PRIVATE/);
  assert.match(preview,/Pending[^\n]*3[^\n]*частков/i);
  assert.match(preview,/Без CAD після повернення — 2/);
  assert.match(preview,/09:15/,'source clock uses Dublin summer time');
  assert.match(preview,/Example[^\n]*не перевірено/i);

  const PDF=createRequire(new URL('../../bot/package.json',import.meta.url))('pdfkit');
  const labels=[],original=PDF.prototype.text;
  context.mock.method(PDF.prototype,'text',function(value,...args){
    labels.push(String(value));return original.call(this,value,...args);
  });
  await showWorkdayReport(interaction,model,{pdf:true});
  const [file]=payload.files;
  assert.equal(file.name,'dpd-workday-2026-06-11.pdf');
  assert.equal(file.attachment.subarray(0,5).toString(),'%PDF-');
  assert.match(labels.join('\n'),/Пошта[^\n]*не перевірено/i);
  assert.doesNotMatch(labels.join('\n'),/PRIVATE/);
  assert.ok(labels.includes('0'),'confirmed zero OFD is retained');
  assert.ok(!labels.slice(labels.indexOf('Example')).includes('0'),'unknown sender has no zero metrics');
  await showWorkdayReport(interaction,{...model,senders:null},{pdfId:'overview:pdf:bound'});
  assert.equal(payload.components[0].components[0].custom_id,'overview:pdf:bound');
  assert.match(payload.embeds[0].description,/Відправники[^\n]*не перевірено/i);
});
