import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMailCases } from '../../bot/src/mailCases.js';
import { createPendingBoard } from '../../bot/src/pendingBoard.js';
import { createSenderLists } from '../../bot/src/senderLists.js';
import { readWorkdaySources } from '../../bot/src/workdaySources.js';

const guildId='111111111111111111',actor={guildId,requestedBy:'222222222222222222'};
const day='2026-06-02', at='2026-06-02T09:00:00.000Z';
const read=(ports,now=new Date(at),date=day)=>readWorkdaySources({...ports,day:date,now});
async function fixture(context){
  const dir=await mkdtemp(join(tmpdir(),'workday-'));
  context.after(()=>rm(dir,{recursive:true,force:true}));
  let clock=Date.parse(at),message;
  const channel={id:'333333333333333333',guildId,messages:{fetch:async()=>message},
    send:async payload=>{
      message={id:'444444444444444444',author:{id:'555555555555555555'},...payload,edit:async next=>Object.assign(message,next)};
      return message;
    }};
  return {path:join(dir,'state'),guildId,botId:()=> '555555555555555555',resolveChannel:async()=>channel,
    now:()=>clock,advance:ms=>{clock+=ms;}};
}

test('workday counts unread Gmail messages independent of thread and work status, with due work and sync freshness',async context=>{
  const opts=await fixture(context),mailStore=createMailCases(opts);
  const mail=['older','recent'].map((id,i)=>({id,threadId:'thread',from:'private',subject:'private',text:'private',date:100+i}));
  const until=opts.now()/1000;
  await mailStore.ingest({version:2,mail,nextPageToken:null},{runId:'one',until,since:0});
  await mailStore.setWaiting('thread','recent',{reason:'private',followUpAt:opts.now()+1000});
  opts.advance(2000);
  const result=await read({mailStore},new Date(opts.now()));
  assert.deepEqual(result.mail,{status:'ok',unread:2,due:1,at});
  assert.equal(result.senders,null);
  assert.deepEqual(result.pending,{status:'unknown',count:null,at:null});
  await mailStore.ingest({version:2,mail:mail.slice(0,1),nextPageToken:'next'},{runId:'two',until:until+2,since:0});
  const partial=await read({mailStore},new Date(opts.now()));
  assert.equal(partial.mail.status,'partial');assert.equal(partial.mail.unread,1);
  opts.advance(6*60000);
  assert.equal((await read({mailStore},new Date(opts.now()))).mail.unread,null);
  await mailStore.setMeta('health',{error:true,contactAt:opts.now()});
  assert.equal((await read({mailStore})).mail.status,'unknown');
});

test('Pending uses the board’s >48h physical rows, partial disclosure and report expiry',async context=>{
  const opts=await fixture(context),pendingBoard=createPendingBoard(opts);
  const row={consNumber:'123456789',parcel:'1',category:'attention',reason:'previous-day-pending',depotConfirmed:true,cadAlert:null,
    checkedAt:at,bay:'12',sequence_for_today:'none',date_arrive:'2026-05-31T08:00:00Z',days_at_depot:49/24,
    Last_status_scan:'CAD scan',latest:{type:'CAD scan',depot:'22'}};
  const review={version:4,depot:'22',checkedAt:at,total:3,processed:2,unchecked:1,failed:0,omitted:0,
    counts:{attention:1,review:1,on_delivery:0,waiting:0,ordinary:0,delivered:0},
    rows:[row,{...row,parcel:'2',category:'review',date_arrive:'2026-05-31T09:00:00Z',days_at_depot:2}]};
  const url=await pendingBoard.publish({id:'demo',parcel:{pendingReview:review}},actor);
  assert.equal(await pendingBoard.currentUrl(),url);
  const result=await read({pendingBoard,senderLists:{workday(){throw Error('offline');}}});
  assert.deepEqual(result.pending,{status:'partial',count:1,missingCad:0,at});assert.equal(result.senders,null);
  opts.advance(12*3600000);
  assert.equal(await pendingBoard.currentUrl(),null);
  assert.equal((await read({pendingBoard},new Date(opts.now()))).pending.count,null);
});

test('Dublin midnight hides previous-day results even within the normal snapshot lifetime',async()=>{
  const before='2026-06-02T22:59:00Z',after=new Date('2026-06-02T23:01:00Z');
  const item={status:'ok',at:before};
  const sources={mailStore:{workday:()=>({...item,unread:2,due:3})},
    pendingBoard:{workday:()=>({...item,count:2})},
    senderLists:{workday:()=>[{...item,name:'Demo',category:'food',total:3,ofd:1,depot:2,delivered:0}]}};
  const result=await read(sources,after,'2026-06-03');
  assert.equal(result.mail.unread,null);assert.equal(result.pending.count,null);assert.equal(result.senders[0].total,null);
});

test('sender overview counts physical parcels and distinguishes a later empty or failed scan from retained history',async context=>{
  const opts=await fixture(context);
  const sender={account:'DEMO01',name:'Demo',category:'food',enabled:true};
  const restart=()=>createSenderLists({...opts,registry:[sender],now:()=>new Date(opts.now())});
  const senderLists=restart();
  const group={account:sender.account,total:1,processed:1,failed:0,unchecked:0,excluded:0,
    rows:['CAD','Out for delivery','Delivered'].map((status,i)=>({consNumber:'123456789',parcel:String(i+1),status,date:day,cadDate:day,time:'09:00:00',route:'V10',bay:'1'}))};
  const publish=(value,checkedAt=new Date(opts.now()).toISOString())=>senderLists.publish({version:1,depot:'22',checkedAt,accounts:[value]},'result',actor);
  const current=async()=> (await read({senderLists:restart()},new Date(opts.now()))).senders;
  await publish(group);
  assert.deepEqual(await current(),[{name:'Demo',category:'food',total:3,ofd:1,depot:1,delivered:1,status:'ok',at}]);
  opts.advance(1000);
  await publish({...group,total:0,processed:0,rows:[]});
  assert.deepEqual(await current(),[]);
  await assert.rejects(publish(group,at),'late recovery cannot restore an older report');
  opts.advance(1000);
  await publish({account:sender.account,error:true});
  assert.equal((await current())[0].total,null);
  opts.advance(1000);
  await publish({...group,total:2,unchecked:1});
  assert.equal((await current())[0].status,'partial');
  opts.advance(1000);
  await publish({...group,rows:[],failed:1});
  assert.equal((await current())[0].total,null,'all histories failed, parcel count is not zero');
  opts.advance(12*3600000);
  assert.equal((await current())[0].status,'unknown');
});
