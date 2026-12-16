import { generateText } from '../orchestrator/fallback.mjs';
// Commentary clip: YOUR voice (tools/voice.mjs, ElevenLabs) tells the story, and short excerpts of a YouTube video
// play with their original sound in between. Claude plans the script and the cuts; ffmpeg edits it into a 9:16 video.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { search, run, yt, getCaptions, mmss, transcriptLines, assTime, slug, OUT_ROOT } from './clip.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WPS = 2.6; // narration speed, words per second (used only for planning; real length is measured)

async function planCommentary(query, video, words, minSec, maxSec) {
  const prompt = `You are the editor of a short vertical commentary video (${minSec}-${maxSec} seconds in total) for the topic: "${query}".
The creator speaks in their OWN voice (narration), and short excerpts of this YouTube video play with their original sound in between.
Video: "${video.title}" by ${video.channel}. Transcript lines look like [mm:ss|seconds] text.

Build the edit as a list of beats:
- {"type":"say","text":"...","broll":<seconds in the video to show silently under the narration>}  the creator speaking, 1-3 short sentences (about ${Math.round(WPS * 4)}-${Math.round(WPS * 10)} seconds of speech)
- {"type":"clip","start":<seconds>,"end":<seconds>}  an excerpt of the video with its own audio, 6-20 seconds, starting and ending on full sentences

Rules:
- Start with a "say" beat: a hook that makes people stay. End with a "say" beat: the takeaway or a question.
- Use 2 to 4 "clip" beats. Never two "clip" beats in a row. Never put narration over a stretch you also use as a clip.
- Narration is first person, plain spoken English, calm, no exclamation marks, no ALL CAPS, no emoji, no stage directions. Short sentences.
- Every claim in the narration must be supported by the video. Do not invent facts.
- Total length = narration (${WPS} words per second) + clip seconds, between ${minSec} and ${maxSec} seconds.
- If the video has nothing real on this topic, reply {"ok":false}.

Reply with ONLY JSON:
{"ok":true,"title":"<catchy English title, max 60 chars>","beats":[...],
 "post":{"ytTitle":"<max 80 chars>","ytDescription":"<2-3 sentences>","tags":["<8 keywords>"],"caption":"<1-2 short lines with a hook and a question>","hashtags":["<5 hashtags starting with #>"]}}

TRANSCRIPT:
${transcriptLines(words).slice(0, 110000)}`;
  const out = (await generateText('sonnet', prompt)).text;
  const m = out.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('AI returned no JSON');
  const j = JSON.parse(m[0]);
  if (!j.ok) return null;
  const last = words[words.length - 1].t;
  j.beats = (j.beats || []).filter(b => (b.type === 'say' && b.text) || (b.type === 'clip' && b.end > b.start)).map(b => b.type === 'clip'
    ? { type: 'clip', start: Math.max(0, Math.floor(b.start)), end: Math.min(Math.ceil(last), Math.ceil(Math.min(b.end, b.start + 22))) }
    : { type: 'say', text: String(b.text).replace(/!+/g, '.').trim(), broll: Math.max(0, Math.floor(+b.broll || 0)) });
  if (j.beats.filter(b => b.type === 'say').length < 2 || j.beats.filter(b => b.type === 'clip').length < 1) throw new Error('AI plan was too thin');
  return j;
}

async function duration(file) {
  return parseFloat((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])).trim());
}

function chunkCaptions(words, from, to, perChunk = 3) {
  const w = words.filter(x => x.t >= from && x.t < to).map(x => ({ t: x.t - from, w: x.w.replace(/[{}\\]/g, '') }));
  const chunks = [];
  for (let i = 0; i < w.length; i += perChunk) chunks.push(w.slice(i, i + perChunk));
  return chunks.map((c, i) => {
    const s = c[0].t, next = chunks[i + 1] ? chunks[i + 1][0].t : s + 1.2;
    return { s, e: Math.min(next, s + 1.6), text: c.map(x => x.w).join(' ').toUpperCase() };
  });
}

function writeAss(file, caps, tag, total) {
  const head = `[Script Info]\nScriptType: v4.00+\nPlayResX: 1080\nPlayResY: 1920\n\n[V4+ Styles]\nFormat: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding\n` +
    `Style: Cap,Arial,84,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,7,2,2,60,60,420,1\n` +
    `Style: Tag,Arial,40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,4,1,8,60,60,150,1\n\n` +
    `[Events]\nFormat: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text\n`;
  let ev = caps.map(c => `Dialogue: 0,${assTime(c.s)},${assTime(c.e)},Cap,,0,0,0,,${c.text}\n`).join('');
  if (tag) ev += `Dialogue: 1,${assTime(0)},${assTime(total)},Tag,,0,0,0,,${tag.replace(/[{}\\]/g, '')}\n`;
  fs.writeFileSync(file, head + ev);
}

const BG = '[0:v]split[a][b];[a]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=30:5,eq=brightness=-0.15[bg];[b]scale=1080:-2[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2';
const ENC = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-ar', '44100', '-ac', '2', '-b:a', '160k'];

