// AI Reel Studio server: 3D office, live events, owner chat, approvals, daily scheduler.
// Local: node server/server.mjs  ->  http://localhost:7777 (no login when bound to 127.0.0.1 without a password)
// Online: HOST=0.0.0.0 OWNER_PASSWORD=... (behind HTTPS, see DEPLOY.md)
import { readCodexAccount } from '../orchestrator/fallback.mjs';
import { cooldownUntil } from '../orchestrator/cooldown.mjs';
import { workerSnapshot } from './workers.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { CFG, ROOT } from '../orchestrator/config.mjs';
import { AGENTS, ROOMS, STAGES } from '../orchestrator/roster.mjs';
import { createAuth } from './auth.mjs';
import { createOffice } from './office-api.mjs';
import { createFrontDesk } from './frontdesk.mjs';
import { createAccounts } from './accounts.mjs';
import { isGoogleState, googleAuthUrl, googleCallback, googleDisconnect, googleStatus, inbox, message, saveDraft, events } from './google.mjs';

// which AI engines exist on this machine (checked once; cheap)
let sysCache = null;
function systemStatus() {
  if (sysCache) return sysCache;
  const has = (cmd, args) => { try { return spawnSync(cmd, args, { timeout: 8000, shell: process.platform === 'win32', windowsHide: true }).status === 0; } catch { return false; } };
  sysCache = { claude: has('claude', ['--version']),
    opencode: has(CFG.opencodeBin || 'opencode', ['--version']), ffmpeg: has('ffmpeg', ['-version']),
    freeModels: CFG.freeModels?.length || 0, timezone: CFG.timezone, port: CFG.port };
  return sysCache;
}
import { chatTurn, readChat, writeChat, appendChat } from './chat.mjs';
import { writeEnv } from '../publish/env.mjs';
import { uploadToDrive, safeName } from '../publish/drive.mjs';
import { loadBoard, setStatus, mergeIdeas } from '../analyze/board.mjs';
import { youtubeAuthUrl, youtubeCallback, facebookConnect, testConnections, publicSettings } from '../publish/connect.mjs';

const SECRET_KEYS = ['YT_CLIENT_ID', 'YT_CLIENT_SECRET', 'FB_APP_ID', 'FB_APP_SECRET', 'FB_USER_TOKEN', 'FB_PAGE_ID'];
const redirectUri = (req) => `${req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${req.headers.host}/api/oauth/youtube/callback`;

// Live YouTube/Facebook check (refreshes the token, reads the channel/Page). Cached 5 min; fresh=true forces it.
let connCache = null;
async function liveConnections(fresh) {
  if (!fresh && connCache && Date.now() - connCache.at < 5 * 60_000) return connCache.data;
  let data;
  try { data = await testConnections(CFG.publish.facebook.graphVersion); }
  catch (e) { data = { youtube: { ok: false, detail: `check failed: ${e.message}` }, facebook: { ok: false, detail: `check failed: ${e.message}` } }; }
  data.checkedAt = new Date().toISOString();
  connCache = { at: Date.now(), data };
  return data;
}

const JOBS = CFG.jobsDir, OFFICE = path.join(ROOT, 'office'), HISTORY = path.join(CFG.dataDir, 'history.json');
fs.mkdirSync(JOBS, { recursive: true });
const auth = createAuth(CFG);
const clients = new Set();

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.md': 'text/plain; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav', '.svg': 'image/svg+xml' };

// ---------- helpers ----------
function broadcast(ev) { try { accounts.onEvent(ev); } catch {} const d = `data: ${JSON.stringify(ev)}\n\n`; for (const c of clients) c.write(d); }
const jobPath = (id) => /^[\w-]+$/.test(id || '') ? path.join(JOBS, id, 'job.json') : null;
const loadJob = (id) => { const p = jobPath(id); return p && fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
function listJobs() {
  return fs.readdirSync(JOBS).filter(d => fs.existsSync(path.join(JOBS, d, 'job.json')))
    .map(d => JSON.parse(fs.readFileSync(path.join(JOBS, d, 'job.json'), 'utf8')))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
function jobFiles(id) {
  const dir = path.join(JOBS, id), out = [];
  const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) { if (!['node_modules', 'build'].includes(f.name)) walk(p); } else out.push(path.relative(dir, p).replace(/\\/g, '/'));
  } };
  if (fs.existsSync(dir)) walk(dir);
  return out;
}
function saveJob(job) {
  job.updatedAt = new Date().toISOString();
  fs.writeFileSync(jobPath(job.id), JSON.stringify(job, null, 2));
  broadcast({ type: 'job', job, t: Date.now() });
}
const sleepSync = (ms) => spawnSync(process.execPath, ['-e', `setTimeout(()=>{},${ms})`]);
function stopJobProcess(job) {
  if (job.pid && pidAlive(job.pid)) spawnSync(process.platform === 'win32' ? 'taskkill' : 'kill', process.platform === 'win32' ? ['/PID', String(job.pid), '/T', '/F'] : ['-9', String(job.pid)], { windowsHide: true, stdio: 'ignore' });
}
// Delete a reel: stop it if it is running, then move its folder to jobs/.trash (recoverable; nothing on YouTube/Facebook changes)
function deleteJob(job) {
  if (job.status === 'PUBLISHING') throw new Error('It is uploading right now. Wait for publishing to finish, then delete.');
  if (backupQueue.has(job.id)) throw new Error('It is being backed up to Google Drive right now.');
  stopJobProcess(job);
  const src = path.join(JOBS, job.id), trash = path.join(JOBS, '.trash'); fs.mkdirSync(trash, { recursive: true });
  const dest = path.join(trash, `${job.id}-${Date.now()}`);
  closeStreamsUnder(src);                                   // a playing preview keeps reel.mp4 open, which blocks the move on Windows
  let err;
  for (let i = 0; i < 6; i++) { try { fs.renameSync(src, dest); err = null; break; } catch (e) { err = e; sleepSync(400); } }
  if (err) {                                                // still locked (OneDrive sync, antivirus): copy to the trash, then remove
    try { fs.cpSync(src, dest, { recursive: true }); fs.rmSync(src, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); err = null; }
    catch (e) { err = e; }
  }
  if (err) throw new Error(`Could not move the files (${err.code || err.message}). Close any program using them and try again.`);
  broadcast({ type: 'job-deleted', id: job.id, t: Date.now() });
  return 'Deleted. The files are in jobs/.trash if you need them back.';
}

