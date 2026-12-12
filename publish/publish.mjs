// Publisher agent (a plain script, no AI, no token cost). Runs only after you click Approve in the office.
//   node publish/publish.mjs --job <id> [--only youtube|facebook]
// Uploads final/reel.mp4 to YouTube (Shorts) and your Facebook Page (Reels) using secrets/publish.env,
// and writes final/published.json with the links.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, CFG, readEnv, need } from './env.mjs';

const args = process.argv.slice(2);
const jobId = args[args.indexOf('--job') + 1];
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const JOB_DIR = path.join(CFG.jobsDir, jobId);
const jobFile = path.join(JOB_DIR, 'job.json');
const job = JSON.parse(fs.readFileSync(jobFile, 'utf8'));
const env = readEnv();

function emit(ev) {
  ev.t = Date.now();
  fetch(`http://127.0.0.1:${CFG.port}/api/event`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ev) }).catch(() => {});
}
function saveJob(patch) {
  Object.assign(job, patch, { updatedAt: new Date().toISOString() });
  fs.writeFileSync(jobFile, JSON.stringify(job, null, 2)); emit({ type: 'job', job });
}
const say = (text) => { console.log(text); emit({ type: 'activity', agent: 'publisher', text }); };
const read = (p) => fs.existsSync(path.join(JOB_DIR, p)) ? fs.readFileSync(path.join(JOB_DIR, p), 'utf8') : '';

