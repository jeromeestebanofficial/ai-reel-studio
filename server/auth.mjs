// Owner login: one password (OWNER_PASSWORD env), signed stateless session cookie, login rate limit.
// Local use (host 127.0.0.1 and no password set) skips login.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const COOKIE = 'studio_session', DAYS = 30;
export function createAuth(cfg) {
  const password = process.env.OWNER_PASSWORD || '';
  const local = ['127.0.0.1', 'localhost', '::1'].includes(cfg.host);
  if (!password && !local) throw new Error('OWNER_PASSWORD must be set when the studio listens on a public address.');
  if (password && password.length < 10) throw new Error('OWNER_PASSWORD must be at least 10 characters.');

  const secretFile = path.join(cfg.dataDir, '.session-secret');
  let secret = process.env.SESSION_SECRET;
  if (!secret) {
    if (!fs.existsSync(secretFile)) { fs.mkdirSync(cfg.dataDir, { recursive: true }); fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 }); }
    secret = fs.readFileSync(secretFile, 'utf8').trim();
  }
  const sign = (v) => crypto.createHmac('sha256', secret).update(v).digest('base64url');
  const pwHash = crypto.scryptSync(password, 'reel-studio', 32);
  const attempts = new Map();

  function cookies(req) {
    return Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(p => p.length === 2));
  }
  function isOwner(req) {
    if (!password) return true;
    const v = cookies(req)[COOKIE]; if (!v) return false;
    const [exp, sig] = v.split('.');
    const good = sign(exp);
    return !!sig && sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good)) && +exp > Date.now();
  }
  function login(req, res, given) {
    const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
    const now = Date.now(), list = (attempts.get(ip) || []).filter(t => now - t < 60_000);
    if (list.length >= 5) return { ok: false, error: 'Too many attempts. Wait a minute.' };
    list.push(now); attempts.set(ip, list);
    const h = crypto.scryptSync(String(given || ''), 'reel-studio', 32);
    if (!password || !crypto.timingSafeEqual(h, pwHash)) return { ok: false, error: 'Wrong password.' };
    const exp = String(now + DAYS * 864e5);
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.setHeader('set-cookie', `${COOKIE}=${exp}.${sign(exp)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${DAYS * 86400}${secure}`);
    attempts.delete(ip);
    return { ok: true };
  }
  function logout(res) { res.setHeader('set-cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`); }
  return { isOwner, login, logout, enabled: !!password };
}