// Back up a reel: upload final/reel.mp4 to Google Drive, and only after Drive confirms the full copy,
// remove the reel's folder from this computer. A record of every backup is kept in backups.json.
const BACKUPS = path.join(CFG.dataDir, 'backups.json');
// every backup in this session, oldest first: { id, topic, state, sent, total, url, error, at }
// state: queued -> connecting -> uploading -> removing -> done | failed
const backupList = [];
const backupQueue = new Map();                              // id -> its backupList entry while queued or running
let backupRunning = false;
const readText = (dir, f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8').trim(); } catch { return ''; } };
function setBackup(item, changes) {
  Object.assign(item, changes, { at: Date.now() });
  broadcast({ type: 'backup', item: { ...item }, t: Date.now() });
}
function queueBackup(job) {
  if (backupQueue.has(job.id)) return `"${job.topic || job.id}" is already in the backup queue.`;
  if (/^RUNNING_|^RESUMING$|^QUEUED$/.test(job.status) || job.status === 'PUBLISHING') throw new Error(`"${job.topic || job.id}" is still being worked on. Pause or finish it first.`);
  const video = path.join(JOBS, job.id, 'final', 'reel.mp4');
  if (!fs.existsSync(video)) throw new Error(`"${job.topic || job.id}" has no finished video to back up. Use Delete instead.`);
  for (let i = backupList.length - 1; i >= 0; i--) if (backupList[i].id === job.id) backupList.splice(i, 1);   // a retry replaces the old failed entry
  const item = { id: job.id, topic: job.topic || job.id, state: 'queued', sent: 0, total: fs.statSync(video).size };
  backupList.push(item); if (backupList.length > 200) backupList.shift();
  backupQueue.set(job.id, item); setBackup(item, {});
  runBackups();
  return `Backing up "${job.topic || job.id}" to Google Drive…`;
}
async function runBackups() {
  if (backupRunning) return; backupRunning = true;
  try {
    for (const [id, item] of backupQueue) {
      const job = loadJob(id), dir = path.join(JOBS, id);
      setBackup(item, { state: 'connecting' });
      try {
        if (!job) throw new Error('reel not found');
        const video = fs.readFileSync(path.join(dir, 'final', 'reel.mp4'));
        const up = await uploadToDrive({ data: video, folderName: CFG.publish.archive?.driveFolder || 'AI Reel Studio',
          name: `${(job.createdAt || new Date().toISOString()).slice(0, 10)} - ${safeName(job.topic || id, id)}.mp4`,
          description: [`YouTube:\n${readText(dir, 'final/post_youtube.md')}`, `Facebook:\n${readText(dir, 'final/post_facebook.md')}`].join('\n\n'),
          onProgress: ({ sent, total }) => setBackup(item, { state: 'uploading', sent, total }) });
        const log = fs.existsSync(BACKUPS) ? JSON.parse(fs.readFileSync(BACKUPS, 'utf8')) : [];
        log.unshift({ id, topic: job.topic || '', drive: up, published: job.published || null, at: new Date().toISOString() });
        fs.writeFileSync(BACKUPS, JSON.stringify(log, null, 2));
        // Drive has a verified copy: remove the reel from this computer
        setBackup(item, { state: 'removing', url: up.url });
        stopJobProcess(job); closeStreamsUnder(dir);
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
        backupQueue.delete(id);
        setBackup(item, { state: 'done' });
        broadcast({ type: 'job-deleted', id, t: Date.now() });
      } catch (e) {
        backupQueue.delete(id);
        setBackup(item, { state: 'failed', error: e.message });
      }
    }
  } finally { backupRunning = false; if (backupQueue.size) runBackups(); }
}
function startNode(script, args) {
  const child = spawn(process.execPath, [path.join(ROOT, script), ...args], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true, env: process.env });
  child.unref();
  return child.pid;
}
let office;   // created once the HTTP helpers below exist

