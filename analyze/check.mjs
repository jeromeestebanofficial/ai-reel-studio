// Content Checker: hides board ideas that are already on the owner's YouTube channel / Facebook Page
// (or already approved / in production here). Word matching first (free); only close calls go to the free AI.
//   node analyze/check.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CFG, WORKFLOWS } from '../orchestrator/config.mjs';
import { readEnv } from '../publish/env.mjs';
import { runAgent } from '../orchestrator/engines.mjs';
import { loadBoard, saveBoard, similarity, tokens, ideaText } from './board.mjs';

const emit = (ev) => { ev.t = Date.now(); fetch(`http://127.0.0.1:${CFG.port}/api/event`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(ev) }).catch(() => {}); };
const say = (text) => { console.log(text); emit({ type: 'activity', agent: 'checker', text }); };

async function ytUploads(env) {
  if (!env.YT_REFRESH_TOKEN) return [];
  const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
    client_id: env.YT_CLIENT_ID, client_secret: env.YT_CLIENT_SECRET, refresh_token: env.YT_REFRESH_TOKEN, grant_type: 'refresh_token' }) })).json();
  if (!t.access_token) return [];
  const H = { authorization: `Bearer ${t.access_token}` }, Y = 'https://www.googleapis.com/youtube/v3';
  const ch = await (await fetch(`${Y}/channels?part=contentDetails&mine=true`, { headers: H })).json();
  const pl = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads; if (!pl) return [];
  const out = []; let page = '';
  for (let i = 0; i < 6; i++) {                                      // up to 300 most recent uploads
    const j = await (await fetch(`${Y}/playlistItems?part=snippet&maxResults=50&playlistId=${pl}${page ? `&pageToken=${page}` : ''}`, { headers: H })).json();
    for (const it of j.items || []) out.push({ platform: 'YouTube', title: it.snippet.title, text: `${it.snippet.title} ${(it.snippet.description || '').split('\n')[0]}`, url: `https://youtube.com/shorts/${it.snippet.resourceId?.videoId}` });
    if (!(page = j.nextPageToken)) break;
  }
  return out;
}
async function fbReels(env) {
  if (!env.FB_PAGE_TOKEN || !env.FB_PAGE_ID) return [];
  const G = `https://graph.facebook.com/${CFG.publish.facebook.graphVersion}`;
  const j = await (await fetch(`${G}/${env.FB_PAGE_ID}/video_reels?fields=id,description,created_time&limit=100&access_token=${encodeURIComponent(env.FB_PAGE_TOKEN)}`)).json();
  return (j.data || []).map(r => ({ platform: 'Facebook', title: (r.description || '').split('\n')[0].slice(0, 120), text: r.description || '', url: `https://www.facebook.com/reel/${r.id}` }));
}
function studioReels() {   // approved / published / in-production reels made by this studio
  const out = [];
  try { for (const h of JSON.parse(fs.readFileSync(path.join(CFG.dataDir, 'history.json'), 'utf8'))) out.push({ platform: 'Approved reel', title: h.topic, text: h.topic, url: '' }); } catch {}
  if (fs.existsSync(CFG.jobsDir)) for (const id of fs.readdirSync(CFG.jobsDir)) {
    try { const j = JSON.parse(fs.readFileSync(path.join(CFG.jobsDir, id, 'job.json'), 'utf8'));
      if (j.topic && !j.dryRun && !/FAILED/.test(j.status)) out.push({ platform: j.published ? 'Published reel' : 'In production', title: j.topic, text: j.topic, url: j.published?.youtube?.url || j.published?.facebook?.url || '' }); } catch {}
  }
  return out;
}

export async function runCheck() {
  const board = loadBoard(CFG), open = board.ideas.filter(i => i.status === 'new');
  if (!open.length) { say('No open ideas to check.'); return { checked: 0, hidden: 0 }; }
  emit({ type: 'agent', agent: 'checker', state: 'working', task: `Checking ${open.length} ideas against your channel` });
  const env = readEnv();
  const [yt, fb] = await Promise.all([ytUploads(env).catch(() => []), fbReels(env).catch(() => [])]);
  const library = [...yt, ...fb, ...studioReels()].filter(x => x.text);
  say(`Library: ${yt.length} YouTube, ${fb.length} Facebook, ${library.length - yt.length - fb.length} studio reels`);

  const borderline = [];
  for (const idea of open) {
    const it = tokens(ideaText(idea));
    let best = null;
    for (const v of library) { const s = similarity(it, tokens(v.text)); if (!best || s > best.score) best = { ...v, score: +s.toFixed(2) }; }
    idea.checkedAt = new Date().toISOString();
    if (best && best.score >= .6) Object.assign(idea, { status: 'duplicate', statusAt: idea.checkedAt, duplicateOf: { platform: best.platform, title: best.title, url: best.url, score: best.score, by: 'words' } });
    else if (best && best.score >= .34) borderline.push({ idea, best });
  }

  if (borderline.length) {   // close calls: one quick question to the free model (no files, JSON answer)
    emit({ type: 'activity', agent: 'checker', text: `asking AI about ${borderline.length} close call(s)` });
    const role = fs.readFileSync(path.join(WORKFLOWS, 'checker.md'), 'utf8')
      .replace(/Read pairs\.json[^\n]*\n/, '').replace(/Write verdicts\.json: /, 'Reply with ONLY this JSON (no markdown): ');
    const pairs = borderline.map((b, n) => ({ n, idea: ideaText(b.idea), existing: `${b.best.platform}: ${b.best.title}` }));
    try {
      const { complete } = await import('../server/chat.mjs');
      const { text, engine } = await complete(CFG, `${role}

PAIRS:
${JSON.stringify(pairs, null, 1)}`);
      const verdicts = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
      say(`AI (${engine}) judged ${verdicts.length} close call(s)`);
      for (const v of verdicts) {
        const b = borderline[v.n]; if (!b || v.same !== true) continue;
        Object.assign(b.idea, { status: 'duplicate', statusAt: new Date().toISOString(), duplicateOf: { platform: b.best.platform, title: b.best.title, url: b.best.url, score: b.best.score, by: 'ai', why: String(v.why || '').slice(0, 120) } });
      }
    } catch (e) { say(`AI check skipped (${e.message}); close calls stay visible.`); }
  }

  // re-read and apply only our changes, so owner actions made meanwhile are kept
  const fresh = loadBoard(CFG);
  for (const idea of open) { const f = fresh.ideas.find(x => x.id === idea.id); if (f && f.status === 'new') Object.assign(f, { checkedAt: idea.checkedAt, ...(idea.status === 'duplicate' ? { status: 'duplicate', statusAt: idea.statusAt, duplicateOf: idea.duplicateOf } : {}) }); }
  saveBoard(CFG, fresh);
  const hidden = open.filter(i => i.status === 'duplicate').length;
  say(`Checked ${open.length} ideas: ${hidden} already on your account (hidden), ${open.length - hidden} still fresh.`);
  emit({ type: 'agent', agent: 'checker', state: 'pass' }); emit({ type: 'insights', status: 'CHECKED' });
  return { checked: open.length, hidden };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runCheck().catch(e => { console.error(e); emit({ type: 'agent', agent: 'checker', state: 'fail' }); process.exitCode = 1; });
