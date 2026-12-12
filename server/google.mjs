// Google account for the Inbox + Calendar pages (Gmail read + drafts, Calendar read).
// Reuses the Google OAuth client saved for YouTube (YT_CLIENT_ID / YT_CLIENT_SECRET) and the same redirect URI,
// but keeps its own refresh token, so the mailbox can be a different Google account from the channel.
// Nothing here sends mail: the only write is "save a draft".
import crypto from 'node:crypto';
import { readEnv, writeEnv } from '../publish/env.mjs';

const SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/drive.file'].join(' ');       // drive.file: only the reel backups this app uploads (publish/archive.mjs)
const states = new Map();
let access = null;                                     // { token, exp }

export const isGoogleState = (state) => states.has(state);
export function googleAuthUrl(redirectUri) {
  const env = readEnv();
  if (!env.YT_CLIENT_ID || !env.YT_CLIENT_SECRET) throw new Error('Add your Google OAuth Client ID and secret first (Settings → YouTube). The same client is used for Gmail and Calendar.');
  const state = crypto.randomBytes(16).toString('hex'); states.set(state, Date.now() + 10 * 60_000);
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: env.YT_CLIENT_ID, redirect_uri: redirectUri,
    response_type: 'code', access_type: 'offline', prompt: 'select_account consent', scope: SCOPES, state });
}
export async function googleCallback({ code, state, redirectUri }) {
  const exp = states.get(state); states.delete(state);
  if (!exp || exp < Date.now()) throw new Error('Sign-in link expired. Press Connect again.');
  const env = readEnv();
  const tok = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
    code, client_id: env.YT_CLIENT_ID, client_secret: env.YT_CLIENT_SECRET, redirect_uri: redirectUri, grant_type: 'authorization_code' }) })).json();
  if (!tok.refresh_token) throw new Error(`Google did not return a refresh token (${tok.error_description || tok.error || 'unknown'}).`);
  access = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
  const me = await g('https://gmail.googleapis.com/gmail/v1/users/me/profile').catch(() => ({}));
  writeEnv({ GMAIL_REFRESH_TOKEN: tok.refresh_token, GMAIL_ADDRESS: me.emailAddress || '' });
  return me.emailAddress || 'your Google account';
}
export function googleDisconnect() { access = null; writeEnv({ GMAIL_REFRESH_TOKEN: null, GMAIL_ADDRESS: null }); }
export function googleStatus() { const e = readEnv(); return { connected: !!e.GMAIL_REFRESH_TOKEN, address: e.GMAIL_ADDRESS || '', clientReady: !!(e.YT_CLIENT_ID && e.YT_CLIENT_SECRET) }; }

