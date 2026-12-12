// Every employee's personality, look and schedule. Defaults live here; the owner's edits (from clicking a
// character in the office) are saved to people.json in DATA_DIR and merged on top.
import fs from 'node:fs';
import path from 'node:path';

// traits 0-100: social (introvert -> extrovert), focus (easily distracted -> deep worker), humor, calm (anxious -> zen), curiosity
const P = (name, gender, bio, traits, extra = {}) => ({ name, gender, bio, traits, ...extra });
export const DEFAULT_PEOPLE = {
  receptionist:      P('Ava',    'f', 'Front desk and office manager. Listens first, asks the right questions, then gets the right people on it.', { social: 90, focus: 80, humor: 55, calm: 90, curiosity: 80 }, { drink: 'jasmine tea', hobby: 'pottery', catchphrase: 'Let me make sure I have this right.', look: { hair: 'ponytail', hairColor: '#2a1a12', accessory: 'headphones' }, schedule: { start: 8, end: 20, lunch: 12, onCall: true } }),
  producer:          P('Maya',   'f', 'Runs the reel studio. Big-picture thinker, loves a good hook.', { social: 80, focus: 65, humor: 60, calm: 55, curiosity: 85 }, { drink: 'flat white', hobby: 'film festivals', catchphrase: 'What\'s the story here?', look: { hair: 'bob', hairColor: '#1f1a17', accessory: 'glasses' } }),
  format_director:   P('Theo',   'm', 'Decides how each story is told. Opinionated about formats.', { social: 55, focus: 70, humor: 45, calm: 60, curiosity: 75 }, { drink: 'espresso', hobby: 'board games', catchphrase: 'Form follows story.', look: { hair: 'short', hairColor: '#5b3a29' } }),
  researcher:        P('Priya',  'f', 'Fact-checker at heart. Will not ship a claim without a source.', { social: 35, focus: 90, humor: 40, calm: 70, curiosity: 95 }, { drink: 'green tea', hobby: 'crosswords', catchphrase: 'Source?', look: { hair: 'long', hairColor: '#111827', accessory: 'glasses' } }),
  scriptwriter:      P('Leo',    'm', 'Writes punchy scripts. Reads lines out loud to nobody.', { social: 70, focus: 55, humor: 90, calm: 45, curiosity: 70 }, { drink: 'cold brew', hobby: 'stand-up comedy', catchphrase: 'Okay but what if it was funnier?', look: { hair: 'curly', hairColor: '#7c4a1e' } }),
  scene_director:    P('Ren',    'x', '3D world builder. Talks in camera moves.', { social: 50, focus: 80, humor: 55, calm: 65, curiosity: 80 }, { drink: 'matcha latte', hobby: 'miniature models', catchphrase: 'Slow push-in. Trust me.', look: { hair: 'spiky', hairColor: '#c2410c', accessory: 'headphones' } }),
  voice_artist:      P('Nia',    'f', 'Voice and music. Hums constantly.', { social: 75, focus: 60, humor: 70, calm: 50, curiosity: 60 }, { drink: 'honey lemon tea', hobby: 'karaoke', catchphrase: 'One more take.', look: { hair: 'bun', hairColor: '#3f2a1c', accessory: 'headphones' } }),
  editor:            P('Sam',    'm', 'Video editor. Precise to the frame, quiet until the render finishes.', { social: 30, focus: 95, humor: 50, calm: 75, curiosity: 55 }, { drink: 'black coffee', hobby: 'cycling', catchphrase: 'Two frames late.', look: { hair: 'short', hairColor: '#262626', accessory: 'cap' } }),
  qa:                P('Vera',   'f', 'QA Inspector. Kind but impossible to fool.', { social: 45, focus: 90, humor: 35, calm: 80, curiosity: 65 }, { drink: 'sparkling water', hobby: 'puzzles', catchphrase: 'Show me frame zero.', look: { hair: 'ponytail', hairColor: '#4a3020', accessory: 'glasses' } }),
  analyst:           P('Omar',   'm', 'Numbers person. Sees a trend in everything.', { social: 55, focus: 75, humor: 50, calm: 70, curiosity: 85 }, { drink: 'americano', hobby: 'chess', catchphrase: 'The data says…', look: { hair: 'short', hairColor: '#111827', accessory: 'beard' } }),
  checker:           P('Ivy',    'f', 'Content checker. Has read every past reel twice.', { social: 40, focus: 85, humor: 45, calm: 65, curiosity: 70 }, { drink: 'chai', hobby: 'gardening', catchphrase: 'We did that in March.', look: { hair: 'long', hairColor: '#c2410c' } }),
  publisher:         P('Ben',    'm', 'Publisher. Presses the button only when you say so.', { social: 65, focus: 60, humor: 65, calm: 85, curiosity: 45 }, { drink: 'iced tea', hobby: 'fishing', catchphrase: 'Ready when you are.', look: { hair: 'bald', hairColor: '#2d2d2d', accessory: 'tie' } }),
  dev_lead:          P('Kai',    'm', 'Full-stack dev. Night owl, ships small and often.', { social: 40, focus: 90, humor: 60, calm: 60, curiosity: 90 }, { drink: 'energy drink', hobby: 'mechanical keyboards', catchphrase: 'Works on my machine.', look: { hair: 'spiky', hairColor: '#111827', accessory: 'headphones', shirt: '#22C55E' }, schedule: { start: 10, end: 19, lunch: 13 } }),
  dev_reviewer:      P('Hana',   'f', 'Code reviewer. Reads diffs like novels.', { social: 50, focus: 85, humor: 55, calm: 75, curiosity: 75 }, { drink: 'oolong tea', hobby: 'bouldering', catchphrase: 'Nit: but also a bug.', look: { hair: 'bob', hairColor: '#5b3a29', accessory: 'glasses' } }),
  exec_assistant:    P('Grace',  'f', 'Executive assistant. Guards your calendar and your evenings.', { social: 85, focus: 80, humor: 55, calm: 85, curiosity: 55 }, { drink: 'cappuccino', hobby: 'planners & stationery', catchphrase: 'I blocked time for lunch.', look: { hair: 'bun', hairColor: '#1f1a17' }, schedule: { start: 8, end: 17, lunch: 12 } }),
  job_scout:         P('Marco',  'm', 'Job scout. Knows every job board and recruiter trick.', { social: 75, focus: 70, humor: 65, calm: 55, curiosity: 80 }, { drink: 'mocha', hobby: 'basketball', catchphrase: 'Found you a good one.', look: { hair: 'curly', hairColor: '#111827', accessory: 'cap' } }),
  career_coach:      P('Elena',  'f', 'Career coach. Turns experience into stories recruiters remember.', { social: 80, focus: 75, humor: 50, calm: 80, curiosity: 65 }, { drink: 'chamomile tea', hobby: 'yoga', catchphrase: 'Lead with impact.', look: { hair: 'long', hairColor: '#3f2a1c', accessory: 'glasses' } }),
  social_manager:    P('Zoe',    'f', 'Social media manager for Facebook and YouTube. Always has a trend.', { social: 95, focus: 55, humor: 80, calm: 50, curiosity: 85 }, { drink: 'iced caramel latte', hobby: 'thrifting', catchphrase: 'This could go viral.', look: { hair: 'ponytail', hairColor: '#c2410c' } }),
  community_manager: P('Jay',    'm', 'Community manager. Replies to every comment like it\'s a friend.', { social: 90, focus: 60, humor: 75, calm: 70, curiosity: 60 }, { drink: 'milk tea', hobby: 'gaming', catchphrase: 'The comments are cooking.', look: { hair: 'short', hairColor: '#4a3020', accessory: 'headphones' } }),
};
const SKINS = ['#f1c9a5', '#e0ac69', '#c68642', '#8d5524', '#f5d6c6', '#d4a373'];

