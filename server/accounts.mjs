// Account manager: one inbox for comments + messages on the owner's social accounts, with reply / send.
//   Facebook Page : post comments (read + reply) and Messenger conversations (read + reply)
//   YouTube       : comments on the channel's videos (read + reply)
//   Telegram      : a bot (BotFather token). Long-polls getUpdates in the background; read + reply + send to any known chat
// Every send is an explicit owner click. Nothing here posts on its own, and secrets are never returned to the browser.
import fs from 'node:fs';
import path from 'node:path';
import { readEnv, writeEnv } from '../publish/env.mjs';

export function createAccounts({ CFG, broadcast }) {
  const DIR = path.join(CFG.dataDir, 'accounts'); fs.mkdirSync(DIR, { recursive: true });
  const TG_FILE = path.join(DIR, 'telegram.json'), LOG_FILE = path.join(DIR, 'sent.jsonl');
  const G = () => `https://graph.facebook.com/${CFG.publish.facebook.graphVersion}`;
  const rj = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const clip = (s, n) => String(s ?? '').slice(0, n);
  const fail = (msg, code) => Object.assign(new Error(msg), { code });
  const log = (e) => { try { fs.appendFileSync(LOG_FILE, JSON.stringify({ at: new Date().toISOString(), ...e }) + '\n'); } catch {} };

  // ---------------- Telegram ----------------
  const tg = rj(TG_FILE, { offset: 0, chats: {}, messages: [] });      // chats: id -> {id,title,type}; messages newest last
  const saveTg = () => fs.writeFileSync(TG_FILE, JSON.stringify({ ...tg, messages: tg.messages.slice(-500) }, null, 2));
  const tgToken = () => readEnv().TG_BOT_TOKEN || '';
  async function tgCall(method, params = {}, signal) {
    const t = tgToken(); if (!t) throw fail('Telegram bot not connected', 'NOT_CONNECTED');
    const r = await fetch(`https://api.telegram.org/bot${t}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params), signal });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(`Telegram: ${j.description || r.status}`);
    return j.result;
  }
  const chatName = (c) => c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') || (c.username ? '@' + c.username : String(c.id));
  function ingest(u) {
    const m = u.message || u.channel_post || u.edited_message; if (!m || !m.chat) return;
    tg.chats[m.chat.id] = { id: m.chat.id, title: chatName(m.chat), type: m.chat.type };
    const text = m.text || m.caption || (m.photo ? '[photo]' : m.voice ? '[voice message]' : m.video ? '[video]' : m.sticker ? '[sticker]' : m.document ? '[file]' : '');
    if (!text || tg.messages.some(x => x.chatId === m.chat.id && x.mid === m.message_id)) return;
    tg.messages.push({ chatId: m.chat.id, mid: m.message_id, from: m.from ? chatName(m.from) : chatName(m.chat), fromId: m.from?.id || null,
      out: false, text: clip(text, 4000), at: (m.date || Date.now() / 1000) * 1000 });
    broadcast({ type: 'accounts', platform: 'telegram', t: Date.now() });
  }
  let polling = false, stop = false, pollErr = '';
  async function pollLoop() {
    if (polling) return; polling = true; stop = false;
    while (!stop && tgToken()) {
      try {
        const ups = await tgCall('getUpdates', { offset: tg.offset, timeout: 25, allowed_updates: ['message', 'channel_post'] });
        pollErr = '';
        for (const u of ups) { ingest(u); tg.offset = u.update_id + 1; }
        if (ups.length) saveTg();
      } catch (e) { pollErr = e.message; await new Promise(r => setTimeout(r, 15_000)); }
    }
    polling = false;
  }
  const startTelegram = () => { if (tgToken() && !polling) pollLoop(); };

  async function connectTelegram(token) {
    token = String(token || '').trim();
    if (!/^\d{5,}:[\w-]{30,}$/.test(token)) throw new Error('That does not look like a bot token (from @BotFather, like 123456:ABC-DEF...).');
    const r = await fetch(`https://api.telegram.org/bot${token}/getMe`); const j = await r.json().catch(() => ({}));
    if (!j.ok) throw new Error(`Telegram rejected the token: ${j.description || r.status}`);
    stop = true; writeEnv({ TG_BOT_TOKEN: token, TG_BOT_NAME: j.result.username || '' });
    await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`).catch(() => {});   // getUpdates needs no webhook
    setTimeout(startTelegram, 1500);
    return { bot: '@' + j.result.username };
  }
  function disconnectTelegram() { stop = true; writeEnv({ TG_BOT_TOKEN: null, TG_BOT_NAME: null, TG_OWNER_CHAT: null }); }

  // ---------------- Facebook ----------------
  const fbReady = () => { const e = readEnv(); return !!(e.FB_PAGE_TOKEN && e.FB_PAGE_ID); };
  async function fb(pathq, opts = {}) {
    const e = readEnv(); if (!e.FB_PAGE_TOKEN) throw fail('Facebook Page not connected', 'NOT_CONNECTED');
    const sep = pathq.includes('?') ? '&' : '?';
    const r = await fetch(`${G()}/${pathq}${sep}access_token=${encodeURIComponent(e.FB_PAGE_TOKEN)}`, opts);
    const j = await r.json().catch(() => ({}));
    if (j.error) throw new Error(`Facebook: ${j.error.message}${/permission|\(#(10|200|230|298)\)/i.test(j.error.message) ? ' — grant pages_read_user_content, pages_manage_engagement and pages_messaging, then reconnect the Page in Settings' : ''}`);
    return j;
  }
  async function fbItems() {
    const e = readEnv(), out = [];
    const posts = await fb(`${e.FB_PAGE_ID}/posts?fields=id,message,permalink_url,comments.limit(15).order(reverse_chronological){id,message,from,created_time,comments.limit(5){id,message,from,created_time}}&limit=8`);
    for (const p of posts.data || []) for (const c of p.comments?.data || []) {
      const mine = c.from?.id === e.FB_PAGE_ID;
      const replied = (c.comments?.data || []).some(x => x.from?.id === e.FB_PAGE_ID);
      out.push({ id: 'fb:c:' + c.id, platform: 'facebook', kind: 'comment', author: c.from?.name || 'Facebook user', text: c.message || '', at: Date.parse(c.created_time),
        context: clip(p.message || 'Page post', 90), url: p.permalink_url || '', replied, own: mine, ref: c.id });
    }
    try {
      const cv = await fb(`${e.FB_PAGE_ID}/conversations?fields=id,updated_time,participants,messages.limit(1){id,message,from,created_time}&limit=15`);
      for (const c of cv.data || []) {
        const m = c.messages?.data?.[0]; if (!m) continue;
        const them = (c.participants?.data || []).find(x => x.id !== e.FB_PAGE_ID);
        out.push({ id: 'fb:m:' + c.id, platform: 'facebook', kind: 'message', author: them?.name || m.from?.name || 'Messenger', text: m.message || '[attachment]',
          at: Date.parse(m.created_time), replied: m.from?.id === e.FB_PAGE_ID, ref: them?.id || '', thread: c.id });
      }
    } catch (err) { out.warn = err.message; }
    return out;
  }

  // ---------------- YouTube ----------------
  let ytTok = null;
  async function ytToken() {
    if (ytTok && ytTok.exp > Date.now()) return ytTok.token;
    const e = readEnv(); if (!e.YT_REFRESH_TOKEN) throw fail('YouTube not connected', 'NOT_CONNECTED');
    const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
      client_id: e.YT_CLIENT_ID || '', client_secret: e.YT_CLIENT_SECRET || '', refresh_token: e.YT_REFRESH_TOKEN, grant_type: 'refresh_token' }) })).json();
    if (!t.access_token) throw new Error(`YouTube sign-in expired (${t.error_description || t.error}). Reconnect it in Settings.`);
    ytTok = { token: t.access_token, exp: Date.now() + (t.expires_in - 60) * 1000 }; return ytTok.token;
  }
  async function yt(pathq, opts = {}) {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/${pathq}`, { ...opts, headers: { authorization: `Bearer ${await ytToken()}`, 'content-type': 'application/json', ...(opts.headers || {}) } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = j.error?.message || `YouTube ${r.status}`;
      throw new Error(r.status === 403 && /scope|permission/i.test(msg) ? 'YouTube needs the new "manage comments" permission: press Connect on YouTube in Settings once more, then refresh this page.' : `YouTube: ${msg}`);
    }
    return j;
  }
  async function ytItems() {
    const e = readEnv();
    const ch = await yt('channels?part=id&mine=true'); const cid = ch.items?.[0]?.id; if (!cid) return [];
    const j = await yt(`commentThreads?part=snippet,replies&allThreadsRelatedToChannelId=${cid}&order=time&maxResults=30&textFormat=plainText`);
    return (j.items || []).map(t => {
      const c = t.snippet.topLevelComment, s = c.snippet;
      const replied = (t.replies?.comments || []).some(x => x.snippet.authorChannelId?.value === cid);
      return { id: 'yt:' + t.id, platform: 'youtube', kind: 'comment', author: s.authorDisplayName, text: s.textDisplay || s.textOriginal || '', at: Date.parse(s.publishedAt),
        context: s.videoId ? `video ${s.videoId}` : 'video', url: s.videoId ? `https://youtu.be/${s.videoId}` : '', replied, own: s.authorChannelId?.value === cid, ref: t.id };
    });
  }

  // ---------------- public API ----------------
  function status() {
    const e = readEnv();
    return { facebook: { connected: fbReady(), name: e.FB_PAGE_NAME || '' }, youtube: { connected: !!e.YT_REFRESH_TOKEN, name: e.YT_CHANNEL_TITLE || '' },
      telegram: { connected: !!tgToken(), name: e.TG_BOT_NAME ? '@' + e.TG_BOT_NAME : '', polling, error: pollErr, chats: Object.values(tg.chats), owner: e.TG_OWNER_CHAT || '', notify: e.TG_NOTIFY !== 'off' } };
  }
  const cache = { at: 0, data: null };
  async function feed(fresh) {
    if (!fresh && cache.data && Date.now() - cache.at < 30_000) return cache.data;
    const st = status(), items = [], errors = {};
    const jobs = [];
    if (st.facebook.connected) jobs.push(fbItems().then(r => { items.push(...r); if (r.warn) errors.facebook = r.warn; }).catch(e => { errors.facebook = e.message; }));
    if (st.youtube.connected) jobs.push(ytItems().then(r => items.push(...r)).catch(e => { errors.youtube = e.message; }));
    await Promise.all(jobs);
    if (st.telegram.connected) {                                     // one conversation per chat, newest message shown
      const by = new Map();
      for (const m of tg.messages) by.set(m.chatId, m);
      for (const m of by.values()) items.push({ id: 'tg:' + m.chatId, platform: 'telegram', kind: 'message', author: tg.chats[m.chatId]?.title || m.from, text: m.text, at: m.at, replied: m.out, ref: String(m.chatId), thread: String(m.chatId) });
      if (st.telegram.error) errors.telegram = st.telegram.error;
    }
    items.sort((a, b) => b.at - a.at);
    cache.at = Date.now(); cache.data = { items, errors, status: st };
    return cache.data;
  }
  function thread(id) {                                             // full Telegram conversation
    const m = /^tg:(-?\d+)$/.exec(id); if (!m) return [];
    return tg.messages.filter(x => String(x.chatId) === m[1]).slice(-60);
  }
  async function fbThread(id) {
    const c = /^fb:m:([\w:-]+)$/.exec(id); if (!c) return [];
    const j = await fb(`${c[1]}/messages?fields=message,from,created_time&limit=30`);
    return (j.data || []).reverse().map(x => ({ from: x.from?.name || '', out: x.from?.id === readEnv().FB_PAGE_ID, text: x.message || '[attachment]', at: Date.parse(x.created_time) }));
  }
  async function threadFor(id) { return id.startsWith('tg:') ? thread(id) : id.startsWith('fb:m:') ? await fbThread(id) : []; }

  async function reply(id, text) {
    text = String(text || '').trim(); if (!text) throw new Error('Write a reply first.');
    if (text.length > 4000) throw new Error('Reply is too long (4000 characters max).');
    let m;
    if ((m = /^fb:c:([\w_-]+)$/.exec(id))) {
      await fb(`${m[1]}/comments`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: text }) });
    } else if ((m = /^fb:m:([\w:-]+)$/.exec(id))) {
      const c = await fb(`${m[1]}?fields=participants`); const them = (c.participants?.data || []).find(x => x.id !== readEnv().FB_PAGE_ID);
      if (!them) throw new Error('Could not find who to reply to in that conversation.');
      await fb('me/messages', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ recipient: { id: them.id }, messaging_type: 'RESPONSE', message: { text } }) });
    } else if ((m = /^yt:([\w.-]+)$/.exec(id))) {
      await yt('comments?part=snippet', { method: 'POST', body: JSON.stringify({ snippet: { parentId: m[1], textOriginal: text } }) });
    } else if ((m = /^tg:(-?\d+)$/.exec(id))) {
      await sendTelegram(m[1], text);
    } else throw new Error('Unknown conversation.');
    log({ id, text: clip(text, 500) }); cache.at = 0; return { ok: true };
  }
  async function sendTelegram(chatId, text) {
    text = String(text || '').trim(); if (!text) throw new Error('Write a message first.');
    const r = await tgCall('sendMessage', { chat_id: /^-?\d+$/.test(String(chatId)) ? Number(chatId) : chatId, text: clip(text, 4000) });
    tg.chats[r.chat.id] = tg.chats[r.chat.id] || { id: r.chat.id, title: chatName(r.chat), type: r.chat.type };
    tg.messages.push({ chatId: r.chat.id, mid: r.message_id, from: 'You', out: true, text: clip(text, 4000), at: Date.now() }); saveTg(); cache.at = 0;
    return { ok: true };
  }
  // new outbound message: Telegram only (Messenger and comments can only be answered, which the platforms enforce)
  async function send(platform, to, text) {
    if (platform !== 'telegram') throw new Error('Only Telegram supports starting a new message. Facebook and YouTube are reply-only.');
    const r = await sendTelegram(to, text); log({ id: 'tg:' + to, text: clip(text, 500), new: true }); return r;
  }

  // ---------------- studio -> owner notifications ----------------
  const ownerChat = () => readEnv().TG_OWNER_CHAT || '';
  const notifyOn = () => readEnv().TG_NOTIFY !== 'off';
  async function notify(text) {
    if (!tgToken() || !ownerChat()) return false;
    try { await sendTelegram(ownerChat(), text); return true; } catch (e) { pollErr = pollErr || e.message; return false; }
  }
  function setOwner({ chatId, notify: on }) {
    const upd = {};
    if (chatId !== undefined) { if (chatId && !tg.chats[chatId]) throw new Error('Unknown chat. Send /start to your bot from Telegram first.'); upd.TG_OWNER_CHAT = chatId ? String(chatId) : null; }
    if (typeof on === 'boolean') upd.TG_NOTIFY = on ? 'on' : 'off';
    writeEnv(upd); return { ok: true };
  }
  async function testNotify() {
    if (!tgToken()) throw new Error('Connect the Telegram bot first.');
    if (!ownerChat()) throw new Error('Pick which chat is you first (send /start to your bot, then choose it).');
    await sendTelegram(ownerChat(), 'AI Reel Studio is connected. I will message you here when a reel needs your approval, a job fails, or a task finishes.'); return { ok: true };
  }
  const seen = new Map(), clipT = (s) => clip(s, 120);
  const JOB_MSG = (j) => {
    const t = clipT(j.topic || j.title || j.id);
    if (j.status === 'AWAITING_OWNER_APPROVAL') return `Reel ready for your approval: ${t}`;
    if (/^AWAITING_OWNER_/.test(j.status)) return `Needs your OK (${j.status.slice(15).toLowerCase()}): ${t}`;
    if (j.status === 'NEEDS_OWNER') return `Reel blocked, needs you: ${t}${j.blockedReason ? ' | ' + clipT(j.blockedReason) : ''}`;
    if (j.status === 'FAILED' || j.status === 'PUBLISH_FAILED') return `${j.status === 'FAILED' ? 'Reel failed' : 'Publishing failed'}: ${t}`;
    if (j.status === 'PUBLISHED' || j.status === 'PUBLISHED_PARTIAL') return `Published${j.status.endsWith('PARTIAL') ? ' (partly)' : ''}: ${t}`;
    return '';
  };
  function onEvent(ev) {                       // called for every studio event; only status changes that matter reach Telegram
    if (!notifyOn() || !ownerChat() || !tgToken()) return;
    let key, msg = '';
    if (ev?.type === 'job' && ev.job?.id) { key = 'j:' + ev.job.id; msg = JOB_MSG(ev.job); if (seen.get(key) === ev.job.status) return; seen.set(key, ev.job.status); }
    else if (ev?.type === 'task' && ev.task?.id && ['DONE', 'FAILED'].includes(ev.task.status)) {
      key = 't:' + ev.task.id; if (seen.get(key) === ev.task.status) return; seen.set(key, ev.task.status);
      msg = `Task ${ev.task.status === 'DONE' ? 'done' : 'failed'}: ${clipT(ev.task.title || ev.task.request || ev.task.kind || ev.task.id)}`;
    }
    if (msg) notify(msg);
  }

  startTelegram();
  return { onEvent, notify, setOwner, testNotify, status, feed, reply, send, threadFor, connectTelegram, disconnectTelegram, startTelegram };
}
