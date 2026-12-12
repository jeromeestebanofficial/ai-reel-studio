// Runs one agent on the cheapest engine that can do the job.
//   tier "free"   -> opencode free models (rotates through the list; a model that hits its free limit is
//                    skipped for the rest of the day) -> falls back to Claude (cheap model) when none is left
//   tier "claude:<model>" -> Claude Code headless with that model
// Retries escalate: attempt 1 uses the agent's tier, later attempts use Claude ("escalateTo").
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const CLAUDE_LIMIT_RE = /hit your .{0,20}limit|usage limit|rate.?limit|ENOTFOUND|Can't reach the API|overloaded/i;
const LIMIT_RE = /rate.?limit|quota|insufficient|exceeded|429|too many requests|free (tier|usage)|billing|credit/i;

function exhaustedFile(root) { return path.join(root, 'jobs', '.free-exhausted.json'); }
function readExhausted(root) {
  const today = new Date().toISOString().slice(0, 10);
  try { const j = JSON.parse(fs.readFileSync(exhaustedFile(root), 'utf8')); return j.day === today ? j : { day: today, models: [] }; }
  catch { return { day: today, models: [] }; }
}
function markExhausted(root, model) {
  const j = readExhausted(root); if (!j.models.includes(model)) j.models.push(model);
  fs.writeFileSync(exhaustedFile(root), JSON.stringify(j));
}

export function pickEngine(cfg, root, agentId, attempt, tierOverride) {
  const tier = tierOverride || (attempt > 1 ? (cfg.escalateTo[agentId] || cfg.escalateTo.default) : (cfg.agentTier[agentId] || cfg.agentTier.default));
  if (tier === 'free') {
    const left = cfg.freeModels.filter(m => !readExhausted(root).models.includes(m));
    if (left.length) return { kind: 'opencode', models: left };
    return { kind: 'claude', model: cfg.freeFallback };                 // free used up today -> our own
  }
  return { kind: 'claude', model: tier.split(':')[1] || 'sonnet' };
}

export async function runAgent({ cfg, root, jobDir, agentId, rules, role, task, attempt, emit, tierOverride, extraTools = [], cwd }) {
  const eng = pickEngine(cfg, root, agentId, attempt, tierOverride);
  if (eng.kind === 'opencode') {
    for (const model of eng.models) {
      emit({ type: 'activity', agent: agentId, text: `engine: ${model} (free)` });
      const r = await runOpencode({ cfg, jobDir, agentId, model, prompt: `${rules}\n\n${role}\n\n---\nJob folder: ${jobDir}\nTASK: ${task}`, emit });
      if (r.limited) { markExhausted(root, model); emit({ type: 'activity', agent: agentId, text: `${model} free limit reached, switching` }); continue; }
      return { ...r, engine: model };
    }
    const fb = { kind: 'claude', model: cfg.freeFallback };
    emit({ type: 'activity', agent: agentId, text: `free models used up, using Claude ${fb.model}` });
    return { ...(await runClaude({ cfg, jobDir, agentId, model: fb.model, rules, role, task, emit, extraTools, cwd })), engine: `claude:${fb.model}` };
  }
  emit({ type: 'activity', agent: agentId, text: `engine: Claude ${eng.model}` });
  return { ...(await runClaude({ cfg, jobDir, agentId, model: eng.model, rules, role, task, emit, extraTools, cwd })), engine: `claude:${eng.model}` };
}

function lines(child, onJson) {
  let buf = '';
  child.stdout.on('data', (chunk) => {
    buf += chunk; let nl;
    while ((nl = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, nl); buf = buf.slice(nl + 1); try { onJson(JSON.parse(l)); } catch {} }
  });
}
const short = (s) => String(s ?? '').replace(/\s+/g, ' ').slice(0, 120);

