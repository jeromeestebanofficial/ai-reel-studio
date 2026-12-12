#!/usr/bin/env node
// The office's own Gmail + Google Calendar tool for agents (Grace, etc.).
// Uses the Google account connected on the Connections page (secrets/publish.env), NOT a claude.ai connector,
// so it keeps working when you switch Claude Code accounts or run on free models.
// Read + drafts only. There is deliberately no send / delete / accept command.
//
//   node tools/google.mjs status
//   node tools/google.mjs inbox [--box inbox|unread|important|starred|sent] [--q "from:bank newer_than:2d"] [--max 30]
//   node tools/google.mjs read <messageId>
//   node tools/google.mjs draft <messageId> --file reply.txt      (saves a reply DRAFT in Gmail; never sends)
//   node tools/google.mjs calendar [--days 7]
import fs from 'node:fs';
import { googleStatus, inbox, message, saveDraft, events } from '../server/google.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const opt = (k, d) => { const i = rest.indexOf(`--${k}`); return i >= 0 ? rest[i + 1] : d; };
const out = (v) => console.log(JSON.stringify(v, null, 1));

try {
  if (cmd === 'status') out(googleStatus());
  else if (cmd === 'inbox') {
    const r = await inbox({ box: opt('box', 'inbox'), q: opt('q', ''), max: +opt('max', 30) });
    out({ unread: r.unread, messages: r.messages.map(m => ({ id: m.id, from: m.fromRaw, subject: m.subject, date: new Date(m.date).toISOString(),
      unread: m.unread, important: m.important, category: m.category, snippet: m.snippet })) });
  } else if (cmd === 'read' && rest[0]) {
    const m = await message(rest[0]);
    out({ ...m, date: new Date(m.date).toISOString(), text: m.text.slice(0, 12_000) });
  } else if (cmd === 'draft' && rest[0] && opt('file')) out(await saveDraft({ id: rest[0], text: fs.readFileSync(opt('file'), 'utf8') }));
  else if (cmd === 'calendar') out(await events({ days: Math.min(31, +opt('days', 7)) }));
  else { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('//')).join('\n')); process.exit(cmd && cmd !== 'help' ? 1 : 0); }
} catch (e) {
  console.error(e.code === 'NOT_CONNECTED' ? 'Google is not connected. The owner must click Connect Google on the Connections page of the office.' : `Error: ${e.message}`);
  process.exit(2);
}
