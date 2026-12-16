import fs from 'node:fs';
import path from 'node:path';

// Each job has one current step. Separate jobs can use the same person concurrently.
export function currentStep(log) {
  const lines = log.trimEnd().split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    let ev;
    try { ev = JSON.parse(lines[i]); } catch { continue; }
    if (ev.type === 'agent') {
      return { agent: ev.agent, engine: ev.state === 'working' ? 'Starting' : null };
    }
    if (ev.type !== 'activity') continue;
    if (ev.engine) return { agent: ev.agent, engine: ev.engine };
    // Workers started before engine metadata was added still report switches as text.
    const text = ev.text || '';
    if (text.startsWith('Claude unavailable or at limit, switching to Codex')) return { agent: ev.agent, engine: 'Codex' };
    const model = /^(?:engine: |free models used up, using )(.+)/.exec(text);
    if (model) return { agent: ev.agent, engine: model[1] };
  }
  return {};
}

export function workerSnapshot(root, jobs, tasks, people, agents, alive) {
  const rows = [];
  function append(job, folder) {
    if (!job.pid || !alive(job.pid) || job.dryRun || !/^[\w-]+$/.test(job.id)) return;
    let step;
    try { step = currentStep(fs.readFileSync(path.join(root, folder, job.id, 'events.jsonl'), 'utf8')); }
    catch { return; }
    const waiting = step.engine === 'Waiting' || (!step.engine && /waiting \d+ min/.test(job.log?.at(-1) || ''));
    if (!step.agent || (!step.engine && !waiting)) return;
    const role = agents.find(a => a.id === step.agent)?.name || step.agent;
    rows.push({ id: job.id, name: people[step.agent]?.name || role, role,
      title: job.topic || job.title || job.id, engine: step.engine || 'Waiting', waiting });
  }
  for (const job of jobs) if (/^RUNNING_/.test(job.status)) append(job, 'jobs');
  for (const task of tasks) if (task.status === 'RUNNING') append(task, 'tasks');
  return rows.sort((a, b) => Number(a.waiting) - Number(b.waiting));
}