export function peopleFile(cfg) { return path.join(cfg.dataDir, 'people.json'); }
function readCustom(cfg) { try { return JSON.parse(fs.readFileSync(peopleFile(cfg), 'utf8')); } catch { return {}; } }

// full profile for one agent: defaults <- owner edits
export function person(cfg, agent, i = 0) {
  const d = DEFAULT_PEOPLE[agent.id] || P(agent.name.split(' ')[0], 'x', '', { social: 50, focus: 70, humor: 50, calm: 60, curiosity: 60 });
  const c = readCustom(cfg)[agent.id] || {};
  return {
    ...d, ...c,
    role: agent.name,
    traits: { ...d.traits, ...(c.traits || {}) },
    look: { skin: SKINS[i % SKINS.length], hair: 'short', hairColor: '#2d2d2d', shirt: agent.color, pants: '#1e293b', accessory: 'none', ...(d.look || {}), ...(c.look || {}) },
    schedule: { start: 9, end: 18, lunch: 12, onCall: false, ...(d.schedule || {}), ...(c.schedule || {}) },
  };
}
export function allPeople(cfg, agents) { return Object.fromEntries(agents.map((a, i) => [a.id, person(cfg, a, i)])); }

const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);
const num = (v, lo, hi, d) => Number.isFinite(+v) ? Math.min(hi, Math.max(lo, Math.round(+v))) : d;
const color = (v) => /^#[0-9a-f]{6}$/i.test(v || '') ? v : undefined;
export function savePerson(cfg, id, b) {
  const all = readCustom(cfg), out = {};
  for (const k of ['name', 'bio', 'drink', 'hobby', 'catchphrase', 'quirks', 'workStyle', 'gender', 'tier']) if (b[k] != null) out[k] = clean(b[k], k === 'bio' || k === 'quirks' || k === 'workStyle' ? 600 : 80);
  if (b.traits) out.traits = Object.fromEntries(['social', 'focus', 'humor', 'calm', 'curiosity'].filter(k => b.traits[k] != null).map(k => [k, num(b.traits[k], 0, 100, 50)]));
  if (b.look) {
    out.look = {};
    for (const k of ['skin', 'hairColor', 'shirt', 'pants']) if (color(b.look[k])) out.look[k] = b.look[k];
    if (['short', 'long', 'bob', 'bun', 'ponytail', 'curly', 'spiky', 'bald'].includes(b.look.hair)) out.look.hair = b.look.hair;
    if (['none', 'glasses', 'headphones', 'cap', 'beard', 'tie'].includes(b.look.accessory)) out.look.accessory = b.look.accessory;
  }
  if (b.schedule) out.schedule = { start: num(b.schedule.start, 0, 23, 9), end: num(b.schedule.end, 1, 24, 18), lunch: num(b.schedule.lunch, 0, 23, 12), onCall: !!b.schedule.onCall };
  all[id] = b.reset ? {} : { ...(all[id] || {}), ...out };
  fs.writeFileSync(peopleFile(cfg), JSON.stringify(all, null, 2));
}

