import { randomUUID } from 'node:crypto';
import { MessageFlags } from 'discord.js';
import { showWorkdayTasks } from './workdayTasks.js';
import { showWorkdayReport } from './workdayReport.js';

const expired='Відкрий чинну панель «Мій робочий день» і спробуй ще раз.';
const link=(interaction,label,url)=>interaction.editReply({content:`[↗ ${label}](${url})`,allowedMentions:{parse:[]}});
export function createWorkdayActions({overview,mail,pendingBoard,pendingViews,senderViews,driverViews,clientHealth}) {
  const sessions=new Map();
  let running=false;
  async function start(interaction) {
    if(running)return interaction.editReply('⏳ Перевірка вже триває. Результати з’являться на панелі.');
    running=true;
    const failed=[];
    // A private progress message can expire before both depot reads finish.
    // The durable boards, result acknowledgements and subsequent checks are independent of it.
    const progress=async text=>{
      if(!interaction.autoCleanupExpired)await interaction.editReply(text).catch(()=>{});
    };
    const publication={guildId:interaction.guildId,user:interaction.user,deferred:true,editReply:async()=>{}};
    try {
      const checks=[
        ['mail','Пошта',async()=>{if(!mail)return false;await mail.poll();return !(await mail.store?.meta('health'))?.error;}],
        ['pending','Pending',()=>pendingViews.command(publication,'review')],
        ['senders','Відправники',()=>senderViews?.command(publication,undefined,'all')],
      ];
      for(const [key,label,check] of checks) {
        await progress('⏳ '+label+' · триває перевірка…');
        let ok=false;
        try {ok=await check();} catch { /* Continue independent read-only checks. */ }
        if(!ok){
          failed.push(label);
          if(key!=='mail')await overview.failed(key);
        }
      }
      await overview.refresh();
      await progress(failed.length?'⚠️ Не перевірено — '+failed.join(', ')+'. Решта результатів на панелі. Збережені результати доступні через /result.'
        :'Панель оновлено. Переглянь час і повноту перевірок у кожному розділі.');
    } finally { running=false; }
  }
  async function openPrivate(interaction,action) {
    const key=randomUUID();
    const id=name=>'overview:'+name+':'+key;
    const summary=action==='summary';
    const model=summary?await overview.snapshot():null;
    const message=summary
      ? await showWorkdayReport(interaction,model,{pdfId:id('pdf')})
      : await showWorkdayTasks(interaction,{...await overview.taskView(),actions:[
        {type:2,style:2,label:'🔎 Перевірити Pending',custom_id:id('review')},
        {type:2,style:2,label:'🚚 Синхронізувати водіїв',custom_id:id('sync')},
      ]});
    if(!message?.id)return;
    const timer=setTimeout(()=>sessions.delete(key),5*60_000);
    timer.unref();
    sessions.set(key,{owner:interaction.user.id,channel:interaction.channelId,parent:interaction.message.id,message:message.id,model});
  }
  async function privateAction(interaction,action,key) {
    const view=sessions.get(key);
    if(!view || view.owner!==interaction.user.id || view.channel!==interaction.channelId || view.message!==interaction.message.id
      || !await overview.isCurrent(view.channel,view.parent))return interaction.editReply(expired);
    if(action==='pdf'&&view.model)return showWorkdayReport(interaction,view.model,{pdf:true});
    if(action==='sync'&&!view.model)return driverViews.command(interaction,'sync');
    if(action==='review'&&!view.model)return pendingViews.command(interaction,'review');
    return interaction.editReply(expired);
  }
  return async interaction=>{
    await interaction.deferReply({flags:MessageFlags.Ephemeral});
    try {
      const [,action,key]=interaction.customId.split(':');
      if(!overview)return interaction.editReply(expired);
      if(key)return await privateAction(interaction,action,key);
      if(!await overview.matches(interaction))return interaction.editReply(expired);
      switch(action){
        case 'start':return await start(interaction);
        case 'tasks':case 'summary':return await openPrivate(interaction,action);
        case 'mail':{
          const url=await mail?.currentUrl?.();
          return url?link(interaction,'Відкрити пошту',url):interaction.editReply('Панель пошти недоступна. Запусти /mail для перевірки.');
        }
        case 'pending':{
          const url=await pendingBoard?.currentUrl?.();
          if(!url)return await pendingViews.command(interaction,'review');
          const {pending}=await overview.snapshot();
          return link(interaction,pending.status==='unknown'?'Переглянути попередній звіт Pending':'Відкрити Pending',url);
        }
        case 'drivers':return await driverViews.command(interaction,'sync');
        case 'refresh':
          await clientHealth?.poll(true);await overview.refresh();
          return interaction.editReply('✅ Панель оновлено за останніми збереженими результатами.');
        default:return interaction.editReply(expired);
      }
    } catch {
      if(!interaction.autoCleanupExpired)await interaction.editReply('⚠️ Дія недоступна. Перевір панель і збережені результати через /result.');
    }
  };
}
