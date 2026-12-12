// Account connections used by the Settings screen: YouTube OAuth (web redirect), Facebook Page token, tests.
import crypto from 'node:crypto';
import { readEnv, writeEnv } from './env.mjs';

const YT_SCOPES = 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly https://www.googleapis.com/auth/youtube.force-ssl';
const states = new Map(); // state -> expiry (10 min)

export function youtubeAuthUrl(redirectUri) {
  const env = readEnv();
  if (!env.YT_CLIENT_ID || !env.YT_CLIENT_SECRET) throw new Error('Save the YouTube Client ID and Client secret first.');
  const state = crypto.randomBytes(16).toString('hex');
  states.set(state, Date.now() + 10 * 60_000);
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: env.YT_CLIENT_ID, redirect_uri: redirectUri, response_type: 'code', access_type: 'offline',
    prompt: 'select_account consent', include_granted_scopes: 'true', scope: YT_SCOPES, state });
}
export async function youtubeCallback({ code, state, redirectUri }) {
  const exp = states.get(state); states.delete(state);
  if (!exp || exp < Date.now()) throw new Error('Sign-in link expired. Press Connect again.');
  const env = readEnv();
  const tok = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
    code, client_id: env.YT_CLIENT_ID, client_secret: env.YT_CLIENT_SECRET, redirect_uri: redirectUri, grant_type: 'authorization_code' }) })).json();
  if (!tok.refresh_token) throw new Error(`Google did not return a refresh token (${tok.error_description || tok.error || 'unknown'}).`);
  const ch = await (await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { authorization: `Bearer ${tok.access_token}` } })).json();
  const title = ch.items?.[0]?.snippet?.title || 'YouTube channel';
  writeEnv({ YT_REFRESH_TOKEN: tok.refresh_token, YT_CHANNEL_TITLE: title });
  return title;
}

// Works out which Page token to save, without writing anything (so it can be tested on its own).
// Returns { page: {id, name, access_token} } or { choose: [...] }; throws with a readable reason.
export async function resolveFacebookPage(graphVersion, pageId, env = readEnv()) {
  const G = `https://graph.facebook.com/${graphVersion}`;
  if (!env.FB_APP_ID || !env.FB_APP_SECRET || !env.FB_USER_TOKEN) throw new Error('Save the App ID, App secret and a User access token first.');
  const long = await (await fetch(`${G}/oauth/access_token?` + new URLSearchParams({
    grant_type: 'fb_exchange_token', client_id: env.FB_APP_ID, client_secret: env.FB_APP_SECRET, fb_exchange_token: env.FB_USER_TOKEN }))).json();
  if (!long.access_token) throw new Error(`Facebook token exchange failed: ${long.error?.message || 'unknown'}`);
  const tok = encodeURIComponent(long.access_token);
  const want = pageId || env.FB_PAGE_ID;

  // 1) List the Pages this user manages (the /me/accounts edge).
  const pages = await (await fetch(`${G}/me/accounts?fields=id,name,access_token&limit=100&access_token=${tok}`)).json();
  const list = pages.data || [];
  if (want) {
    const hit = list.find(p => p.id === want);
    if (hit) return { page: hit };
    // 2) Fallback: ask for the saved Page directly. Needed when the grant is tied to one Page
    //    (/me/accounts then lists nothing) and when the pasted token is already a Page token
    //    (/me is then the Page, which has no "accounts" edge -> (#100) error).
    const direct = await (await fetch(`${G}/${encodeURIComponent(want)}?fields=id,name,access_token&access_token=${tok}`)).json();
    if (direct.id === want && direct.access_token) return { page: { id: direct.id, name: direct.name, access_token: direct.access_token } };
    throw new Error(`Could not get a token for Page ${want}. ${direct.error?.message || pages.error?.message || 'Grant pages_show_list for this Page.'}`);
  }
  if (!list.length) throw new Error(`No Pages found. Enter your Page ID, or grant pages_show_list and pick your Page. ${pages.error?.message || ''}`);
  if (list.length === 1) return { page: list[0] };
  return { choose: list.map(p => ({ id: p.id, name: p.name })) };
}

export async function facebookConnect(graphVersion, pageId) {
  const r = await resolveFacebookPage(graphVersion, pageId);
  if (r.choose) return r;
  const page = r.page;
  writeEnv({ FB_PAGE_ID: page.id, FB_PAGE_NAME: page.name, FB_PAGE_TOKEN: page.access_token, FB_USER_TOKEN: null });
  return { page: page.name };
}

export async function testConnections(graphVersion) {
  const env = readEnv(), out = {};
  if (env.YT_REFRESH_TOKEN) {
    const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
      client_id: env.YT_CLIENT_ID || '', client_secret: env.YT_CLIENT_SECRET || '', refresh_token: env.YT_REFRESH_TOKEN, grant_type: 'refresh_token' }) })).json();
    if (t.access_token) {
      const ch = await (await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { authorization: `Bearer ${t.access_token}` } })).json();
      out.youtube = { ok: true, detail: ch.items?.[0]?.snippet?.title || 'connected' };
    } else out.youtube = { ok: false, detail: t.error_description || t.error || 'token refresh failed' };
  } else out.youtube = { ok: false, detail: 'not connected' };
  if (env.FB_PAGE_TOKEN && env.FB_PAGE_ID) {
    const p = await (await fetch(`https://graph.facebook.com/${graphVersion}/${env.FB_PAGE_ID}?fields=name&access_token=${encodeURIComponent(env.FB_PAGE_TOKEN)}`)).json();
    out.facebook = p.name ? { ok: true, detail: p.name } : { ok: false, detail: p.error?.message || 'check failed' };
  } else out.facebook = { ok: false, detail: 'not connected' };
  return out;
}

// What the Settings screen may see: never secret values, only whether they are set
export function publicSettings(cfg, redirectUri) {
  const env = readEnv(), set = (k) => !!env[k];
  return {
    redirectUri,
    onApprove: cfg.publish.onApprove, niche: (cfg.niche || []).join(', '), region: cfg.region || '',
    autopilot: !!cfg.autopilot, dailyRunTime: cfg.dailyRunTime, analyzeTime: cfg.analyzeTime,
    youtube: { enabled: cfg.publish.youtube.enabled, privacy: cfg.publish.youtube.privacy, clientId: env.YT_CLIENT_ID || '',
      hasSecret: set('YT_CLIENT_SECRET'), connected: set('YT_REFRESH_TOKEN'), channel: env.YT_CHANNEL_TITLE || '' },
    facebook: { enabled: cfg.publish.facebook.enabled, appId: env.FB_APP_ID || '', hasSecret: set('FB_APP_SECRET'),
      hasUserToken: set('FB_USER_TOKEN'), pageId: env.FB_PAGE_ID || '', connected: set('FB_PAGE_TOKEN'), page: env.FB_PAGE_NAME || '' },
  };
}