export async function makeCommentary({ query, minSec = 60, maxSec = 120, log = () => {} }) {
  const id = `${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}-${slug(query)}`;
  const dir = path.join(OUT_ROOT, id), work = path.join(dir, 'work');
  fs.mkdirSync(work, { recursive: true });

  log(`Searching YouTube for "${query}"...`);
  const found = await search(query);
  if (!found.length) throw new Error('No suitable videos found. Try different words.');

  let chosen = null;
  for (const v of found) {
    log(`Checking: ${v.title} (${mmss(v.duration)})`);
    const words = await getCaptions(v, work);
    if (!words) { log('  no English captions, skipping'); continue; }
    log('  writing the script and picking the excerpts...');
    let plan;
    try { plan = await planCommentary(query, v, words, minSec, maxSec); } catch (e) { log('  AI error: ' + e.message.slice(0, 160)); continue; }
    if (!plan) { log('  nothing relevant, skipping'); continue; }
    chosen = { v, words, plan };
    break;
  }
  if (!chosen) throw new Error('None of the videos worked for a commentary. Try a broader topic.');
  const { v, words, plan } = chosen;
  const nSay = plan.beats.filter(b => b.type === 'say').length, nClip = plan.beats.length - nSay;
  log(`Plan: ${plan.title} (${nSay} narration beats, ${nClip} excerpts)`);

  // 1) your voice, one take per narration beat (same locked voice profile as every reel)
  let i = 0;
  for (const b of plan.beats) {
    i++; b.n = i;
    if (b.type !== 'say') continue;
    log(`Recording your voice, beat ${i}...`);
    fs.writeFileSync(path.join(work, `say${i}.txt`), b.text);
    await run(process.execPath, [path.join(ROOT, 'tools', 'voice.mjs'), '--text', path.join(work, `say${i}.txt`), '--out', path.join(work, `say${i}.mp3`)], { cwd: ROOT });
    b.dur = Math.max(2, (await duration(path.join(work, `say${i}.mp3`))) + 0.35);
  }

  // 2) download only the needed sections of the video
  for (const b of plan.beats) {
    const a = b.type === 'clip' ? b.start : b.broll, z = b.type === 'clip' ? b.end : b.broll + Math.ceil(b.dur) + 1;
    b.from = a; b.to = z;
    log(`Downloading ${mmss(a)}-${mmss(z)}...`);
    await yt(['-f', 'bv*[height<=1080]+ba/b[height<=1080]/b', '--merge-output-format', 'mp4', '--download-sections', `*${a}-${z}`,
      '--force-keyframes-at-cuts', '-o', path.join(work, `src${b.n}.mp4`), '--no-warnings', '--no-playlist', v.url]);
  }

  // 3) edit each beat (voice or original sound, captions, source tag), then join
  const list = [];
  for (const b of plan.beats) {
    log(`Editing beat ${b.n} of ${plan.beats.length}...`);
    const out = `seg${b.n}.mp4`, ass = `seg${b.n}.ass`, src = `src${b.n}.mp4`;
    if (b.type === 'say') {
      const ws = b.text.split(/\s+/).filter(Boolean), step = (b.dur - 0.35) / ws.length;
      const caps = chunkCaptions(ws.map((w, k) => ({ t: k * step, w })), 0, 1e9);
      writeAss(path.join(work, ass), caps, null, b.dur);
      await run('ffmpeg', ['-y', '-stream_loop', '-1', '-i', src, '-i', `say${b.n}.mp3`, '-filter_complex', `${BG},ass=${ass}[o]`, '-map', '[o]', '-map', '1:a',
        '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11,apad', '-t', b.dur.toFixed(2), ...ENC, out], { cwd: work });
    } else {
      const len = b.end - b.start;
      writeAss(path.join(work, ass), chunkCaptions(words, b.start, b.end), `FROM: ${(v.channel || 'YouTube').toUpperCase().slice(0, 40)}`, len);
      await run('ffmpeg', ['-y', '-i', src, '-filter_complex', `${BG},ass=${ass}[o]`, '-map', '[o]', '-map', '0:a', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11',
        '-t', String(len), ...ENC, out], { cwd: work });
    }
    list.push(`file '${out}'`);
  }
  log('Joining the final video...');
  fs.writeFileSync(path.join(work, 'list.txt'), list.join('\n'));
  await run('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', '-movflags', '+faststart', path.join(dir, 'clip.mp4')], { cwd: work });

  const seconds = Math.round(await duration(path.join(dir, 'clip.mp4')));
  const credit = `Excerpts from: ${v.channel} - ${v.url}`;
  const p = plan.post || {}, tags = (p.hashtags || []).join(' ');
  const info = {
    id, kind: 'commentary', query, title: plan.title, hook: `Your voice + ${nClip} excerpts from ${v.channel}`, seconds,
    source: { title: v.title, channel: v.channel, url: v.url },
    beats: plan.beats.map(b => b.type === 'say' ? { type: 'say', text: b.text } : { type: 'clip', start: b.start, end: b.end }),
    credit,
    post: {
      ytTitle: p.ytTitle || plan.title,
      ytDescription: `${p.ytDescription || plan.title}\n\n${tags}\n\n${credit}`.trim(),
      tags: p.tags || [],
      caption: `${p.caption || plan.title}\n\n${tags}\n\n${credit}`.trim(),
    },
  };
  fs.writeFileSync(path.join(dir, 'info.json'), JSON.stringify(info, null, 2));
  fs.rmSync(work, { recursive: true, force: true });
  log(`Done. ${seconds}s.`);
  return info;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const q = process.argv.slice(2).join(' ');
  if (!q) { console.log('usage: node clipper/commentary.mjs "topic"'); process.exit(1); }
  makeCommentary({ query: q, log: s => console.log(s) })
    .then(i => console.log('\n' + JSON.stringify({ ...i, post: undefined }, null, 2)))
    .catch(e => { console.error('FAILED: ' + e.message); process.exit(1); });
}