const body = (req) => new Promise((resolve) => {
  let s = ''; req.on('data', c => { s += c; if (s.length > 65536) req.destroy(); });
  req.on('end', () => { try { resolve(JSON.parse(s || '{}')); } catch { resolve({}); } });
});
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
const inside = (base, p) => { const r = path.resolve(base, p); return r.startsWith(path.resolve(base) + path.sep) ? r : null; };
// open file streams, so a reel's folder can be released before it is moved or removed (Windows refuses while a file is open)
const openStreams = new Set();
function track(stream) { openStreams.add(stream); stream.on('close', () => openStreams.delete(stream)); return stream; }
function closeStreamsUnder(dir) {
  const d = path.resolve(dir) + path.sep;
  for (const st of openStreams) if (path.resolve(st.path).startsWith(d)) { st.destroy(); openStreams.delete(st); }
}
function serveFile(req, res, file) {
  if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  const size = fs.statSync(file).size, type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (range) {
    const start = range[1] ? +range[1] : 0, end = range[2] ? Math.min(+range[2], size - 1) : size - 1;
    res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1 });
    return track(fs.createReadStream(file, { start, end })).pipe(res);
  }
  res.writeHead(200, { 'content-type': type, 'content-length': size, 'accept-ranges': 'bytes', 'cache-control': 'no-store' });
  track(fs.createReadStream(file)).pipe(res);
}

// ---------- watchdog: catch runs whose process died (server restart, PC sleep, crash) ----------
const RUNNING_RE = /^RUNNING_|^RESUMING$|^QUEUED$/;
function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
function killTree(pid) {
  try { if (process.platform === 'win32') spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); else process.kill(-pid, 'SIGKILL'); }
  catch { try { process.kill(pid); } catch {} }
}
function isLive(job) {
  if (!RUNNING_RE.test(job.status || '')) return false;
  if (job.pid) return pidAlive(job.pid);
  // old jobs have no pid: treat as dead once nothing changed for longer than a stage may take
  return Date.now() - new Date(job.updatedAt) < ((CFG.stageTimeoutMinutes || 60) + 10) * 60_000;
}
function markStuck(job, reason) {
  job.status = 'NEEDS_OWNER'; job.blockedReason = reason;
  (job.log ||= []).push(`${new Date().toLocaleTimeString()}  ${reason}`);
  saveJob(job);
}
function watchdog() {
  try {
    for (const job of listJobs()) {
      if (!RUNNING_RE.test(job.status || '') || isLive(job)) continue;
      if (job.resumedAt && Date.now() - new Date(job.resumedAt) < 20_000) continue;   // a run that is just starting up
      markStuck(job, `The run stopped unexpectedly during "${job.stage || 'start'}" (server restart, PC sleep or crash). Press Retry to continue.`);
    }
  } catch (e) { console.error('watchdog:', e.message); }
}
setTimeout(watchdog, 3000); setInterval(watchdog, 30_000);

