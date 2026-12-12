#!/usr/bin/env node
// Calm, consistent narration: the ONLY way the Voice Artist records the voice.
// One locked voice profile (studio.config.json "voice"), emotion tags removed, whole narration in one take
// (no per-line takes that drift in energy), fixed seed. Reads the ElevenLabs key from OpenMontage/.env and never prints it.
//
//   node tools/voice.mjs --text narration.txt --out audio/narration.mp3
//   node tools/voice.mjs --text narration.txt --out audio/narration.mp3 --check     (show the cleaned text + settings, no API call)
import fs from 'node:fs';
import path from 'node:path';
import { CFG } from '../orchestrator/config.mjs';

const arg = (k) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : undefined; };
const textFile = arg('text'), out = arg('out'), check = process.argv.includes('--check');
if (!textFile || (!out && !check)) { console.error('usage: node tools/voice.mjs --text narration.txt --out audio/narration.mp3 [--check]'); process.exit(2); }

const V = { tone: 'calm', stability: 1.0, similarity_boost: 0.8, style: 0, use_speaker_boost: true, speed: 1.0, seed: 4242, keepTags: ['pause'], ...(CFG.voice || {}) };

// env: OpenMontage/.env first, then the process env
const env = { ...process.env };
try {
  for (const line of fs.readFileSync(path.join(CFG.openMontage || '', '.env'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line); if (m && !(m[1] in process.env)) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
} catch {}
const key = env.ELEVENLABS_API_KEY, voiceId = V.voiceId || env.ELEVENLABS_VOICE_ID, model = V.modelId || env.ELEVENLABS_MODEL_ID || 'eleven_multilingual_v2';

// clean the script: drop every [tag] except the allowed ones, collapse shouting
const raw = fs.readFileSync(textFile, 'utf8');
const removed = [];
let text = raw.replace(/\[([^\]\n]{1,30})\]/g, (all, tag) => {
  if (V.keepTags.includes(tag.trim().toLowerCase())) return all;
  removed.push(all); return '';
});
text = text
  .replace(/!+/g, '.')                                   // exclamation marks push most voices into "excited"
  .replace(/\b([A-Z]{4,})\b/g, (w) => w[0] + w.slice(1).toLowerCase())   // ALL CAPS reads as shouting
  .replace(/[ \t]+/g, ' ').replace(/ ([.,?;:])/g, '$1').replace(/\n{3,}/g, '\n\n').trim();

const settings = { stability: V.stability, similarity_boost: V.similarity_boost, style: V.style, use_speaker_boost: V.use_speaker_boost };
if (V.speed && V.speed !== 1) settings.speed = V.speed;

if (check || !out) {
  console.log(JSON.stringify({ model, voice: voiceId ? 'set' : 'MISSING', tone: V.tone, settings, seed: V.seed, removedTags: removed, chars: text.length }, null, 2));
  console.log('\n--- text sent to the voice ---\n' + text);
  process.exit(0);
}
if (!key || !voiceId) { console.error('ElevenLabs key or voice id missing in OpenMontage/.env (ELEVENLABS_API_KEY / ELEVENLABS_VOICE_ID).'); process.exit(1); }
if (text.length > 4800) { console.error(`Narration is ${text.length} characters; one take allows 4800. Shorten the script.`); process.exit(1); }

const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
  method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
  body: JSON.stringify({ text, model_id: model, voice_settings: settings, seed: V.seed }),
});
if (!res.ok) { console.error(`ElevenLabs error ${res.status}: ${(await res.text()).slice(0, 400).replaceAll(key, '<key>')}`); process.exit(1); }
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
fs.writeFileSync(path.join(path.dirname(path.resolve(out)), 'voice-settings.json'), JSON.stringify({ model, tone: V.tone, settings, seed: V.seed, removedTags: removed, at: new Date().toISOString() }, null, 2));
console.log(`Recorded ${out} (${model}, calm profile, stability ${settings.stability}, style ${settings.style}, seed ${V.seed}${removed.length ? `, removed ${removed.length} emotion tags` : ''})`);
