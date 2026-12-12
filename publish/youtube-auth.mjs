// One-time YouTube sign-in. Needs YT_CLIENT_ID and YT_CLIENT_SECRET (Desktop-app OAuth client) in secrets/publish.env.
// Run: node publish/youtube-auth.mjs  -> your browser opens -> pick the channel -> Allow.
// Saves YT_REFRESH_TOKEN into secrets/publish.env (never printed).
import http from 'node:http';
import { exec } from 'node:child_process';
import { readEnv, writeEnv, need } from './env.mjs';

const env = readEnv(); need(env, ['YT_CLIENT_ID', 'YT_CLIENT_SECRET']);
const PORT = 53682, REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
  client_id: env.YT_CLIENT_ID, redirect_uri: REDIRECT, response_type: 'code', access_type: 'offline', prompt: 'consent',
  scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/yt-analytics.readonly https://www.googleapis.com/auth/youtube.force-ssl',
});

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, REDIRECT);
  if (u.pathname !== '/callback') { res.writeHead(404); return res.end(); }
  const code = u.searchParams.get('code');
  if (!code) { res.end('No code: ' + (u.searchParams.get('error') || 'unknown')); server.close(); return; }
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
    code, client_id: env.YT_CLIENT_ID, client_secret: env.YT_CLIENT_SECRET, redirect_uri: REDIRECT, grant_type: 'authorization_code' }) });
  const j = await r.json();
  if (!j.refresh_token) { res.end('Google did not return a refresh token: ' + (j.error_description || j.error || 'unknown')); console.error('Failed:', j.error || r.status); server.close(); return; }
  writeEnv({ YT_REFRESH_TOKEN: j.refresh_token });
  const ch = await (await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { authorization: `Bearer ${j.access_token}` } })).json();
  const name = ch.items?.[0]?.snippet?.title || '(unknown channel)';
  res.end(`YouTube connected to "${name}". You can close this tab.`);
  console.log(`YouTube connected to channel "${name}". Refresh token saved to secrets/publish.env.`);
  server.close();
});
server.listen(PORT, '127.0.0.1', () => {
  console.log('Opening Google sign-in in your browser...');
  exec(`start "" "${url}"`);
});
