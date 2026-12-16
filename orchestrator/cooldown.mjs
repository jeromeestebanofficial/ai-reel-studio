import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.env.DATA_DIR || fileURLToPath(new URL('../', import.meta.url));
export const cooldownFile = path.join(root, 'jobs', '.claude-reset');

export function resetAt(message, now = Date.now()) {
  const match = /resets?\s+(?:at\s+)?(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s*(?:\(([^)]+)\))?/i.exec(message);
  if (!match) return now + 15 * 60000;
  const [, h, m = '0', period, timeZone] = match;
  const hour = period ? +h % 12 + (/pm/i.test(period) ? 12 : 0) : +h;
  try {
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const [hh, mm] = clock.format(now).split(':').map(Number);
    const minutes = ((hour - hh) * 60 + +m - mm + 1440) % 1440;
    return (Math.floor(now / 60000) + Math.max(1, minutes)) * 60000;
  } catch { return now + 15 * 60000; }
}

export function cooldownUntil(file = cooldownFile) {
  try {
    const until = Number(fs.readFileSync(file, 'utf8'));
    return until > Date.now() ? until : 0;
  } catch { return 0; }
}

export function rememberLimit(message, file = cooldownFile) {
  if (!/hit your .{0,30}limit|usage limit|session limit|weekly limit|limit reached|rate[ _-]?limit|quota|too many requests|\b429\b/i.test(message)) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, String(Math.max(cooldownUntil(file), resetAt(message))));
  } catch (e) { console.warn('Could not save Claude cooldown:', e.code); }
}
