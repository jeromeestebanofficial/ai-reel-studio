// Office life: every employee has a body, needs, a personality, a schedule and a mind of their own.
// When the server gives them work they go to their desk; otherwise they decide for themselves:
// coffee, lunch, chatting, ping-pong, reading, a nap on the sofa, staring out of the window, going home.
import * as THREE from 'three';

const R = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v) => Math.max(0, Math.min(100, v));

export function createLife(ctx) {
  const { scene, rooms, agents, goTo, say, box, at, mat, shade, label, ROOM, sun, hemi, people, tz } = ctx;
  const POIS = [];
  const poi = (kind, pos, face, pose = 'stand', extra = {}) => { const p = { kind, pos, face, pose, user: null, ...extra }; POIS.push(p); return p; };

  // ---------------- clock (real time in the studio timezone, optional time-lapse 1 s = 1 min) ----------------
  const clock = { lapse: false, simMs: Date.now(), lastReal: Date.now() };
  try { clock.lapse = localStorage.getItem('office.lapse') === '1'; } catch {}
  clock.offset = 0;                                    // ?hour=10 previews the office at 10:00 today
  function simDate() {
    const now = Date.now();
    clock.simMs += clock.lapse ? (now - clock.lastReal) * 60 : now - clock.lastReal; clock.lastReal = now;
    if (!clock.lapse) clock.simMs = now + clock.offset;
    return new Date(clock.simMs);
  }
  function hourOf(d) {
    const s = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone: tz || undefined }).format(d);
    const [h, m] = s.split(':').map(Number); return h + m / 60;
  }
  { const q = +new URLSearchParams(location.search).get('hour');
    if (q >= 0 && q < 24 && new URLSearchParams(location.search).has('hour')) { clock.offset = (q - hourOf(new Date())) * 3_600_000; clock.simMs = Date.now() + clock.offset; } }
  const dayOf = (d) => new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: tz || undefined }).format(d);
  const onShift = (p, h, day) => {
    if (['Sat', 'Sun'].includes(day) && !p.schedule.onCall) return false;
    const { start, end } = p.schedule; return start <= end ? h >= start && h < end : h >= start || h < end;
  };

  // ---------------- cafeteria + exit ----------------
  const C = rooms.cafe?.center;
  let doorIn, doorOut;
  if (C) {
    at(box(6, 1.05, 1, '#e7e5e4', { round: .1 }), C.x - 1.6, .52, C.z - 4.4);                     // counter
    at(box(6.1, .08, 1.1, '#44403c', { sharp: true }), C.x - 1.6, 1.08, C.z - 4.4);
    const cm = at(box(.8, .95, .6, '#1f2937', { round: .15 }), C.x - 3.5, 1.58, C.z - 4.5);          // coffee machine
    at(box(.5, .12, .05, mat('#111', { emissive: '#22d3ee', emissiveIntensity: .8 })), C.x - 3.5, 1.8, C.z - 4.18);
    at(box(1.1, 2.3, .9, '#e2e8f0', { round: .1 }), C.x + 2.2, 1.15, C.z - 4.4);                    // fridge
    at(box(1.2, 2.2, .9, '#dc2626', { round: .1 }), C.x + 4.1, 1.1, C.z - 4.4);                      // vending
    at(box(.9, 1.3, .05, mat('#0f172a', { emissive: '#fbbf24', emissiveIntensity: .3 })), C.x + 4.1, 1.35, C.z - 3.93);
    for (const [tx, tz2] of [[-2.8, -.6], [-2.8, 2.9]]) {                                          // dining tables
      at(box(2.4, .1, 1.3, '#d6b48a', { round: .2 }), C.x + tx, .8, C.z + tz2);
      at(shade(new THREE.Mesh(new THREE.CylinderGeometry(.08, .1, .78, 10), mat('#57534e'))), C.x + tx, .4, C.z + tz2);
      for (const [dx, dz, f] of [[-.65, -1.05, 0], [.65, -1.05, 0], [-.65, 1.05, Math.PI], [.65, 1.05, Math.PI]]) {
        at(box(.6, .1, .6, '#a16207', { round: .3 }), C.x + tx + dx, .55, C.z + tz2 + dz);
        poi('eat', new THREE.Vector3(C.x + tx + dx, 0, C.z + tz2 + dz), f, 'sit', { room: 'cafe' });
      }
    }
    // ping-pong
    at(box(2.8, .08, 1.5, '#1d4ed8', { sharp: true }), C.x + 2.2, .78, C.z + 2.5);
    at(box(.04, .16, 1.55, '#f8fafc', { sharp: true }), C.x + 2.2, .9, C.z + 2.5);
    for (const dx of [-1.2, 1.2]) for (const dz of [-.6, .6]) at(box(.08, .74, .08, '#334155', { sharp: true }), C.x + 2.2 + dx, .37, C.z + 2.5 + dz);
    ctx.ball = at(new THREE.Mesh(new THREE.SphereGeometry(.06, 10, 8), mat('#fb923c', { emissive: '#fb923c', emissiveIntensity: .3 })), C.x + 2.2, 1, C.z + 2.5);
    const pp = [poi('pingpong', new THREE.Vector3(C.x + .3, 0, C.z + 2.5), Math.PI / 2, 'play'), poi('pingpong', new THREE.Vector3(C.x + 4.1, 0, C.z + 2.5), -Math.PI / 2, 'play')];
    pp[0].pair = pp[1]; pp[1].pair = pp[0];
    poi('coffee', new THREE.Vector3(C.x - 3.5, 0, C.z - 3.3), Math.PI, 'stand', { item: 'cup' });
    poi('coffee', new THREE.Vector3(C.x - 1.9, 0, C.z - 3.3), Math.PI, 'stand', { item: 'cup' });
    poi('snack', new THREE.Vector3(C.x + 4.1, 0, C.z - 3.1), Math.PI, 'stand');
    poi('snack', new THREE.Vector3(C.x + 2.2, 0, C.z - 3.2), Math.PI, 'stand');
    doorIn = new THREE.Vector3(C.x + 4, 0, C.z); doorOut = new THREE.Vector3(C.x + ROOM / 2 + 3, 0, C.z);
    const ex = label('EXIT', 'roomname exit'); ex.position.set(C.x + ROOM / 2, 3.4, C.z); scene.add(ex);
    void cm;
  }
  // lounge + other rooms (existing furniture)
  const L = rooms.lounge.center;
  [-1.3, 0, 1.3].forEach(dx => poi('sofa', new THREE.Vector3(L.x + 2.9 + dx, 0, L.z - 3.55), 0, 'sit', { seatY: .12 }));
  poi('coffee', new THREE.Vector3(L.x - 4.3, 0, L.z - 3.2), Math.PI, 'stand', { item: 'cup', water: true });
  poi('chatspot', new THREE.Vector3(L.x - .6, 0, L.z + .4), 0, 'stand');
  if (rooms.research) { const r = rooms.research.center; poi('read', new THREE.Vector3(r.x - 4, 0, r.z - 3.3), Math.PI, 'stand', { item: 'book' }); poi('read', new THREE.Vector3(r.x + 4.2, 0, r.z - 3.3), Math.PI, 'stand', { item: 'book' }); }
  for (const id of ['exec', 'research', 'script', 'edit']) if (rooms[id]) {
    const r = rooms[id].center, off = id === 'exec' ? 0 : 2.8;
    poi('window', new THREE.Vector3(r.x - ROOM / 2 + 1.1, 0, r.z + off), -Math.PI / 2, 'stand');
  }
  if (rooms.qa) { const r = rooms.qa.center; poi('read', new THREE.Vector3(r.x - 3.4, 0, r.z + 3.2), -Math.PI / 2, 'stand', { item: 'book' }); }

  // ---------------- avatar ----------------
  const geo = (w, h, d, r = .08) => { const g = new THREE.BoxGeometry(1, 1, 1); g.scale(w, h, d); return g; };
  function rbox(w, h, d, m, round = .25) { return box(w, h, d, m, { round }); }
  function buildBody(a, p) {
    const g = new THREE.Group(), upper = new THREE.Group(); g.add(upper);
    const M = { shirt: mat(p.look.shirt), pants: mat(p.look.pants), skin: mat(p.look.skin), hair: mat(p.look.hairColor) };
    const leg = (x) => {
      const lg = new THREE.Group(); lg.position.set(x, .62, 0); g.add(lg);
      const gm = rbox(.28, .62, .3, M.pants); gm.position.y = -.31; lg.add(gm);
      const shoe = rbox(.3, .12, .38, '#111827'); shoe.position.set(0, -.6, .05); lg.add(shoe);
      return lg;
    };
    const legs = [leg(-.17), leg(.17)];
    const body = rbox(.8, .78, .48, M.shirt); body.position.y = .99; upper.add(body);
    const head = new THREE.Group(); head.position.y = 1.66; upper.add(head);
    head.add(rbox(.64, .58, .58, M.skin, .3));
    const eyeM = mat('#111');
    const eyes = [-.14, .14].map(x => { const e = new THREE.Mesh(new THREE.SphereGeometry(.05, 12, 8), eyeM); e.position.set(x, .04, .29); head.add(e); return e; });
    const mouth = new THREE.Mesh(geo(.16, .035, .02), mat('#7f1d1d')); mouth.position.set(0, -.14, .295); head.add(mouth);
    const arm = (x) => {
      const ag = new THREE.Group(); ag.position.set(x, 1.3, 0); upper.add(ag);
      const sl = rbox(.2, .56, .22, M.shirt); sl.position.y = -.26; ag.add(sl);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(.1, 12, 8), M.skin); hand.position.y = -.58; ag.add(hand); hand.castShadow = true;
      return ag;
    };
    const arms = [arm(-.5), arm(.5)];
    const cup = new THREE.Group(); cup.position.set(0, -.62, .1); arms[1].add(cup); cup.visible = false;
    cup.add(new THREE.Mesh(new THREE.CylinderGeometry(.09, .07, .2, 12), mat('#f8fafc')));
    const phone = new THREE.Mesh(geo(.16, .26, .03), mat('#111827', { emissive: '#60a5fa', emissiveIntensity: .4 })); phone.position.set(0, -.65, .12); arms[1].add(phone); phone.visible = false;
    const book = new THREE.Mesh(geo(.42, .3, .08), mat('#b91c1c')); book.position.set(.5, -.5, .35); arms[0].add(book); book.visible = false;
    const hairG = new THREE.Group(); head.add(hairG);
    const accG = new THREE.Group(); head.add(accG);
    const tieG = new THREE.Group(); upper.add(tieG);
    Object.assign(a, { g, upper, body, head, legs, arms, eyes, mouth, cup, phone, book, hairG, accG, tieG, M });
    styleHair(a, p); return g;
  }
  function styleHair(a, p) {
    for (const grp of [a.hairG, a.accG, a.tieG]) while (grp.children.length) grp.remove(grp.children[0]);
    const H = a.M.hair; H.color.set(p.look.hairColor);
    const add = (m, x, y, z, grp = a.hairG) => { m.position.set(x, y, z); grp.add(m); return m; };
    const top = () => add(rbox(.68, .2, .62, H, .35), 0, .34, -.02), back = (h = .32, y = .14) => add(rbox(.68, h, .14, H, .3), 0, y, -.27);
    switch (p.look.hair) {
      case 'bald': break;
      case 'long': top(); back(.85, -.12); add(rbox(.1, .6, .5, H), -.35, 0, -.04); add(rbox(.1, .6, .5, H), .35, 0, -.04); break;
      case 'bob': top(); back(.5, .04); add(rbox(.1, .45, .52, H), -.35, .05, -.02); add(rbox(.1, .45, .52, H), .35, .05, -.02); break;
      case 'bun': top(); back(); add(new THREE.Mesh(new THREE.SphereGeometry(.17, 14, 10), H), 0, .5, -.2); break;
      case 'ponytail': { top(); back(); const t = add(new THREE.Mesh(new THREE.CapsuleGeometry(.09, .4, 6, 10), H), 0, .05, -.4); t.rotation.x = .35; break; }
      case 'curly': for (let i = 0; i < 9; i++) add(new THREE.Mesh(new THREE.SphereGeometry(.15, 10, 8), H), -.24 + (i % 3) * .24, .32 + (i % 2) * .05, -.22 + Math.floor(i / 3) * .2); back(.3, .12); break;
      case 'spiky': top(); for (let i = 0; i < 6; i++) { const c = add(new THREE.Mesh(new THREE.ConeGeometry(.1, .28, 6), H), -.22 + (i % 3) * .22, .5, -.15 + Math.floor(i / 3) * .2); c.rotation.z = (i % 3 - 1) * .3; } break;
      default: top(); back();
    }
    const acc = p.look.accessory, dark = mat('#111827', { metalness: .3, roughness: .3 });
    if (acc === 'glasses') { for (const x of [-.14, .14]) add(new THREE.Mesh(new THREE.TorusGeometry(.085, .018, 6, 16), dark), x, .04, .31, a.accG); add(new THREE.Mesh(geo(.1, .02, .02), dark), 0, .05, .31, a.accG); }
    if (acc === 'headphones') { const band = add(new THREE.Mesh(new THREE.TorusGeometry(.38, .04, 8, 20, Math.PI), dark), 0, .12, 0, a.accG); band.rotation.z = 0; for (const x of [-.36, .36]) add(new THREE.Mesh(new THREE.CylinderGeometry(.13, .13, .1, 14), mat('#ef4444')), x, .02, 0, a.accG).rotation.z = Math.PI / 2; }
    if (acc === 'cap') { add(new THREE.Mesh(new THREE.SphereGeometry(.35, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat(p.look.shirt)), 0, .3, -.02, a.accG); add(rbox(.5, .05, .3, mat(p.look.shirt)), 0, .31, .3, a.accG); }
    if (acc === 'beard') add(rbox(.6, .24, .12, H), 0, -.2, .27, a.accG);
    if (acc === 'tie') { add(rbox(.12, .42, .04, mat('#b91c1c')), 0, 1.0, .25, a.tieG); }
  }
  function applyLook(a, p) {
    a.M.shirt.color.set(p.look.shirt); a.M.pants.color.set(p.look.pants); a.M.skin.color.set(p.look.skin);
    styleHair(a, p);
  }

  // ---------------- needs & mood ----------------
  function initMind(a, p) {
    a.p = p;
    a.life = { act: null, poi: null, until: 0, needs: { energy: R(60, 95), hunger: R(10, 40), social: R(40, 80), fun: R(40, 80), stress: R(5, 30) },
      home: false, convo: null, nextThink: R(3, 12), lastTask: null, decideAt: R(1, 6), blink: R(1, 4) };
  }
  function mood(a) {
    const n = a.life.needs, s = (n.energy + (100 - n.hunger) + n.social + n.fun + (100 - n.stress)) / 5;
    return s > 72 ? { e: '😄', t: 'great' } : s > 58 ? { e: '🙂', t: 'good' } : s > 44 ? { e: '😐', t: 'okay' } : s > 30 ? { e: '😩', t: 'tired' } : { e: '😫', t: 'drained' };
  }
  const RATES = { energy: -6, hunger: 9, social: -7, fun: -6, stress: 2 };
  function decay(a, simH) {
    const n = a.life.needs, t = a.p.traits, working = a.state === 'working';
    n.energy = clamp(n.energy + simH * (working ? -14 : RATES.energy) * (1.2 - t.focus / 250));
    n.hunger = clamp(n.hunger + simH * RATES.hunger);
    n.social = clamp(n.social + simH * RATES.social * (t.social / 50));
    n.fun = clamp(n.fun + simH * RATES.fun);
    n.stress = clamp(n.stress + simH * (working ? 10 * (1.3 - t.calm / 100) : -6));
    const act = ACTS[a.life.act]; if (act?.gain && a.life.arrived) for (const [k, v] of Object.entries(act.gain)) n[k] = clamp(n[k] + v * simH * 6);
  }

  // ---------------- activities ----------------
  const ACTS = {
    coffee:   { poi: 'coffee', dur: [14, 26], gain: { energy: 6, social: 1 }, item: 'cup' },
    snack:    { poi: 'snack', dur: [10, 18], gain: { hunger: -10, fun: 1 } },
    lunch:    { poi: 'eat', dur: [40, 70], gain: { hunger: -14, social: 3, energy: 2, stress: -2 }, item: 'cup' },
    sofa:     { poi: 'sofa', dur: [25, 45], gain: { energy: 3, stress: -4, fun: 1 }, item: 'phone' },
    nap:      { poi: 'sofa', dur: [40, 70], gain: { energy: 9, stress: -3 } },
    read:     { poi: 'read', dur: [25, 45], gain: { fun: 2, stress: -2 }, item: 'book' },
    window:   { poi: 'window', dur: [15, 30], gain: { stress: -6, energy: 1 } },
    pingpong: { poi: 'pingpong', dur: [30, 50], gain: { fun: 9, social: 4, stress: -4, energy: -1 } },
    chat:     { dur: [20, 30], gain: { social: 8, fun: 3, stress: -2 } },
    desk:     { dur: [25, 50], gain: { stress: -1 } },
    phone:    { dur: [15, 30], gain: { fun: 3, social: 1 }, item: 'phone' },
    stretch:  { dur: [10, 16], gain: { energy: 2, stress: -4 } },
  };
  function score(a, act, h) {
    const n = a.life.needs, t = a.p.traits, lunchNow = h >= a.p.schedule.lunch && h < a.p.schedule.lunch + 1;
    switch (act) {
      case 'lunch': return lunchNow ? 200 + n.hunger : n.hunger > 75 ? n.hunger : 0;
      case 'coffee': return (100 - n.energy) * .9 + 8;
      case 'snack': return n.hunger * .6;
      case 'sofa': return (100 - n.energy) * .4 + n.stress * .3 + (100 - t.focus) * .15;
      case 'nap': return n.energy < 30 ? (100 - n.energy) * .8 * (t.calm / 70) : 0;
      case 'read': return t.curiosity * .45 + (100 - n.fun) * .2;
      case 'window': return n.stress * .7 + (100 - t.calm) * .2;
      case 'pingpong': return (100 - n.fun) * .6 + t.humor * .25 + t.social * .1;
      case 'chat': return (100 - n.social) * .6 * (t.social / 60);
      case 'desk': return t.focus * .55 + 10;
      case 'phone': return (100 - n.fun) * .35 + (100 - t.focus) * .2;
      case 'stretch': return (100 - n.energy) * .2 + n.stress * .2;
    }
    return 0;
  }
  const freePoi = (kind, a) => {
    const list = POIS.filter(p => p.kind === kind && !p.user);
    if (!list.length) return null;
    list.sort((p, q) => p.pos.distanceTo(a.g.position) - q.pos.distanceTo(a.g.position));
    return list[Math.floor(Math.random() * Math.min(2, list.length))];
  };
  function leave(a) {
    const L = a.life;
    if (L.poi) { if (L.poi.user === a) L.poi.user = null; L.poi = null; }
    if (L.convo) { const o = L.convo.other; L.convo = null; if (o?.life.convo) { o.life.convo = null; o.life.until = 0; } }
    L.act = null; L.arrived = false; a.cup.visible = a.phone.visible = a.book.visible = false;
  }
  function start(a, act, h) {
    const L = a.life, A = ACTS[act];
    leave(a);
    if (act === 'chat') return startChat(a) || start(a, 'desk', h);
    if (act === 'pingpong') {
      const mates = Object.values(agents).filter(o => o !== a && idle(o) && o.p.traits.social > 40);
      const pp = POIS.filter(p => p.kind === 'pingpong' && !p.user);
      if (pp.length < 2 || !mates.length) return start(a, 'sofa', h);
      const mate = mates.sort((x, y) => x.g.position.distanceTo(a.g.position) - y.g.position.distanceTo(a.g.position))[0];
      leave(mate);
      for (const [who, spot] of [[a, pp[0]], [mate, pp[1]]]) {
        spot.user = who; Object.assign(who.life, { act, poi: spot, until: L.clock + R(...A.dur) });
        goTo(who, spot.pos);
      }
      say(a, pick([`${mate.p.name}, ping-pong? Loser buys coffee.`, `Rematch, ${mate.p.name}?`, 'Quick game? I need to clear my head.']), '', 4000);
      return;
    }
    let dest;
    if (A.poi) {
      const p = freePoi(A.poi, a); if (!p) return start(a, act === 'desk' ? 'stretch' : 'desk', h);
      p.user = a; L.poi = p; dest = p.pos;
    } else if (act === 'desk' || act === 'phone') dest = a.desk.seat;
    else dest = rooms[a.room].center.clone().add(new THREE.Vector3(R(-2.5, 2.5), 0, R(.5, 3.5)));
    Object.assign(L, { act, until: L.clock + R(...A.dur) });
    goTo(a, dest);
    if (act === 'nap') think(a, pick(['Five minutes. Just five.', 'Resting my eyes…', 'Power nap = productivity hack.']));
  }
  const idle = (a) => a.g.visible && a.state !== 'working' && a.state !== 'inspect' && !a.life.home && !a.life.convo && !['pingpong', 'lunch'].includes(a.life.act);

  // ---------------- conversations ----------------
  function startChat(a) {
    const others = Object.values(agents).filter(o => o !== a && idle(o) && (o.life.act !== 'nap'));
    if (!others.length) return false;
    others.sort((x, y) => (x.g.position.distanceTo(a.g.position) - x.p.traits.social * .05) - (y.g.position.distanceTo(a.g.position) - y.p.traits.social * .05));
    const o = others[0]; leave(o);
    const mid = a.g.position.clone().lerp(o.g.position, .5), dir = o.g.position.clone().sub(a.g.position).setY(0);
    if (dir.length() < .1) dir.set(1, 0, 0); dir.normalize();
    // meet where the other person stands; stand facing each other
    const spotO = o.g.position.clone(), spotA = spotO.clone().sub(dir.multiplyScalar(1.3));
    void mid;
    const lines = dialogue(a, o), convo = { lines, i: 0, next: 0 };
    a.life.convo = { ...convo, other: o, lead: true, shared: convo }; o.life.convo = { other: a, lead: false, shared: convo };
    Object.assign(a.life, { act: 'chat', until: a.life.clock + 40 }); Object.assign(o.life, { act: 'chat', until: o.life.clock + 40 });
    goTo(a, spotA); goTo(o, spotO);
    return true;
  }
  function dialogue(a, b) {
    const A = a.p, B = b.p, h = hourOf(new Date(clock.simMs));
    const greet = h < 11 ? 'Morning' : h < 17 ? 'Hey' : 'Evening';
    const topics = [
      [[`${greet}, ${B.name}! How's your day?`, a], [pick(['Busy, but good.', 'Honestly? Need more ' + B.drink + '.', 'Pretty chill so far.', 'Ask me after lunch.']), b], [`Same. ${A.catchphrase || ''}`.trim(), a], [pick(['Ha. Classic you.', 'Every single time.', 'Words to live by.']), b]],
      [[`Did you do anything fun this weekend?`, a], [`Mostly ${B.hobby}. You?`, b], [`Tried to get into ${A.hobby} again.`, a], [pick(['Respect.', 'You should bring it to the office.', 'Teach me sometime!']), b]],
      [[`${B.name}, quick question about ${roomName(b)}…`, a], [pick(['Sure, what\'s up?', 'Shoot.', 'If it\'s about the deadline, no.']), b], [pick(['Can we sync later today?', 'Can I borrow your eyes on something?', 'Is the owner happy with the last one?']), a], [pick(['Yep, ping me after lunch.', 'Of course.', 'I think so! They approved it fast.']), b]],
      [[`I'm getting a ${A.drink}. Want anything?`, a], [`A ${B.drink}, if you're offering!`, b], [pick(['On it.', 'You owe me one.', 'Writing that down.']), a], ['Legend.', b]],
      [[pick(['Hot take: meetings should be walks.', 'Hot take: pineapple belongs on pizza.', 'Hot take: tabs over spaces.']), a], [pick(['Absolutely not.', 'Finally someone said it.', 'I\'m reporting you to QA.']), b], [pick(['Hear me out…', 'I stand by it.', 'Fine, fine.']), a], ['😂', b]],
    ];
    if (A.traits.humor > 70) topics.push([[pick(['Why did the developer go broke? He used up all his cache.', 'I told my computer I needed a break. It said: no problem, I\'ll go to sleep.']), a], [pick(['…I hate that I laughed.', 'Booo. 😂', 'That\'s going in the group chat.']), b]]);
    if (a.life.needs.stress > 60) topics.push([[pick(['Long day. My brain is soup.', 'Is it Friday yet?']), a], [pick(['Take a real break. Go for a walk.', 'Want to grab lunch and not talk about work?', 'You\'ve earned a nap on the sofa.']), b], ['Yeah. Good idea.', a]]);
    if (a.life.lastTask) topics.push([[`Just finished "${a.life.lastTask.slice(0, 40)}".`, a], [pick(['Nice! How did it go?', 'Ship it! 🚀', 'Owner will love that.']), b], [pick(['Smooth, actually.', 'Took two tries, but done.', 'QA was strict but fair.']), a]]);
    return pick(topics);
  }
  const roomName = (a) => rooms[a.room]?.name || 'your room';

  // ---------------- thoughts ----------------
  function think(a, text, ms = 6000) { say(a, '💭 ' + text, 'thought', ms); }
  function thoughtFor(a, h) {
    const n = a.life.needs, p = a.p, act = a.life.act, pool = [];
    if (a.state === 'working') pool.push(`Focus, ${p.name}.`, p.catchphrase, 'Almost there…', 'This part is tricky.', `Need a ${p.drink} after this.`);
    if (act === 'coffee') pool.push(`${p.drink[0].toUpperCase() + p.drink.slice(1)}. Finally.`, 'Caffeine loading…', 'Ahh, that\'s the stuff.');
    if (act === 'lunch') pool.push('So good.', 'No work talk at lunch. Rule.', 'Lunch break = sacred.');
    if (act === 'sofa') pool.push('Just a quick scroll…', `Reading about ${p.hobby}.`, 'Five minutes of nothing.');
    if (act === 'nap') pool.push('Zzz…', 'Zzz… five more minutes…');
    if (act === 'read') pool.push('Huh, I didn\'t know that.', 'Interesting…', 'Taking notes for later.');
    if (act === 'window') pool.push('Nice view today.', 'Clearing my head.', 'Deep breath in… and out.');
    if (act === 'desk') pool.push('Tidying my notes.', 'Inbox zero, here I come.', 'Planning tomorrow.', `What would make the next one better?`);
    if (act === 'phone') pool.push(`Watching ${p.hobby} videos.`, 'One more reel…', 'Group chat is wild today.');
    if (act === 'pingpong') pool.push('I got this.', 'Backspin!', 'Ok ok, one more point.');
    if (n.hunger > 70) pool.push('I\'m starving…', 'Is it lunch yet?');
    if (n.energy < 30) pool.push('So sleepy.', `I need a ${p.drink}.`);
    if (n.stress > 65) pool.push('Too much going on.', 'Breathe.');
    if (h >= p.schedule.end - .5 && h < p.schedule.end) pool.push('Almost home time!', 'Wrapping up for today.');
    if (p.traits.curiosity > 80) pool.push('I wonder how that works…');
    return pick(pool.filter(Boolean)) || '…';
  }

  // ---------------- schedule: arrive / go home ----------------
  function goHome(a) {
    leave(a); a.life.act = 'home'; a.life.leaving = true;
    say(a, pick(['See you tomorrow!', 'Bye everyone! 👋', 'Logging off. Have a good night!', 'Home time. Don\'t work too late!']), '', 3500);
    routeVia(a, doorIn ? [doorIn, doorOut] : []);
  }
  function routeVia(a, tail) {
    if (!tail.length) { a.g.visible = false; a.life.home = true; return; }
    goTo(a, tail[0]); a.path.push(...tail.slice(1).map(v => v.clone())); a.target = tail[tail.length - 1].clone();
  }
  function arrive(a, reason) {
    const L = a.life; L.home = false; L.leaving = false; a.g.visible = true;
    if (doorOut) {
      a.g.position.copy(doorOut);
      const keep = a.g.position.clone(); a.g.position.copy(doorIn); goTo(a, a.desk.seat); a.g.position.copy(keep);
      a.path.unshift(doorIn.clone());
    } else goTo(a, a.desk.seat);
    L.act = 'desk'; L.until = L.clock + 20;
    say(a, reason === 'work' ? pick(['On my way in, got a task!', 'Overtime, here we go.', 'Coming in for this one.']) : pick([`Good morning! ☀️`, 'Morning, team!', `Morning! Who wants ${a.p.drink}?`]), '', 4000);
    Object.assign(L.needs, { energy: R(75, 100), stress: R(5, 20), hunger: R(10, 30) });
  }

  // ---------------- per-frame ----------------
  let simLast = Date.now(), lastClock = 0;
  const hud = document.getElementById('clock');
  function tick(dt, now) {
    const d = simDate(), h = hourOf(d), day = dayOf(d);
    const simH = (clock.simMs - simLast) / 3_600_000; simLast = clock.simMs;
    lighting(h);
    if (hud && now - lastClock > .5) { lastClock = now; hud.querySelector('b').textContent = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', weekday: 'short', timeZone: tz || undefined }).format(d); hud.querySelector('span').textContent = phase(h, day); }
    for (const a of Object.values(agents)) {
      const L = a.life; if (!L) continue;
      L.clock = now;
      if (simH > 0 && simH < 3) decay(a, simH);
      if (!L.init) { L.init = true; if (!(onShift(a.p, h, day) || a.p.schedule.onCall) && a.state !== 'working') { L.home = true; a.g.visible = false; continue; } }
      if (L.leaving && a.path.length <= 1 && a.g.position.distanceTo(doorOut || a.g.position) < .3) { L.leaving = false; L.home = true; a.g.visible = false; }
      const duty = onShift(a.p, h, day) || a.p.schedule.onCall;
      if (a.state === 'working' || a.state === 'inspect') { if (L.home || L.leaving) arrive(a, 'work'); continue; }
      if (L.home) { if (duty) arrive(a); continue; }
      if (L.leaving) continue;
      if (!duty && !L.convo) { goHome(a); continue; }
      // arrived at activity spot?
      if (L.act && !L.arrived && a.path.length <= 1 && a.g.position.distanceTo(a.target) < .15) {
        L.arrived = true; const it = ACTS[L.act]?.item;
        if (it === 'cup' || L.act === 'lunch') a.cup.visible = true; if (it === 'phone') a.phone.visible = true; if (it === 'book') a.book.visible = true;
        if (L.act === 'lunch' && Math.random() < .5) say(a, pick(['Mmm, adobo today!', 'Lunch break! 🍱', 'Anyone else starving?']), '', 3500);
      }
      // conversation lines
      const cv = L.convo;
      if (cv?.lead && L.arrived && cv.other.life.arrived) {
        const sh = cv.shared;
        if (now >= sh.next) {
          if (sh.i >= sh.lines.length) { const o = cv.other; leave(a); leave(o); L.until = 0; o.life.until = 0; continue; }
          const [text, who] = sh.lines[sh.i++]; say(who, text, '', 3200); sh.next = now + 3.1;
        }
      }
      if (cv && now > L.until) { leave(a); L.until = 0; }
      // decide next thing
      if (!cv && now > L.until) {
        const acts = Object.keys(ACTS).map(k => [k, score(a, k, h) + R(0, 30)]).sort((x, y) => y[1] - x[1]);
        if (L.act) a.life.prevAct = L.act;
        const choice = acts.find(([k]) => k !== L.prevAct) || acts[0];
        start(a, choice[0], h);
      }
      // thoughts
      if ((L.nextThink -= dt) <= 0) { L.nextThink = R(9, 20) * (1.3 - a.p.traits.social / 200); if (!L.convo && a.bubbleTimer <= 0) think(a, thoughtFor(a, h)); }
    }
  }
  function phase(h, day) {
    if (['Sat', 'Sun'].includes(day)) return 'Weekend · office closed';
    return h < 7 ? 'Night · everyone is home' : h < 9 ? 'Morning · people arriving' : h < 12 ? 'Workday' : h < 13 ? 'Lunch break' : h < 17 ? 'Workday' : h < 19 ? 'Evening · heading home' : 'Night · office closed';
  }
  const DAY = new THREE.Color('#efede8'), NIGHT = new THREE.Color('#1b2236'), DUSK = new THREE.Color('#f4d6c0');
  // dark theme: daytime sky stays near-black so the 3D page matches the rest of the app; night keeps its blue
  const DAY_DARK = new THREE.Color('#151514'), DUSK_DARK = new THREE.Color('#2a211b'), root = document.documentElement;
  function lighting(h) {
    const day = h >= 6.5 && h <= 18.5 ? Math.sin((h - 6.5) / 12 * Math.PI) : 0;
    const dusk = Math.max(0, 1 - Math.abs(h - 18) / 1.2) + Math.max(0, 1 - Math.abs(h - 6.5) / 1.2);
    sun.intensity = .35 + day * 2.2; hemi.intensity = .35 + day * .3;
    sun.color.set(dusk > .2 ? '#ffc58f' : '#fff4e2');
    const dk = root.dataset.theme === 'dark';
    scene.background.copy(NIGHT).lerp(dk ? DAY_DARK : DAY, Math.min(1, day * 1.6)).lerp(dk ? DUSK_DARK : DUSK, Math.min(.5, dusk * .5));
  }

  // body animation once the agent has arrived (walking is animated by office.js)
  function pose(a, dt, now) {
    const L = a.life, act = L?.act, p = L?.poi, sitting = (a.state === 'working' && !a.desk.standing) || (L?.arrived && (p?.pose === 'sit' || act === 'desk' || act === 'phone'));
    const [la, ra] = a.arms, [ll, rl] = a.legs;
    a.upper.rotation.set(0, 0, 0); a.head.rotation.set(0, 0, 0); a.upper.position.set(0, 0, 0); a.upper.scale.y = 1;
    ll.rotation.x = rl.rotation.x = 0; la.rotation.set(0, 0, 0); ra.rotation.set(0, 0, 0);
    a.g.position.y = 0;
    if (sitting) { ll.rotation.x = rl.rotation.x = -Math.PI / 2; a.upper.position.y = -.02; a.g.position.y = .08 + (p?.seatY || 0); }
    if (L?.arrived && p) a.g.rotation.y = p.face;
    if (a.state === 'working') {
      a.g.rotation.y = Math.PI;
      la.rotation.x = -1.15 + Math.sin(now * 14) * .12; ra.rotation.x = -1.15 + Math.sin(now * 14 + 1.7) * .12;
      a.head.rotation.x = Math.sin(now * .7) * .05;
    } else if (!L?.arrived) {
      const b = 1 + Math.sin(now * 2 + a.g.id) * .012; a.upper.scale.y = b;
    } else if (act === 'chat' && L.convo) {
      const o = L.convo.other; a.g.rotation.y = Math.atan2(o.g.position.x - a.g.position.x, o.g.position.z - a.g.position.z);
      const talking = a.bubbleTimer > 0 && !a.bubble.element.classList.contains('hide') && !a.bubble.element.classList.contains('thought');
      if (talking) { ra.rotation.x = -.6 + Math.sin(now * 5) * .35; ra.rotation.z = .2; a.head.rotation.z = Math.sin(now * 3) * .08; }
      else a.head.rotation.x = Math.sin(now * 2) * .06;    // nodding
    } else if (act === 'pingpong') {
      ra.rotation.x = -1 + Math.sin(now * 7 + (p?.face || 0)) * .7; a.upper.position.x = Math.sin(now * 3.5 + (p?.face || 0)) * .12;
      if (ctx.ball && p?.pair) { const k = (Math.sin(now * 3.5) + 1) / 2; ctx.ball.position.x = THREE.MathUtils.lerp(rooms.cafe.center.x + .9, rooms.cafe.center.x + 3.5, k); ctx.ball.position.y = .9 + Math.abs(Math.sin(now * 7)) * .5; }
    } else if (act === 'coffee' || act === 'lunch' || act === 'snack') {
      const sip = Math.sin(now * .9 + a.g.id) > .6; ra.rotation.x = sip ? -2.2 : -.7; a.head.rotation.x = sip ? -.15 : 0;
      if (act === 'lunch') la.rotation.x = -.9 + Math.sin(now * 3) * .2;
    } else if (act === 'read') { la.rotation.x = -1.1; la.rotation.z = -.3; ra.rotation.x = -1.1; a.head.rotation.x = .25; }
    else if (act === 'phone' || act === 'sofa') { ra.rotation.x = -1.3; a.head.rotation.x = .3; }
    else if (act === 'nap') { a.upper.rotation.x = -.25; a.head.rotation.z = .35; a.head.rotation.x = .2; }
    else if (act === 'window') { la.rotation.z = .25; ra.rotation.z = -.25; a.head.rotation.y = Math.sin(now * .3) * .3; }
    else if (act === 'stretch') { const s = Math.sin(now * 1.5); la.rotation.x = ra.rotation.x = -2.8 - s * .2; la.rotation.z = -.3; ra.rotation.z = .3; a.upper.rotation.z = s * .12; }
    else if (act === 'desk') { a.g.rotation.y = Math.PI; la.rotation.x = -.9; ra.rotation.x = -.9 + Math.sin(now * 1.3) * .2; a.head.rotation.y = Math.sin(now * .4) * .3; }
    // blink + mouth
    if ((L.blink -= dt) <= 0) { L.blink = R(2, 5); L.blinkT = .12; }
    const closed = act === 'nap' || (L.blinkT > 0 && (L.blinkT -= dt) > 0);
    a.eyes.forEach(e => e.scale.y = closed ? .15 : 1);
    a.mouth.scale.x = mood(a).t === 'great' ? 1.3 : mood(a).t === 'drained' ? .6 : 1;
  }

  // ---------------- server-driven work ----------------
  function work(a, on, task) {
    if (on) { leave(a); if (a.life.home || a.life.leaving) arrive(a, 'work'); a.life.act = null; a.life.lastTaskTitle = task; }
    else {
      if (a.life.lastTaskTitle) a.life.lastTask = a.life.lastTaskTitle;
      a.life.until = 0; a.life.needs.stress = clamp(a.life.needs.stress - 10);
      if (Math.random() < .7) think(a, pick(['Done! Break time. ☕', 'Nailed it.', 'Shipped. Stretching my legs.', 'Phew. Coffee.']), 4000);
    }
  }

  return { buildBody, applyLook, initMind, tick, pose, work, mood, think, clock, hourOf, onShift, setLapse(v) { clock.lapse = v; clock.lastReal = Date.now(); if (!v) clock.simMs = Date.now(); try { localStorage.setItem('office.lapse', v ? '1' : '0'); } catch {} } };
}
