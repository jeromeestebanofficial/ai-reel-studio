// Collects performance data (no AI, no token cost): your YouTube videos + YouTube Analytics, your Facebook reels'
// insights, and what is trending in your niche on YouTube Shorts this week. Writes analytics/<date>/data.json.
import fs from 'node:fs';
import path from 'node:path';
import { readEnv } from '../publish/env.mjs';

const YT = 'https://www.googleapis.com/youtube/v3';
const day = (d) => d.toISOString().slice(0, 10);
const num = (v) => +(v || 0);
const iso8601 = (d = '') => { const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(d) || []; return num(m[1]) * 3600 + num(m[2]) * 60 + num(m[3]); };

async function ytToken(env) {
  if (!env.YT_REFRESH_TOKEN) return null;
  const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
    client_id: env.YT_CLIENT_ID, client_secret: env.YT_CLIENT_SECRET, refresh_token: env.YT_REFRESH_TOKEN, grant_type: 'refresh_token' }) })).json();
  return t.access_token || null;
}
async function get(url, token) {
  const r = await fetch(url, { headers: token ? { authorization: `Bearer ${token}` } : {} });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || `${r.status}`);
  return j;
}
async function videoStats(ids, token) {
  const out = [];
  for (let i = 0; i < ids.length; i += 50) {
    const j = await get(`${YT}/videos?part=snippet,statistics,contentDetails&id=${ids.slice(i, i + 50).join(',')}`, token);
    for (const v of j.items || []) {
      const ageDays = Math.max(1, (Date.now() - new Date(v.snippet.publishedAt)) / 864e5), views = num(v.statistics.viewCount);
      out.push({ id: v.id, title: v.snippet.title, channel: v.snippet.channelTitle, publishedAt: v.snippet.publishedAt, durationS: iso8601(v.contentDetails.duration),
        views, likes: num(v.statistics.likeCount), comments: num(v.statistics.commentCount), viewsPerDay: Math.round(views / ageDays),
        engagement: views ? +((num(v.statistics.likeCount) + num(v.statistics.commentCount)) / views * 100).toFixed(2) : 0,
        tags: (v.snippet.tags || []).slice(0, 8), url: `https://youtube.com/shorts/${v.id}` });
    }
  }
  return out;
}

// map published video ids -> our job metadata (format, topic, hook) so the analyst can explain WHY
function jobIndex(cfg) {
  const idx = {};
  if (!fs.existsSync(cfg.jobsDir)) return idx;
  for (const id of fs.readdirSync(cfg.jobsDir)) {
    const dir = path.join(cfg.jobsDir, id), rd = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; } };
    let pub = {}, route = {}, job = {}; try { pub = JSON.parse(rd('final/published.json') || '{}'); route = JSON.parse(rd('route.json') || '{}'); job = JSON.parse(rd('job.json') || '{}'); } catch {}
    const meta = { job: id, topic: job.topic, format: route.format, visualStyle: route.visual_style, hook: rd('script.md').replace(/\s+/g, ' ').slice(0, 280), costUsd: job.costUsd };
    if (pub.youtube?.id) idx[`yt:${pub.youtube.id}`] = meta;
    if (pub.facebook?.id) idx[`fb:${pub.facebook.id}`] = { ...meta, fbId: pub.facebook.id };
  }
  return idx;
}