// ---------- owner actions (used by buttons and by confirmed chat actions) ----------
function resume(job) { if (job.status === 'PAUSED') job.resumeAfterPause = true; job.status = 'RESUMING'; job.pid = startNode('orchestrator/run.mjs', resumeArgs(job)); job.resumedAt = new Date().toISOString(); saveJob(job); }
const resumeArgs = (job) => ['--job', job.id, ...(job.dryRun ? ['--dry-run'] : [])];
const ACTIONS = {
  new_reel({ topic, dryRun, brief, clipmix, gates }) {
    const a = []; if (topic) a.push('--topic', String(topic).slice(0, 300)); if (dryRun) a.push('--dry-run');
    if (clipmix) { a.push('--clipmix'); const g = (Array.isArray(gates) ? gates : []).filter(x => ['script', 'scenes', 'sound'].includes(x)); if (g.length) a.push('--gates', g.join(',')); }
    if (brief) { const dir = path.join(CFG.dataDir, 'frontdesk'); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, `brief-${Date.now()}.md`); fs.writeFileSync(f, String(brief).slice(0, 8000)); a.push('--brief', f); }
    startNode('orchestrator/run.mjs', a); return 'Started a new reel.';
  },
  approve(job) {
    if (job.status === 'AWAITING_OWNER_APPROVAL') {
      job.status = 'APPROVED'; job.approvedAt = new Date().toISOString();
      const hist = fs.existsSync(HISTORY) ? JSON.parse(fs.readFileSync(HISTORY, 'utf8')) : [];
      hist.push({ id: job.id, topic: job.topic, approvedAt: job.approvedAt }); fs.writeFileSync(HISTORY, JSON.stringify(hist, null, 2));
      saveJob(job);
      if (CFG.publish?.onApprove && !job.dryRun) { startNode('publish/publish.mjs', ['--job', job.id]); return 'Approved. Publishing now.'; }
      return 'Approved.';
    }
    const g = /^AWAITING_OWNER_(\w+)$/.exec(job.status);
    if (g) { job.ownerApproved.push(g[1].toLowerCase()); resume(job); return `Approved ${g[1].toLowerCase()}; continuing.`; }
    throw new Error(`Nothing to approve (status ${job.status}).`);
  },
  revise(job, { fromStage, note }) {
    const from = STAGES.findIndex(s => s.id === fromStage);
    if (from < 0) throw new Error('Unknown stage.');
    if (/^RUNNING_|RESUMING|PUBLISHING/.test(job.status)) throw new Error('The team is still working on this job; wait until it stops.');
    fs.appendFileSync(path.join(JOBS, job.id, 'owner_notes.md'), `\n## ${new Date().toISOString()} (redo from ${fromStage})\n${note || ''}\n`);
    const redo = STAGES.slice(from).map(s => s.id);
    job.done = job.done.filter(d => !redo.includes(d)); job.ownerApproved = job.ownerApproved.filter(d => !redo.includes(d));
    resume(job);
    return `Sent to the team: redo from ${fromStage}.`;
  },
  retry(job) {
    if (isLive(job)) throw new Error('The team is still working on this job. Press Stop first if it is stuck.');
    resume(job); return 'Retrying.';
  },
  pause(job) {
    if (!/^RUNNING_|^RESUMING$/.test(job.status)) throw new Error(`Nothing to pause (status ${job.status}).`);
    const stage = job.stage;
    if (job.pid && pidAlive(job.pid)) {                       // wait until the whole process tree is dead so it cannot overwrite job.json
      if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(job.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); else killTree(job.pid);
    }
    const fresh = loadJob(job.id) || job;                     // re-read: the run may have saved just before it died
    fresh.status = 'PAUSED'; fresh.pausedAt = new Date().toISOString(); fresh.pausedStage = fresh.stage || stage; delete fresh.pid;
    (fresh.log ||= []).push(`${new Date().toLocaleTimeString()}  Paused by the owner during "${fresh.pausedStage || 'start'}"`);
    saveJob(fresh); return 'Paused. You can turn off the computer. Press Start to continue later.';
  },
  unpause(job) {
    if (job.status !== 'PAUSED') throw new Error(`Not paused (status ${job.status}).`);
    resume(job); return 'Continuing from where it paused.';
  },
  stop(job) {
    if (job.pid && pidAlive(job.pid)) killTree(job.pid);
    markStuck(job, 'You stopped this run. Press Retry to continue from the stage it was on.'); return 'Stopped.';
  },
  reject(job, { note } = {}) {
    if (!/^AWAITING_OWNER_|^APPROVED$|^PUBLISH_FAILED$|^PUBLISHED_PARTIAL$|^NEEDS_OWNER$/.test(job.status)) throw new Error(`Cannot reject now (status ${job.status}).`);
    fs.appendFileSync(path.join(JOBS, job.id, 'owner_notes.md'), `
## ${new Date().toISOString()} (rejected)
${String(note || '').slice(0, 2000)}
`);
    job.status = 'REJECTED'; job.rejectedAt = new Date().toISOString(); job.rejectNote = String(note || '').slice(0, 2000);
    (job.log ||= []).push(`${new Date().toLocaleTimeString()}  Rejected by the owner${note ? ': ' + note : ''}`);
    saveJob(job); return 'Rejected. It will not be published.';
  },
  publish(job) {
    if (!['APPROVED', 'PUBLISH_FAILED', 'PUBLISHED_PARTIAL', 'PUBLISHED'].includes(job.status)) throw new Error(`Approve first (status ${job.status}).`);
    startNode('publish/publish.mjs', ['--job', job.id]); return 'Publishing now.';
  },
};

// ---------- built-in daily scheduler (SCHEDULER=on; Docker/server use) ----------
const autopilotOn = () => process.env.SCHEDULER === 'on' || CFG.autopilot === true;
{
  const stateFile = path.join(CFG.dataDir, '.scheduler.json');
  setInterval(() => {
    if (!autopilotOn()) return;
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: CFG.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date()).map(p => [p.type, p.value]));
    const today = `${parts.year}-${parts.month}-${parts.day}`, now = +parts.hour * 60 + +parts.minute;
    let last = {}; try { last = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch {}
    const due = (key, hhmm) => { const [h, m] = String(hhmm || '').split(':').map(Number); const at = h * 60 + m; return !isNaN(at) && last[key] !== today && now >= at && now - at < 120; };
    if (due('analyzeDay', CFG.analyzeTime)) { last.analyzeDay = today; fs.writeFileSync(stateFile, JSON.stringify(last)); startNode('analyze/run.mjs', []); console.log(`Autopilot: insights for ${today}`); }
    if (due('day', CFG.dailyRunTime)) {
      last.day = today; fs.writeFileSync(stateFile, JSON.stringify(last));
      for (let i = 0; i < (CFG.reelsPerDay || 1); i++) ACTIONS.new_reel({});
      console.log(`Autopilot: started ${CFG.reelsPerDay || 1} reel(s) for ${today}`);
    }
  }, 30_000);
}

office = createOffice({ CFG, ROOT, broadcast, startNode, json, body, serveFile, inside });
const accounts = createAccounts({ CFG, broadcast });
const frontDesk = createFrontDesk({ CFG, ACTIONS, office, broadcast });