function runOpencode({ cfg, jobDir, agentId, model, prompt, emit }) {
  return new Promise((resolve) => {
    // --print-logs sends opencode's own errors to stderr. Without it a "Free usage limit reached" error is
    // retried silently forever and the job looks frozen until the stage timeout.
    const child = spawn(cfg.opencodeBin || 'opencode', ['run', '--print-logs', '-m', model, '--format', 'json', prompt], { cwd: jobDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    // free models that are going to fail tend to hang; cap them short so the Claude retry starts sooner
    let capped = false;
    const timer = setTimeout(() => { capped = true; child.kill(); }, Math.min(cfg.freeTimeoutMinutes || 15, cfg.stageTimeoutMinutes) * 60_000);
    let text = '', err = '', limitHit = false, stalled = false;
    // No model output for this long = stuck free model; give up on it so the next engine can try.
    const idleMs = (cfg.freeIdleMinutes || 4) * 60_000;
    let idle = setTimeout(() => { stalled = true; child.kill(); }, idleMs);
    const bump = () => { clearTimeout(idle); idle = setTimeout(() => { stalled = true; child.kill(); }, idleMs); };
    child.stdout.on('data', bump);
    lines(child, (m) => {
      const p = m.part || {};
      if (m.type === 'text' && p.text) { text += p.text + '\n'; emit({ type: 'activity', agent: agentId, text: short(p.text) }); }
      else if (/tool/.test(m.type) && p.tool) emit({ type: 'activity', agent: agentId, text: `${p.tool}: ${short(JSON.stringify(p.state?.input || {}))}` });
      else if (m.type === 'error') err += JSON.stringify(m) + '\n';
    });
    child.stderr.on('data', d => {
      // keep only error lines (the info logs are noisy) and stop at once when the free limit is hit
      for (const l of String(d).split(/\r?\n/)) if (/level=ERROR/.test(l)) {
        err += l + '\n';
        if (/modelID=(?!gpt-5\.4-nano)/.test(l) && LIMIT_RE.test(l)) { limitHit = true; child.kill(); }
      }
    });
    child.on('error', (e) => { err += String(e); });
    child.on('close', (code) => {
      clearTimeout(timer); clearTimeout(idle);
      if (stalled) err += `no output for ${idleMs / 60_000} min (free model stuck)\n`;
      if (capped) err += `free model took over ${cfg.freeTimeoutMinutes || 15} min; handing to Claude\n`;
      const limited = (limitHit || LIMIT_RE.test(err) || stalled) && !/STATUS:\s*DONE/.test(text);
      const failed = /STATUS:\s*FAILED(.*)$/m.exec(text);
      resolve({ ok: code === 0 && !failed && /STATUS:\s*DONE/.test(text), limited, cost: 0,
        reason: failed ? failed[1].trim() : (code || err.trim() ? short(err) || `exit ${code}` : ''), result: text });
    });
  });
}

function runClaude({ cfg, jobDir, agentId, model, rules, role, task, emit, extraTools = [], cwd }) {
  const args = [
    '-p', `Job folder: ${jobDir} (your working directory; read job.json first).\n\nTASK: ${task}`,
    '--append-system-prompt', `${rules}\n\n${role}`,
    '--model', model, '--output-format', 'stream-json', '--verbose',
    '--add-dir', cfg.projectsRoot, '--max-budget-usd', String(cfg.maxBudgetUsdPerStage),
    '--add-dir', jobDir, '--allowedTools', ...cfg.allowedTools, ...extraTools,
  ];
  return new Promise((resolve) => {
    const child = spawn('claude', args, { cwd: cwd || jobDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => child.kill(), cfg.stageTimeoutMinutes * 60_000);
    // no stream output for this long = hung (tool calls and progress keep bumping it during real work)
    const idleMs = (cfg.claudeIdleMinutes || 15) * 60_000;
    let stalled = false, idle = setTimeout(() => { stalled = true; child.kill(); }, idleMs);
    child.stdout.on('data', () => { clearTimeout(idle); idle = setTimeout(() => { stalled = true; child.kill(); }, idleMs); });
    let result = '', cost = 0, limited = false;
    lines(child, (m) => {
      if (m.type === 'assistant') for (const c of m.message?.content || []) {
        if (c.type === 'tool_use') { const i = c.input || {}; emit({ type: 'activity', agent: agentId, text: `${c.name}: ${short(i.command || i.file_path || i.query || i.url || i.skill || i.pattern || '')}` }); }
        if (c.type === 'text' && CLAUDE_LIMIT_RE.test(c.text) && c.text.length < 300) limited = true;
        if (c.type === 'text' && c.text.trim()) emit({ type: 'activity', agent: agentId, text: short(c.text) });
      }
      if (m.type === 'result') { result = m.result || ''; cost = m.total_cost_usd || 0; }
    });
    child.stderr.on('data', d => console.error(String(d)));
    child.on('close', (code) => {
      clearTimeout(timer); clearTimeout(idle);
      const failed = /STATUS:\s*FAILED(.*)$/m.exec(result);
      resolve({ ok: code === 0 && !failed && !stalled && !limited, limited, cost, reason: stalled ? `no output for ${idleMs / 60_000} min (hung)` : failed ? failed[1].trim() : (code ? `exit ${code}` : ''), result });
    });
  });
}
