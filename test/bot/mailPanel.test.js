import test from 'node:test';
import assert from 'node:assert/strict';
import * as mailPanel from '../../bot/src/mailQueue.js';
const counts={new:9,working:3,waiting:2,closed:4};
const entry=(index,changes={})=>({id:`message${index}`,threadId:`thread${index}`,date:1797685200000-index*1000,
 from:`Demo Sender ${index} <sender${index}@example.test>`,subject:`Question ${index} 123456789`,text:'PRIVATE_BODY_NOT_FOR_PANEL',...changes});
const controls=payload=>payload.components.flatMap(row=>row.toJSON().components);

test('single mail panel contains at most five compact rows and exact stable choices without bodies or sender addresses',()=>{
 const entries=Array.from({length:7},(_,index)=>entry(index));
 entries[0]=entry(0,{from:'sender0@example.test',subject:'A'.repeat(200)+' 123456789'});
 entries[1]=entry(1,{from:'Display @everyone <sender1@example.test>'});
 const payload=mailPanel.renderMailPanel(counts,{}, {completedAt:1797685200},'marker',entries);
 const rendered=JSON.stringify(payload);
 assert.doesNotMatch(rendered,/PRIVATE_BODY|sender\d@example|@everyone|Question 5|Question 6|Suggested reply/);
 assert.match(payload.embeds[0].toJSON().description,/Sender/);
 assert.match(payload.embeds[0].toJSON().description,/Completed: \*\*4\*\*/);
 assert.match(payload.embeds[0].toJSON().description,/In progress: \*\*\d+\*\*\n\n⏳/,'status rows have breathing room');
 assert.match(payload.embeds[0].toJSON().description,/\u2002·\u2002/,'status groups have horizontal spacing');
 assert.ok(payload.embeds[0].toJSON().description.length<2000);
 const select=controls(payload).find(component=>component.type===3);
 assert.ok(select);assert.equal(select.custom_id,'mailq:panel:select');assert.equal(select.options.length,5);
 assert.equal(select.options[0].value,mailPanel.mailPanelChoice(entries[0]));
 assert.ok(select.options.every(option=>option.label.length<=95 && /^[a-f0-9]{64}$/.test(option.value)));
 assert.equal(mailPanel.mailPanelChoice(entries[0]),mailPanel.mailPanelChoice({...entries[0],subject:'Changed presentation'}));
 assert.notEqual(mailPanel.mailPanelChoice(entries[0]),mailPanel.mailPanelChoice({...entries[0],id:'newMessage'}));
 assert.notEqual(mailPanel.mailPanelChoice(entries[0]),mailPanel.mailPanelChoice({...entries[0],threadId:'otherThread'}));
 assert.deepEqual(controls(payload).filter(component=>component.type===2).map(component=>component.custom_id),
  ['mailq:panel:new','mailq:panel:working','mailq:panel:waiting','mailq:panel:closed','mailq:panel:refresh']);
 assert.equal(payload.embeds[0].toJSON().footer.text,'Mail queue · marker');
 assert.deepEqual(payload.allowedMentions,{parse:[]});
});

test('panel refresh edits one existing message and queries only five new cases',async()=>{
 const metadata=new Map([['health',{}],['sync',{completedAt:1797685200}]]);let sends=0,edits=0,rendered;
 const selections=[];
 const store={meta:async key=>metadata.get(key),setMeta:async(key,value)=>metadata.set(key,value),summary:async()=>counts,
  list:async(status,options)=>{selections.push([status,options]);return [entry(0)];}};
 const message={id:'panel',author:{id:'bot'},edit:async payload=>{edits++;rendered=payload;}};
 const channel={id:'inbox',guildId:'guild',client:{user:{id:'bot'}},isTextBased:()=>true,
  messages:{fetch:async id=>{assert.equal(id,'panel');return message;}},send:async payload=>{sends++;rendered=payload;return message;}};
 const queue=mailPanel.createMailQueue({store,guildId:'guild',getChannel:async()=>channel});
 await queue.refresh();await queue.refresh();
 assert.equal(sends,1);assert.equal(edits,1);
 assert.deepEqual(selections,[['new',{limit:5}],['new',{limit:5}]]);
 assert.equal(controls(rendered).find(component=>component.type===3).options[0].value,mailPanel.mailPanelChoice(entry(0)));
});
