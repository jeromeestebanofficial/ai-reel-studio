#!/usr/bin/env node
import { generateText } from '../orchestrator/fallback.mjs';
// Finds short, related YouTube excerpts to use as inserts inside a reel (clip-mix jobs).
//   node tools/yt-insert.mjs find "<query>" --out <dir> [--max 2] [--min 4] [--maxlen 12]
// Writes <dir>/insert-N.mp4 (original picture + sound, 4-12 s) and <dir>/inserts.json with channel, url, times and the exact quote.
import fs from 'node:fs';
import path from 'node:path';
import { search, run, yt, getCaptions, transcriptLines, mmss } from '../clipper/clip.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const [cmd, query] = process.argv.slice(2);
const out = arg('out'), MAX = +arg('max', 2), MIN = +arg('min', 4), MAXLEN = +arg('maxlen', 12);
if (cmd !== 'find' || !query || !out) { console.error('usage: node tools/yt-insert.mjs find "<query>" --out <dir> [--max 2]'); process.exit(2); }

fs.mkdirSync(out, { recursive: true });
const idxFile = path.join(out, 'inserts.json');
const have = fs.existsSync(idxFile) ? JSON.parse(fs.readFileSync(idxFile, 'utf8')) : [];
const tmp = path.join(out, '.work'); fs.mkdirSync(tmp, { recursive: true });

async function moments(video, words) {
  const prompt = `Pick up to ${MAX} short quotable moments from this YouTube video to use as inserts inside a commentary reel about: "${query}".
Each moment is ${MIN}-${MAXLEN} seconds, starts at the beginning of a sentence, ends at the end of a sentence, makes sense alone, and is directly about the topic.
If nothing is really about the topic, reply {"moments":[]}.
Reply with ONLY JSON: {"moments":[{"start":<seconds>,"end":<seconds>,"why":"<one sentence>"}]}
Video: "${video.title}" by ${video.channel}. Lines look like [mm:ss|seconds] text.

${transcriptLines(words).slice(0, 110000)}`;
  const o = (await generateText('sonnet', prompt)).text;
  const m = o.match(/\{[\s\S]*\}/);
  return m ? (JSON.parse(m[0]).moments || []) : [];
}

const added = [];
let tried = 0;
for (const v of await search(query)) {
  if (added.length >= MAX || tried >= 4) break;
  const words = await getCaptions(v, tmp);
  if (!words) continue;
  tried++;
  let ms = [];
  try { ms = await moments(v, words); } catch (e) { console.error('AI error: ' + e.message.slice(0, 120)); }
  for (const m of ms) {
    if (added.length >= MAX) break;
    const start = Math.max(0, Math.floor(m.start)), end = Math.min(Math.ceil(m.end), start + MAXLEN + 2);
    if (!(end - start >= MIN - 1)) continue;
    const n = have.length + added.length + 1, file = `insert-${n}.mp4`;
    try {
      await yt(['-f', 'bv*[height<=1080]+ba/b[height<=1080]/b', '--merge-output-format', 'mp4', '--download-sections', `*${start}-${end}`,
        '--force-keyframes-at-cuts', '-o', path.join(out, file), '--no-warnings', '--no-playlist', v.url]);
    } catch (e) { console.error(`download failed: ${e.message.slice(0, 120)}`); continue; }
    const quote = words.filter(w => w.t >= start && w.t < end).map(w => w.w).join(' ');
    added.push({ file, query, channel: v.channel, title: v.title, url: v.url, start, end, seconds: end - start, quote, why: m.why || '' });
    console.log(`${file}: ${v.channel} ${mmss(start)}-${mmss(end)}  "${quote.slice(0, 90)}"`);
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
fs.writeFileSync(idxFile, JSON.stringify([...have, ...added], null, 2));
if (!added.length) { console.error('No related inserts found for: ' + query); process.exit(1); }
console.log(`Saved ${added.length} insert(s) to ${out}`);
