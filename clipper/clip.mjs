// Clipping pipeline: topic -> search YouTube -> pick best 60-120s moment with Claude -> cut -> 9:16 + captions
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const OUT_ROOT = path.join(HERE, 'clips');
const PY = process.env.PYTHON || 'python';

function run(cmd, args, { cwd, input } = {}) {
  return new Promise((resolve, reject) => {
    const c = spawn(cmd, args, { cwd, windowsHide: true, shell: cmd === 'claude' });
    let out = '', err = '';
    c.stdout.on('data', d => out += d);
    c.stderr.on('data', d => err += d);
    c.on('error', reject);
    c.on('close', code => code === 0 ? resolve(out) : reject(new Error(`${cmd} exited ${code}: ${err.slice(-600)}`)));
    if (input) c.stdin.end(input); else c.stdin.end();
  });
}
const yt = (args, o) => run(PY, ['-m', 'yt_dlp', ...args], o);

export async function search(query, n = 10) {
  const out = await yt([`ytsearch${n}:${query}`, '--flat-playlist', '-J', '--no-warnings']);
  return JSON.parse(out).entries
    .filter(e => e && e.id && e.duration && e.duration >= 180 && e.duration <= 3 * 3600)
    .map(e => ({ id: e.id, title: e.title, channel: e.channel || e.uploader, duration: e.duration, url: `https://www.youtube.com/watch?v=${e.id}` }));
}