async function token() {
  if (access && access.exp > Date.now()) return access.token;
  const env = readEnv();
  if (!env.GMAIL_REFRESH_TOKEN) { const e = new Error('Google account not connected'); e.code = 'NOT_CONNECTED'; throw e; }
  const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
    client_id: env.YT_CLIENT_ID, client_secret: env.YT_CLIENT_SECRET, refresh_token: env.GMAIL_REFRESH_TOKEN, grant_type: 'refresh_token' }) })).json();
  if (!t.access_token) throw new Error(`Google sign-in expired (${t.error_description || t.error}). Reconnect on the Connections page.`);
  access = { token: t.access_token, exp: Date.now() + (t.expires_in - 60) * 1000 };
  return access.token;
}
async function g(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { authorization: `Bearer ${await token()}`, 'content-type': 'application/json', ...(opts.headers || {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || `Google API ${r.status}`);
  return j;
}
const GM = 'https://gmail.googleapis.com/gmail/v1/users/me';
const hdr = (m, n) => m.payload?.headers?.find(h => h.name.toLowerCase() === n.toLowerCase())?.value || '';
const fromName = (f) => (/^\s*"?([^"<]+?)"?\s*</.exec(f)?.[1] || f).trim();

// cache the list briefly so the dashboard + inbox page don't double the API calls
let listCache = new Map();
export async function inbox({ q = '', box = 'inbox', max = 30 } = {}) {
  const key = `${box}|${q}|${max}`, hit = listCache.get(key);
  if (hit && Date.now() - hit.at < 45_000) return hit.data;
  const query = { inbox: 'in:inbox', unread: 'in:inbox is:unread', important: 'in:inbox is:important', starred: 'is:starred', sent: 'in:sent' }[box] || 'in:inbox';
  const list = await g(`${GM}/messages?` + new URLSearchParams({ q: `${query} ${q}`.trim(), maxResults: String(Math.min(max, 50)) }));
  const msgs = await Promise.all((list.messages || []).map(m => g(`${GM}/messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`).catch(() => null)));
  const lbl = await g(`${GM}/labels/INBOX`).catch(() => ({}));
  const data = { unread: lbl.messagesUnread ?? null, total: lbl.messagesTotal ?? null, messages: msgs.filter(Boolean).map(m => ({
    id: m.id, threadId: m.threadId, from: fromName(hdr(m, 'From')), fromRaw: hdr(m, 'From'), subject: hdr(m, 'Subject') || '(no subject)',
    date: +m.internalDate, snippet: decodeEntities(m.snippet || ''), unread: m.labelIds?.includes('UNREAD'), important: m.labelIds?.includes('IMPORTANT'),
    starred: m.labelIds?.includes('STARRED'), category: (m.labelIds || []).find(l => l.startsWith('CATEGORY_'))?.slice(9).toLowerCase() || 'primary' })) };
  listCache.set(key, { at: Date.now(), data }); return data;
}
const decodeEntities = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
function b64(s) { return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); }
function bodyText(part) {
  if (!part) return '';
  if (part.mimeType === 'text/plain' && part.body?.data) return b64(part.body.data);
  for (const p of part.parts || []) { const t = bodyText(p); if (t) return t; }
  if (part.mimeType === 'text/html' && part.body?.data) return b64(part.body.data).replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\n{3,}/g, '\n\n');
  return '';
}
export async function message(id) {
  if (!/^[\w-]+$/.test(id)) throw new Error('bad id');
  const m = await g(`${GM}/messages/${id}?format=full`);
  return { id: m.id, threadId: m.threadId, from: fromName(hdr(m, 'From')), fromRaw: hdr(m, 'From'), to: hdr(m, 'To'), subject: hdr(m, 'Subject'),
    date: +m.internalDate, messageId: hdr(m, 'Message-ID'), text: decodeEntities(bodyText(m.payload)).trim().slice(0, 40_000), unread: m.labelIds?.includes('UNREAD') };
}
export async function saveDraft({ id, text }) {
  const m = await message(id), to = /<([^>]+)>/.exec(m.fromRaw)?.[1] || m.fromRaw;
  const subject = /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`;
  const raw = [`To: ${to}`, `Subject: ${subject}`, m.messageId ? `In-Reply-To: ${m.messageId}` : '', m.messageId ? `References: ${m.messageId}` : '',
    'Content-Type: text/plain; charset=UTF-8', '', String(text || '').slice(0, 20_000)].filter((l, i) => l || i > 3).join('\r\n');
  const d = await g(`${GM}/drafts`, { method: 'POST', body: JSON.stringify({ message: { threadId: m.threadId, raw: Buffer.from(raw).toString('base64url') } }) });
  return { ok: true, draftId: d.id };
}
export async function events({ days = 7 } = {}) {
  const now = new Date(), start = new Date(now); start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + days * 86_400_000);
  const j = await g('https://www.googleapis.com/calendar/v3/calendars/primary/events?' + new URLSearchParams({
    timeMin: start.toISOString(), timeMax: end.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '100' }));
  return (j.items || []).filter(e => e.status !== 'cancelled').map(e => ({ id: e.id, title: e.summary || '(busy)', start: e.start?.dateTime || e.start?.date,
    end: e.end?.dateTime || e.end?.date, allDay: !e.start?.dateTime, location: e.location || '', meet: e.hangoutLink || '', link: e.htmlLink,
    attendees: (e.attendees || []).length }));
}
