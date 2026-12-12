// Front Desk: one agent (Ava) talks to the owner first. She clarifies the request, then proposes a handoff card
// (which room, which job, a complete brief). Nothing starts until the owner presses Send on the card.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DEPARTMENTS } from '../orchestrator/departments.mjs';
import { WORKFLOWS } from '../orchestrator/config.mjs';
import { AGENTS } from '../orchestrator/roster.mjs';
import { allPeople } from '../orchestrator/people.mjs';
import { complete } from './chat.mjs';

// what each kind of job needs before it can be handed off (Ava's checklist)
const NEEDS = {
  reel: 'the topic or story; the angle or main question it answers; who it is for (default: curious general audience); optional: facts/sources that must be in it, a format preference (default: the Format Director decides), anything to avoid',
  'dev:build': 'project folder (must be one of PROJECTS); what to build or fix; how it should behave when done (acceptance criteria); constraints (tech, files not to touch, style)',
  'dev:review': 'project folder (must be one of PROJECTS); which part of the code; what the owner wants to know',
  'assistant:triage': 'nothing required (optional: what counts as urgent)',
  'assistant:day': 'nothing required (optional: priorities for the day)',
  'assistant:custom': 'what exactly to do with email/calendar (read, summarise, draft only; nothing is ever sent)',
  'career:hunt': 'roles wanted and locations/remote (unless the owner already set them on the Job hunt page)',
  'career:apply': 'the job (title, company, link)',
  'career:prep': 'company, role, interview date/stage',
  'career:resume': 'target role or industry',
  'social:week': 'nothing required (optional: platform focus, themes, posting frequency)',
  'social:comments': 'nothing required (optional: which video)',
  'social:audit': 'nothing required (optional: which channel)',
  'social:custom': 'exactly what is wanted and for which platform',
};

