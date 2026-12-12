// Archiver (plain script, no AI). Runs after a reel is PUBLISHED on every enabled platform.
//   node publish/archive.mjs --job <id>
// 1. Google Drive: uploads final/reel.mp4 into the folder publish.archive.driveFolder (the Google account
//    connected on the Connections page; needs the Drive permission, so press Connect Google once more).
// 2. Telegram: sends the original video file (uncompressed, as a document) to your own chat (TG_OWNER_CHAT),
//    captioned with the YouTube title, then the YouTube title/description/tags and the Facebook caption, ready to copy.
// 3. Deletes final/reel.mp4 from this PC once at least one backup is confirmed (deleteLocal).
// Writes final/archive.json. Safe to run again: finished steps are skipped.
import fs from 'node:fs';
import path from 'node:path';
import { CFG, readEnv } from './env.mjs';
import { uploadToDrive, safeName } from './drive.mjs';

const args = process.argv.slice(2);
const jobId = args[args.indexOf('--job') + 1];
const JOB_DIR = path.join(CFG.jobsDir, jobId);
const job = JSON.parse(fs.readFileSync(path.join(JOB_DIR, 'job.json'), 'utf8'));
const A = { enabled: true, drive: true, telegram: true, deleteLocal: true, driveFolder: 'AI Reel Studio', ...(CFG.publish.archive || {}) };
const env = readEnv();
const VIDEO = path.join(JOB_DIR, 'final/reel.mp4');
const OUT = path.join(JOB_DIR, 'final/archive.json');
const read = (p) => fs.existsSync(path.join(JOB_DIR, p)) ? fs.readFileSync(path.join(JOB_DIR, p), 'utf8').trim() : '';
const out = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
const save = () => fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
const say = (text) => {
  console.log(text);
  fetch(`http://127.0.0.1:${CFG.port}/api/event`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'activity', agent: 'publisher', text, t: Date.now() }) }).catch(() => {});
};
// ---------- Google Drive ----------
async function drive(video) {
  const yt = read('final/post_youtube.md'), fbc = read('final/post_facebook.md');
  say('Drive: uploading backup…');
  return uploadToDrive({ data: video, folderName: A.driveFolder, name: `${new Date().toISOString().slice(0, 10)} - ${safeName(job.topic || jobId, jobId)}.mp4`,
    description: [`YouTube:\n${yt}`, `Facebook:\n${fbc}`].join('\n\n') });
}


// ---------- Telegram (to yourself) ----------
async function tg(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/${method}`, { method: 'POST',
    ...(body instanceof FormData ? { body } : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`Telegram ${method}: ${j.description || r.status}`);
  return j.result;
}
async function telegram(video) {
  if (!env.TG_BOT_TOKEN) throw new Error('Telegram bot not connected (Connections page).');
  const chat = env.TG_OWNER_CHAT;
  if (!chat) throw new Error('Pick which Telegram chat is you first (send /start to your bot, then choose it on the Connections page).');
  const yt = read('final/post_youtube.md'), fbc = read('final/post_facebook.md');
  const title = (yt.split(/\r?\n/).map(l => l.replace(/^#+\s*|^\*\*|\*\*$/g, '').replace(/^title:\s*/i, '').trim()).find(Boolean) || job.topic || jobId);
  if (video.length > 49 * 1024 * 1024)                               // Telegram bots can send up to 50 MB
    throw new Error(`video is ${(video.length / 1048576).toFixed(0)} MB, over Telegram's 50 MB bot limit; not sent (local copy is only removed if Drive has it).`);
  // sent as a file (document), so Telegram keeps the ORIGINAL video byte for byte, no recompression
  say('Telegram: sending the original video to you…');
  const fd = new FormData();
  fd.append('chat_id', chat); fd.append('disable_content_type_detection', 'true');
  fd.append('caption', title.slice(0, 1024));
  fd.append('document', new Blob([video], { type: 'video/mp4' }), `${safeName(title, jobId)}.mp4`);
  const sent = await tg('sendDocument', fd);
  const got = sent.document?.file_size ?? sent.video?.file_size;
  if (got !== undefined && got !== video.length) throw new Error(`Telegram copy size mismatch (${got} vs ${video.length}).`);
  const sentVideo = true;
  for (const [label, text] of [['YOUTUBE TITLE + DESCRIPTION', yt], ['FACEBOOK DESCRIPTION', fbc]]) {
    if (!text) continue;
    for (let i = 0; i < text.length; i += 3900) await tg('sendMessage', { chat_id: chat, text: `${i ? '' : label + '\n\n'}${text.slice(i, i + 3900)}` });
  }
  return { chat, video: sentVideo, at: new Date().toISOString() };
}

// ---------- run ----------
if (!A.enabled) { console.log('Archive is turned off (publish.archive.enabled).'); process.exit(0); }
if (job.status !== 'PUBLISHED') { console.error(`Not archiving: job status is ${job.status} (needs PUBLISHED).`); process.exit(1); }
if (!fs.existsSync(VIDEO)) { console.log(out.deletedLocal ? 'Already archived; local copy was removed.' : 'No final/reel.mp4 to archive.'); process.exit(0); }
const video = fs.readFileSync(VIDEO);
const errors = [];
for (const [name, on, fn] of [['drive', A.drive, drive], ['telegram', A.telegram, telegram]]) {
  if (!on || out[name]) continue;
  try { out[name] = { ...(await fn(video)), at: new Date().toISOString() }; say(`${name}: backup done${out[name].url ? ' ' + out[name].url : ''}`); }
  catch (e) { errors.push(`${name}: ${e.message}`); say(`${name}: backup FAILED ${e.message}`); }
  save();
}
// only a full video copy counts as a backup (Telegram text-only does not)
const backedUp = !!out.drive?.id || !!out.telegram?.video;
if (A.deleteLocal && backedUp) {
  fs.rmSync(VIDEO); out.deletedLocal = new Date().toISOString(); save();
  say(`Local copy removed from this PC (backup in ${[out.drive && 'Google Drive', out.telegram?.video && 'Telegram'].filter(Boolean).join(' + ')}).`);
} else if (A.deleteLocal) say('Local copy KEPT: no backup was confirmed.');
out.errors = errors; save();
process.exitCode = errors.length ? 1 : 0;
