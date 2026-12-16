// AI Reel Studio orchestrator.
//   node orchestrator/run.mjs                    new job (topic from topics.txt or the Producer's research)
//   node orchestrator/run.mjs --topic "..."      new job with a fixed topic
//   node orchestrator/run.mjs --job <id>         resume a job (after an owner approval or a crash)
//   add --dry-run to simulate every stage without calling any AI (tests the office)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENTS, STAGES, STAGE_ROOM } from './roster.mjs';
import { runAgent } from './engines.mjs';
import { technicalCheck } from './checks.mjs';
import { person, personaPrompt } from './people.mjs';

import { CFG, ROOT, WORKFLOWS } from './config.mjs';
const JOBS = CFG.jobsDir;
const args = process.argv.slice(2);
const arg = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const DRY = args.includes('--dry-run');
const RULES = fs.readFileSync(path.join(WORKFLOWS, '_studio-rules.md'), 'utf8');

// ---------- job state ----------
function newJob(topic) {
  const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
  const id = `reel-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`;
  fs.mkdirSync(path.join(JOBS, id, 'qa'), { recursive: true });
  const job = { id, topic: topic || null, dryRun: DRY, status: 'QUEUED', stage: null, done: [], qa: {}, ownerApproved: [],
    costUsd: 0, engines: {}, createdAt: d.toISOString(), updatedAt: d.toISOString(), openMontage: CFG.openMontage, log: [] };
  // a clarified brief from the Front Desk becomes the owner's notes, which every stage applies first
  const brief = arg('--brief'); if (brief) try { fs.writeFileSync(path.join(JOBS, id, 'owner_notes.md'), `## Brief from the owner (via the Front Desk)
${fs.readFileSync(brief, 'utf8')}
`); job.fromFrontDesk = true; } catch {}
  // Clip Studio job: a normal reel (own script, 3D edit, voice, music, sfx) that also uses related YouTube clips as inserts
  if (process.argv.includes('--clipmix')) {
    job.clipMix = true;
    const gates = (arg('--gates') || '').split(',').filter(g => ['script', 'scenes', 'sound'].includes(g));
    if (gates.length) job.ownerGates = gates;
    try { fs.appendFileSync(path.join(JOBS, id, 'owner_notes.md'), `\nCLIP-MIX: this reel also uses related YouTube clips as inserts. Follow "${path.join(WORKFLOWS, '_clipmix.md')}" in every stage.\n`); } catch {}
  }
  save(job); return job;
}
const jobDir = (job) => path.join(JOBS, job.id);
function save(job) {
  job.updatedAt = new Date().toISOString();
  fs.writeFileSync(path.join(jobDir(job), 'job.json'), JSON.stringify(job, null, 2));
  emit({ type: 'job', job });
}
const load = (id) => JSON.parse(fs.readFileSync(path.join(JOBS, id, 'job.json'), 'utf8'));

// ---------- events -> office ----------
let currentJob = null;
function emit(ev) {
  ev.t = Date.now();
  if (currentJob && ev.type !== 'job') fs.appendFileSync(path.join(jobDir(currentJob), 'events.jsonl'), JSON.stringify(ev) + '\n');
  fetch(`http://127.0.0.1:${CFG.port}/api/event`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ev) }).catch(() => {});
}
function log(job, msg) { const l = `${new Date().toLocaleTimeString()}  ${msg}`; console.log(l); job.log.push(l); job.log = job.log.slice(-200); }

