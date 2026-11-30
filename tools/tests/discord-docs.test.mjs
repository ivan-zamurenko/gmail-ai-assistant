import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const read=relativePath=>fs.readFileSync(path.join(root,relativePath),'utf8');
const json=relativePath=>JSON.parse(read(relativePath));
const required=['docs/discord-bot.md','docs/queue-contract.md','docs/discord/RUNBOOK_RU.md','docs/discord/TEST_MATRIX.md','docs/audit/GITHUB_BASELINE.md','docs/audit/UPDATE_V1_2.md'];
test('Discord documentation is included in the managed manifest',()=>{
 const files=json('DOCS_MANIFEST.json').files;
 for(const documentPath of required){assert.ok(files.includes(documentPath),documentPath); assert.ok(read(documentPath).length>1500,documentPath);}
});
test('the roadmap has a dedicated existing-bot workstream',()=>{
 const roadmap=json('roadmap/tasks.json');assert.ok(roadmap.stages.S09);
 for(let taskNumber=1;taskNumber<=12;taskNumber++)assert.ok(roadmap.tasks.some(task=>task.id===`S09-${String(taskNumber).padStart(2,'0')}`));
});
test('queue task context includes both contract mirrors and Firestore rules',()=>{
 const task=json('roadmap/tasks.json').tasks.find(task=>task.id==='S09-01');assert.ok(task);
 for(const relativePath of ['bot/src/contract.js','src/queue/contract.js','firestore.rules'])assert.ok(task.context.includes(relativePath),relativePath);
});
test('current capabilities distinguish implemented commands from live verification',()=>{
 const commands=json('docs/discord/capabilities.json').commands;
 assert.equal(commands.find.status,'implemented_unverified_live');
 assert.equal(commands['reschedule.all'].status,'implemented_unverified_live');
 for(const commandName of ['reschedule.parcel','reschedule.barcodes','reschedule.retry'])assert.equal(commands[commandName].status,'implemented_unverified_live');
 assert.equal(commands.todo.status,'implemented_unverified_live');
});
test('bot guide retains OWNER-D01 and no-email-send boundary',()=>{
 const documentText=read('docs/discord-bot.md');assert.match(documentText,/OWNER-D01/);assert.match(documentText,/dry_run:false/);assert.match(documentText,/auto-send/);assert.match(documentText,/S06-05/);
});
test('toolchain explicitly covers two dependency installations and the existing test',()=>{
 const documentText=read('docs/toolchain.md');for(const expectedText of ['npm ci','npm --prefix bot ci','docs/TESTING.md','bot/package-lock.json'])assert.ok(documentText.includes(expectedText),expectedText);
});
test('release integrates bot evidence without forcing unfinished optional modes',()=>{
 const roadmap=json('roadmap/tasks.json');const get=id=>roadmap.tasks.find(task=>task.id===id);
 assert.ok(get('S08-03').depends_on.includes('S09-12'));
 const seen=new Set();function walk(id){if(seen.has(id))return;seen.add(id);for(const dependencyId of get(id).depends_on)walk(dependencyId);}walk('S09-12');
 assert.ok(!seen.has('S09-10'));assert.ok(!seen.has('S09-11'));
});
test('each added bot card contains baseline, boundaries, acceptance, and evidence',()=>{
 for(let taskNumber=1;taskNumber<=12;taskNumber++){
  const id=`S09-${String(taskNumber).padStart(2,'0')}`;const documentText=read(`roadmap/tasks/${id}.md`);
  for(const heading of ['## Baseline','## Scope','## Acceptance','## Evidence'])assert.ok(documentText.includes(heading),id+' '+heading);
  assert.ok(documentText.includes(`.workflow/evidence/${id}.json`));
 }
});
test('new source provenance is distinct from the historical baseline',()=>{
 const documentText=read('docs/audit/GITHUB_BASELINE.md');assert.ok(documentText.includes('gmail-ai-assistant-main.zip'));
 assert.match(documentText,/b92e58bc30740f105fc94ef20fc266eb7a6c1eaa2d9201f279bd0dca8e1e3077/);
 assert.ok(read('docs/audit/BASELINE.md').includes('GITHUB_BASELINE.md'));
});
test('source-based docs do not silently use the old worker or storage architecture',()=>{
 const architectureText=read('docs/architecture.md');for(const expectedText of ['bot/','src/offscreen/','src/queue/','firestore.rules','OWNER-D01'])assert.ok(architectureText.includes(expectedText),expectedText);
 assert.ok(read('AGENTS.md').includes('bot/package-lock.json'));
 assert.ok(json('.workflow/state.json').gates.G_DISCORD_ACCESS);
});

test('historical Discord probe is excluded from default test discovery',()=>{
 assert.ok(fs.existsSync(path.join(root,'checks/github/offline-discord.probe.mjs')));
 assert.ok(!fs.existsSync(path.join(root,'checks/github/offline-discord.test.mjs')));
});