// ---- metadata from the finish pack ----
function youtubeMeta() {
  const lines = read('final/post_youtube.md').split(/\r?\n/).map(l => l.replace(/^#+\s*|^\*\*|\*\*$/g, '').trim());
  let title = (lines.find(Boolean) || job.topic || 'New reel').replace(/^title:\s*/i, '');
  if (!/#shorts/i.test(title)) title = `${title.slice(0, 90)} #Shorts`;
  const tagLine = lines.find(l => /^tags:/i.test(l)) || '';
  const tags = tagLine.replace(/^tags:/i, '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 15);
  const description = lines.slice(1).filter(l => !/^tags:/i.test(l)).join('\n').trim().slice(0, 4900);
  return { title: title.slice(0, 100), description, tags };
}

// ---- YouTube ----
async function youtube(video) {
  need(env, ['YT_CLIENT_ID', 'YT_CLIENT_SECRET', 'YT_REFRESH_TOKEN']);
  const tok = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
    client_id: env.YT_CLIENT_ID, client_secret: env.YT_CLIENT_SECRET, refresh_token: env.YT_REFRESH_TOKEN, grant_type: 'refresh_token' }) })).json();
  if (!tok.access_token) throw new Error(`YouTube auth failed (${tok.error || 'unknown'}). Run: node publish/youtube-auth.mjs`);
  const auth = { authorization: `Bearer ${tok.access_token}` };
  // never upload to the wrong channel: compare with the channel set in settings.json (youtube.channel)
  const want = CFG.publish.youtube.channel;
  if (want) {
    const ch = await (await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: auth })).json();
    const got = ch.items?.[0]?.snippet?.title || '(unknown)';
    const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (norm(got) !== norm(want)) throw new Error(`connected to "${got}", but reels must go to "${want}". Open ⚙ Settings, press Connect YouTube and pick the "${want}" channel.`);
  }
  const meta = youtubeMeta(), y = CFG.publish.youtube;
  const init = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST', headers: { ...auth, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(video.length) },
    body: JSON.stringify({ snippet: { ...meta, categoryId: y.categoryId }, status: { privacyStatus: y.privacy, selfDeclaredMadeForKids: !!y.madeForKids } }) });
  if (!init.ok) throw new Error(`YouTube upload start failed: ${init.status} ${(await init.text()).slice(0, 300)}`);
  say('YouTube: uploading video…');
  const up = await fetch(init.headers.get('location'), { method: 'PUT', headers: { 'content-type': 'video/mp4', 'content-length': String(video.length) }, body: video });
  const v = await up.json();
  if (!v.id) throw new Error(`YouTube upload failed: ${JSON.stringify(v.error || v).slice(0, 300)}`);
  const thumb = path.join(JOB_DIR, 'final/thumbnail.png');
  if (fs.existsSync(thumb)) {
    const t = await fetch(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${v.id}`, { method: 'POST', headers: { ...auth, 'content-type': 'image/png' }, body: fs.readFileSync(thumb) });
    if (!t.ok) say('YouTube: custom thumbnail not set (needs a verified channel; Shorts pick a frame in the app).');
  }
  return { id: v.id, url: `https://youtube.com/shorts/${v.id}`, privacy: y.privacy };
}

// ---- Facebook Page Reel ----
async function facebook(video) {
  need(env, ['FB_PAGE_ID', 'FB_PAGE_TOKEN']);
  const G = `https://graph.facebook.com/${CFG.publish.facebook.graphVersion}`, page = env.FB_PAGE_ID, token = env.FB_PAGE_TOKEN;
  const post = async (body) => (await fetch(`${G}/${page}/video_reels`, { method: 'POST', body: new URLSearchParams({ ...body, access_token: token }) })).json();
  const start = await post({ upload_phase: 'start' });
  if (!start.video_id) throw new Error(`Facebook start failed: ${start.error?.message || JSON.stringify(start).slice(0, 200)}`);
  say('Facebook: uploading reel…');
  const up = await (await fetch(start.upload_url || `https://rupload.facebook.com/video-upload/${CFG.publish.facebook.graphVersion}/${start.video_id}`, {
    method: 'POST', headers: { authorization: `OAuth ${token}`, offset: '0', file_size: String(video.length) }, body: video })).json();
  if (!up.success) throw new Error(`Facebook upload failed: ${JSON.stringify(up).slice(0, 200)}`);
  const caption = read('final/post_facebook.md').replace(/^#+\s.*$/m, '').trim() || job.topic;
  const fin = await post({ upload_phase: 'finish', video_id: start.video_id, video_state: 'PUBLISHED', description: caption.slice(0, 2200) });
  if (!fin.success) throw new Error(`Facebook publish failed: ${fin.error?.message || JSON.stringify(fin).slice(0, 200)}`);
  return { id: start.video_id, url: `https://www.facebook.com/reel/${start.video_id}` };
}

// ---- run ----
if (!['APPROVED', 'PUBLISH_FAILED', 'PUBLISHED_PARTIAL', 'PUBLISHED'].includes(job.status)) {
  console.error(`Refusing to publish: job status is ${job.status}. Approve the reel in the office first.`); process.exit(1);
}
const video = fs.readFileSync(path.join(JOB_DIR, 'final/reel.mp4'));
const out = fs.existsSync(path.join(JOB_DIR, 'final/published.json')) ? JSON.parse(read('final/published.json')) : {};
emit({ type: 'agent', agent: 'publisher', state: 'working', task: `Publishing "${job.topic}"` });
saveJob({ status: 'PUBLISHING' });
const targets = [['youtube', youtube], ['facebook', facebook]].filter(([k]) => CFG.publish[k].enabled && (!only || only === k) && !out[k]?.url);
const errors = [];
const skipped = ['youtube', 'facebook'].filter(k => !CFG.publish[k].enabled && !out[k]?.url && (!only || only === k));
for (const k of skipped) say(`${k}: SKIPPED, "Upload to ${k === 'youtube' ? 'YouTube' : 'Facebook'}" is turned off in ⚙ Settings`);
if (!targets.length && !skipped.length) say('Nothing to publish: every enabled platform already has this reel.');
for (const [name, fn] of targets) {
  try { out[name] = { ...(await fn(video)), at: new Date().toISOString() }; say(`${name}: published ${out[name].url}`); }
  catch (e) { errors.push(`${name}: ${e.message}`); say(`${name}: FAILED ${e.message}`); }
  fs.writeFileSync(path.join(JOB_DIR, 'final/published.json'), JSON.stringify(out, null, 2));
}
const okCount = ['youtube', 'facebook'].filter(k => out[k]?.url).length;
saveJob({ status: errors.length ? (okCount ? 'PUBLISHED_PARTIAL' : 'PUBLISH_FAILED') : 'PUBLISHED', published: out, publishErrors: errors,
  publishSkipped: skipped.map(k => `${k === 'youtube' ? 'YouTube' : 'Facebook'} skipped (turned off in ⚙ Settings)`) });
emit({ type: 'agent', agent: 'publisher', state: errors.length ? 'fail' : 'pass' });
process.exitCode = errors.length ? 1 : 0;

// back up to Google Drive + your Telegram, then remove the local copy (only once fully published)
if (job.status === 'PUBLISHED' && CFG.publish.archive?.enabled !== false) {
  const { spawnSync } = await import('node:child_process');
  spawnSync(process.execPath, [path.join(ROOT, 'publish/archive.mjs'), '--job', jobId], { stdio: 'inherit' });
}