export function createFrontDesk({ CFG, ACTIONS, office, broadcast }) {
  const DIR = path.join(CFG.dataDir, 'frontdesk'); fs.mkdirSync(DIR, { recursive: true });
  const FILE = path.join(DIR, 'chat.jsonl');
  const read = () => { try { return fs.readFileSync(FILE, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
  const write = (msgs) => fs.writeFileSync(FILE, msgs.map(m => JSON.stringify(m)).join('\n') + (msgs.length ? '\n' : ''));
  const add = (m) => { m.id ||= crypto.randomBytes(6).toString('hex'); m.t ||= Date.now(); fs.appendFileSync(FILE, JSON.stringify(m) + '\n'); broadcast({ type: 'frontdesk', msg: m, t: Date.now() }); return m; };
  const people = () => allPeople(CFG, AGENTS);
  const nameOf = (id) => people()[id]?.name || id;

  // every job the front desk can hand off, with who does it
  function catalog() {
    const out = [{ target: 'reel', room: 'Reel Studio', label: 'Make a reel (vertical short video, full pipeline: research, script, scenes, calm voice, edit, QA, your approval)', who: ['producer', 'format_director', 'scriptwriter'] }];
    for (const [dk, d] of Object.entries(DEPARTMENTS)) for (const [kk, k] of Object.entries(d.kinds))
      out.push({ target: `${dk}:${kk}`, room: d.name, label: k.label, who: k.steps.map(s => s.agent) });
    return out;
  }
  function projects() { try { return fs.readdirSync(CFG.projectsRoot, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => d.name).sort(); } catch { return []; } }

  function prompt(history, message) {
    const cat = catalog(), clip = (s, n) => String(s || '').slice(0, n);
    const role = fs.readFileSync(path.join(WORKFLOWS, 'receptionist.md'), 'utf8');
    const tasks = office.listTasks().filter(t => ['QUEUED', 'WAITING_SHIFT', 'STARTING', 'RUNNING'].includes(t.status)).slice(0, 6);
    return `${role}
Your name is ${nameOf('receptionist')}. Today is ${new Date().toLocaleString('en-US', { timeZone: CFG.timezone, dateStyle: 'full', timeStyle: 'short' })}.

JOBS YOU CAN HAND OFF (target | room | job | people):
${cat.map(c => `- ${c.target} | ${c.room} | ${c.label} | ${c.who.map(nameOf).join(' -> ')}\n    needs: ${NEEDS[c.target] || 'a clear description of the request'}`).join('\n')}

PROJECTS (folders the Dev Studio can work in): ${projects().join(', ') || '(none)'}
WORK IN PROGRESS: ${tasks.map(t => `${t.title} [${t.status}]`).join('; ') || 'nothing running'}

CONVERSATION SO FAR:
${history.slice(-16).map(m => `${m.role === 'owner' ? 'OWNER' : m.role === 'system' ? 'NOTE' : 'YOU'}: ${clip(m.text, 700)}${m.handoff ? ` [handoff card ${m.handoff.target} ${m.handoffState || 'proposed'}]` : ''}`).join('\n') || '(new conversation)'}
OWNER: ${message}

Decide: if anything on the "needs" list for the right job is still unclear, ask (max 3 short questions, give 2-4 quick
"options" when there are obvious answers). If the request is clear, return a "handoff". If the owner only chats or asks
a question, just answer. Never claim work started; it starts when the owner presses Send.

Reply with ONLY one JSON object, no markdown:
{"reply":"<what you say, max 90 words>","options":["<short quick answer>", "..."],
 "handoff":null | {"target":"<one target from the list>","title":"<6-10 word title>","topic":"<reels only: the topic>",
   "project":"<dev only: exact folder from PROJECTS>","urgent":false,
   "brief":"<complete brief: goal, details, must-haves, avoid, definition of done; bullet lines are fine>"}}`;
  }

  function parse(text) {
    const s = text.indexOf('{'), e = text.lastIndexOf('}');
    let j; try { j = JSON.parse(text.slice(s, e + 1)); } catch { return { reply: text.trim().slice(0, 1200) || 'Sorry, could you say that again?', options: [], handoff: null }; }
    const options = Array.isArray(j.options) ? j.options.map(o => String(o).slice(0, 60)).filter(Boolean).slice(0, 4) : [];
    let h = j.handoff && typeof j.handoff === 'object' ? j.handoff : null, note = '';
    if (h) {
      const c = catalog().find(x => x.target === h.target);
      if (!c) h = null;
      else {
        h = { target: c.target, room: c.room, label: c.label, who: c.who, title: String(h.title || c.label).slice(0, 90), topic: String(h.topic || '').slice(0, 300),
          project: String(h.project || ''), urgent: !!h.urgent, brief: String(h.brief || '').slice(0, 6000) };
        if (h.target.startsWith('dev:') && !projects().includes(h.project)) { note = `\n\nWhich project folder should the Dev Studio work in?`; h = null; }
        else if (!h.brief.trim()) h = null;
      }
    }
    return { reply: String(j.reply || 'OK.').slice(0, 1500) + note, options: note ? projects().slice(0, 4) : options, handoff: h };
  }

  async function turn(message) {
    const history = read();
    add({ role: 'owner', text: String(message).slice(0, 4000) });
    broadcast({ type: 'frontdesk', typing: true, t: Date.now() });
    const { text, engine } = await complete(CFG, prompt(history, message));
    const r = parse(text || '');
    return add({ role: 'ava', text: r.reply, options: r.options, handoff: r.handoff, handoffState: r.handoff ? 'proposed' : undefined, engine });
  }

  // owner pressed Send on a handoff card (optionally after editing the brief)
  function send(id, edits = {}) {
    const msgs = read(), m = msgs.find(x => x.id === id);
    if (!m?.handoff) throw new Error('No such handoff');
    if (m.handoffState === 'sent') throw new Error('Already sent');
    const h = { ...m.handoff, ...(typeof edits.brief === 'string' && edits.brief.trim() ? { brief: edits.brief.slice(0, 6000) } : {}) };
    let result, where, first;
    if (h.target === 'reel') {
      ACTIONS.new_reel({ topic: h.topic || h.title, brief: h.brief });
      where = 'reels'; first = 'producer'; result = 'Reel started';
    } else {
      const [dept, kind] = h.target.split(':');
      const t = office.createTask({ dept, kind, request: h.brief, project: h.project, urgent: true });   // the owner just sent it: start now, even outside the person's shift
      where = dept === 'career' ? 'career' : dept === 'social' ? 'social' : 'work'; first = t.agent || h.who[0]; result = `Task ${t.id}`; m.taskId = t.id;
    }
    m.handoff = h; m.handoffState = 'sent'; m.sentAt = Date.now(); write(msgs);
    broadcast({ type: 'handoff', from: 'receptionist', to: first, t: Date.now() });
    const note = add({ role: 'system', text: `Sent to ${h.room}: ${h.who.map(nameOf).join(' → ')}. ${result}.`, page: where });
    broadcast({ type: 'frontdesk', update: m, t: Date.now() });
    return { ok: true, page: where, note };
  }
  function dismiss(id) { const msgs = read(), m = msgs.find(x => x.id === id); if (m?.handoff && m.handoffState === 'proposed') { m.handoffState = 'dismissed'; write(msgs); } return { ok: true }; }
  function reset() { const msgs = read(); if (msgs.length) fs.renameSync(FILE, path.join(DIR, `chat-${Date.now()}.jsonl`)); return { ok: true }; }

  async function route(req, res, p, { json, body }) {
    if (p === '/api/frontdesk' && req.method === 'GET') return json(res, 200, { messages: read(), name: nameOf('receptionist') }), true;
    if (p === '/api/frontdesk' && req.method === 'POST') {
      const text = String((await body(req)).text || '').trim(); if (!text) return json(res, 400, { error: 'empty message' }), true;
      try { return json(res, 200, await turn(text)), true; } catch (e) { return json(res, 500, { error: e.message }), true; }
    }
    const m = /^\/api\/frontdesk\/(send|dismiss|reset)$/.exec(p);
    if (m && req.method === 'POST') {
      const b = await body(req);
      try { return json(res, 200, m[1] === 'send' ? send(b.id, b) : m[1] === 'dismiss' ? dismiss(b.id) : reset()), true; }
      catch (e) { return json(res, 400, { error: e.message }), true; }
    }
    return false;
  }
  return { route };
}