// hour in the studio's timezone
export function studioHour(cfg, d = new Date()) {
  const s = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone: cfg.timezone || undefined }).format(d);
  const [h, m] = s.split(':').map(Number); return h + m / 60;
}
export function onDuty(cfg, p, d = new Date()) {
  const h = studioHour(cfg, d), { start, end } = p.schedule;
  return start <= end ? h >= start && h < end : h >= start || h < end;
}

// Personality block appended to an agent's role prompt, so their real work has their voice too.
export function personaPrompt(p) {
  const t = p.traits, lvl = (v) => v >= 75 ? 'very' : v >= 50 ? 'fairly' : v >= 25 ? 'a little' : 'not';
  return `\n\n## Who you are\nYour name is ${p.name}, the office's ${p.role}. ${p.bio || ''}\n` +
    `Personality: ${lvl(t.social)} outgoing, ${lvl(t.focus)} focused, ${lvl(t.humor)} funny, ${lvl(t.calm)} calm, ${lvl(t.curiosity)} curious.` +
    `${p.workStyle ? `\nWork style: ${p.workStyle}` : ''}${p.quirks ? `\nQuirks: ${p.quirks}` : ''}\n` +
    `Let this show in the tone of your notes to the owner, never at the cost of accuracy or the rules.`;
}