// ---------- one agent run ----------
async function agent(job, agentId, task, attempt, stageId, tierOverride) {
  emit({ type: 'agent', agent: agentId, state: 'working', task });
  if (DRY) return fakeAgent(job, agentId, task);
  const me = AGENTS.find(a => a.id === agentId), who = person(CFG, me);
  const role = fs.readFileSync(path.join(WORKFLOWS, me.prompt), 'utf8')
    .replaceAll('{{STUDIO}}', ROOT.split(path.sep).join('/'))
    .replaceAll('{{WORKFLOWS}}', WORKFLOWS.split(path.sep).join('/'))
    .replaceAll('{{ASSET_LIBRARY}}', CFG.assetLibrary.split(path.sep).join('/')) + personaPrompt(who);
  const r = await runAgent({ cfg: CFG, root: CFG.dataDir, jobDir: jobDir(job), agentId, rules: RULES, role, task, attempt, emit, tierOverride: tierOverride || (attempt === 1 && who.tier) || undefined });
  job.costUsd = +(job.costUsd + (r.cost || 0)).toFixed(4);
  (job.engines[stageId] ||= []).push(`${agentId}@${r.engine}${r.ok ? '' : r.limited ? ' (rate-limited)' : ' (failed)'}`);
  return r;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function fakeAgent(job, agentId, task) {
  for (const s of ['Reading the brief', 'Working on the deliverable', 'Checking the output']) { emit({ type: 'activity', agent: agentId, text: s }); await sleep(900); }
  const dir = jobDir(job), gate = /QA gate "(\w+)"/.exec(task)?.[1];
  if (gate) {
    const verdict = gate === 'scenes' && !(job.qa[gate]?.attempts) ? 'FAIL' : 'PASS';
    fs.writeFileSync(path.join(dir, 'qa', `${gate}.json`), JSON.stringify({ gate, verdict, score: verdict === 'PASS' ? 9 : 6, checks: [],
      fixes: verdict === 'FAIL' ? ['Scene 3 text sits outside the safe zone'] : [] }));
  } else {
    for (const o of (STAGES.find(s => s.id === job.stage && s.agent === agentId) || STAGES.find(s => s.agent === agentId)).out) {
      fs.mkdirSync(path.dirname(path.join(dir, o)), { recursive: true });
      fs.writeFileSync(path.join(dir, o), o === 'brief.json' ? JSON.stringify({ topic: job.topic || 'How does your brain store a memory?' }) : 'dry run');
    }
  }
  return { ok: true, result: 'STATUS: DONE' };
}

// ---------- pipeline ----------
const missing = (job, stage) => stage.out.filter(o => !fs.existsSync(path.join(jobDir(job), o)));
function readQa(job, gate) {
  try { return JSON.parse(fs.readFileSync(path.join(jobDir(job), 'qa', `${gate}.json`), 'utf8')); }
  catch { return { verdict: 'FAIL', score: 0, fixes: ['QA report missing or not valid JSON'] }; }
}
let resumeNote = '';   // set on the first stage after a pause: tells the agent to reuse good partial work
const RESUME_TEXT = ' NOTE: an earlier run of this stage was paused part-way (the computer may have been turned off). Files it left in the job folder may be complete or cut off. First check them: reuse whatever is complete and correct (video/audio must play to the end: ffprobe the duration), redo only what is missing or broken, and do not start over or re-spend work that is already good. Keep the same quality bar.';
const TECH_GATES = ['sound', 'final'];

async function runStage(job, stage) {
  job.stage = stage.id; job.stageStartedAt = new Date().toISOString(); job.status = `RUNNING_${stage.id.toUpperCase()}`; save(job);
  const maxTries = stage.qa ? CFG.maxQaRetries + 1 : 2;
  let limitWaits = 0;
  for (let attempt = 1; attempt <= maxTries; attempt++) {
    log(job, `${stage.id}: ${stage.agent} attempt ${attempt}`); save(job);
    const redo = job.qa[stage.qa]?.verdict === 'FAIL' ? ` REDO ${attempt}: the QA gate FAILED your last attempt. Fix EVERY item below, then re-check your own work against the gate checklist before you finish: ` + job.qa[stage.qa].fixes.filter(f => !/^optional/i.test(f)).map((f, i) => `(${i + 1}) ${f}`).join(' ') : '';
    const r = await agent(job, stage.agent, stage.task + resumeNote + redo, attempt, stage.id);
    resumeNote = '';
    if (r.limited && ++limitWaits <= (CFG.maxLimitWaits || 30)) {   // Claude 5-hour limit / outage: wait, do not burn a retry
      const mins = CFG.limitWaitMinutes || 15;
      log(job, `${stage.id}: Claude and Codex unavailable, waiting ${mins} min (${limitWaits}/${CFG.maxLimitWaits || 30})`); save(job);
      emit({ type: 'agent', agent: stage.agent, state: 'idle' }); await sleep(mins * 60_000); attempt--; continue;
    }
    const miss = missing(job, stage);
    emit({ type: 'agent', agent: stage.agent, state: 'idle' });
    if (!r.ok || miss.length) { log(job, `${stage.id}: failed (${r.reason || 'missing ' + miss.join(', ')})`); save(job); continue; }
    if (!stage.qa) return true;

    const gate = stage.qa, qaFile = path.join(jobDir(job), 'qa', `${gate}.json`);
    try { fs.rmSync(qaFile); } catch {}
    emit({ type: 'handoff', from: STAGE_ROOM[stage.id], to: 'qa', label: stage.id });
    emit({ type: 'agent', agent: 'qa', state: 'inspect', room: STAGE_ROOM[stage.id] });

    // 1) free technical checks first; a hard failure skips the paid AI review
    let qa;
    if (!DRY && TECH_GATES.includes(gate)) {
      const tech = technicalCheck(jobDir(job), gate);
      emit({ type: 'activity', agent: 'qa', text: `technical checks: ${tech.checks.filter(c => c.ok).length}/${tech.checks.length} passed` });
      if (!tech.ok) {
        qa = { gate, verdict: 'FAIL', score: 0, source: 'technical', checks: tech.checks, fixes: tech.checks.filter(c => !c.ok).map(c => `${c.fix} (measured: ${JSON.stringify(c.value)})`) };
        fs.writeFileSync(qaFile, JSON.stringify(qa, null, 2));
      }
    }
    // 2) AI review only when the technical checks pass
    if (!qa) {
      await agent(job, 'qa', `Check QA gate "${gate}" for this job and write qa/${gate}.json. Review attempt ${attempt}.` +
        (TECH_GATES.includes(gate) ? ` Technical checks already PASSED (qa/${gate}.tech.json); do not re-measure them, focus on what a viewer sees and hears.` : ''), 1, `qa-${gate}`, CFG.gateTier?.[gate]);
      qa = readQa(job, gate);
    }
    job.qa[gate] = { verdict: qa.verdict, score: qa.score, fixes: qa.fixes || [], attempts: attempt };
    emit({ type: 'qa', gate, verdict: qa.verdict, score: qa.score, fixes: qa.fixes || [] });
    emit({ type: 'agent', agent: 'qa', state: qa.verdict === 'PASS' ? 'pass' : 'fail' });
    log(job, `QA ${gate}: ${qa.verdict} (${qa.score}/10)`); save(job);
    if (qa.verdict === 'PASS') return true;
  }
  return false;
}

async function main() {
  fs.mkdirSync(JOBS, { recursive: true });
  const job = arg('--job') ? load(arg('--job')) : newJob(arg('--topic'));
  job.engines ||= {};
  currentJob = job;
  if (job.resumeAfterPause) { resumeNote = RESUME_TEXT; delete job.resumeAfterPause; }
  job.pid = process.pid; delete job.blockedReason;   // lets the server tell a live run from a dead one
  log(job, `Job ${job.id} ${DRY ? '(dry run) ' : ''}starting`);
  for (const stage of STAGES) {
    if (job.done.includes(stage.id)) continue;
    if (stage.clipMixOnly && (!job.clipMix || job.done.includes('scenes'))) continue;   // older clip-mix jobs already past scenes keep going
    let passed = await runStage(job, stage);
    for (let round = 1; !passed && round <= (CFG.maxAutoRedo ?? 3); round++) {   // auto-redo: never hand a failed stage to the owner until the rounds are used up
      log(job, `${stage.id}: auto-redo round ${round}/${CFG.maxAutoRedo ?? 3}`); save(job);
      passed = await runStage(job, stage);
    }
    if (!passed) {
      job.status = 'NEEDS_OWNER'; job.blockedReason = `Stage "${stage.id}" did not pass after retries`;
      log(job, job.blockedReason); save(job); return;
    }
    job.done.push(stage.id);
    if (stage.id === 'brief') { try { const b = JSON.parse(fs.readFileSync(path.join(jobDir(job), 'brief.json'), 'utf8')); job.topic = b.topic;
      if (b.from_insights?.id && !DRY) (await import('../analyze/board.mjs')).setStatus(CFG, b.from_insights.id, 'made', { job: job.id }); } catch {} }
    const next = STAGES.slice(STAGES.indexOf(stage) + 1).find(s => !s.clipMixOnly || job.clipMix);
    emit({ type: 'handoff', from: STAGE_ROOM[stage.id], to: next ? STAGE_ROOM[next.id] : 'owner', label: stage.id });
    save(job);
    if ((stage.ownerGate || (job.ownerGates || CFG.ownerGates).includes(stage.id)) && !job.ownerApproved.includes(stage.id)) {
      job.status = `AWAITING_OWNER_${stage.id.toUpperCase()}`; log(job, `Waiting for owner approval of ${stage.id}`); save(job); return;
    }
  }
  job.stage = null; job.status = 'AWAITING_OWNER_APPROVAL';
  log(job, `Reel ready for your review. Cost: $${job.costUsd}`); save(job);
}

main().catch((e) => {
  console.error(e);
  if (currentJob) { currentJob.status = 'FAILED'; currentJob.blockedReason = String(e.message || e); save(currentJob); }
  process.exitCode = 1;
});
