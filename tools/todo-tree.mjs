/** Deterministic Todo Tree view; roadmap state remains the only source of status. */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadProject,validateProject,safePath} from './roadmap.mjs';
const tags={todo:'TODO',in_progress:'IN_PROGRESS',blocked:'BLOCKED',env_blocked:'ENV_BLOCKED',done:'DONE'};
const oneLine=value=>String(value??'').replace(/\s+/g,' ').trim();
export function renderTodoTree({metadata,state}) {
 const counts=Object.fromEntries(Object.keys(tags).map(status=>[status,0]));
 for(const task of metadata.tasks){const status=state.tasks[task.id]?.status;if(!Object.hasOwn(tags,status))throw new Error('Invalid task status: '+task.id);counts[status]++;}
 const lines=['# Roadmap — Todo Tree','',
  'Автоматичне представлення [tasks.json](tasks.json) та [state.json](../.workflow/state.json).',
  'Статуси змінюються у state.json; цей файл не редагується вручну.',
  'Оновлення: `node tools/todo-tree.mjs`. Перевірка: `node tools/todo-tree.mjs --check`.',
  '',`Усього: ${metadata.tasks.length}. Завершено: ${counts.done}. Заплановано: ${counts.todo}. У роботі: ${counts.in_progress}. Заблоковано: ${counts.blocked+counts.env_blocked}.`,
  '', 'Завершення реалізації не означає виконання live-перевірок: межі в evidence і CURRENT.',
  'Наступна доступна задача є рекомендацією, а не дозволом починати роботу.',''];
 for(const status of ['in_progress','blocked','env_blocked','todo','done']) {
  const tasks=metadata.tasks.filter(task=>state.tasks[task.id].status===status);
  if(!tasks.length)continue;
  lines.push(`## ${tags[status]} · ${tasks.length}`,'');
  for(const task of tasks) {
   const entry=state.tasks[task.id];
   lines.push(`- ${tags[status]} ${task.id} — ${oneLine(task.title)}`);
   lines.push(`  [Картка](${path.posix.relative('roadmap',task.path)})${entry.evidence?` · [Перевірки](${path.posix.relative('roadmap',entry.evidence)})`:''}`);
   if(entry.block_reason)lines.push(`  Причина: ${oneLine(entry.block_reason)}`);
   lines.push('');
  }
 }
 return lines.join('\n');
}
export function syncTodoTree(root,{check=false}={}) {
 const project=loadProject(root),errors=validateProject(project);
 if(errors.length)throw new Error(errors.join('\n'));
 const target=safePath(root,'roadmap/TODO.md'),text=renderTodoTree(project);
 const current=fs.existsSync(target)&&fs.readFileSync(target,'utf8')===text;
 if(check&&!current)throw new Error('Todo Tree roadmap is stale. Run node tools/todo-tree.mjs');
 if(!check&&!current)fs.writeFileSync(target,text,'utf8');
 return {tasks:project.metadata.tasks.length,current:true};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
 try {
  const args=process.argv.slice(2);if(args.length>1||args.length===1&&args[0]!=='--check')throw new Error('Usage: node tools/todo-tree.mjs [--check]');
  console.log(JSON.stringify(syncTodoTree(path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),{check:args.includes('--check')}),null,2));
 }catch(error){console.error(error.message);process.exitCode=1;}
}
