import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {validateProject,nextTask,safePath} from '../roadmap.mjs';
const cli=fileURLToPath(new URL('../roadmap.mjs',import.meta.url));
function fixture(testContext) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'dpd-roadmap-')); testContext.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,'roadmap/tasks'),{recursive:true}); fs.mkdirSync(path.join(root,'.workflow/evidence'),{recursive:true});
  const tasks=['S00-01','S00-02','S00-03'].map((id,taskIndex)=>({id,title:id,stage:'S00',path:`roadmap/tasks/${id}.md`,depends_on:taskIndex?[`S00-0${taskIndex}`]:[],gates:taskIndex===1?['G_TEST']:[],context:[],acceptance_count:1}));
  for(const task of tasks) fs.writeFileSync(path.join(root,task.path),'# '+task.id+'\n');
  const project={root,metadata:{schema_version:1,stages:{S00:{title:'Test'}},tasks},state:{schema_version:1,active_task:null,tasks:Object.fromEntries(tasks.map(task=>[task.id,{status:'todo',evidence:null,block_reason:null}])),gates:{G_TEST:{status:'pending',evidence:null,note:null}}}};
  return project;
}
function done(project,id) {
  const relative='.workflow/evidence/'+id+'.json';
  project.state.tasks[id]={status:'done',evidence:relative,block_reason:null};
  fs.writeFileSync(path.join(project.root,relative),JSON.stringify({task_id:id,outcome:'passed',checks:[{phase:'green',exit_code:0}]}));
}
function save(project){fs.writeFileSync(path.join(project.root,'roadmap/tasks.json'),JSON.stringify(project.metadata));fs.writeFileSync(path.join(project.root,'.workflow/state.json'),JSON.stringify(project.state));}
test('valid project selects first task',testContext=>{const project=fixture(testContext);assert.deepEqual(validateProject(project),[]);assert.equal(nextTask(project).task.id,'S00-01');});
test('pending gate blocks successor',testContext=>{const project=fixture(testContext);done(project,'S00-01');assert.deepEqual(validateProject(project),[]);assert.equal(nextTask(project).task,null);});
test('approved gate and completed dependency unlock successor',testContext=>{const project=fixture(testContext);done(project,'S00-01');project.state.gates.G_TEST={status:'approved',evidence:'docs/decisions.md: approved synthetic test'};assert.deepEqual(validateProject(project),[]);assert.equal(nextTask(project).task.id,'S00-02');});
test('in-progress task is returned before a ready task',testContext=>{const project=fixture(testContext);project.state.tasks['S00-03'].status='in_progress';project.state.active_task='S00-03';assert.equal(nextTask(project).task.id,'S00-03');assert.equal(nextTask(project).reason,'in_progress');assert.ok(nextTask(project).blockers.length);});
test('dependency cycle is rejected',testContext=>{const project=fixture(testContext);project.metadata.tasks[0].depends_on=['S00-03'];assert.match(validateProject(project).join('\n'),/cycle/);});
test('unknown dependency and gate are rejected',testContext=>{const project=fixture(testContext);project.metadata.tasks[0].depends_on=['S99-01'];project.metadata.tasks[0].gates=['G_UNKNOWN'];assert.match(validateProject(project).join('\n'),/Unknown dependency/);assert.match(validateProject(project).join('\n'),/Unknown gate/);});
test('duplicate IDs and empty graph are rejected',testContext=>{const project=fixture(testContext);project.metadata.tasks.push(project.metadata.tasks[0]);assert.match(validateProject(project).join('\n'),/Duplicate task/);project.metadata.tasks=[];assert.match(validateProject(project).join('\n'),/empty/);});
test('missing card is rejected',testContext=>{const project=fixture(testContext);fs.unlinkSync(path.join(project.root,project.metadata.tasks[0].path));assert.match(validateProject(project).join('\n'),/Invalid card/);});
test('path traversal and escaping symlink are rejected',testContext=>{const project=fixture(testContext);assert.throws(()=>safePath(project.root,'../outside'));fs.symlinkSync(os.tmpdir(),path.join(project.root,'escape'));assert.throws(()=>safePath(project.root,'escape'));});
test('done requires real matching evidence with a successful check',testContext=>{const project=fixture(testContext);project.state.tasks['S00-01'].status='done';assert.match(validateProject(project).join('\n'),/Invalid evidence/);done(project,'S00-01');assert.deepEqual(validateProject(project),[]);const evidencePath=path.join(project.root,project.state.tasks['S00-01'].evidence);fs.writeFileSync(evidencePath,JSON.stringify({task_id:'S00-01',outcome:'passed',checks:[{phase:'green',exit_code:1}]}));assert.match(validateProject(project).join('\n'),/No successful/);});
test('done requires finished dependencies and approved gates',testContext=>{const project=fixture(testContext);done(project,'S00-02');const validationErrors=validateProject(project).join('\n');assert.match(validationErrors,/unfinished dependency/);assert.match(validationErrors,/unapproved gate/);});
test('blocked task requires reason and is not silently selected',testContext=>{const project=fixture(testContext);project.state.tasks['S00-01'].status='blocked';assert.match(validateProject(project).join('\n'),/needs a reason/);project.state.tasks['S00-01'].block_reason='Owner decision required';assert.deepEqual(validateProject(project),[]);assert.equal(nextTask(project).task,null);});
test('active state consistency and one writer are enforced',testContext=>{const project=fixture(testContext);project.state.tasks['S00-01'].status='in_progress';assert.match(validateProject(project).join('\n'),/active_task/);project.state.active_task='S00-01';assert.deepEqual(validateProject(project),[]);project.state.tasks['S00-02'].status='in_progress';assert.match(validateProject(project).join('\n'),/Only one/);});
test('approved gates need evidence and state cannot contain unknown tasks',testContext=>{const project=fixture(testContext);project.state.gates.G_TEST.status='approved';project.state.tasks['S99-01']={status:'todo'};const validationErrors=validateProject(project).join('\n');assert.match(validationErrors,/decision\/evidence/);assert.match(validationErrors,/unknown task/);});
test('CLI next and show are read-only, never execute card commands',testContext=>{const project=fixture(testContext);save(project);const card=path.join(project.root,project.metadata.tasks[0].path);fs.writeFileSync(card,'# Task\n```sh\ntouch SHOULD_NOT_EXIST\n```\n');const before=fs.readFileSync(path.join(project.root,'.workflow/state.json'));for(const args of [['next'],['show','S00-01'],['context','S00-01']]){const result=spawnSync(process.execPath,[cli,...args,'--root',project.root],{cwd:project.root,encoding:'utf8'});assert.equal(result.status,0,result.stderr);}assert.deepEqual(fs.readFileSync(path.join(project.root,'.workflow/state.json')),before);assert.equal(fs.existsSync(path.join(project.root,'SHOULD_NOT_EXIST')),false);});
test('CLI invalid ID and malformed JSON return failure',testContext=>{const project=fixture(testContext);save(project);assert.notEqual(spawnSync(process.execPath,[cli,'show','S99-99','--root',project.root]).status,0);fs.writeFileSync(path.join(project.root,'.workflow/state.json'),'{');assert.notEqual(spawnSync(process.execPath,[cli,'next','--root',project.root]).status,0);});