export async function collect(cfg, outDir) {
  const env = readEnv(), notes = [], data = { collectedAt: new Date().toISOString(), niche: cfg.niche, youtube: {}, facebook: {}, trends: [], notes };
  const jobs = jobIndex(cfg);
  const token = await ytToken(env).catch(() => null);
  if (!token) notes.push('YouTube not connected: own-video stats and niche trends skipped (connect in Settings).');

  if (token) {
    try {
      const ch = (await get(`${YT}/channels?part=snippet,statistics,contentDetails&mine=true`, token)).items?.[0];
      data.youtube.channel = { title: ch.snippet.title, subscribers: num(ch.statistics.subscriberCount), views: num(ch.statistics.viewCount), videos: num(ch.statistics.videoCount) };
      const ids = ((await get(`${YT}/playlistItems?part=contentDetails&maxResults=50&playlistId=${ch.contentDetails.relatedPlaylists.uploads}`, token)).items || []).map(i => i.contentDetails.videoId);
      data.youtube.videos = (await videoStats(ids, token)).map(v => ({ ...v, studio: jobs[`yt:${v.id}`] || null }));
    } catch (e) { notes.push(`YouTube videos: ${e.message}`); }
    try { // deeper "why" signals: retention + subscribers per video (needs yt-analytics.readonly scope)
      const end = day(new Date()), start = day(new Date(Date.now() - 90 * 864e5));
      const r = await get(`https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=${start}&endDate=${end}&dimensions=video&sort=-views&maxResults=50&metrics=views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,subscribersGained,likes,shares,comments`, token);
      const cols = r.columnHeaders.map(h => h.name);
      const byId = Object.fromEntries((r.rows || []).map(row => [row[0], Object.fromEntries(cols.map((c, i) => [c, row[i]]))]));
      for (const v of data.youtube.videos || []) if (byId[v.id]) Object.assign(v, { avgViewPct: byId[v.id].averageViewPercentage, avgViewS: byId[v.id].averageViewDuration, subsGained: byId[v.id].subscribersGained, shares: byId[v.id].shares });
      const d = await get(`https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=${day(new Date(Date.now() - 28 * 864e5))}&endDate=${end}&dimensions=day&metrics=views,subscribersGained`, token);
      data.youtube.daily = (d.rows || []).map(([date, views, subs]) => ({ date, views, subs }));
    } catch (e) { notes.push(`YouTube Analytics: ${e.message} (reconnect YouTube in Settings to grant analytics access)`); }

    for (const kw of (cfg.niche || []).slice(0, 3)) { // ~100 quota units each, fine for a daily run
      try {
        const q = new URLSearchParams({ part: 'snippet', type: 'video', order: 'viewCount', videoDuration: 'short', maxResults: '15', q: kw,
          publishedAfter: new Date(Date.now() - 7 * 864e5).toISOString(), ...(cfg.region ? { regionCode: cfg.region } : {}) });
        const ids = ((await get(`${YT}/search?${q}`, token)).items || []).map(i => i.id.videoId).filter(Boolean);
        const vids = await videoStats(ids, token);
        data.trends.push({ keyword: kw, videos: vids.sort((a, b) => b.viewsPerDay - a.viewsPerDay).slice(0, 10) });
      } catch (e) { notes.push(`Trends "${kw}": ${e.message}`); }
    }
  }

  if (env.FB_PAGE_TOKEN) {
    const G = `https://graph.facebook.com/${cfg.publish.facebook.graphVersion}`, reels = [];
    for (const [k, meta] of Object.entries(jobs).filter(([k]) => k.startsWith('fb:'))) {
      try {
        const ins = await get(`${G}/${meta.fbId}/video_insights?access_token=${encodeURIComponent(env.FB_PAGE_TOKEN)}`);
        reels.push({ id: meta.fbId, studio: meta, insights: Object.fromEntries((ins.data || []).map(m => [m.name, m.values?.[0]?.value])) });
      } catch (e) { notes.push(`Facebook ${k}: ${e.message}`); }
    }
    data.facebook.reels = reels;
  } else notes.push('Facebook not connected: reel insights skipped.');

  // quick KPIs for the dashboard
  const vids = data.youtube.videos || [], last28 = data.youtube.daily || [];
  data.kpis = {
    subscribers: data.youtube.channel?.subscribers ?? null,
    views28d: last28.reduce((s, d) => s + d.views, 0) || null,
    subs28d: last28.reduce((s, d) => s + d.subs, 0) || null,
    avgViewPct: vids.filter(v => v.avgViewPct).length ? +(vids.filter(v => v.avgViewPct).reduce((s, v) => s + v.avgViewPct, 0) / vids.filter(v => v.avgViewPct).length).toFixed(1) : null,
    best: vids.slice().sort((a, b) => b.views - a.views)[0] ? { title: vids.slice().sort((a, b) => b.views - a.views)[0].title, views: vids.slice().sort((a, b) => b.views - a.views)[0].views } : null,
  };
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'data.json'), JSON.stringify(data, null, 2));
  return data;
}
