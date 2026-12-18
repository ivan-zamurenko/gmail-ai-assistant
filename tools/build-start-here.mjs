/** Build a self-contained, searchable reader for managed Markdown. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {syncTodoTree} from './todo-tree.mjs';
import {safePath} from './roadmap.mjs';
export const escapeHtml = text => String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
export function buildReader(root) {
  const hasRoadmap=fs.existsSync(safePath(root,'roadmap/tasks.json'))&&fs.existsSync(safePath(root,'.workflow/state.json'));
  const taskCount=hasRoadmap?syncTodoTree(root).tasks:0;
  const manifest=JSON.parse(fs.readFileSync(safePath(root,'DOCS_MANIFEST.json'),'utf8'));
  if (!Array.isArray(manifest.files) || !manifest.files.length) throw new Error('Empty document manifest');
  const preferred=['00_READ_FIRST.md','README.md','INSTALL_RU.md','AGENTS.md','COPILOT_SETUP_RU.md','CODEX_SETUP_RU.md','docs/copilot/WORKFLOW_RU.md','docs/discord-bot.md','docs/queue-contract.md','docs/discord/RUNBOOK_RU.md','docs/audit/LOCAL_BASELINE.md','docs/audit/GITHUB_BASELINE.md','docs/INDEX.md','roadmap/ROADMAP.md'];
  const files=[...manifest.files].sort((leftPath,rightPath)=>{
    const leftPriorityIndex=preferred.indexOf(leftPath),rightPriorityIndex=preferred.indexOf(rightPath);
    if(leftPriorityIndex>=0 || rightPriorityIndex>=0) return (leftPriorityIndex<0?999:leftPriorityIndex)-(rightPriorityIndex<0?999:rightPriorityIndex);
    return leftPath.localeCompare(rightPath);
  });
  const docs=files.map((relative,index)=>{
    const text=new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(safePath(root,relative)));
    const title=text.match(/^#\s+(.+)$/m)?.[1]??relative;
    return {relative,text,title,id:'doc-'+index};
  });
  const navigationHtml=docs.map(document=>`<a class="nav" href="#${document.id}" data-target="${document.id}">${escapeHtml(document.title)}<small>${escapeHtml(document.relative)}</small></a>`).join('\n');
  const content=docs.map((document,index)=>`<article id="${document.id}" tabindex="-1"${index?' hidden':''}><p class="path"><a href="${escapeHtml(document.relative)}">${escapeHtml(document.relative)}</a></p><h1>${escapeHtml(document.title)}</h1><pre class="markdown">${escapeHtml(document.text)}</pre></article>`).join('\n');
  const html=`<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>DPD Assistance - Markdown execution kit</title><style>
:root{color-scheme:light dark;--bg:#f5f6f7;--panel:#fff;--text:#20282f;--muted:#53616c;--line:#d7dde2;--accent:#aa1735}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.65 system-ui,sans-serif}header{padding:16px 24px;background:var(--panel);border-bottom:1px solid var(--line);display:flex;gap:16px;align-items:center;flex-wrap:wrap}header strong{font-size:20px}header span{color:var(--muted)}button,input{font:inherit;color:inherit;background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:8px 12px}button{cursor:pointer}#toggle{margin-left:auto}#layout{display:grid;grid-template-columns:320px minmax(0,1fr)}aside{height:calc(100vh - 85px);position:sticky;top:0;overflow:auto;padding:16px;border-right:1px solid var(--line);background:var(--panel)}#search{width:100%;margin-bottom:10px}.nav{display:block;padding:10px;color:var(--text);text-decoration:none;border-bottom:1px solid var(--line);line-height:1.4}.nav small{display:block;font-size:11px;color:var(--muted);overflow-wrap:anywhere}.nav.active{border-left:4px solid var(--accent);background:var(--bg)}main{min-width:0;padding:28px clamp(18px,4vw,64px)}article{max-width:1100px;margin:auto}h1{font-size:32px;line-height:1.2}.path{font-size:13px;overflow-wrap:anywhere}a{color:var(--accent)}.markdown{font:15px/1.7 ui-monospace,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--panel);padding:24px;border:1px solid var(--line);border-radius:8px}.hint{font-size:13px;color:var(--muted)}[hidden]{display:none!important}:focus-visible{outline:3px solid var(--accent);outline-offset:3px}body.dark{--bg:#15191d;--panel:#20262c;--text:#e6ebef;--muted:#aebac3;--line:#46515b;--accent:#ff9eb2}@media(max-width:850px){#layout{grid-template-columns:1fr}aside{position:static;height:auto;max-height:40vh;border-bottom:1px solid var(--line)}main{padding:20px 12px}.markdown{padding:14px}h1{font-size:25px}}
</style></head><body><header><strong>DPD Assistance</strong><span>Комплект v1.2 / ${taskCount} задач / ${docs.length} Markdown-файлів</span><button id="toggle" type="button">Світла / темна</button></header><div id="layout"><aside aria-label="Документи"><label for="search">Пошук</label><input id="search" type="search" placeholder="S01-01, dryRun, Gmail..."><p id="count" class="hint" aria-live="polite"></p><nav>${navigationHtml}</nav></aside><main><p class="hint">Документи доступні офлайн. Тут показано повний Markdown; джерелом залишаються файли .md. Поточні статуси задач дивіться в .workflow/CURRENT.md та .workflow/state.json.</p>${content}</main></div><script>
'use strict';
const links=[...document.querySelectorAll('.nav')],articles=[...document.querySelectorAll('article')];
function select(){let id=location.hash.slice(1);if(!articles.some(article=>article.id===id))id=articles[0].id;for(const article of articles)article.hidden=article.id!==id;for(const navigationLink of links){const active=navigationLink.dataset.target===id;navigationLink.classList.toggle('active',active);if(active)navigationLink.setAttribute('aria-current','page');else navigationLink.removeAttribute('aria-current');}}
function search(){const searchQuery=document.getElementById('search').value.trim().toLocaleLowerCase();let count=0;for(const navigationLink of links){const article=document.getElementById(navigationLink.dataset.target);navigationLink.hidden=!!searchQuery&&!article.textContent.toLocaleLowerCase().includes(searchQuery);if(!navigationLink.hidden)count++;}document.getElementById('count').textContent=count+' / '+links.length;}
window.addEventListener('hashchange',select);document.getElementById('search').addEventListener('input',search);document.getElementById('toggle').addEventListener('click',()=>document.body.classList.toggle('dark'));select();search();
</script></body></html>`;
  fs.writeFileSync(safePath(root,'START_HERE.html'),html,'utf8');
  return {documents:docs.length,bytes:Buffer.byteLength(html)};
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const args=process.argv.slice(2);let root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
  if(args.length){if(args.length!==2||args[0]!=='--root')throw new Error('Usage: node tools/build-start-here.mjs [--root PATH]');root=path.resolve(args[1]);}
  console.log(JSON.stringify(buildReader(root),null,2));
 }catch(error){console.error(error.message);process.exitCode=1;}
}
