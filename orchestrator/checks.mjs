// Deterministic technical checks (ffmpeg/ffprobe, no AI, no cost). Run before the AI QA gate:
// a hard failure goes straight back to the maker without spending tokens on a reviewer.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

function probe(file) {
  const r = run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]);
  try { return JSON.parse(r.stdout); } catch { return null; }
}
function loudness(file) {
  const r = run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-']);
  const s = r.stderr || '', sum = s.slice(s.lastIndexOf('Summary:'));
  return { lufs: +(/I:\s*(-?[\d.]+) LUFS/.exec(sum)?.[1] ?? NaN), truePeak: +(/Peak:\s*(-?[\d.]+|-inf) dBFS/.exec(sum)?.[1] ?? NaN) };
}
function blacks(file) {
  const r = run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vf', 'blackdetect=d=0.25:pix_th=0.08', '-an', '-f', 'null', '-']);
  return [...(r.stderr || '').matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map(m => [+m[1], +m[2]]);
}
function silences(file, minSec) {
  const r = run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', `silencedetect=noise=-45dB:d=${minSec}`, '-f', 'null', '-']);
  return [...(r.stderr || '').matchAll(/silence_duration: ([\d.]+)/g)].map(m => +m[1]);
}

export function technicalCheck(jobDir, gate) {
  const checks = [];
  const add = (name, ok, value, fix) => checks.push({ name, ok: !!ok, value, fix: ok ? undefined : fix });
  const f = (p) => path.join(jobDir, p);

  if (gate === 'sound') {
    const a = f('audio/narration.mp3');
    add('narration exists', fs.existsSync(a), a, 'Generate audio/narration.mp3');
    if (fs.existsSync(a)) {
      const d = +(probe(a)?.format?.duration ?? 0);
      add('narration length 30-95s', d >= 30 && d <= 95, d.toFixed(1), `Narration is ${d.toFixed(1)}s; trim or extend to 45-90s`);
      const { truePeak } = loudness(a);
      add('no clipping (true peak <= -0.5 dBTP)', !(truePeak > -0.5), truePeak, 'Lower the narration gain: it clips');
      const long = silences(a, 1.8);
      add('no dead air > 1.8s', long.length === 0, long, 'Shorten the long silences in the narration');
    }
    add('word timing exists', fs.existsSync(f('audio/timing.json')), 'audio/timing.json', 'Write Whisper word timing to audio/timing.json');
  }

  if (gate === 'final') {
    const v = f('final/reel.mp4');
    add('reel exists', fs.existsSync(v), v, 'Render final/reel.mp4');
    if (fs.existsSync(v)) {
      const p = probe(v) || {}, vs = (p.streams || []).find(s => s.codec_type === 'video'), as = (p.streams || []).find(s => s.codec_type === 'audio');
      const fps = vs ? eval(vs.avg_frame_rate || '0') : 0, dur = +(p.format?.duration ?? 0);
      add('1080x1920', vs?.width === 1080 && vs?.height === 1920, `${vs?.width}x${vs?.height}`, 'Render at exactly 1080x1920');
      add('H.264 yuv420p', vs?.codec_name === 'h264' && vs?.pix_fmt === 'yuv420p', `${vs?.codec_name} ${vs?.pix_fmt}`, 'Encode H.264, pix_fmt yuv420p');
      add('frame rate 30-60', fps >= 29.9 && fps <= 60.1, fps.toFixed(2), 'Render at 30 fps (or 60)');
      add('video bitrate >= 5 Mbps', +(vs?.bit_rate || p.format?.bit_rate || 0) >= 5e6, vs?.bit_rate || p.format?.bit_rate, 'Encode at higher quality (CRF 18 or lower, or about 8-12 Mbps)');
      add('AAC audio present', as?.codec_name === 'aac', as?.codec_name, 'Mux AAC audio at 48 kHz, 192 kbps or more');
      add('duration 45-90s', dur >= 45 && dur <= 90.5, dur.toFixed(1), `Reel is ${dur.toFixed(1)}s; aim for 45-90s`);
      const { lufs, truePeak } = loudness(v);
      add('loudness -17..-13 LUFS', lufs >= -17 && lufs <= -13, lufs, `Integrated loudness is ${lufs} LUFS; normalise to about -14`);
      add('true peak <= -1 dBTP', !(truePeak > -1), truePeak, 'Limit true peak to -1 dBTP');
      const bl = blacks(v);
      add('no black first frame', !bl.some(([s]) => s < .05), bl, 'Frame 0 is black: start on a full visual');
      add('no black gaps', !bl.some(([s, e]) => s >= .05 && e - s >= .25), bl, 'Remove the black gaps between scenes');
      add('moov atom at start (faststart)', (() => { const b = Buffer.alloc(64); const fd = fs.openSync(v, 'r'); fs.readSync(fd, b, 0, 64, 0); fs.closeSync(fd); return b.includes('moov') || !b.includes('mdat'); })(), '', 'Re-mux with -movflags +faststart');
    }
    for (const x of ['final/thumbnail.png', 'final/post_facebook.md', 'final/post_youtube.md'])
      add(`${x} exists`, fs.existsSync(f(x)), x, `Create ${x}`);
  }

  const result = { gate, ok: checks.every(c => c.ok), checks };
  fs.mkdirSync(f('qa'), { recursive: true });
  fs.writeFileSync(f(`qa/${gate}.tech.json`), JSON.stringify(result, null, 2));
  return result;
}
