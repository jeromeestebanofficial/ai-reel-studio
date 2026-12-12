// Daily insights: collect stats (free) -> Video Analyst agent (free model first) -> report.md + ideas.json.
//   node analyze/run.mjs
import fs from 'node:fs';
import path from 'node:path';
import { CFG, WORKFLOWS } from '../orchestrator/config.mjs';
import { runAgent } from '../orchestrator/engines.mjs';
import { collect } from './collect.mjs';
import { mergeIdeas } from './board.mjs';
import { runCheck } from './check.mjs';

const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '').replace(/^(\d{8})/, '$1-');
const dir = path.join(CFG.dataDir, 'analytics', stamp);
const emit = (ev) => { ev.t = Date.now(); fetch(`http://127.0.0.1:${CFG.port}/api/event`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ev) }).catch(() => {}); };
const status = (s, extra = {}) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'status.json'), JSON.stringify({ status: s, at: new Date().toISOString(), ...extra })); emit({ type: 'insights', status: s, id: stamp }); };

try {
  status('COLLECTING');
  emit({ type: 'agent', agent: 'analyst', state: 'working', task: 'Collecting views, retention and niche trends' });
  const data = await collect(CFG, dir);
  emit({ type: 'activity', agent: 'analyst', text: `data: ${(data.youtube.videos || []).length} of your videos, ${data.trends.reduce((s, t) => s + t.videos.length, 0)} trending niche videos` });

  status('ANALYSING');
  const role = fs.readFileSync(path.join(WORKFLOWS, 'analyst.md'), 'utf8');
  const rules = 'You run headless; nobody can answer questions. Never print secrets. Work only in your working folder. The LAST line of your reply must be STATUS: DONE or STATUS: FAILED <reason>.';
  let ok = false, cost = 0;
  for (let attempt = 1; attempt <= 2 && !ok; attempt++) {
    const r = await runAgent({ cfg: CFG, root: CFG.dataDir, jobDir: dir, agentId: 'analyst', rules, role, attempt, emit,
      task: `Analyse data.json in this folder and write report.md and ideas.json. Owner niche: ${(CFG.niche || []).join(', ') || 'not set (infer it from the videos)'}.` });
    cost += r.cost || 0;
    try { const ideas = JSON.parse(fs.readFileSync(path.join(dir, 'ideas.json'), 'utf8')); ok = Array.isArray(ideas) && ideas.length > 0 && fs.existsSync(path.join(dir, 'report.md')); } catch { ok = false; }
  }
  emit({ type: 'agent', agent: 'analyst', state: ok ? 'pass' : 'fail' });
  status(ok ? 'READY' : 'FAILED', { costUsd: +cost.toFixed(4) });
  if (ok) {
    fs.writeFileSync(path.join(CFG.dataDir, 'analytics', 'latest.txt'), stamp);
    const m = mergeIdeas(CFG, JSON.parse(fs.readFileSync(path.join(dir, 'ideas.json'), 'utf8')), stamp);
    emit({ type: 'activity', agent: 'analyst', text: `idea board: ${m.added} new, ${m.merged} seen before` });
    await runCheck().catch(e => console.error('checker:', e.message));
  }
  console.log(ok ? `Insights ready: ${dir}` : 'Analysis failed');
} catch (e) {
  status('FAILED', { error: e.message }); emit({ type: 'agent', agent: 'analyst', state: 'fail' }); console.error(e); process.exitCode = 1;
}
