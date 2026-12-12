// Google Drive upload, shared by the auto-archiver (publish/archive.mjs) and the Backup button (server).
// Uses the Google account connected on the Connections page (needs the drive.file permission).
import { readEnv } from './env.mjs';

async function driveToken() {
  const env = readEnv();
  if (!env.GMAIL_REFRESH_TOKEN) throw new Error('Google account not connected (Connections page → Connect Google).');
  const t = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({
    client_id: env.YT_CLIENT_ID, client_secret: env.YT_CLIENT_SECRET, refresh_token: env.GMAIL_REFRESH_TOKEN, grant_type: 'refresh_token' }) })).json();
  if (!t.access_token) throw new Error(`Google sign-in expired (${t.error_description || t.error}). Reconnect Google.`);
  return t.access_token;
}

const NO_PERM = 'Google Drive permission missing: press Connect Google once more on the Connections page and allow Drive.';

// Uploads `data` (a Buffer) as `name` into the Drive folder `folderName` (created if needed).
// Resolves only when Drive confirms a copy of exactly the same size.
export async function uploadToDrive({ data, name, mimeType = 'video/mp4', description = '', folderName = 'AI Reel Studio', onProgress }) {
  const auth = { authorization: `Bearer ${await driveToken()}` };
  const api = async (url, opts = {}) => {
    const r = await fetch(url, { ...opts, headers: { ...auth, ...(opts.headers || {}) } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 403 ? NO_PERM : `Drive ${r.status}: ${j.error?.message || ''}`);
    return j;
  };
  // find or create the backup folder (drive.file scope only sees folders this app made)
  const q = `name='${folderName.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  let folder = (await api(`https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id)`)).files?.[0]?.id;
  if (!folder) folder = (await api('https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: folderName, mimeType: 'application/vnd.google-apps.folder' }) })).id;
  const init = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size,webViewLink', {
    method: 'POST', headers: { ...auth, 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-type': mimeType, 'x-upload-content-length': String(data.length) },
    body: JSON.stringify({ name, parents: [folder], mimeType, description: description.slice(0, 25000) }) });
  if (!init.ok) throw new Error(init.status === 403 ? NO_PERM : `Drive upload start failed: ${init.status} ${(await init.text()).slice(0, 200)}`);
  // send in 8 MB pieces (Drive needs multiples of 256 KB) so progress can be reported after each one
  const session = init.headers.get('location'), total = data.length, CHUNK = 32 * 256 * 1024;
  let sent = 0, f = null;
  onProgress?.({ sent: 0, total });
  while (!f) {
    const end = Math.min(sent + CHUNK, total);
    let r;
    for (let tries = 1; ; tries++) {                                      // network hiccup: wait, then resend this piece (up to 5 tries)
      let problem;
      try {
        r = await fetch(session, { method: 'PUT', headers: { 'content-range': total ? `bytes ${sent}-${end - 1}/${total}` : 'bytes */0' }, body: data.subarray(sent, end) });
        if (r.status < 500) break;
        problem = `Drive upload failed: ${r.status}`;
      } catch (e) { problem = `Drive upload interrupted: ${e.message}`; }
      if (tries >= 5) throw new Error(problem);
      await new Promise(res => setTimeout(res, 1000 * 2 ** tries));
    }
    if (r.status === 308) {                                               // piece accepted, more to send
      const got = /bytes=0-(\d+)/.exec(r.headers.get('range') || '');
      sent = got ? +got[1] + 1 : 0;
      onProgress?.({ sent, total });
    } else if (r.ok) { f = await r.json(); onProgress?.({ sent: total, total }); }
    else throw new Error(`Drive upload failed: ${r.status} ${(await r.text()).slice(0, 200)}`);
  }
  if (!f.id) throw new Error(`Drive upload failed: ${JSON.stringify(f.error || f).slice(0, 200)}`);
  if (Number(f.size) !== data.length) throw new Error(`Drive copy size mismatch (${f.size} vs ${data.length}); keeping the local file.`);
  return { id: f.id, url: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`, folder: folderName };
}

export const safeName = (s, fallback = 'reel') => String(s).replace(/[\\/:*?"<>|#]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || fallback;
