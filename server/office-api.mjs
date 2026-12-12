// AI Office API: people (personality / look / schedule), department tasks, career profile + job leads,
// and the shift-aware task scheduler (work-life balance: tasks wait for the person's shift unless urgent or on-call).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { AGENTS } from '../orchestrator/roster.mjs';
import { DEPARTMENTS } from '../orchestrator/departments.mjs';
import { allPeople, person, savePerson, onDuty } from '../orchestrator/people.mjs';

export function createOffice({ CFG, ROOT, broadcast, startNode, json, body, serveFile, inside }) {
  const TASKS = path.join(CFG.dataDir, 'tasks'), CAREER = path.join(CFG.dataDir, 'career');
  fs.mkdirSync(TASKS, { recursive: true }); fs.mkdirSync(CAREER, { recursive: true });
  const PROFILE = path.join(CAREER, 'profile.md'), LEADS = path.join(CAREER, 'leads.json'), PREFS = path.join(CAREER, 'prefs.json');
  const PREF_DEFAULT = { roles: '', locations: '', remote: 'any', minSalary: '', avoid: '', autoHunt: true, huntTime: '08:00', lastAutoHunt: '' };
  const prefs = () => ({ ...PREF_DEFAULT, ...readJson(PREFS, {}) });
  const huntActive = () => listTasks().find(t => t.dept === 'career' && t.kind === 'hunt' && ['QUEUED', 'WAITING_SHIFT', 'STARTING', 'RUNNING'].includes(t.status)) || null;
  const lastHunt = () => listTasks().find(t => t.dept === 'career' && t.kind === 'hunt' && t.status === 'DONE') || null;
  // the search brief Marco gets: structured preferences turned into one plain request
  const huntRequest = (p = prefs()) => [p.roles && `Target roles: ${p.roles}`, p.locations && `Locations: ${p.locations}`,
    p.remote !== 'any' && `Work setup: ${p.remote}`, p.minSalary && `Minimum salary: ${p.minSalary}`, p.avoid && `Avoid: ${p.avoid}`].filter(Boolean).join('. ');
  function startHunt(urgent) {
    if (huntActive()) throw new Error('Marco is already searching');
    if (!(fs.existsSync(PROFILE) && fs.readFileSync(PROFILE, 'utf8').trim()) && !prefs().roles.trim()) throw new Error('add the roles you want (or your resume) first, so Marco knows what to look for');
    return createTask({ dept: 'career', kind: 'hunt', request: huntRequest(), urgent });
  }
  const tPath = (id) => /^[\w-]+$/.test(id || '') ? path.join(TASKS, id, 'job.json') : null;
  const loadTask = (id) => { const f = tPath(id); return f && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
  const saveTask = (t) => { t.updatedAt = new Date().toISOString(); fs.writeFileSync(tPath(t.id), JSON.stringify(t, null, 2)); broadcast({ type: 'task', task: t, t: Date.now() }); };
  const listTasks = () => fs.readdirSync(TASKS).filter(d => fs.existsSync(path.join(TASKS, d, 'job.json')))
    .map(d => { try { return JSON.parse(fs.readFileSync(path.join(TASKS, d, 'job.json'), 'utf8')); } catch { return null; } })
    .filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const firstAgent = (t) => t.dept === 'direct' ? t.agent : DEPARTMENTS[t.dept]?.kinds[t.kind]?.steps[0].agent;
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const latestAnalytics = () => { try { return path.join(CFG.dataDir, 'analytics', fs.readFileSync(path.join(CFG.dataDir, 'analytics', 'latest.txt'), 'utf8').trim()); } catch { return null; } };

  function projects() {
    try { return fs.readdirSync(CFG.projectsRoot, { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('.')).map(d => d.name).sort(); }
    catch { return []; }
  }

  function createTask(b) {
    const dept = String(b.dept || ''), direct = dept === 'direct';
    const agent = direct ? AGENTS.find(a => a.id === b.agent) : null;
    if (direct ? !agent : !DEPARTMENTS[dept]?.kinds[b.kind]) throw new Error('unknown department or task type');
    const request = String(b.request || '').slice(0, 4000);
    let projectDir = null;
    if (dept === 'dev') {
      projectDir = inside(CFG.projectsRoot, String(b.project || ''));
      if (!projectDir || !fs.existsSync(projectDir)) throw new Error('pick a project folder');
      if (!request.trim()) throw new Error('describe what to build or fix');
    }
    if ((direct || ['custom', 'prep', 'apply'].includes(b.kind)) && !request.trim()) throw new Error('write the request');
    const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
    const id = `${direct ? 'ask' : dept}-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
    fs.mkdirSync(path.join(TASKS, id, 'out'), { recursive: true });
    const title = direct ? `Ask ${person(CFG, agent).name}: ${request.slice(0, 60)}` : `${DEPARTMENTS[dept].kinds[b.kind].label}${request ? ': ' + request.slice(0, 60) : ''}`;
    const t = { id, dept, kind: direct ? 'ask' : b.kind, agent: agent?.id || null, title, request, projectDir,
      urgent: !!b.urgent, dryRun: !!b.dryRun, status: 'QUEUED', step: 0, costUsd: 0, engines: [], log: [],
      careerProfile: dept === 'career' ? PROFILE : undefined, knownLeads: dept === 'career' ? LEADS : undefined, analytics: dept === 'social' ? latestAnalytics() : undefined,
      niche: CFG.niche, createdAt: d.toISOString() };
    saveTask(t); schedule(); return t;
  }

  // start queued tasks when the person is on shift (urgent / on-call skip the wait); one task per person at a time
  function schedule() {
    const all = listTasks(), busy = new Set();
    for (const t of all) if (t.status === 'RUNNING' || t.status === 'STARTING') {
      if (t.pid && !alive(t.pid)) { t.status = 'FAILED'; t.error = 'the worker stopped unexpectedly'; saveTask(t); continue; }
      busy.add(t.agent || firstAgent(t));
    }
    for (const t of all.filter(t => ['QUEUED', 'WAITING_SHIFT'].includes(t.status)).reverse()) {
      const aid = firstAgent(t), ag = AGENTS.find(a => a.id === aid); if (!ag) continue;
      const who = person(CFG, ag), free = !busy.has(aid);
      const may = t.urgent || who.schedule.onCall || onDuty(CFG, who);
      const want = !may ? 'WAITING_SHIFT' : free ? 'RUNNING' : 'QUEUED';
      if (want === 'RUNNING') {
        t.status = 'STARTING'; t.agent = aid; saveTask(t);
        t.pid = startNode('orchestrator/task.mjs', ['--task', t.id]); saveTask(t); busy.add(aid);
      } else if (t.status !== want) {
        t.status = want; t.waitNote = want === 'WAITING_SHIFT' ? `${who.name} is off until ${String(who.schedule.start).padStart(2, '0')}:00` : `${who.name} is finishing another task`;
        saveTask(t);
      }
    }
  }
  setInterval(schedule, 30_000); setTimeout(schedule, 3000);

  // daily auto-hunt: once a day at prefs.huntTime (studio timezone), Marco looks for new jobs on his own
  setInterval(() => {
    const p = prefs(); if (!p.autoHunt) return;
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: CFG.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date()).map(x => [x.type, x.value]));
    const today = `${parts.year}-${parts.month}-${parts.day}`, [h, m] = String(p.huntTime).split(':').map(Number);
    if (p.lastAutoHunt === today || +parts.hour * 60 + +parts.minute < h * 60 + m) return;
    fs.writeFileSync(PREFS, JSON.stringify({ ...p, lastAutoHunt: today }, null, 2));
    try { startHunt(false); console.log(`Career: daily job hunt started for ${today}`); } catch (e) { console.log(`Career: daily hunt skipped (${e.message})`); }
  }, 60_000);

  function onEvent(ev) {
    if (ev.type !== 'task' || ev.task?.status !== 'DONE') { if (ev.type === 'task' && ev.task?.status === 'FAILED') schedule(); return; }
    const t = ev.task;
    if (t.dept === 'career') {                         // merge new leads into the career board (dedupe by url)
      const fresh = readJson(path.join(TASKS, t.id, 'leads.json'), []), board = readJson(LEADS, []);
      const seen = new Set(board.map(l => l.url));
      for (const l of Array.isArray(fresh) ? fresh : []) if (l?.url && /^https?:/.test(l.url) && !seen.has(l.url)) { board.unshift({ ...l, fit: Math.max(0, Math.min(100, +l.fit || 0)), status: 'new', taskId: t.id, foundAt: new Date().toISOString() }); seen.add(l.url); }
      broadcast({ type: 'career', fresh: Array.isArray(fresh) ? fresh.length : 0, t: Date.now() });
      fs.writeFileSync(LEADS, JSON.stringify(board.slice(0, 300), null, 2));
    }
    schedule();
  }

  function taskFiles(id) {
    const dir = path.join(TASKS, id), out = [];
    const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); f.isDirectory() ? walk(p) : out.push(path.relative(dir, p).replace(/\\/g, '/')); } };
    if (fs.existsSync(dir)) walk(dir); return out;
  }

  // returns true when it handled the request
  async function route(req, res, p) {
    if (p === '/api/people' && req.method === 'GET') return json(res, 200, allPeople(CFG, AGENTS)), true;
    let m = /^\/api\/people\/([\w-]+)$/.exec(p);
    if (m && req.method === 'POST') {
      const ag = AGENTS.find(a => a.id === m[1]); if (!ag) return json(res, 404, { error: 'no such person' }), true;
      savePerson(CFG, ag.id, await body(req));
      const who = person(CFG, ag, AGENTS.indexOf(ag)); broadcast({ type: 'person', id: ag.id, person: who, t: Date.now() }); schedule();
      return json(res, 200, who), true;
    }
    if (p === '/api/departments') return json(res, 200, { departments: Object.fromEntries(Object.entries(DEPARTMENTS).map(([k, d]) =>
      [k, { name: d.name, icon: d.icon, room: d.room, fields: d.fields, kinds: Object.fromEntries(Object.entries(d.kinds).map(([kk, v]) => [kk, { label: v.label, agents: v.steps.map(s => s.agent) }])) }])),
      projects: projects() }), true;
    if (p === '/api/tasks' && req.method === 'GET') return json(res, 200, listTasks().slice(0, 200)), true;
    if (p === '/api/tasks' && req.method === 'POST') {
      try { return json(res, 200, createTask(await body(req))), true; } catch (e) { return json(res, 400, { error: e.message }), true; }
    }
    m = /^\/api\/tasks\/([\w-]+)(?:\/(\w+))?$/.exec(p);
    if (m) {
      const t = loadTask(m[1]); if (!t) return json(res, 404, { error: 'no task' }), true;
      if (req.method === 'GET') {
        const rf = path.join(TASKS, t.id, 'result.md');
        return json(res, 200, { ...t, result: fs.existsSync(rf) ? fs.readFileSync(rf, 'utf8').slice(0, 60_000) : null, files: taskFiles(t.id) }), true;
      }
      const act = m[2];
      if (act === 'cancel') {
        if (t.pid && alive(t.pid)) { if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(t.pid), '/T', '/F']); else try { process.kill(t.pid); } catch {} }
        t.status = 'CANCELLED'; saveTask(t); broadcast({ type: 'agent', agent: t.agent, state: 'idle', t: Date.now() }); schedule();
      } else if (act === 'retry') { t.status = 'QUEUED'; t.error = null; saveTask(t); schedule(); }
      else if (act === 'urgent') { t.urgent = true; saveTask(t); schedule(); }
      else if (act === 'archive') { t.archived = true; saveTask(t); }
      else return json(res, 400, { error: 'unknown action' }), true;
      return json(res, 200, { ok: true }), true;
    }
    if (p.startsWith('/tfiles/')) { const [, , id, ...rest] = p.split('/'); return tPath(id) ? serveFile(req, res, inside(path.join(TASKS, id), rest.join('/'))) : json(res, 403, {}), true; }
    if (p === '/api/career' && req.method === 'GET') {
      const last = lastHunt();
      return json(res, 200, { profile: fs.existsSync(PROFILE) ? fs.readFileSync(PROFILE, 'utf8') : '', prefs: prefs(), leads: readJson(LEADS, []),
        hunting: huntActive(), lastHuntAt: last?.updatedAt || null, timezone: CFG.timezone }), true;
    }
    if (p === '/api/career/prefs' && req.method === 'POST') {
      const b = await body(req), cur = prefs(), str = (v, n = 200) => String(v ?? '').slice(0, n);
      const next = { ...cur, roles: str(b.roles ?? cur.roles), locations: str(b.locations ?? cur.locations), minSalary: str(b.minSalary ?? cur.minSalary, 80), avoid: str(b.avoid ?? cur.avoid),
        remote: ['any', 'remote', 'hybrid', 'onsite'].includes(b.remote) ? b.remote : cur.remote,
        autoHunt: typeof b.autoHunt === 'boolean' ? b.autoHunt : cur.autoHunt, huntTime: /^d{2}:d{2}$/.test(b.huntTime || '') ? b.huntTime : cur.huntTime };
      fs.writeFileSync(PREFS, JSON.stringify(next, null, 2)); return json(res, 200, next), true;
    }
    if (p === '/api/career/hunt' && req.method === 'POST') {
      try { return json(res, 200, startHunt(true)), true; } catch (e) { return json(res, 400, { error: e.message }), true; }
    }
    if (p === '/api/career/kit' && req.method === 'POST') {
      const b = await body(req), board = readJson(LEADS, []), l = board.find(x => x.url === b.url);
      if (!l) return json(res, 404, { error: 'no such job' }), true;
      try {
        const t = createTask({ dept: 'career', kind: 'apply', urgent: true, request: `${l.title} at ${l.company}${l.location ? ' (' + l.location + ')' : ''}. Posting: ${l.url}` });
        l.kitTaskId = t.id; if (l.status === 'new') l.status = 'saved'; fs.writeFileSync(LEADS, JSON.stringify(board, null, 2));
        return json(res, 200, t), true;
      } catch (e) { return json(res, 400, { error: e.message }), true; }
    }
    if (p === '/api/career/profile' && req.method === 'POST') { fs.writeFileSync(PROFILE, String((await body(req)).profile || '').slice(0, 30_000)); return json(res, 200, { ok: true }), true; }
    if (p === '/api/career/lead' && req.method === 'POST') {
      const b = await body(req), board = readJson(LEADS, []), l = board.find(x => x.url === b.url);
      if (l && ['new', 'saved', 'applied', 'interview', 'rejected', 'offer', 'hidden'].includes(b.status)) { l.status = b.status; fs.writeFileSync(LEADS, JSON.stringify(board, null, 2)); }
      return json(res, 200, { ok: !!l }), true;
    }
    return false;
  }
  return { route, onEvent, statePeople: () => allPeople(CFG, AGENTS), listTasks, createTask, careerSummary: () => readJson(LEADS, []) };
}