// word list [{t (sec), w}] from YouTube json3 captions
function parseJson3(file) {
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  const words = [];
  for (const ev of j.events || []) {
    if (!ev.segs) continue;
    const evStart = ev.tStartMs || 0, evEnd = evStart + (ev.dDurMs || 2000);
    ev.segs.forEach((s, i) => {
      const parts = (s.utf8 || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
      if (!parts.length) return;
      // spread the words of a seg evenly until the next seg starts (or the event ends), so whole-line captions still get per-word timing
      const a = evStart + (s.tOffsetMs || 0);
      const nxt = ev.segs[i + 1];
      const b = nxt ? evStart + (nxt.tOffsetMs || 0) : evEnd;
      const step = parts.length > 1 ? Math.max(0, b - a) / parts.length : 0;
      parts.forEach((w, k) => words.push({ t: (a + k * step) / 1000, w }));
    });
  }
  return words.sort((a, b) => a.t - b.t);
}

async function getCaptions(video, dir) {
  const base = path.join(dir, video.id);
  for (let attempt = 0; attempt < 2; attempt++) {
    // yt-dlp may exit non-zero if one caption variant is rate-limited even though another downloaded, so ignore the exit code
    try {
      await yt(['--skip-download', '--write-auto-subs', '--write-subs', '--sub-langs', 'en,en-orig', '--sub-format', 'json3',
        '-o', base, '--no-warnings', video.url]);
    } catch { /* check files below */ }
    const files = fs.readdirSync(dir).filter(x => x.startsWith(video.id) && x.endsWith('.json3')).sort((a, b) => a.length - b.length);
    for (const f of files) {
      try {
        const words = parseJson3(path.join(dir, f));
        if (words.length > 200) return words;
      } catch { /* partial file */ }
    }
    await new Promise(r => setTimeout(r, 2000));
  }
  return null;
}

const mmss = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function transcriptLines(words) {
  const lines = [];
  let cur = null;
  for (const x of words) {
    if (!cur || x.t - cur.t > 8) { cur = { t: x.t, text: '' }; lines.push(cur); }
    cur.text += (cur.text ? ' ' : '') + x.w;
  }
  return lines.map(l => `[${mmss(l.t)}|${Math.floor(l.t)}] ${l.text}`).join('\n');
}

async function pickMoment(query, video, words, minSec, maxSec) {
  const tr = transcriptLines(words);
  const prompt = `You are a short-form video editor. The user asked for clips about: "${query}".
Below is the timestamped transcript of the video "${video.title}" (${video.channel}). Each line is [mm:ss|seconds] text.
Pick the single best self-contained moment between ${minSec} and ${maxSec} seconds long: it must open with a strong hook, stay on one idea, and end on a finished thought (not mid-sentence). It must really be about "${query}"; if the video has no such moment, answer {"ok":false}.
Reply with ONLY JSON: {"ok":true,"start":<seconds>,"end":<seconds>,"title":"<catchy English title, max 60 chars>","hook":"<why it works, one sentence>"}
All text in English.

TRANSCRIPT:
${tr.slice(0, 120000)}`;
  const out = await run('claude', ['-p', '--model', 'sonnet', '--output-format', 'text'], { input: prompt });
  const m = out.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('AI returned no JSON');
  const j = JSON.parse(m[0]);
  if (!j.ok) return null;
  const len = j.end - j.start;
  if (len < minSec - 5) j.end = j.start + minSec;
  if (len > maxSec + 5) j.end = j.start + maxSec;
  return j;
}

function assTime(s) {
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${x.toFixed(2).padStart(5, '0')}`;
}

function buildAss(words, start, end, file) {
  const w = words.filter(x => x.t >= start && x.t < end).map(x => ({ t: x.t - start, w: x.w.replace(/[{}\\]/g, '') }));
  const chunks = [];
  for (let i = 0; i < w.length; i += 3) chunks.push(w.slice(i, i + 3));
  let ev = '';
  chunks.forEach((c, i) => {
    const s = c[0].t, next = chunks[i + 1] ? chunks[i + 1][0].t : s + 1.2;
    const e = Math.min(next, s + 1.6);
    ev += `Dialogue: 0,${assTime(s)},${assTime(e)},Cap,,0,0,0,,${c.map(x => x.w).join(' ').toUpperCase()}\n`;
  });
  fs.writeFileSync(file, `[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\nStyle: Cap,Arial,84,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,7,2,2,60,60,420,1\n\n[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n${ev}`);
}

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'clip';

export async function makeClip({ query, minSec = 60, maxSec = 120, log = () => {} }) {
  const id = `${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}-${slug(query)}`;
  const dir = path.join(OUT_ROOT, id);
  const work = path.join(dir, 'work');
  fs.mkdirSync(work, { recursive: true });

  log(`Searching YouTube for "${query}"...`);
  const found = await search(query);
  if (!found.length) throw new Error('No suitable videos found. Try different words.');
  log(`Found ${found.length} candidates.`);

  let chosen = null;
  for (const v of found) {
    log(`Checking: ${v.title} (${mmss(v.duration)})`);
    const words = await getCaptions(v, work);
    if (!words) { log('  no English captions, skipping'); continue; }
    log('  asking AI for the best moment...');
    let m;
    try { m = await pickMoment(query, v, words, minSec, maxSec); } catch (e) { log('  AI error: ' + e.message); continue; }
    if (!m) { log('  no relevant moment, skipping'); continue; }
    chosen = { v, words, m };
    break;
  }
  if (!chosen) throw new Error('None of the videos had a good moment. Try a broader topic.');
  const { v, words, m } = chosen;
  const start = Math.max(0, Math.floor(m.start)), end = Math.ceil(m.end);
  log(`Picked ${mmss(start)}-${mmss(end)} (${end - start}s): ${m.title}`);

  log('Downloading just that section...');
  const raw = path.join(work, 'raw.mp4');
  await yt(['-f', 'bv*[height<=1080]+ba/b[height<=1080]/b', '--merge-output-format', 'mp4', '--download-sections', `*${start}-${end}`,
    '--force-keyframes-at-cuts', '-o', raw, '--no-warnings', '--no-playlist', v.url]);

  log('Rendering vertical 9:16 with captions...');
  buildAss(words, start, end, path.join(dir, 'subs.ass'));
  const vf = '[0:v]split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=30:5,eq=brightness=-0.15[bg];' +
    '[b]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,ass=subs.ass[o]';
  await run('ffmpeg', ['-y', '-i', raw, '-filter_complex', vf, '-map', '[o]', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20',
    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-af', 'loudnorm=I=-14:TP=-1.5', '-movflags', '+faststart', 'clip.mp4'], { cwd: dir });

  const credit = `Source: ${v.channel} - ${v.url}`;
  log('Writing the post caption and hashtags...');
  let post = null;
  try {
    const out = await run('claude', ['-p', '--model', 'haiku', '--output-format', 'text'], { input:
      `Write social post copy, in English only, for a ${end - start}s vertical clip titled "${m.title}" about "${query}". Why it works: ${m.hook}\n` +
      `Reply with ONLY JSON: {"ytTitle":"<max 80 chars, no hashtags>","ytDescription":"<2-3 sentences>","tags":["<8 keywords, no #>"],"caption":"<Facebook/Instagram caption, 1-2 short lines with a hook and a question>","hashtags":["<5 hashtags starting with #>"]}` });
    post = JSON.parse(out.match(/\{[\s\S]*\}/)[0]);
  } catch (e) { log('  post copy failed, using the title only: ' + e.message.slice(0, 120)); }
  post = {
    ytTitle: post?.ytTitle || m.title,
    ytDescription: `${post?.ytDescription || m.title}\n\n${(post?.hashtags || []).join(' ')}\n\n${credit}`.trim(),
    tags: post?.tags || [],
    caption: `${post?.caption || m.title}\n\n${(post?.hashtags || []).join(' ')}\n\n${credit}`.trim(),
  };

  const info = {
    id, query, title: m.title, hook: m.hook, seconds: end - start,
    source: { title: v.title, channel: v.channel, url: v.url, start, end },
    credit, post,
  };
  fs.writeFileSync(path.join(dir, 'info.json'), JSON.stringify(info, null, 2));
  fs.rmSync(work, { recursive: true, force: true });
  log('Done.');
  return info;
}

export { run, yt, getCaptions, mmss, transcriptLines, assTime, slug };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const q = process.argv.slice(2).join(' ');
  if (!q) { console.log('usage: node clipper/clip.mjs "topic to clip"'); process.exit(1); }
  makeClip({ query: q, log: s => console.log(s) })
    .then(i => console.log('\n' + JSON.stringify(i, null, 2)))
    .catch(e => { console.error('FAILED: ' + e.message); process.exit(1); });
}
