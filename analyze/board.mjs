// Persistent idea board: the Analyst's recommendations stay until the owner rejects, queues or makes them.
// New analysis runs are MERGED (same idea again -> keeps one card, raises priority), never replacing the board.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const STOP = new Set('a an the and or of to in on for is are was were be been it its this that with from by at as your you our why how what when who which do does did not no yes vs really actually here heres there their they them can will just than then into about over under more most very dont doesnt didnt isnt wasnt arent werent wont cant youre thats whats'.split(' '));
const stem = (w) => w.replace(/(ings?|ed|es|s)$/,'').replace(/(.)\1$/, '$1');
export function tokens(text) {
  const num = (w) => /^\d+$/.test(w);                       // keep numbers like "10" (10% brain myth)
  return new Set(String(text || '').toLowerCase().replace(/#\w+/g, ' ')    // drop hashtags (#shorts)
    .normalize('NFKD').replace(/['’]/g, '').replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter(w => (num(w) || w.length > 2) && !STOP.has(w)).map(w => num(w) ? w : stem(w)).filter(w => num(w) || w.length > 2));
}
// overlap coefficient: good for a short title vs a longer topic line
export function similarity(a, b) {
  const A = a instanceof Set ? a : tokens(a), B = b instanceof Set ? b : tokens(b);
  if (!A.size || !B.size) return 0;
  let n = 0; for (const t of A) if (B.has(t)) n++;
  return n / Math.min(A.size, B.size);
}
export const ideaText = (i) => `${i.title || ''} ${i.topic || ''}`;

const file = (cfg) => path.join(cfg.dataDir, 'ideas-board.json');
export function loadBoard(cfg) { try { return JSON.parse(fs.readFileSync(file(cfg), 'utf8')); } catch { return { ideas: [] }; } }
export function saveBoard(cfg, board) {
  const tmp = file(cfg) + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(board, null, 2)); fs.renameSync(tmp, file(cfg));
}

export function mergeIdeas(cfg, newIdeas, runId) {
  const board = loadBoard(cfg), now = new Date().toISOString();
  let added = 0, merged = 0;
  for (const idea of newIdeas || []) {
    if (!idea?.topic && !idea?.title) continue;
    const match = board.ideas.find(x => similarity(ideaText(x), ideaText(idea)) >= .6);
    if (match) {                                     // seen again: keep one card, refresh evidence, raise priority
      match.lastSeen = now; match.runs = [...new Set([...(match.runs || []), runId])];
      match.priority = Math.min(5, Math.max(match.priority || 3, idea.priority || 3));
      if (match.status === 'new') Object.assign(match, { evidence: idea.evidence || match.evidence, why: idea.why || match.why });
      merged++;
    } else {
      board.ideas.push({ id: crypto.randomBytes(5).toString('hex'), ...idea, priority: Math.max(1, Math.min(5, +idea.priority || 3)),
        status: 'new', firstSeen: now, lastSeen: now, runs: [runId] });
      added++;
    }
  }
  saveBoard(cfg, board);
  return { added, merged };
}

export function setStatus(cfg, id, status, extra = {}) {
  const board = loadBoard(cfg), idea = board.ideas.find(i => i.id === id);
  if (!idea) return null;
  Object.assign(idea, { status, statusAt: new Date().toISOString(), ...extra });
  saveBoard(cfg, board);
  return idea;
}
