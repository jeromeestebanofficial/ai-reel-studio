// Runs one non-reel office task (dev, calendar & email, job hunting, social media, or a direct ask to one person).
//   node orchestrator/task.mjs --task <id>
// The server creates tasks/<id>/job.json and starts this script when the assigned people are on shift
// (or right away for urgent tasks / on-call people). Nothing is ever sent, posted or applied for: results wait for the owner.
import fs from 'node:fs';
import path from 'node:path';
import { AGENTS } from './roster.mjs';
import { DEPARTMENTS, DEPT_TIER, GOOGLE_HOWTO } from './departments.mjs';
import { runAgent } from './engines.mjs';
import { person, personaPrompt } from './people.mjs';
import { CFG, WORKFLOWS } from './config.mjs';

export const TASKS = path.join(CFG.dataDir, 'tasks');
const args = process.argv.slice(2), id = args[args.indexOf('--task') + 1];
if (!/^[\w-]+$/.test(id || '')) { console.error('usage: --task <id>'); process.exit(1); }
const dir = path.join(TASKS, id), file = path.join(dir, 'job.json');
const task = JSON.parse(fs.readFileSync(file, 'utf8'));
const RULES = fs.readFileSync(path.join(WORKFLOWS, '_office-rules.md'), 'utf8');

function emit(ev) {
  ev.t = Date.now();
  if (ev.type !== 'task') fs.appendFileSync(path.join(dir, 'events.jsonl'), JSON.stringify(ev) + '\n');
  return fetch(`http://127.0.0.1:${CFG.port}/api/event`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ev) }).catch(() => {});
}
function save() { task.updatedAt = new Date().toISOString(); fs.writeFileSync(file, JSON.stringify(task, null, 2)); emit({ type: 'task', task }); }
const log = (m) => { task.log.push(`${new Date().toLocaleTimeString()}  ${m}`); task.log = task.log.slice(-100); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export function stepsFor(t) {
  if (t.dept === 'direct') return [{ agent: t.agent, task: 'Do the owner\'s request in job.json as yourself, using your role\'s expertise. Write result.md for the owner.' }];
  return DEPARTMENTS[t.dept].kinds[t.kind].steps;
}

async function main() {
  task.status = 'RUNNING'; task.startedAt ||= new Date().toISOString(); task.pid = process.pid; save();
  const dept = DEPARTMENTS[task.dept] || {}, steps = stepsFor(task);
  fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  for (let i = task.step || 0; i < steps.length; i++) {
    const s = steps[i], me = AGENTS.find(a => a.id === s.agent), who = person(CFG, me);
    task.step = i; task.agent = s.agent; save();
    await emit({ type: 'agent', agent: s.agent, state: 'working', task: `${task.title}` });
    if (i > 0) await emit({ type: 'handoff', from: AGENTS.find(a => a.id === steps[i - 1].agent).room, to: me.room });
    log(`${who.name} (${me.name}) started step ${i + 1}/${steps.length}`);
    let r;
    if (task.dryRun) {
      for (const t of ['Reading the request', 'Working on it', 'Writing it up']) { await emit({ type: 'activity', agent: s.agent, text: t }); await sleep(1500); }
      fs.writeFileSync(path.join(dir, i === steps.length - 1 ? 'result.md' : `out/${s.agent}.md`), `## Dry run\n${who.name} would do: ${s.task}\n\nRequest: ${task.request || '(none)'}\n`);
      r = { ok: true, cost: 0, engine: 'dry-run' };
    } else {
      const role = fs.readFileSync(path.join(WORKFLOWS, me.prompt || 'generalist.md'), 'utf8') + personaPrompt(who);
      const tier = who.tier || CFG.agentTier[s.agent] || DEPT_TIER[s.agent] || 'claude:haiku';
      const cwd = task.dept === 'dev' && task.projectDir ? task.projectDir : undefined;
      for (let attempt = 1; attempt <= 2; attempt++) {
        r = await runAgent({ cfg: CFG, root: CFG.dataDir, jobDir: dir, agentId: s.agent, rules: RULES, role, attempt, emit,
          tierOverride: attempt === 1 ? tier : undefined, cwd,
          task: `${s.task}${dept.howto || s.agent === 'exec_assistant' ? '\n\n' + GOOGLE_HOWTO : ''}${cwd ? `\nYou are running inside the project folder ${cwd}. Write out/ files and result.md into the job folder ${dir}.` : ''}` });
        task.costUsd = +((task.costUsd || 0) + (r.cost || 0)).toFixed(4);
        (task.engines ||= []).push(`${s.agent}@${r.engine}${r.ok ? '' : ' (failed)'}`);
        if (r.ok) break;
        log(`${who.name}: attempt ${attempt} failed (${r.reason}); ${attempt < 2 ? 'retrying on a stronger model' : 'giving up'}`);
      }
    }
    if (!r.ok) {
      task.status = 'FAILED'; task.error = r.reason || 'failed'; save();
      await emit({ type: 'agent', agent: s.agent, state: 'idle' });
      await emit({ type: 'activity', agent: s.agent, text: `Couldn't finish: ${task.error}` });
      return;
    }
    log(`${who.name} finished`);
    await emit({ type: 'agent', agent: s.agent, state: 'done', task: task.title });
  }
  if (!fs.existsSync(path.join(dir, 'result.md'))) {
    const outs = fs.readdirSync(path.join(dir, 'out')).map(f => `- out/${f}`).join('\n');
    fs.writeFileSync(path.join(dir, 'result.md'), `The team finished but did not write a summary.\n\nFiles:\n${outs}\n`);
  }
  task.status = 'DONE'; task.finishedAt = new Date().toISOString(); save();
}

main().catch(async (e) => { task.status = 'FAILED'; task.error = String(e.message || e); save(); await sleep(300); });
