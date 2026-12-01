import test from 'node:test';
import assert from 'node:assert/strict';
import { taskCard, taskListPayload } from '../../bot/src/deliveryPresentation.js';
const owner='22345678901234567';
const task={id:'11111111-1111-4111-8111-111111111111',owner,guild:'12345678901234567',channel:'32345678901234567',messageId:'42345678901234567',publication:'posted',consignment:'123456789',parcel:'1',dueDate:'2026-12-01',status:'working',previousDriver:'DEMO_OLD',sourceRoute:'103',sourceDate:'2026-11-30',assignee:{driver:'DEMO_NEW',route:'205',date:'2026-12-01'}};
test('task card separates parcel, status, driver and history without changing control identities',()=>{
 const payload=taskCard(task);
 assert.match(payload.content,/📦.*123456789/);assert.match(payload.content,/🔵.*У роботі/);
 assert.match(payload.content,/📅.*01\.12\.2026/);assert.match(payload.content,/\n\n🚚/);
 assert.match(payload.content,/30\.11\.2026/);
 assert.deepEqual(payload.allowedMentions,{parse:[]});
 assert.ok(payload.content.length<2000);
 const controls=payload.components[0].toJSON().components;
 assert.deepEqual(controls.map(control=>control.custom_id),['assign','start','report','problem','done'].map(action=>`delivery:${action}:${task.id}`));
 const problem=taskCard({...task,kind:'attention',reason:'**Перевірити** @everyone',assignee:null});
 assert.ok(problem.content.includes('\\*\\*Перевірити\\*\\*'));assert.doesNotMatch(problem.content,/Попередній/);
 assert.match(problem.content,/Не призначено/);
});
test('list paginates all tasks within Discord limits and preserves uncertain-task recovery ID',()=>{
 const tasks=Array.from({length:12},(_,index)=>({...task,id:`11111111-1111-4111-8111-${String(index).padStart(12,'0')}`,consignment:String(123456780+index),kind:'attention',reason:'*'.repeat(240),assignee:{driver:'D'.repeat(64),route:'123456',date:'2026-12-01'}}));
 const seen=[];
 for(let page=0;page<3;page++){
  const payload=taskListPayload(tasks,{owner,page});
  assert.equal(payload.files.length,0);assert.ok(payload.content.length<=2000);
  const embeds=payload.embeds.map(embed=>embed.toJSON());
  assert.ok(embeds.length<=10);
  assert.ok(embeds.reduce((sum,embed)=>sum+(embed.title?.length||0)+(embed.description?.length||0)+(embed.footer?.text.length||0),0)<=6000);
  seen.push(...embeds.map(embed=>embed.title.match(/\d{9}/)[0]));
 }
 assert.deepEqual(seen,tasks.map(item=>item.consignment));
 const uncertain=taskListPayload([{...task,publication:'uncertain',messageId:null}],{owner});
 const embed=uncertain.embeds[0].toJSON();assert.match(embed.description,/Публікацію не підтверджено/);assert.ok(embed.footer.text.includes(task.id));
 assert.doesNotMatch(embed.description,/https:\/\/discord/);
 assert.equal(taskListPayload([],{owner}).embeds.length,0);
 assert.match(taskListPayload(tasks.slice(0,1),{owner,page:2}).content,/1\/1/,'shrunk list clamps to existing page');
});
