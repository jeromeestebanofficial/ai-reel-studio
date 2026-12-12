// Owner chat: answers questions about a job and turns feedback into a proposed action.
// The model never executes anything; actions are shown as cards the owner must Confirm.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { STAGES } from '../orchestrator/roster.mjs';

const ACTIONS = ['none', 'revise', 'retry', 'approve', 'publish', 'new_reel'];

export function chatFile(cfg, jobId) {
  return jobId && jobId !== '_global' ? path.join(cfg.jobsDir, jobId, 'chat.jsonl') : path.join(cfg.dataDir, 'chat-global.jsonl');
}
export function readChat(cfg, jobId) {
  const f = chatFile(cfg, jobId);
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
export function writeChat(cfg, jobId, msgs) {
  fs.writeFileSync(chatFile(cfg, jobId), msgs.map(m => JSON.stringify(m)).join('\n') + '\n');
}
export function appendChat(cfg, jobId, msg) {
  msg.id ||= crypto.randomBytes(6).toString('hex'); msg.t ||= Date.now();
  fs.mkdirSync(path.dirname(chatFile(cfg, jobId)), { recursive: true });
  fs.appendFileSync(chatFile(cfg, jobId), JSON.stringify(msg) + '\n');
  return msg;
}

const clip = (s, n) => (s || '').length > n ? s.slice(0, n) + ' …' : (s || '');
function jobContext(cfg, job) {
  if (!job) return 'No job selected. The owner may ask to start a new reel.';
  const dir = path.join(cfg.jobsDir, job.id);
  const read = (f, n) => { try { return clip(fs.readFileSync(path.join(dir, f), 'utf8'), n); } catch { return ''; } };
  return [
    `JOB ${job.id} | status ${job.status} | current stage ${job.stage || '-'} | done: ${job.done.join(', ') || '-'} | cost $${job.costUsd}`,
    `TOPIC: ${job.topic || '(not chosen yet)'}`,
    `QA: ${Object.entries(job.qa || {}).map(([g, q]) => `${g}=${q.verdict} ${q.score}/10; fixes: ${clip((q.fixes || []).join(' / '), 400)}`).join(' || ') || '-'}`,
    job.blockedReason ? `BLOCKED: ${job.blockedReason}` : '',
    job.published ? `PUBLISHED: ${JSON.stringify(job.published)}` : '',
    `ROUTE: ${read('route.json', 600)}`,
    `SCRIPT:\n${read('script.md', 2200)}`,
    `OWNER NOTES SO FAR:\n${read('owner_notes.md', 800)}`,
  ].filter(Boolean).join('\n');
}

function insightsContext(cfg) {
  try {
    const base = path.join(cfg.dataDir, 'analytics'), id = fs.readFileSync(path.join(base, 'latest.txt'), 'utf8').trim();
    const ideas = JSON.parse(fs.readFileSync(path.join(cfg.dataDir, 'ideas-board.json'), 'utf8')).ideas.filter(i => i.status === 'new').sort((a, b) => b.priority - a.priority);
    const k = JSON.parse(fs.readFileSync(path.join(base, id, 'data.json'), 'utf8')).kpis || {};
    return `LATEST INSIGHTS (${id}): subs ${k.subscribers ?? '?'}, views 28d ${k.views28d ?? '?'}, avg viewed ${k.avgViewPct ?? '?'}%.
Recommended next reels: ${ideas.slice(0, 5).map(i => `"${i.topic}" (${i.format}, priority ${i.priority}): ${clip(i.why, 140)}`).join(' | ')}`;
  } catch { return 'LATEST INSIGHTS: none yet (the owner can press Analyse now in the Insights tab).'; }
}

function buildPrompt(cfg, job, history, message) {
  return `You are the Executive Producer of the owner's AI reel studio, chatting with the owner (your boss).
Be warm, brief and concrete (max 120 words). Answer from the JOB DATA only; if you do not know, say so.
Stages, in order: ${STAGES.map(s => `${s.id} (${s.agent})`).join(', ')}.

If the owner asks for a change, propose action "revise": pick the EARLIEST stage that must be redone
(story, facts or wording -> script; topic or angle -> brief; visuals, layout or animation -> scenes;
voice, music or SFX -> sound; captions, render quality, thumbnail or post text -> final) and write "note"
as a precise instruction for the agents, keeping the owner's intent and words.
"retry" = rerun a job that is stuck (NEEDS_OWNER/FAILED). "approve" = the owner says it is good to go (status
must be AWAITING_OWNER_*). "publish" = upload an approved reel. "new_reel" = start a new reel (optional "topic").
Never claim an action happened: it only happens when the owner presses Confirm on the card.

JOB DATA:
${jobContext(cfg, job)}

${insightsContext(cfg)}
If the owner asks what to make next, recommend from LATEST INSIGHTS and propose "new_reel" with that topic.

CONVERSATION:
${history.slice(-12).map(m => `${m.role === 'owner' ? 'OWNER' : 'YOU'}: ${clip(m.text, 600)}`).join('\n')}
OWNER: ${message}

Reply with ONLY one JSON object, no markdown:
{"reply":"...","action":{"type":"none|revise|retry|approve|publish|new_reel","fromStage":"<stage id or empty>","note":"<instruction or empty>","topic":"<topic or empty>"}}`;
}

function spawnText(cmd, args, cwd, timeoutMs, parse) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    let out = '', err = '';
    child.stdout.on('data', d => out += d); child.stderr.on('data', d => err += d);
    child.on('error', e => err += e);
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, text: parse(out), err }); });
  });
}
const opencodeText = (out) => out.split('\n').map(l => { try { const m = JSON.parse(l); return m.type === 'text' ? m.part?.text || '' : ''; } catch { return ''; } }).join('');

export async function complete(cfg, prompt) {
  const cwd = cfg.dataDir;
  for (const model of cfg.chatModels || cfg.freeModels) {
    const r = await spawnText(cfg.opencodeBin || 'opencode', ['run', '-m', model, '--format', 'json', prompt], cwd, 90_000, opencodeText);
    if (r.code === 0 && r.text.includes('{')) return { text: r.text, engine: model };
  }
  const r = await spawnText('claude', ['-p', prompt, '--model', cfg.freeFallback || 'haiku', '--output-format', 'json'], cwd, 120_000,
    (o) => { try { return JSON.parse(o).result || ''; } catch { return o; } });
  return { text: r.text, engine: `claude:${cfg.freeFallback || 'haiku'}` };
}

function parseReply(text) {
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  try {
    const j = JSON.parse(text.slice(s, e + 1));
    const a = j.action || {};
    const type = ACTIONS.includes(a.type) ? a.type : 'none';
    const action = type === 'none' ? null : { type, fromStage: STAGES.some(x => x.id === a.fromStage) ? a.fromStage : (type === 'revise' ? 'script' : ''), note: String(a.note || '').slice(0, 2000), topic: String(a.topic || '').slice(0, 300) };
    return { reply: String(j.reply || '').slice(0, 2000) || 'OK.', action };
  } catch { return { reply: text.trim().slice(0, 1500) || 'Sorry, I could not answer that. Try again?', action: null }; }
}

export async function chatTurn(cfg, job, message) {
  const jobId = job?.id || '_global';
  const history = readChat(cfg, jobId);
  appendChat(cfg, jobId, { role: 'owner', text: message });
  const { text, engine } = await complete(cfg, buildPrompt(cfg, job, history, message));
  const { reply, action } = parseReply(text);
  return appendChat(cfg, jobId, { role: 'studio', text: reply, engine, action, actionState: action ? 'proposed' : undefined });
}