// ---------- HTTP ----------
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname);
  res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('x-frame-options', 'DENY'); res.setHeader('referrer-policy', 'same-origin');
  try {
    // public: login page, static code, health, login API
    if (p === '/healthz') return json(res, 200, { ok: true });
    if (p.startsWith('/office/')) return serveFile(req, res, inside(OFFICE, p.slice(8)));
    if (p === '/api/login' && req.method === 'POST') { const r = auth.login(req, res, (await body(req)).password); return json(res, r.ok ? 200 : 401, r); }
    if (p === '/api/event' && req.method === 'POST') {           // agents on this machine only
      const ip = req.socket.remoteAddress || '';
      if (!/^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(ip) || req.headers['x-forwarded-for']) return json(res, 403, {});
      const ev = await body(req); broadcast(ev); office.onEvent(ev); return json(res, 200, { ok: true });
    }
    // Google redirects here after sign-in; protected by the one-time state created by the owner
    if (p === '/api/oauth/youtube/callback' && isGoogleState(url.searchParams.get('state'))) {   // same redirect URI, Gmail/Calendar sign-in
      let msg;
      try { msg = `ok:${await googleCallback({ code: url.searchParams.get('code'), state: url.searchParams.get('state'), redirectUri: redirectUri(req) })}`; }
      catch (e) { msg = `error:${url.searchParams.get('error') || e.message}`; }
      res.writeHead(302, { location: `/?page=connections&google=${encodeURIComponent(msg)}` }); return res.end();
    }
    if (p === '/api/oauth/youtube/callback') {
      let msg;
      try { msg = `youtube-ok:${await youtubeCallback({ code: url.searchParams.get('code'), state: url.searchParams.get('state'), redirectUri: redirectUri(req) })}`; }
      catch (e) { msg = `youtube-error:${url.searchParams.get('error') || e.message}`; }
      res.writeHead(302, { location: `/?settings=${encodeURIComponent(msg)}` }); return res.end();
    }
    if (!auth.isOwner(req)) {
      if (p === '/' || p === '/m') return serveFile(req, res, path.join(OFFICE, 'login.html'));
      return json(res, 401, { error: 'login required' });
    }
    if (req.method === 'POST' && req.headers['x-studio'] !== '1') return json(res, 403, { error: 'bad request' }); // CSRF guard

    if (p === '/') return serveFile(req, res, path.join(OFFICE, 'index.html'));
    if (p === '/m') return serveFile(req, res, path.join(OFFICE, 'mobile.html'));   // phone feed (Android app)
    if (p === '/api/logout' && req.method === 'POST') { auth.logout(res); return json(res, 200, { ok: true }); }
    if (p.startsWith('/files/')) { const [, , id, ...rest] = p.split('/'); return jobPath(id) ? serveFile(req, res, inside(path.join(JOBS, id), rest.join('/'))) : json(res, 403, {}); }
    if (p === '/api/state') return json(res, 200, { rooms: ROOMS, agents: AGENTS, stages: STAGES.map(s => ({ id: s.id, agent: s.agent, qa: s.qa || null, clipMixOnly: !!s.clipMixOnly })),
      people: office.statePeople(), tasks: office.listTasks().slice(0, 100),
      jobs: listJobs(), config: { dailyRunTime: CFG.dailyRunTime, timezone: CFG.timezone, ownerGates: CFG.ownerGates, login: auth.enabled, scheduler: autopilotOn(), analyzeTime: CFG.analyzeTime } });
    if (p === '/api/stream') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
      res.write(': hi\n\n'); clients.add(res);
      const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
      req.on('close', () => { clients.delete(res); clearInterval(ping); }); return;
    }

    // account manager: comments + messages on Facebook / YouTube / Telegram (every send is an owner click)
    if (p === '/api/accounts' && req.method === 'GET') { try { return json(res, 200, await accounts.feed(url.searchParams.get('fresh') === '1')); } catch (e) { return json(res, 502, { error: e.message }); } }
    if (p === '/api/accounts/thread' && req.method === 'GET') { try { return json(res, 200, { messages: await accounts.threadFor(url.searchParams.get('id') || '') }); } catch (e) { return json(res, 502, { error: e.message }); } }
    if (p === '/api/accounts/reply' && req.method === 'POST') { const b = await body(req); try { return json(res, 200, await accounts.reply(String(b.id || ''), b.text)); } catch (e) { return json(res, 400, { error: e.message }); } }
    if (p === '/api/accounts/send' && req.method === 'POST') { const b = await body(req); try { return json(res, 200, await accounts.send(b.platform, String(b.to || ''), b.text)); } catch (e) { return json(res, 400, { error: e.message }); } }
    if (p === '/api/accounts/draft' && req.method === 'POST') {
      const b = await body(req);
      const NL = '\n', q = (v, n) => String(v || '').slice(0, n);
      const t = office.createTask({ dept: 'direct', agent: 'community_manager', urgent: true, request:
        (b.note ? q(b.note, 500) + NL + NL : '') + 'Write ONE reply to this ' + q(b.platform, 20) + ' ' + (b.kind === 'message' ? 'message' : 'comment') + ' for my account. Warm, specific, short, plain English. If it is a complaint, legal matter, collab offer or harassment, write only "FLAG FOR OWNER: <why>". Put ONLY the reply text in result.md.' + NL + NL +
        'From: ' + q(b.author, 80) + NL + (b.context ? 'On: ' + q(b.context, 120) + NL : '') + 'Text: ' + q(b.text, 2000) });
      return json(res, 200, t);
    }
    if (p === '/api/accounts/telegram/connect' && req.method === 'POST') { try { return json(res, 200, await accounts.connectTelegram((await body(req)).token)); } catch (e) { return json(res, 400, { error: e.message }); } }
    if (p === '/api/accounts/telegram/owner' && req.method === 'POST') { try { return json(res, 200, accounts.setOwner(await body(req))); } catch (e) { return json(res, 400, { error: e.message }); } }
    if (p === '/api/accounts/telegram/test' && req.method === 'POST') { try { return json(res, 200, await accounts.testNotify()); } catch (e) { return json(res, 400, { error: e.message }); } }
    if (p === '/api/accounts/telegram/disconnect' && req.method === 'POST') { accounts.disconnectTelegram(); return json(res, 200, { ok: true }); }

    // settings (credentials go to the secrets file; secret values are never sent back)
    if (p === '/api/settings' && req.method === 'GET') return json(res, 200, publicSettings(CFG, redirectUri(req)));
    if (p === '/api/settings' && req.method === 'POST') {
      const b = await body(req), keys = {};
      for (const k of SECRET_KEYS) {
        const v = typeof b[k] === 'string' ? b[k].trim() : '';
        if (v) { if (v.length > 2000 || /[\r\n]/.test(v)) return json(res, 400, { error: `${k} looks invalid` }); keys[k] = v; }
      }
      if (keys.FB_PAGE_ID && !/^\d+$/.test(keys.FB_PAGE_ID)) return json(res, 400, { error: 'Page ID must be digits' });
      if (Object.keys(keys).length) writeEnv(keys);
      const s = fs.existsSync(CFG.settingsFile) ? JSON.parse(fs.readFileSync(CFG.settingsFile, 'utf8')) : {};
      if (b.youtube) { s.youtube = { ...s.youtube, enabled: !!b.youtube.enabled, privacy: ['public', 'unlisted', 'private'].includes(b.youtube.privacy) ? b.youtube.privacy : 'public' }; Object.assign(CFG.publish.youtube, s.youtube); }
      if (b.facebook) { s.facebook = { ...s.facebook, enabled: !!b.facebook.enabled }; Object.assign(CFG.publish.facebook, s.facebook); }
      if (typeof b.onApprove === 'boolean') { s.onApprove = b.onApprove; CFG.publish.onApprove = b.onApprove; }
      if (typeof b.niche === 'string') { s.niche = b.niche.split(',').map(x => x.trim()).filter(Boolean).slice(0, 5).map(x => x.slice(0, 60)); CFG.niche = s.niche; }
      if (typeof b.region === 'string') { s.region = /^[A-Z]{2}$/.test(b.region.toUpperCase()) ? b.region.toUpperCase() : ''; CFG.region = s.region; }
      if (typeof b.autopilot === 'boolean') { s.autopilot = b.autopilot; CFG.autopilot = b.autopilot; }
      for (const k of ['dailyRunTime', 'analyzeTime']) if (/^\d{2}:\d{2}$/.test(b[k] || '')) { s[k] = b[k]; CFG[k] = b[k]; }
      fs.writeFileSync(CFG.settingsFile, JSON.stringify(s, null, 2));
      return json(res, 200, publicSettings(CFG, redirectUri(req)));
    }
    if (p === '/api/settings/youtube/connect' && req.method === 'POST') {
      try { return json(res, 200, { url: youtubeAuthUrl(redirectUri(req)) }); } catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (p === '/api/settings/facebook/connect' && req.method === 'POST') {
      try { return json(res, 200, await facebookConnect(CFG.publish.facebook.graphVersion, (await body(req)).pageId)); } catch (e) { return json(res, 400, { error: e.message }); }
    }
    if (p === '/api/settings/test' && req.method === 'POST') return json(res, 200, await liveConnections(true));
    // Top-bar indicators: a real check against YouTube/Facebook, cached so page loads stay fast
    if (p === '/api/connections') return json(res, 200, await liveConnections(url.searchParams.get('fresh') === '1'));
    if (p === '/api/settings/disconnect' && req.method === 'POST') {
      const svc = (await body(req)).service;
      if (svc === 'youtube') writeEnv({ YT_REFRESH_TOKEN: null, YT_CHANNEL_TITLE: null });
      else if (svc === 'facebook') writeEnv({ FB_PAGE_TOKEN: null, FB_PAGE_NAME: null, FB_USER_TOKEN: null });
      return json(res, 200, publicSettings(CFG, redirectUri(req)));
    }

    // insights (Analytics Lab)
    if (p === '/api/insights' && req.method === 'GET') {
      const base = path.join(CFG.dataDir, 'analytics');
      const runs = fs.existsSync(base) ? fs.readdirSync(base).filter(d => /^\d{8}-\d{4}$/.test(d)).sort().reverse() : [];
      const id = url.searchParams.get('id') || runs[0], d = id && path.join(base, id);
      const rd = (f, j) => { try { const t = fs.readFileSync(path.join(d, f), 'utf8'); return j ? JSON.parse(t) : t; } catch { return null; } };
      const data = rd('data.json', true);
      const board = loadBoard(CFG).ideas;
      return json(res, 200, { id, runs: runs.slice(0, 20), status: rd('status.json', true), report: rd('report.md'),
        ideas: board.filter(i => i.status === 'new').sort((a, b) => (b.priority || 0) - (a.priority || 0) || b.lastSeen.localeCompare(a.lastSeen)),
        hidden: board.filter(i => i.status === 'duplicate').map(i => ({ id: i.id, title: i.title || i.topic, duplicateOf: i.duplicateOf })),
        counts: board.reduce((c, i) => (c[i.status] = (c[i.status] || 0) + 1, c), {}),
        kpis: data?.kpis || null, notes: data?.notes || [], channel: data?.youtube?.channel || null,
        videos: (data?.youtube?.videos || []).slice(0, 15).map(v => ({ title: v.title, views: v.views, viewsPerDay: v.viewsPerDay, avgViewPct: v.avgViewPct, subsGained: v.subsGained, url: v.url })),
        trends: (data?.trends || []).map(t => ({ keyword: t.keyword, videos: t.videos.slice(0, 5).map(v => ({ title: v.title, channel: v.channel, viewsPerDay: v.viewsPerDay, url: v.url })) })),
        niche: CFG.niche || [], queue: fs.existsSync(path.join(CFG.dataDir, 'topics.txt')) ? fs.readFileSync(path.join(CFG.dataDir, 'topics.txt'), 'utf8').split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#')) : [] });
    }
    if (p === '/api/insights/check' && req.method === 'POST') { startNode('analyze/check.mjs', []); return json(res, 200, { ok: true }); }
    if (p === '/api/insights/idea' && req.method === 'POST') {
      const b = await body(req), idea = loadBoard(CFG).ideas.find(i => i.id === b.id);
      if (!idea) return json(res, 404, { error: 'idea not found' });
      const topic = `${idea.topic}${idea.angle ? ' — ' + idea.angle : ''}`.replace(/[\r\n]+/g, ' ').slice(0, 300);
      if (b.action === 'reject') setStatus(CFG, idea.id, 'rejected');
      else if (b.action === 'restore') setStatus(CFG, idea.id, 'new', { duplicateOf: null });
      else if (b.action === 'queue') { fs.appendFileSync(path.join(CFG.dataDir, 'topics.txt'), '\n' + topic); setStatus(CFG, idea.id, 'queued'); }
      else if (b.action === 'make') { ACTIONS.new_reel({ topic }); setStatus(CFG, idea.id, 'made'); }
      else return json(res, 400, { error: 'unknown action' });
      broadcast({ type: 'insights', status: 'BOARD' });
      return json(res, 200, { ok: true });
    }
    if (p === '/api/insights/run' && req.method === 'POST') { startNode('analyze/run.mjs', []); return json(res, 200, { ok: true }); }
    if (p === '/api/insights/queue' && req.method === 'POST') {
      const t = String((await body(req)).topic || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 300);
      if (!t) return json(res, 400, { error: 'empty topic' });
      fs.appendFileSync(path.join(CFG.dataDir, 'topics.txt'), '\n' + t); return json(res, 200, { ok: true });
    }

    // chat
    if (p === '/api/chat' && req.method === 'GET') return json(res, 200, readChat(CFG, url.searchParams.get('job') || '_global'));
    if (p === '/api/chat' && req.method === 'POST') {
      const b = await body(req), job = b.jobId ? loadJob(b.jobId) : null, text = String(b.message || '').trim().slice(0, 4000);
      if (!text) return json(res, 400, { error: 'empty message' });
      broadcast({ type: 'chat', jobId: job?.id || '_global', msg: { role: 'owner', text, t: Date.now() }, typing: true });
      const msg = await chatTurn(CFG, job, text);
      broadcast({ type: 'chat', jobId: job?.id || '_global', msg });
      return json(res, 200, msg);
    }
    if (p === '/api/chat/act' && req.method === 'POST') {
      const b = await body(req), jobId = b.jobId || '_global', msgs = readChat(CFG, jobId), m = msgs.find(x => x.id === b.msgId);
      if (!m?.action || m.actionState !== 'proposed') return json(res, 409, { error: 'nothing to confirm' });
      if (b.decision === 'dismiss') { m.actionState = 'dismissed'; writeChat(CFG, jobId, msgs); return json(res, 200, { ok: true }); }
      const a = m.action, job = loadJob(b.jobId);
      let result;
      try {
        if (a.type === 'new_reel') result = ACTIONS.new_reel({ topic: a.topic });
        else if (!job) throw new Error('Pick a job first.');
        else result = ACTIONS[a.type](job, a);
        m.actionState = 'done';
      } catch (e) { m.actionState = 'failed'; result = e.message; }
      writeChat(CFG, jobId, msgs);
      const note = appendChat(CFG, jobId, { role: 'system', text: result });
      broadcast({ type: 'chat', jobId, msg: note });
      return json(res, 200, { ok: m.actionState === 'done', result });
    }

    if (await frontDesk.route(req, res, p, { json, body })) return;
    if (await office.route(req, res, p)) return;

    // Google account: Inbox + Calendar pages (read + drafts only; nothing is ever sent)
    if (p === '/api/google/status') return json(res, 200, googleStatus());
    if (p === '/api/google/connect' && req.method === 'POST') { try { return json(res, 200, { url: googleAuthUrl(redirectUri(req)) }); } catch (e) { return json(res, 400, { error: e.message }); } }
    if (p === '/api/google/disconnect' && req.method === 'POST') { googleDisconnect(); return json(res, 200, { ok: true }); }
    if (p === '/api/workers') return json(res, 200, { claudeReset: cooldownUntil(),
      workers: workerSnapshot(CFG.dataDir, listJobs(), office.listTasks(), office.statePeople(), AGENTS, pidAlive) });
    if (p === '/api/codex-account') return json(res, 200, await readCodexAccount());
    if (p === '/api/system') return json(res, 200, { ...systemStatus(), codex: !!(await readCodexAccount()).model });
    {
      const gm = /^\/api\/mail(?:\/([\w-]+)(?:\/(draft|ask))?)?$/.exec(p);
      const gerr = (e) => json(res, e.code === 'NOT_CONNECTED' ? 409 : 502, { error: e.message, code: e.code || 'GOOGLE' });
      if (gm && !gm[1] && req.method === 'GET') { try { return json(res, 200, await inbox({ box: url.searchParams.get('box') || 'inbox', q: (url.searchParams.get('q') || '').slice(0, 200) })); } catch (e) { return gerr(e); } }
      if (gm && gm[1] && !gm[2] && req.method === 'GET') { try { return json(res, 200, await message(gm[1])); } catch (e) { return gerr(e); } }
      if (gm && gm[2] === 'draft' && req.method === 'POST') { try { return json(res, 200, await saveDraft({ id: gm[1], text: (await body(req)).text })); } catch (e) { return gerr(e); } }
      if (gm && gm[2] === 'ask' && req.method === 'POST') {
        try {
          const m = await message(gm[1]), b = await body(req);
          const t = office.createTask({ dept: 'direct', agent: 'exec_assistant', urgent: true, request:
            `${b.note ? b.note + '\n\n' : ''}Write a reply to this email in my voice (warm, short, clear next step). Put ONLY the reply text in result.md, no commentary.\n\nFrom: ${m.fromRaw}\nSubject: ${m.subject}\n\n${m.text.slice(0, 3000)}` });
          return json(res, 200, t);
        } catch (e) { return gerr(e); }
      }
      if (p === '/api/calendar') { try { return json(res, 200, await events({ days: Math.min(31, +url.searchParams.get('days') || 7) })); } catch (e) { return gerr(e); } }
    }

    // jobs & buttons
    const m = /^\/api\/jobs(?:\/([\w-]+))?(?:\/(\w+))?$/.exec(p);
    if (m && req.method === 'GET' && m[1] && m[2] === 'files') return json(res, 200, jobFiles(m[1]));
    if (m && req.method === 'POST' && !m[1]) { const b = await body(req); return json(res, 200, { ok: true, result: ACTIONS.new_reel({ topic: b.topic, dryRun: b.dryRun, clipmix: b.clipmix, gates: b.gates }) }); }
    if (p === '/api/jobs/bulk' && req.method === 'POST') {          // owner-only buttons: delete / back up several reels at once
      const b = await body(req), ids = [...new Set(Array.isArray(b.ids) ? b.ids.map(String) : [])].slice(0, 500);
      if (!['delete', 'backup'].includes(b.action)) return json(res, 400, { error: 'unknown action' });
      const ok = [], failed = [];
      for (const id of ids) {
        const job = loadJob(id); if (!job) { failed.push(`${id}: not found`); continue; }
        try { b.action === 'delete' ? deleteJob(job) : queueBackup(job); ok.push(id); } catch (e) { failed.push(e.message); }
      }
      const verb = b.action === 'delete' ? 'Deleted' : 'Backing up';
      return json(res, 200, { ok: true, done: ok, failed, result: `${verb} ${ok.length} of ${ids.length} reel${ids.length === 1 ? '' : 's'}.${failed.length ? ' Skipped: ' + failed.join(' · ') : ''}` });
    }
    if (p === '/api/backups' && req.method === 'GET') return json(res, 200, { items: backupList, done: fs.existsSync(BACKUPS) ? JSON.parse(fs.readFileSync(BACKUPS, 'utf8')) : [] });
    if (m && req.method === 'POST' && m[1] && m[2] === 'backup') {    // owner-only button, like delete
      const job = loadJob(m[1]); if (!job) return json(res, 404, { error: 'no job' });
      try { return json(res, 200, { ok: true, result: queueBackup(job) }); } catch (e) { return json(res, 409, { error: e.message }); }
    }
    if (m && req.method === 'POST' && m[1] && m[2] === 'delete') {    // owner-only button; not an ACTION, so the chat can never trigger it
      const job = loadJob(m[1]); if (!job) return json(res, 404, { error: 'no job' });
      try { return json(res, 200, { ok: true, result: deleteJob(job) }); } catch (e) { return json(res, 409, { error: e.message }); }
    }
    if (m && req.method === 'POST' && m[1] && ACTIONS[m[2]] && m[2] !== 'new_reel') {
      const job = loadJob(m[1]); if (!job) return json(res, 404, { error: 'no job' });
      try { return json(res, 200, { ok: true, result: ACTIONS[m[2]](job, await body(req)) }); }
      catch (e) { return json(res, 409, { error: e.message }); }
    }
    json(res, 404, { error: 'not found' });
  } catch (e) { console.error(e); json(res, 500, { error: 'server error' }); }
}).listen(CFG.port, CFG.host, () => console.log(`AI Office: http://${CFG.host === '0.0.0.0' ? 'localhost' : CFG.host}:${CFG.port}  (login ${auth.enabled ? 'on' : 'off'}, autopilot ${autopilotOn() ? 'on' : 'off'})`));
