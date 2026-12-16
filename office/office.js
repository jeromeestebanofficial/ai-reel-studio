import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createLife } from './life.js';
import { initPeopleUI } from './people-ui.js';
import { initShell } from './shell.js';

// 3D isometric office: PBR materials, soft shadows, 360° orbit, Sims-style wall cutaway, doorways.
const ROOM = 11, WALL_H = 3.2, WALL_T = .18, DOOR = 2.2;
const $ = (s) => document.querySelector(s);
let STATE = null, selectedJob = null;

// ---------------- renderer / camera ----------------
const host = $('#scene');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
host.appendChild(renderer.domElement);
const labels = new CSS2DRenderer();
labels.domElement.style.cssText = 'position:absolute;inset:0;pointer-events:none';
host.appendChild(labels.domElement);

const scene = new THREE.Scene();
const SCENE_BG = { light: '#efede8', dark: '#151514' };   // first frame only: life.js then runs the day/night sky, which also follows the theme
scene.background = new THREE.Color(SCENE_BG[document.documentElement.dataset.theme] || SCENE_BG.light);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;   // soft studio reflections

const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 400);
camera.position.set(42, 40, 42);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0, 0);
controls.enableDamping = true; controls.dampingFactor = .08;
controls.minDistance = 14; controls.maxDistance = 110;
controls.minPolarAngle = .25; controls.maxPolarAngle = 1.32;   // full 360° around, never under the floor
controls.screenSpacePanning = false;
$('#scene').addEventListener('dblclick', () => { controls.autoRotate = !controls.autoRotate; });
controls.autoRotateSpeed = .6;

const hemi = new THREE.HemisphereLight('#f4f8ff', '#d8d2c8', .7); scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff8ee', 2.2);
sun.position.set(18, 34, 12); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0004; sun.shadow.normalBias = .03; sun.shadow.radius = 4;
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 90 });
scene.add(sun);

function resize() {
  const w = host.clientWidth || innerWidth, h = host.clientHeight || innerHeight;
  renderer.setSize(w, h); labels.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
new ResizeObserver(resize).observe(host);           // sidebar collapse / page switches change the scene size
let sceneVisible = true;

// ---------------- materials & helpers ----------------
const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .62, metalness: 0, envMapIntensity: .5, ...o });
const shade = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
const box = (w, h, d, c, opts = {}) => shade(new THREE.Mesh(
  opts.sharp ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 3, Math.min(w, h, d) * (opts.round ?? .18)),
  c?.isMaterial ? c : mat(c)));
const at = (m, x, y, z, parent = scene) => { m.position.set(x, y, z); parent.add(m); return m; };
const label = (html, cls) => { const el = document.createElement('div'); el.className = cls; el.innerHTML = html; return new CSS2DObject(el); };

// canvas textures (drawn big, filtered smoothly, with mipmaps)
const ANISO = renderer.capabilities.getMaxAnisotropy();
function canvasTex(w, h, draw, repeat, scale = 1, srgb = true) {
  const c = document.createElement('canvas'); c.width = w * scale; c.height = h * scale;
  const g = c.getContext('2d'); g.scale(scale, scale); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = ANISO;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
const rect = (g, c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function woodDraw(g, bump) {
  const tones = ['#e2c9a6', '#d9bf9a', '#e8d2b0', '#dcc3a0'];
  for (let i = 0; i < 4; i++) {
    rect(g, bump ? '#d0d0d0' : tones[i], 0, i * 64, 256, 64);
    if (!bump) for (let k = 0; k < 26; k++) {                        // grain
      g.strokeStyle = `rgba(140,100,60,${.04 + rnd() * .07})`; g.lineWidth = 1 + rnd() * 1.5;
      const y = i * 64 + 4 + rnd() * 56; g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= 256; x += 32) g.lineTo(x, y + Math.sin(x * .03 + k) * 2.2); g.stroke();
    }
    rect(g, bump ? '#303030' : 'rgba(120,90,55,.4)', 0, i * 64 + 62, 256, 2);      // seam
    const cut = [70, 190, 30, 140][i]; rect(g, bump ? '#303030' : 'rgba(110,62,30,.5)', cut, i * 64, 2, 62);
  }
}
const TEX = {
  wood: canvasTex(256, 256, (g) => woodDraw(g, false), [ROOM / 4, ROOM / 4]),
  woodBump: canvasTex(256, 256, (g) => woodDraw(g, true), [ROOM / 4, ROOM / 4], 1, false),
  tile: canvasTex(256, 256, (g) => { rect(g, '#d9dde3', 0, 0, 256, 256); for (let i = 0; i < 1800; i++) rect(g, `rgba(${rnd() > .5 ? '255,255,255' : '90,100,120'},${.04 + rnd() * .06})`, rnd() * 256, rnd() * 256, 2 + rnd() * 6, 2 + rnd() * 6);
    rect(g, '#b9c0cb', 126, 0, 3, 256); rect(g, '#b9c0cb', 0, 126, 256, 3); }, [ROOM / 8, ROOM / 8]),
  tileBump: canvasTex(256, 256, (g) => { rect(g, '#d0d0d0', 0, 0, 256, 256); rect(g, '#202020', 126, 0, 3, 256); rect(g, '#202020', 0, 126, 256, 3); }, [ROOM / 8, ROOM / 8], 1, false),
  carpet: canvasTex(128, 128, (g) => { rect(g, '#8b92a3', 0, 0, 128, 128); for (let i = 0; i < 2600; i++) rect(g, `rgba(${rnd() > .5 ? '255,255,255' : '30,35,55'},.09)`, rnd() * 128, rnd() * 128, 1, 1); rect(g, 'rgba(30,35,55,.28)', 63, 0, 2, 128); rect(g, 'rgba(30,35,55,.28)', 0, 63, 128, 2); }, [ROOM / 3, ROOM / 3]),
  logo: canvasTex(512, 160, (g) => { rect(g, '#111827', 0, 0, 512, 160); g.fillStyle = '#a78bfa'; g.beginPath(); g.moveTo(40, 40); g.lineTo(40, 120); g.lineTo(104, 80); g.fill(); g.fillStyle = '#fff'; g.font = '700 72px Inter, system-ui, sans-serif'; g.textBaseline = 'middle'; g.fillText('AI Office', 130, 82); }, null),
  stripes: canvasTex(64, 64, (g) => { rect(g, '#e5e7eb', 0, 0, 64, 64); for (let i = 0; i < 4; i++) rect(g, '#cbd5e1', 0, i * 16 + 6, 64, 4); }, [3, 2]),
  window: canvasTex(16, 16, (g) => {
    rect(g, '#f8fafc', 0, 0, 16, 16); rect(g, '#7dd3fc', 1, 1, 14, 14); rect(g, '#bae6fd', 1, 1, 14, 6);
    for (let i = 0; i < 6; i++) { rect(g, '#ffffff', 3 + i, 12 - i * 2, 2, 1); rect(g, '#ffffff', 9 + i, 13 - i * 2, 1, 1); }
    rect(g, '#f8fafc', 7, 1, 2, 14);
  }, null, 16),
  chart: canvasTex(16, 12, (g) => { rect(g, '#0f766e', 0, 0, 16, 12); rect(g, '#1e3a8a', 1, 1, 14, 10); [5, 7, 4, 8, 6, 9].forEach((v, i) => rect(g, i % 2 ? '#f472b6' : '#a78bfa', 2 + i * 2, 10 - v, 1.4, v)); }, null, 16),
  calendar: canvasTex(10, 14, (g) => { rect(g, '#fff', 0, 0, 10, 14); rect(g, '#ef4444', 0, 0, 10, 2.5); for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) rect(g, '#334155', 1.2 + x * 2, 4 + y * 2, 1, 1); }, null, 16),
  cork: canvasTex(12, 14, (g) => { rect(g, '#b45309', 0, 0, 12, 14); rect(g, '#d97706', .6, .6, 10.8, 12.8); [[2, 2, '#fff'], [7, 3, '#fde68a'], [3, 7, '#bfdbfe'], [7, 8, '#fff'], [2, 11, '#fbcfe8']].forEach(([x, y, c]) => { rect(g, c, x, y, 3, 2.2); rect(g, '#ef4444', x + 1.2, y + .2, .6, .6); }); }, null, 16),
  film: canvasTex(16, 10, (g) => { rect(g, '#111827', 0, 0, 16, 10); for (let x = .5; x < 16; x += 2) { rect(g, '#e5e7eb', x, .8, 1, .8); rect(g, '#e5e7eb', x, 8.4, 1, .8); } ['#f59e0b', '#10b981', '#6366f1', '#ec4899'].forEach((c, i) => rect(g, c, 1 + i * 3.7, 2.6, 3.1, 4.8)); }, null, 16),
  sheets: canvasTex(16, 10, (g) => { rect(g, '#f8fafc', 0, 0, 16, 10); ['#a78bfa', '#38bdf8', '#34d399', '#fbbf24', '#f472b6', '#818cf8'].forEach((c, i) => rect(g, c, 1 + (i % 3) * 5, 1 + Math.floor(i / 3) * 4.6, 4, 3.6)); }, null, 16),
  check: canvasTex(10, 14, (g) => { rect(g, '#fff', 0, 0, 10, 14); for (let i = 0; i < 4; i++) { rect(g, '#22c55e', 1, 2 + i * 3, 2, 2); rect(g, '#9ca3af', 4, 2.6 + i * 3, 5, .8); } rect(g, '#ef4444', 1, 11, 2, 2); }, null, 16),
  foam: canvasTex(64, 64, (g) => { for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const grd = g.createLinearGradient(x * 16, y * 16, x * 16 + 16, y * 16 + 16); grd.addColorStop(0, '#5b4a78'); grd.addColorStop(1, '#3a2d52'); g.fillStyle = grd; g.fillRect(x * 16, y * 16, 16, 16); } }, [2, 2]),
};
const picture = (tex) => mat('#ffffff', { map: tex, roughness: .5 });

// ---------------- rooms, walls with doorways, cutaway ----------------
const rooms = {};
const roomCenter = (r) => new THREE.Vector3((r.grid[0] - 1) * ROOM, 0, (r.grid[1] - 1) * ROOM);
const FLOOR = { lounge: 'wood', qa: 'tile', scenes: 'tile', voice: 'carpet', research: 'carpet', analytics: 'carpet', checker: 'carpet', cafe: 'tile', reception: 'tile' };
const EXIT = { cafe: 'right' };            // outer wall with the front door (people go home through it)
const SIDES = { back: [0, -1], front: [0, 1], left: [-1, 0], right: [1, 0] };
const wallMat = { back: mat('#dbe6f4', { roughness: .9 }), front: mat('#dbe6f4', { roughness: .9 }), left: mat('#f6f8fb', { roughness: .9 }), right: mat('#f6f8fb', { roughness: .9 }) };
const trimMat = mat('#2b3040', { roughness: .4, metalness: .2 });

function roomWalls(color) {                                              // soft off-white walls with a hint of the room colour
  const t = (base, k) => mat(new THREE.Color(base).lerp(new THREE.Color(color), k), { roughness: .92 });
  return { back: t('#f1f3f7', .13), front: t('#f1f3f7', .13), left: t('#fafbfd', .07), right: t('#fafbfd', .07) };
}
function wallSegment(len, side, wm) {                                  // base at y=0 so it can be lowered
  const along = side === 'back' || side === 'front';
  const geo = new THREE.BoxGeometry(along ? len : WALL_T, WALL_H, along ? WALL_T : len); geo.translate(0, WALL_H / 2, 0);
  const m = shade(new THREE.Mesh(geo, (wm || wallMat)[side]));
  const tg = new THREE.BoxGeometry(along ? len : WALL_T + .06, .14, along ? WALL_T + .06 : len); tg.translate(0, WALL_H + .07, 0);
  m.add(shade(new THREE.Mesh(tg, trimMat)));
  return m;
}
function buildWalls(r) {
  const c = r.center, [gx, gz] = r.grid, half = ROOM / 2 - WALL_T / 2 - .05;
  r.walls = {};
  for (const [side, [nx, nz]] of Object.entries(SIDES)) {
    const outer = !hasRoom(gx + nx, gz + nz);
    const wc = new THREE.Vector3(c.x + nx * half, 0, c.z + nz * half), along = nz !== 0;
    const segs = [], full = ROOM - .1;
    const place = (len, off) => { const s = wallSegment(len, side, r.wm); at(s, wc.x + (along ? off : 0), 0, wc.z + (along ? 0 : off)); segs.push(s); };
    if (outer && EXIT[r.id] !== side) place(full, 0); else { const l = (full - DOOR) / 2; place(l, -(DOOR + l) / 2); place(l, (DOOR + l) / 2); }
    r.walls[side] = { segs, items: [], normal: new THREE.Vector3(nx, 0, nz), center: wc, h: 1 };
  }
}
function updateCutaway(dt) {
  for (const r of Object.values(rooms)) for (const w of Object.values(r.walls || {})) {
    const toCam = camera.position.clone().sub(w.center); toCam.y = 0;
    const target = w.normal.dot(toCam) > 0 ? .07 : 1;               // wall between camera and room -> lower it
    w.h += (target - w.h) * Math.min(1, dt * 8);
    for (const s of w.segs) s.scale.y = w.h;
    for (const it of w.items) it.visible = w.h > .85;
  }
}
// decor on the inside of a wall; kept clear of the doorway
function onWall(r, side, offset, y, w, h, tex) {
  const wall = r.walls[side === 'side' ? 'left' : side];
  if (wall.segs.length === 2 && Math.abs(offset) < DOOR / 2 + w / 2 + .1) offset = Math.sign(offset || 1) * (DOOR / 2 + w / 2 + .35);
  const m = box(w, h, .06, picture(tex), { sharp: true }); m.castShadow = false;
  const n = wall.normal, inset = ROOM / 2 - WALL_T - .1;
  if (n.z) at(m, r.center.x + offset, y, r.center.z + n.z * inset);
  else { m.rotation.y = Math.PI / 2; at(m, r.center.x + n.x * inset, y, r.center.z + offset); }
  wall.items.push(m); return m;
}
function plant(x, z, s = 1) {
  const pot = shade(new THREE.Mesh(new THREE.CylinderGeometry(.38 * s, .3 * s, .7 * s, 20), mat('#f8fafc', { roughness: .35 })));
  at(pot, x, .35 * s, z);
  at(shade(new THREE.Mesh(new THREE.CylinderGeometry(.34 * s, .34 * s, .05, 20), mat('#5b3a29'))), x, .7 * s, z);
  for (let i = 0; i < 7; i++) {
    const leaf = shade(new THREE.Mesh(new THREE.CapsuleGeometry(.07 * s, (.7 + (i % 3) * .3) * s, 4, 8), mat(i % 2 ? '#22c55e' : '#15803d', { roughness: .5 })));
    const a = i / 7 * Math.PI * 2; leaf.rotation.set(Math.cos(a) * .4, 0, Math.sin(a) * .4);
    at(leaf, x + Math.sin(a) * .12 * s, (1.05 + (i % 3) * .14) * s, z + Math.cos(a) * .12 * s);
  }
}
function bookshelf(x, z, rotY = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rotY; scene.add(g);
  const W = '#a86b55', D = '#8a5444';
  at(box(1.6, 3, .1, D, { sharp: true }), 0, 1.5, -.35, g);
  at(box(.1, 3, .8, W, { sharp: true }), -.75, 1.5, 0, g); at(box(.1, 3, .8, W, { sharp: true }), .75, 1.5, 0, g);
  [.05, 1.05, 1.7, 2.35, 2.95].forEach(y => at(box(1.6, .1, .8, W, { sharp: true }), 0, y, 0, g));
  at(box(1.4, .9, .06, W, { round: .3 }), 0, .55, .37, g);
  const cols = ['#3b82f6', '#f8fafc', '#ef4444', '#93c5fd', '#fbbf24', '#1d4ed8'];
  for (let row = 0; row < 3; row++) for (let b = 0; b < 5; b++) {
    const h = .45 + ((b + row) % 2) * .1;
    at(box(.2, h, .45, cols[(b * 2 + row) % cols.length], { round: .1 }), -.48 + b * .24, 1.1 + row * .65 + h / 2, -.05, g);
  }
}

function buildOffice(state) {
  GRID = new Set(state.rooms.map(r => r.grid.join(',')));
  for (const r of state.rooms) { const c = roomCenter(r); at(box(ROOM + .4, .6, ROOM + .4, '#2b3040', { sharp: true }), c.x, -.3, c.z); }
  const xs = state.rooms.map(r => roomCenter(r).x), zs = state.rooms.map(r => roomCenter(r).z);
  const mid = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 0, (Math.min(...zs) + Math.max(...zs)) / 2);
  camera.position.add(mid.clone().sub(controls.target)); controls.target.copy(mid);
  for (const r of state.rooms) {
    const c = roomCenter(r), kind = FLOOR[r.id] || 'wood';
    const fm = kind === 'wood' ? mat('#ffffff', { map: TEX.wood, bumpMap: TEX.woodBump, bumpScale: 1.2, roughness: .45 })
      : kind === 'tile' ? mat('#ffffff', { map: TEX.tile, bumpMap: TEX.tileBump, bumpScale: 1, roughness: .3 })
      : mat('#ffffff', { map: TEX.carpet, roughness: .95 });
    const floor = at(box(ROOM - .1, .1, ROOM - .1, fm, { sharp: true }), c.x, .05, c.z); floor.castShadow = false;
    rooms[r.id] = { ...r, center: c, desks: [], floor, wm: roomWalls(r.color) };
    buildWalls(rooms[r.id]);
    if (!FLOOR[r.id] && r.id !== 'owner') {
      const rug = new THREE.Color(r.color).lerp(new THREE.Color('#e5e7eb'), .72);
      const m = at(box(5.6, .04, 3.4, mat('#ffffff', { map: TEX.stripes, color: rug, roughness: 1 }), { round: .5 }), c.x + .3, .12, c.z + 2.6); m.castShadow = false;
    }
    const name = label(r.name, 'roomname'); name.position.set(c.x, .3, c.z + ROOM / 2 - .9); scene.add(name);
  }
  const R = rooms;
  onWall(R.exec, 'back', -3.2, 2, 1.3, 1.8, TEX.calendar); onWall(R.exec, 'back', 3.5, 2, 2, 1.5, TEX.chart);
  onWall(R.exec, 'side', 0, 2, 3, 1.8, TEX.window); plant(R.exec.center.x - 4.3, R.exec.center.z + 4.2);
  bookshelf(R.research.center.x - 4, R.research.center.z - 4.4); bookshelf(R.research.center.x + 4.2, R.research.center.z - 4.4);
  onWall(R.research, 'side', 2.8, 2, 3, 1.8, TEX.window);
  onWall(R.script, 'back', -3, 2, 1.6, 1.9, TEX.cork); onWall(R.script, 'side', 2.8, 2, 3, 1.8, TEX.window);
  plant(R.script.center.x + 4.3, R.script.center.z - 4); bookshelf(R.script.center.x - 4.4, R.script.center.z + 3.4, Math.PI / 2);
  onWall(R.scenes, 'back', 3, 2, 3, 1.9, TEX.sheets); onWall(R.scenes, 'side', -3, 2, 1.6, 1.9, TEX.cork);
  at(box(1.4, .8, 1.4, '#e5e7eb'), R.scenes.center.x + 3, .4, R.scenes.center.z + 2.8);
  spinner = at(shade(new THREE.Mesh(new THREE.IcosahedronGeometry(.75, 1), mat('#f472b6', { flatShading: true, roughness: .35 }))), R.scenes.center.x + 3, 1.7, R.scenes.center.z + 2.8);
  const L = R.lounge.center;
  at(box(4.2, .7, 1.4, '#6366f1', { round: .3 }), L.x + 2.9, .35, L.z - 3.8); at(box(4.2, 1.1, .45, '#4f46e5', { round: .3 }), L.x + 2.9, .9, L.z - 4.45);
  at(box(2, .5, 1.2, '#a0705a', { round: .2 }), L.x - 2.6, .25, L.z + 2.6);
  at(shade(new THREE.Mesh(new THREE.CylinderGeometry(.16, .13, .3, 16), mat('#f8fafc'))), L.x - 2.3, .65, L.z + 2.6);
  at(box(.8, 1.4, .8, '#e5e7eb'), L.x - 4.3, .7, L.z - 4.2); at(box(.6, .7, .6, mat('#7dd3fc', { transparent: true, opacity: .8, roughness: .1 })), L.x - 4.3, 1.75, L.z - 4.2);
  plant(L.x + 4.3, L.z + 4.3, 1.2); plant(L.x - 4.3, L.z + 4.3);
  at(box(3, 2.8, 3, mat('#ffffff', { map: TEX.foam, roughness: 1 }), { round: .05 }), R.voice.center.x + 3, 1.4, R.voice.center.z - 3);
  at(shade(new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, 1.6, 8), mat('#374151', { metalness: .6 }))), R.voice.center.x + 1.2, .8, R.voice.center.z - 2.2);
  at(shade(new THREE.Mesh(new THREE.CapsuleGeometry(.14, .25, 6, 12), mat('#d1d5db', { metalness: .7, roughness: .3 }))), R.voice.center.x + 1.2, 1.75, R.voice.center.z - 2.2);
  onWall(R.voice, 'side', 3, 2, 1.6, 1.2, TEX.chart);
  onWall(R.edit, 'back', 3, 2, 2.4, 1.5, TEX.film); onWall(R.edit, 'side', 2.8, 2, 3, 1.8, TEX.window); plant(R.edit.center.x + 4.3, R.edit.center.z + 4);
  onWall(R.qa, 'back', 3, 2, 1.3, 1.8, TEX.check); onWall(R.qa, 'back', 4.4, 2, 1.3, 1.8, TEX.check);
  qaLamp = at(shade(new THREE.Mesh(new THREE.SphereGeometry(.32, 24, 16), mat('#9ca3af', { emissive: '#000000', roughness: .2 }))), R.qa.center.x - 4.4, 1.2, R.qa.center.z - 4.4);
  at(box(.5, .9, .5, '#4b5563'), R.qa.center.x - 4.4, .45, R.qa.center.z - 4.4);
  bookshelf(R.qa.center.x - 4.4, R.qa.center.z + 3.2, Math.PI / 2);
  const O = R.owner.center;
  // big review TV on the back wall (faces the default camera), right of the doorway
  ownerScreen = at(box(4, 2.25, .15, mat('#1f2937', { emissive: '#000000', roughness: .2 }), { round: .1 }), O.x + 3.15, 2.1, O.z - ROOM / 2 + .45);
  at(box(3.6, .2, 1.4, '#a0705a', { round: .2 }), O.x + 3.15, .95, O.z - 2.4);
  [-1.6, 1.6].forEach(dx => at(box(.25, .9, 1.2, '#8a5444'), O.x + 3.15 + dx, .45, O.z - 2.4));
  plant(O.x - 4.3, O.z - 4.3, 1.2); plant(O.x + 4.3, O.z + 4.3, 1.2);
  if (R.checker) {                                     // Content Checker: archive shelves + magnifier screen
    const K = R.checker;
    bookshelf(K.center.x - 4, K.center.z - 4.4); bookshelf(K.center.x - 2.2, K.center.z - 4.4); bookshelf(K.center.x + 4.2, K.center.z - 4.4);
    onWall(K, 'side', 3, 2, 1.3, 1.8, TEX.check); onWall(K, 'side', -3.2, 2, 1.3, 1.8, TEX.check);
    const lens = at(shade(new THREE.Mesh(new THREE.TorusGeometry(.55, .1, 12, 32), mat('#14b8a6', { metalness: .5, roughness: .3 }))), K.center.x + 3, 1.9, K.center.z + 3);
    at(shade(new THREE.Mesh(new THREE.CylinderGeometry(.08, .08, .9, 8), mat('#0f766e'))), K.center.x + 3.55, 1.15, K.center.z + 3).rotation.z = .6;
    at(box(1.4, .8, 1.4, '#e5e7eb'), K.center.x + 3, .4, K.center.z + 3);
    checkerLens = lens;
  }
  const deskDecor = (id, fn) => { if (R[id]) fn(R[id].center, R[id]); };
  deskDecor('dev', (c, r) => {                         // Dev Studio: whiteboard, server rack, extra monitors
    onWall(r, 'back', 3.2, 2, 2.6, 1.5, TEX.cork); onWall(r, 'side', -2.8, 2, 1.6, 1.9, TEX.sheets);
    at(box(1.1, 2.4, .9, '#111827', { round: .08 }), c.x + 4.3, 1.2, c.z + 3.6);
    for (let i = 0; i < 6; i++) at(box(.9, .06, .05, mat('#111', { emissive: i % 2 ? '#22c55e' : '#38bdf8', emissiveIntensity: .9 })), c.x + 4.3, .5 + i * .3, c.z + 3.14);
    plant(c.x - 4.3, c.z + 4.3, 1.1);
  });
  deskDecor('reception', (c, r) => {                   // Reception: logo wall, lounge sofas, coffee table, plants
    const lg = at(box(5.2, 1.6, .1, mat('#ffffff', { map: TEX.logo, roughness: .4, emissive: '#ffffff', emissiveMap: TEX.logo, emissiveIntensity: .35 }), { sharp: true }), c.x + 1.2, 2.3, c.z - ROOM / 2 + .45); lg.castShadow = false;
    at(box(1.4, 3, .1, '#d6c3a5', { sharp: true }), c.x - 3.9, 1.5, c.z - ROOM / 2 + .4);          // timber slat panel
    for (let i = 0; i < 6; i++) at(box(.08, 3, .12, '#b8a07c', { sharp: true }), c.x - 4.5 + i * .24, 1.5, c.z - ROOM / 2 + .48);
    at(box(3.2, .55, 1.2, '#334155', { round: .25 }), c.x + 3.1, .3, c.z + 2.6); at(box(3.2, .8, .3, '#334155', { round: .25 }), c.x + 3.1, .75, c.z + 3.1);
    at(box(1.2, .55, 1.2, '#64748b', { round: .25 }), c.x + 5.0 - .2, .3, c.z + 1.0);
    at(shade(new THREE.Mesh(new THREE.CylinderGeometry(.7, .7, .08, 32), mat('#f8fafc', { roughness: .25 }))), c.x + 3.1, .5, c.z + .9);
    at(shade(new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, .4, 8), mat('#2b3040', { metalness: .7 }))), c.x + 3.1, .25, c.z + .9);
    plant(c.x - 4.4, c.z + 4.3, 1.3); plant(c.x + 4.5, c.z - 3.8, 1.1);
  });
  deskDecor('assistant', (c, r) => {                   // Assistant Desk: wall calendar, inbox trays
    onWall(r, 'back', 3.4, 2.1, 1.6, 1.9, TEX.calendar); onWall(r, 'side', 2.8, 2, 3, 1.8, TEX.window);
    for (let i = 0; i < 3; i++) at(box(.8, .12, .6, ['#fde68a', '#bfdbfe', '#fecaca'][i], { round: .2 }), c.x + 3.6, 1.05 + i * .16, c.z + 2.6);
    at(box(1, 1, .8, '#e5e7eb'), c.x + 3.6, .5, c.z + 2.6); plant(c.x - 4.3, c.z + 4.3, 1.2);
  });
  deskDecor('career', (c, r) => {                      // Career Office: job board, filing cabinets
    onWall(r, 'back', 3.2, 2, 2.4, 1.7, TEX.cork); onWall(r, 'side', -3, 2, 1.6, 1.9, TEX.check);
    for (const dx of [0, 1]) at(box(.9, 1.6, .8, '#64748b', { round: .08 }), c.x + 3.6 + dx * 1, .8, c.z + 4.2);
    bookshelf(c.x - 4.4, c.z + 3.2, Math.PI / 2);
  });
  deskDecor('social', (c, r) => {                      // Social Media HQ: YT + FB screens, ring light, phone tripod
    const scr = (x, col) => at(box(1.9, 1.15, .1, mat('#0f172a', { emissive: col, emissiveIntensity: .45, roughness: .2 }), { round: .1 }), x, 2.1, c.z - ROOM / 2 + .45);
    socialScreens = [scr(c.x + 2.1, '#ef4444'), scr(c.x + 4.1, '#3b82f6')];
    const ring = at(shade(new THREE.Mesh(new THREE.TorusGeometry(.55, .07, 12, 32), mat('#fff', { emissive: '#fff7ed', emissiveIntensity: 1.2 }))), c.x - 3.2, 1.9, c.z + 3.2);
    ring.rotation.y = Math.PI / 4;
    at(shade(new THREE.Mesh(new THREE.CylinderGeometry(.04, .04, 1.4, 8), mat('#374151'))), c.x - 3.2, .7, c.z + 3.2);
    at(box(1.6, .7, 1.6, '#f43f5e', { round: .45 }), c.x + 3, .35, c.z + 3); plant(c.x + 4.4, c.z - 2.6);
  });
  if (R.analytics) {                                   // Analytics Lab: chart wall, KPI screen, trend board
    const A = R.analytics;
    onWall(A, 'back', -3, 2.1, 2.4, 1.6, TEX.chart); onWall(A, 'back', 3, 2.1, 2.4, 1.6, TEX.chart); onWall(A, 'side', 3, 2, 1.6, 1.9, TEX.sheets);
    analyticsScreen = at(box(3.2, 1.9, .15, mat('#0f172a', { emissive: '#06b6d4', emissiveIntensity: .25, roughness: .2 }), { round: .1 }), A.center.x + 3, 1.6, A.center.z + 3.2);
    analyticsScreen.rotation.y = -Math.PI / 4;
    plant(A.center.x + 4.3, A.center.z - 4.3, 1.1);
  }
}
let ownerScreen, spinner, qaLamp, analyticsScreen, checkerLens, socialScreens = [], GRID = new Set(), life;
const hasRoom = (gx, gz) => GRID.has(`${gx},${gz}`);

function addDesk(roomId, slot) {
  const c = rooms[roomId].center;
  const x = c.x + (slot === 0 ? -2.6 : 2.6), z = c.z - 2.4;
  at(box(2.8, .08, 1.4, '#f5f5f3', { round: .15 }), x, .94, z);                                  // white desktop
  for (const sx of [-1.3, 1.3]) { at(box(.06, .9, 1.2, '#1f2430', { sharp: true }), x + sx, .45, z); }  // black steel side frames
  at(box(2.6, .5, .04, '#e5e7eb', { sharp: true }), x, .7, z - .6);                              // modesty panel
  at(box(1.5, .95, .06, '#0b0f1a', { round: .2 }), x, 1.65, z - .45);                           // slim-bezel monitor
  const screen = at(new THREE.Mesh(new THREE.PlaneGeometry(1.32, .82), mat('#111827', { emissive: '#000000', roughness: .15 })), x, 1.65, z - .39);
  at(box(.12, .34, .1, '#9ca3af', { round: .3 }), x, 1.15, z - .47);
  at(box(1, .03, .32, '#2b3040', { round: .3 }), x, 1.0, z + .15); at(box(.18, .025, .28, '#2b3040', { round: .3 }), x + .75, 1.0, z + .15);
  at(box(.5, .02, .35, '#cbd5e1', { round: .3 }), x - 1.0, .99, z + .1);                         // notepad
  at(shade(new THREE.Mesh(new THREE.CylinderGeometry(.12, .12, .16, 16), mat('#ffffff'))), x + 1.1, 1.06, z - .35);   // mug
  at(box(.82, .12, .82, mat('#1f2937', { roughness: .95 }), { round: .5 }), x, .72, z + 1.2);                       // mesh seat
  at(box(.8, .85, .1, mat('#1f2937', { roughness: .95 }), { round: .45 }), x, 1.18, z + 1.62);                      // mesh back
  for (const ax of [-.45, .45]) at(box(.07, .06, .5, '#111827', { round: .4 }), x + ax, .98, z + 1.2);             // armrests
  at(shade(new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, .5, 8), mat('#111827', { metalness: .6 }))), x, .3, z + 1.2);
  at(shade(new THREE.Mesh(new THREE.CylinderGeometry(.45, .45, .05, 5), mat('#111827', { metalness: .6 }))), x, .05, z + 1.2);
  return { seat: new THREE.Vector3(x, 0, z + 1.15), screen };
}

// ---------------- agents ----------------
const agents = {};
const HAIR = ['#1f1a17', '#5b3a29', '#2d2d2d', '#7c4a1e', '#111827', '#3f2a1c', '#c2410c', '#262626', '#4a3020'];
function buildAgent(a, i) {
  const p = STATE.people?.[a.id] || { name: a.name, traits: { social: 50, focus: 60, humor: 50, calm: 60, curiosity: 60 }, look: { skin: '#f1c9a5', hair: 'short', hairColor: HAIR[i % HAIR.length], shirt: a.color, pants: '#1e293b', accessory: 'none' }, schedule: { start: 9, end: 18, lunch: 12 }, drink: 'coffee', hobby: 'reading', catchphrase: '' };
  const ag = { ...a };
  const g = life.buildBody(ag, p);
  g.traverse(o => { if (o.isMesh) o.userData.agentId = a.id; });
  const name = label(`<span class="mood"></span>${esc(p.name)}<i>${esc(a.name)}</i>`, 'label'); name.position.y = 2.55; g.add(name);
  const bubble = label('', 'bubble hide'); bubble.position.y = 3.75; g.add(bubble);
  scene.add(g);
  let desk;
  if (a.prompt === null) desk = { seat: rooms[a.room].center.clone().add(new THREE.Vector3(3.15, 0, -1.2)), screen: ownerScreen };
  else { desk = addDesk(a.room, rooms[a.room].desks.length); rooms[a.room].desks.push(desk); }
  const lc = rooms.lounge.center, ang = (i / 18) * Math.PI * 2;
  const idleSpot = new THREE.Vector3(lc.x + Math.cos(ang) * 3.4, 0, lc.z + Math.sin(ang) * 3.4);
  g.position.copy(Math.random() < .6 ? desk.seat : idleSpot);
  agents[a.id] = Object.assign(ag, { name: a.name, nameLabel: name, bubble, desk, idleSpot, target: g.position.clone(), path: [], state: 'idle', bubbleTimer: 0 });
  life.initMind(agents[a.id], p);
}
// walk through doorways: room centre -> neighbouring room centres -> destination
const gridOf = (v) => [Math.round(v.x / ROOM) + 1, Math.round(v.z / ROOM) + 1];
const cellCenter = (gx, gz) => new THREE.Vector3((gx - 1) * ROOM, 0, (gz - 1) * ROOM);
function goTo(a, dest) {
  a.target = dest.clone();
  const [sx, sz] = gridOf(a.g.position), [tx, tz] = gridOf(dest);
  const path = [];
  if (sx !== tx || sz !== tz) {                       // breadth-first search over existing rooms (doorways)
    const key = (x, z) => `${x},${z}`, prev = { [key(sx, sz)]: null }, queue = [[sx, sz]];
    while (queue.length) {
      const [x, z] = queue.shift(); if (x === tx && z === tz) break;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const n = [x + dx, z + dz];
        if (hasRoom(...n) && !(key(...n) in prev)) { prev[key(...n)] = [x, z]; queue.push(n); }
      }
    }
    const cells = []; for (let c = [tx, tz]; c; c = prev[key(...c)]) cells.unshift(c);
    if (cells.length && cells[0][0] === sx && cells[0][1] === sz) cells.forEach(([x, z]) => path.push(cellCenter(x, z)));
  }
  path.push(dest.clone()); a.path = path;
}

function say(agent, text, cls = '', ms = 6000) {
  const el = agent.bubble.element;
  el.className = `bubble ${cls}`; el.textContent = text; agent.bubbleTimer = ms;
}
function setAgent(id, state, extra = {}) {
  const a = agents[id]; if (!a) return;
  a.state = state;
  if (id === 'qa' && qaLamp) {
    qaLamp.material.emissive.set(state === 'pass' ? '#22c55e' : state === 'fail' ? '#ef4444' : state === 'inspect' ? '#eab308' : '#000000');
    qaLamp.material.emissiveIntensity = 1;
  }
  a.desk.screen.material.emissive.set(state === 'working' ? a.color : '#000000');
  a.desk.screen.material.emissiveIntensity = .9;
  if (state === 'working') { life.work(a, true, extra.task); goTo(a, a.desk.seat); if (extra.task) say(a, extra.task.slice(0, 110), '', 8000); }
  else if (state === 'inspect') { const r = rooms[extra.room] || rooms.qa; goTo(a, r.center.clone().add(new THREE.Vector3(1, 0, 2))); say(a, `Inspecting ${r.name}…`); }
  else if (state === 'pass') { say(a, '✓ PASS', 'pass', 3500); setTimeout(() => setAgent(id, 'idle'), 3500); }
  else if (state === 'fail') { say(a, '✗ FAIL: sending fixes back', 'fail', 4000); setTimeout(() => setAgent(id, 'idle'), 4000); }
  else if (state === 'idle' || state === 'done') { a.state = 'idle'; life.work(a, false); }
}

// ---------------- hand-off "documents" ----------------
const flyers = [];
function handoff(from, to) {
  if (!rooms[from] || !rooms[to]) return;
  const doc = new THREE.Mesh(new THREE.BoxGeometry(.7, .05, .9), mat('#fef3c7', { emissive: '#fbbf24', emissiveIntensity: .8 }));
  scene.add(doc);
  flyers.push({ doc, a: rooms[from].center.clone(), b: rooms[to].center.clone(), t: 0 });
}

// ---------------- loop ----------------
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), .05), now = clock.elapsedTime;
  for (const a of Object.values(agents)) {
    if (!a.g.visible) continue;
    const wp = a.path[0] || a.target; const d = wp.clone().sub(a.g.position); d.y = 0;
    const dist = d.length();
    if (dist > .08) {
      const step = Math.min(dist, 5.5 * dt);
      a.g.position.add(d.normalize().multiplyScalar(step));
      a.g.rotation.y = Math.atan2(d.x, d.z);
      a.g.position.y = Math.abs(Math.sin(now * 12)) * .1; // walk bounce
      a.legs[0].rotation.x = Math.sin(now * 12) * .6; a.legs[1].rotation.x = -a.legs[0].rotation.x;
      a.arms[0].rotation.set(-a.legs[0].rotation.x * .7, 0, 0); a.arms[1].rotation.set(a.legs[0].rotation.x * .7, 0, 0);
      a.upper.rotation.set(0, 0, 0); a.upper.position.set(0, 0, 0); a.head.rotation.set(0, 0, 0);
      a.cup.visible = a.phone.visible = a.book.visible = false;
    } else if (a.path.length > 1) { a.path.shift(); } else life.pose(a, dt, now);
    if (a.bubbleTimer > 0 && (a.bubbleTimer -= dt * 1000) <= 0 && a.state !== 'working') a.bubble.element.classList.add('hide');
  }
  for (let i = flyers.length - 1; i >= 0; i--) {
    const f = flyers[i]; f.t += dt / 1.4;
    f.doc.position.lerpVectors(f.a, f.b, f.t); f.doc.position.y = 1.5 + Math.sin(f.t * Math.PI) * 5; f.doc.rotation.y += dt * 4;
    if (f.t >= 1) { scene.remove(f.doc); flyers.splice(i, 1); }
  }
  if (checkerLens) { checkerLens.rotation.y = Math.sin(now * .8) * .6; checkerLens.position.y = 1.9 + Math.sin(now * 1.6) * .08; }
  if (spinner) { spinner.rotation.y += dt * 1.2; spinner.position.y = 1.7 + Math.sin(now * 2) * .1; }
  if (ownerScreen) {
    const waiting = selectedJob?.status?.startsWith('AWAITING');
    ownerScreen.material.emissive.set(waiting ? '#eab308' : '#000');
    ownerScreen.material.emissiveIntensity = waiting ? .5 + Math.sin(now * 4) * .4 : 0;
  }
  life?.tick(dt, now);
  socialScreens.forEach((m, i) => { m.material.emissiveIntensity = .35 + Math.sin(now * 2 + i) * .15; });
  updateCutaway(dt);
  window.__ownerHoverTick?.(dt, now);
  controls.update();
  if (sceneVisible || !$('#approvals').classList.contains('hidden')) { renderer.render(scene, camera); labels.render(scene, camera); }   // skip GPU work behind other pages
});

// ---------------- HUD ----------------
const STATUS_CLASS = (s = '') => s.startsWith('RUNNING') || s === 'RESUMING' || s === 'PUBLISHING' || s === 'QUEUED' ? 'run'
  : s.startsWith('AWAITING') ? 'wait' : ['APPROVED', 'PUBLISHED'].includes(s) ? 'good' : /FAIL|NEEDS/.test(s) ? 'bad' : '';
const nice = (s = '') => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase());
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function api(u, b) {
  const r = await fetch(u, b === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', 'x-studio': '1' }, body: JSON.stringify(b) });
  if (r.status === 401) { location.reload(); throw new Error('login'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Request failed');
  return j;
}
function toast(text) { sysMsg(text); }
const jobStages = (j) => (STATE.stages || []).filter(s => !s.clipMixOnly || j?.clipMix);

// ---------- backup to Google Drive / bulk actions ----------
const backups = {};                                   // id -> backup item while it is queued or running
const BK_ACTIVE = ['queued', 'connecting', 'uploading', 'removing'];
const bkItems = new Map();                            // id -> latest item shown in the backup panel
const bkSpeed = {};                                   // id -> { sent, at, bps } for the upload speed
const bkHidden = new Set();                           // finished items the owner closed
const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);
const bkPct = (it) => it.state === 'done' || it.state === 'removing' ? 100 : it.total ? Math.floor(it.sent / it.total * 100) : 0;
function onBackup(it) {
  const prev = bkItems.get(it.id), sp = bkSpeed[it.id];
  if (it.state === 'uploading' && sp && it.sent > sp.sent) { const dt = (Date.now() - sp.at) / 1000; if (dt > 0) sp.bps = sp.bps ? sp.bps * 0.5 + (it.sent - sp.sent) / dt * 0.5 : (it.sent - sp.sent) / dt; }
  if (it.state === 'uploading' && (!sp || it.sent !== sp.sent)) bkSpeed[it.id] = { sent: it.sent, at: Date.now(), bps: sp?.bps };
  if (it.state === 'queued') { delete bkSpeed[it.id]; bkHidden.delete(it.id); }
  it.seen = Date.now(); bkItems.set(it.id, it);
  if (BK_ACTIVE.includes(it.state)) backups[it.id] = it; else delete backups[it.id];
  if (it.state === 'done' && prev?.state !== 'done') toast(`Backed up "${it.topic}" to Google Drive and removed it from this computer. ${it.url || ''}`);
  if (it.state === 'failed' && prev?.state !== 'failed') toast(`Backup failed for "${it.topic}": ${it.error} (nothing was removed)`);
  renderBackupPanel();
}
const bkLine = (it) => {
  if (it.state === 'queued') return 'Waiting for its turn…';
  if (it.state === 'connecting') return 'Connecting to Google Drive…';
  if (it.state === 'removing') return 'Saved to Drive. Removing it from this computer…';
  if (it.state === 'done') return `Saved to Google Drive${it.url ? ` · <a href="${esc(it.url)}" target="_blank" rel="noopener">open ↗</a>` : ''}`;
  if (it.state === 'failed') return `<span class="bk-err">Failed: ${esc(it.error)}</span> Nothing was removed.`;
  const sp = bkSpeed[it.id], idle = Math.round((Date.now() - (sp?.at || it.seen)) / 1000);
  const eta = sp?.bps && it.total > it.sent ? Math.round((it.total - it.sent) / sp.bps) : null;
  return `Uploading ${bkPct(it)}% · ${mb(it.sent)} of ${mb(it.total)} MB${sp?.bps ? ` · ${mb(sp.bps)} MB/s` : ''}${eta != null && idle < 20 ? ` · about ${fmtDur(eta * 1000)} left` : ''}`
    + (idle >= 30 ? ` <span class="bk-warn">· no progress for ${fmtDur(idle * 1000)}, still trying (slow connection?)</span>` : '');
};
function renderBackupPanel() {
  let el = document.getElementById('backupPanel');
  const items = [...bkItems.values()].filter(it => !bkHidden.has(it.id));
  if (!items.length) { el?.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'backupPanel'; el.className = 'bk-panel'; document.body.append(el); }
  const active = items.filter(it => BK_ACTIVE.includes(it.state)), done = items.filter(it => it.state === 'done').length, failed = items.filter(it => it.state === 'failed').length;
  const total = items.reduce((a, it) => a + (it.total || 0), 0), sent = items.reduce((a, it) => a + (it.total || 0) * bkPct(it) / 100, 0);
  const overall = total ? Math.floor(sent / total * 100) : 0;
  const head = active.length ? `Backing up to Google Drive · ${done + failed} of ${items.length} done` : failed ? `Backups finished: ${done} saved, ${failed} failed` : `All ${done} backed up to Google Drive`;
  const min = el.classList.contains('min');
  el.innerHTML = `<div class="bk-head"><b>${active.length ? '<span class="bk-spin"></span>' : failed ? '⚠' : '✓'} ${head}</b>
      <span><button class="bk-btn" data-bk="min" title="${min ? 'Show' : 'Hide'} details">${min ? '▴' : '▾'}</button>${active.length ? '' : '<button class="bk-btn" data-bk="close" title="Close">✕</button>'}</span></div>
    <div class="bk-bar ${failed && !active.length ? 'bad' : ''}"><i style="width:${overall}%"></i></div>
    <div class="bk-list">${items.map(it => `<div class="bk-item ${it.state}">
      <div class="bk-top"><span class="bk-title">${esc(it.topic)}</span><span class="bk-pct">${it.state === 'done' ? '✓' : it.state === 'failed' ? '✕' : bkPct(it) + '%'}</span></div>
      <div class="bk-bar sm ${it.state === 'failed' ? 'bad' : ''}"><i style="width:${bkPct(it)}%"></i></div>
      <div class="bk-sub">${bkLine(it)}${it.state === 'failed' && STATE?.jobs?.some(j => j.id === it.id) ? ` <button class="bk-btn" data-bk="retry" data-id="${esc(it.id)}">Retry</button>` : ''}</div></div>`).join('')}</div>`;
  el.querySelectorAll('[data-bk]').forEach(b => b.onclick = () => {
    if (b.dataset.bk === 'min') { el.classList.toggle('min'); renderBackupPanel(); }
    if (b.dataset.bk === 'close') { items.forEach(it => bkHidden.add(it.id)); renderBackupPanel(); }
    if (b.dataset.bk === 'retry') api(`/api/jobs/${b.dataset.id}/backup`, {}).catch(e => toast(e.message));
  });
}
setInterval(() => { if (Object.keys(backups).length) renderBackupPanel(); }, 1000);   // keeps "no progress for…" honest
api('/api/backups').then(r => (r.items || []).forEach(it => { if (BK_ACTIVE.includes(it.state) || Date.now() - it.at < 10 * 60_000) onBackup(it); })).catch(() => {});
const picked = new Set();                             // reels ticked in the picker
const canBackup = (j) => j && !/^RUNNING_|^RESUMING$|^QUEUED$/.test(j.status) && j.status !== 'PUBLISHING';
// a playing/preloaded video keeps the file open on the server, which blocks moving the folder on Windows
function releaseMedia(ids) {
  document.querySelectorAll('video, audio').forEach(v => { if (ids.some(id => (v.getAttribute('src') || '').includes(`/files/${id}/`))) { v.pause(); v.removeAttribute('src'); v.load(); } });
}
const confirmBackup = (list) => confirm(`Back up ${list.length === 1 ? `"${list[0].topic || list[0].id}"` : `${list.length} reels`} to Google Drive?

The final video is uploaded to the "AI Reel Studio" folder in your Drive. Once Drive confirms the full copy, the reel and ALL its working files (scenes, audio, script) are removed from this computer. Reels without a finished video are skipped.`);

function renderJob() {
  if (!selectedJob && STATE.jobs[0]) selectedJob = STATE.jobs[0];
  renderPicker();
  const j = selectedJob;
  $('#sched').textContent = STATE.config.scheduler ? `Autopilot on: insights ${STATE.config.analyzeTime}, reel ${STATE.config.dailyRunTime} (${STATE.config.timezone})` : 'Autopilot off · turn it on in Settings';
  if (!j) { $('#jobTitle').textContent = 'No reels yet'; $('#jobStatus').textContent = '—'; $('#jobStatus').className = 'pill'; $('#jobCost').textContent = ''; $('#pipeline').innerHTML = ''; $('#primary').innerHTML = ''; $('#progress').hidden = true; return; }
  $('#jobTitle').textContent = j.topic || 'Picking a topic…';
  const st = $('#jobStatus'); st.textContent = nice(j.status); st.className = `pill ${STATUS_CLASS(j.status)}`;
  $('#jobCost').textContent = `$${(j.costUsd ?? 0).toFixed(2)} spent`;
  renderProgress();
  $('#pipeline').innerHTML = jobStages(j).map((s, i) => {
    const state = j.done.includes(s.id) ? 'done' : j.stage === s.id ? (/NEEDS|FAIL/.test(j.status) ? 'fail' : 'run') : '';
    const q = s.qa && j.qa[s.qa] ? `<span class="qa ${j.qa[s.qa].verdict}">QA ${j.qa[s.qa].score ?? ''}</span>` : '';
    const who = STATE.agents.find(a => a.id === s.agent)?.name || s.agent;
    return `<li class="${state}"><span class="dot">${state === 'done' ? '✓' : state === 'fail' ? '!' : i + 1}</span><span>${nice(s.id)}<br><span class="who">${who}</span></span>${q}</li>`;
  }).join('') + `<li class="${['APPROVED', 'PUBLISHED', 'PUBLISHING'].includes(j.status) ? 'done' : j.status === 'AWAITING_OWNER_APPROVAL' ? 'run' : ''}"><span class="dot">★</span><span>You approve<br><span class="who">Publisher uploads</span></span></li>`;

  const p = [], minor = [];
  if (j.status.startsWith('AWAITING_OWNER')) p.push(`<button class="ok" data-act="approve">${j.status === 'AWAITING_OWNER_APPROVAL' ? 'Approve & publish' : 'Approve & continue'}</button>`);
  if (['NEEDS_OWNER', 'FAILED'].includes(j.status)) p.push(`<button data-act="retry">Retry stuck stage</button>`);
  if (/^RUNNING_|^RESUMING$/.test(j.status)) minor.push(`<button data-act="pause" title="Save progress and stop. Safe to turn off the computer.">Pause</button>`);
  if (j.status === 'PAUSED') p.push(`<button class="ok" data-act="unpause" title="Continue from where it paused">Resume</button>`);
  if (/^RUNNING_|^RESUMING$/.test(j.status)) minor.push(`<button data-act="stop" title="Use only if it looks frozen. Then press Retry.">Force stop</button>`);
  if (['APPROVED', 'PUBLISH_FAILED', 'PUBLISHED_PARTIAL'].includes(j.status)) p.push(`<button class="ok" data-act="publish">Publish now</button>`);
  if (j.published) p.push(`<div class="links">${Object.entries(j.published).map(([k, v]) => `<a href="${esc(v.url)}" target="_blank" rel="noopener">${k === 'youtube' ? 'YouTube' : 'Facebook'} ↗</a>`).join('')}</div>`);
  const missingPf = j.status === 'PUBLISHED' ? ['youtube', 'facebook'].filter(k => !j.published?.[k]) : [];
  if (missingPf.length) p.push(`<button class="ok" data-act="publish">Publish to ${missingPf.map(k => k === 'youtube' ? 'YouTube' : 'Facebook').join(' + ')}</button>`);
  if (j.publishSkipped?.length) p.push(`<div class="err">${esc(j.publishSkipped.join(' · '))}</div>`);
  if (j.publishErrors?.length) p.push(`<div class="err">${esc(j.publishErrors.join(' · '))}</div>`);
  if (j.blockedReason && /NEEDS|FAIL/.test(j.status)) p.push(`<div class="err">${esc(j.blockedReason)}</div>`);
  if (minor.length) p.push(`<div class="act-row">${minor.join('')}</div>`);
  if (canBackup(j)) p.push(`<button data-act="backup" title="Upload the final video to Google Drive, then remove this reel from the computer">${backups[j.id] ? `Backing up to Drive… ${bkPct(backups[j.id])}%` : 'Back up to Google Drive'}</button>`);
  if (j.status !== 'PUBLISHING') p.push(`<button class="link danger-link" data-act="delete" title="Delete this reel and its files">${/^RUNNING_|^RESUMING$/.test(j.status) ? 'Stop and delete this reel' : 'Delete this reel'}</button>`);
  $('#primary').innerHTML = p.join('');
  $('#primary').querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
    if (b.dataset.act === 'delete' && !confirm(`Delete "${j.topic || j.id}"?

${/^RUNNING_|^RESUMING$/.test(j.status) ? 'The team will stop working on it. ' : ''}Its video and files move to jobs/.trash on this computer.${j.published ? ' Videos already on YouTube/Facebook stay online; remove them there.' : ''}`)) return;
    if (b.dataset.act === 'backup' && !confirmBackup([j])) return;
    if (['delete', 'backup'].includes(b.dataset.act)) releaseMedia([j.id]);
    b.disabled = true;
    try { const r = await api(`/api/jobs/${j.id}/${b.dataset.act}`, {}); toast(r.result); } catch (e) { toast(e.message); }
    b.disabled = false;
  });
}

// ---------- live progress (so you can see the AI is working) ----------
const fmtDur = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`; };
function renderProgress() {
  const box = $('#progress'), j = selectedJob;
  if (!box || !j || !STATE.stages?.length) { if (box) box.hidden = true; return; }
  const total = jobStages(j).length + 1;                       // + "You approve"
  const finished = ['APPROVED', 'PUBLISHED', 'PUBLISHING'].includes(j.status);
  const running = STATUS_CLASS(j.status) === 'run';
  // a running stage counts as half done, so the bar moves as soon as work starts
  const pct = finished ? 100 : Math.round(((j.done.length + (running && j.stage ? 0.5 : 0)) / total) * 100);
  const stage = STATE.stages.find(s => s.id === j.stage);
  const who = stage ? (STATE.agents.find(a => a.id === stage.agent)?.name || stage.agent) : '';
  let label;
  if (running && stage) label = `${who} is working on ${nice(stage.id).toLowerCase()} · ${fmtDur(Date.now() - new Date(j.stageStartedAt || j.updatedAt))}`;
  else if (running) label = nice(j.status);
  else if (j.status === 'AWAITING_OWNER_APPROVAL') label = 'Ready: waiting for your approval';
  else if (j.status === 'PAUSED') label = 'Paused: press Start to continue';
  else if (j.status.startsWith('AWAITING')) label = 'Paused: waiting for you';
  else if (/FAIL|NEEDS/.test(j.status)) label = 'Stuck: needs you';
  else label = nice(j.status);
  box.hidden = false;
  box.className = `progress${running ? ' run' : ''}`;
  box.querySelector('.bar i').style.width = `${pct}%`;
  $('#pLabel').textContent = label;
  $('#pPct').textContent = `${pct}%`;
  const last = j.log?.[j.log.length - 1] || '';
  $('#pLog').textContent = running && last ? `Latest: ${last.replace(/^\S+\s+(AM|PM)?\s*/, '')}` : '';
  $('#pLog').title = last;
}
setInterval(() => { if (selectedJob && STATUS_CLASS(selectedJob.status) === 'run') renderProgress(); }, 1000);

// ---------- tabs ----------
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.id === `tab-${b.dataset.tab}`));
  if (b.dataset.tab === 'review') openReview();
});

// ---------- chat ----------
let chatMsgs = [], typing = false;
const chatKey = () => selectedJob?.id || '_global';
async function loadChat() { chatMsgs = await api(`/api/chat?job=${encodeURIComponent(chatKey())}`); renderChat(); }
function actionText(a) {
  return a.type === 'revise' ? `Redo from “${nice(a.fromStage)}”` : a.type === 'new_reel' ? `Start a new reel${a.topic ? `: ${a.topic}` : ''}`
    : a.type === 'approve' ? 'Approve this reel' : a.type === 'publish' ? 'Publish to YouTube + Facebook' : a.type === 'retry' ? 'Retry the stuck stage' : a.type;
}
function renderChat() {
  const box = $('#msgs');
  if (!chatMsgs.length && !typing) {
    box.innerHTML = `<div class="empty"><b>Talk to your studio</b>Ask how the reel is going, or tell the team what to change. I'll suggest the fix, and you confirm it.</div>`;
  } else {
    box.innerHTML = chatMsgs.map(m => {
      if (m.role === 'system') return `<div class="msg system"><div class="bub">${esc(m.text)}</div></div>`;
      const a = m.action ? `<div class="action ${m.actionState}"><div class="t">${esc(actionText(m.action))}</div>${m.action.note ? `<div class="n">${esc(m.action.note)}</div>` : ''}
        ${m.actionState === 'proposed' ? `<div class="b"><button class="ok" data-confirm="${m.id}">Confirm</button><button data-dismiss="${m.id}">Dismiss</button></div>` : `<div class="n muted">${m.actionState}</div>`}</div>` : '';
      return `<div class="msg ${m.role}"><div class="av">${m.role === 'owner' ? 'You' : 'EP'}</div><div class="bub">${esc(m.text)}${a}${m.engine ? `<span class="eng">${esc(m.engine)}</span>` : ''}</div></div>`;
    }).join('') + (typing ? `<div class="msg"><div class="av">EP</div><div class="bub typing"><span></span><span></span><span></span></div></div>` : '');
  }
  box.querySelectorAll('[data-confirm],[data-dismiss]').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try { await api('/api/chat/act', { jobId: chatKey(), msgId: b.dataset.confirm || b.dataset.dismiss, decision: b.dataset.confirm ? 'confirm' : 'dismiss' }); } catch (e) { toast(e.message); }
    loadChat();
  });
  box.scrollTop = box.scrollHeight;
  renderChips();
}
function renderChips() {
  const j = selectedJob, s = j?.status || '';
  const chips = !j ? ['Start a reel about a science myth', 'What can you make?']
    : s === 'AWAITING_OWNER_APPROVAL' ? ['Summarise this reel', 'Make the hook punchier', 'Voice is too fast', 'Looks good, approve it']
    : /NEEDS|FAIL/.test(s) ? ['Why did it get stuck?', 'Try again'] : s.startsWith('PUBLISH') ? ['Where is it posted?']
    : ['How is it going?', 'What did QA say?', 'How much has it cost?'];
  $('#chips').innerHTML = chips.map(c => `<button>${esc(c)}</button>`).join('');
  $('#chips').querySelectorAll('button').forEach(b => b.onclick = () => sendChat(b.textContent));
}
async function sendChat(text) {
  text = text.trim(); if (!text || typing) return;
  chatMsgs.push({ role: 'owner', text }); typing = true; renderChat();
  $('#chatIn').value = ''; autosize();
  try { await api('/api/chat', { jobId: selectedJob?.id, message: text }); } catch (e) { toast(e.message); }
  typing = false; loadChat();
}
function sysMsg(text) { chatMsgs.push({ role: 'system', text }); renderChat(); }
const autosize = () => { const t = $('#chatIn'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 140) + 'px'; };
$('#chatIn').addEventListener('input', autosize);
$('#chatIn').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat($('#chatIn').value); } });
$('#chatForm').onsubmit = (e) => { e.preventDefault(); sendChat($('#chatIn').value); };

// ---------- review ----------
async function openReview() {
  const j = selectedJob, body = $('#reviewBody'); if (!j) { body.innerHTML = '<p class="empty-s">No reels yet.</p>'; return; }
  const files = await api(`/api/jobs/${j.id}/files`);
  const url = (f) => `/files/${j.id}/${f}`;
  const text = async (f) => files.includes(f) ? esc(await (await fetch(url(f))).text()) : null;
  const parts = [];
  if (files.includes('final/reel.mp4')) parts.push(`<video src="${url('final/reel.mp4')}" controls playsinline preload="metadata"></video>`);
  else parts.push('<p class="muted">The video appears here when the editor finishes.</p>');
  for (const [f, t] of [['final/post_youtube.md', 'YouTube post'], ['final/post_facebook.md', 'Facebook post'], ['script.md', 'Script']]) { const x = await text(f); if (x) parts.push(`<details ${f.includes('youtube') ? 'open' : ''}><summary>${t}</summary><pre>${x}</pre></details>`); }
  const imgs = files.filter(f => /^(scenes\/sheet.*|final\/thumbnail.*)\.(png|jpg)$/.test(f));
  if (imgs.length) parts.push(`<h4>Thumbnails & scene sheets</h4><div class="grid">${imgs.map(f => `<a href="${url(f)}" target="_blank"><img src="${url(f)}" loading="lazy"></a>`).join('')}</div>`);
  if (files.includes('audio/narration.mp3')) parts.push(`<h4>Narration</h4><audio src="${url('audio/narration.mp3')}" controls style="width:100%"></audio>`);
  const qa = files.filter(f => /^qa\/\w+(\.tech)?\.json$/.test(f));
  if (qa.length) { parts.push('<h4>QA reports</h4>'); for (const f of qa) parts.push(`<details><summary>${f.slice(3)}</summary><pre>${await text(f)}</pre></details>`); }
  const route = await text('route.json'); if (route) parts.push(`<details><summary>Format decision</summary><pre>${route}</pre></details>`);
  body.innerHTML = parts.join(''); body.classList.remove('muted');
}

// ---------- activity ----------
function feed(agentId, text) {
  const a = STATE.agents.find(x => x.id === agentId);
  const li = document.createElement('li'); li.style.setProperty('--c', a?.color || '#8B5CF6');
  li.innerHTML = `<b>${esc(a?.name || agentId)}</b> ${esc(text)}`;
  $('#feed').prepend(li); while ($('#feed').children.length > 200) $('#feed').lastChild.remove();
}

// ---------- top bar ----------
function selectJob(id) {
  selectedJob = STATE.jobs.find(j => j.id === id) || selectedJob;
  closePicker(); renderJob(); loadChat(); if ($('#tab-review').classList.contains('on')) openReview();
}
// ---------- reel picker (cards instead of a plain dropdown) ----------
let pickFilter = 'all';
const jobGroup = (j) => { const c = STATUS_CLASS(j.status); return c === 'run' ? 'run' : c === 'good' ? 'good' : (c === 'wait' || c === 'bad' || j.status === 'PUBLISHED_PARTIAL') ? 'you' : 'other'; };
const jobPct = (j) => ['APPROVED', 'PUBLISHED', 'PUBLISHING', 'PUBLISHED_PARTIAL'].includes(j.status) ? 100 : Math.round(((j.done?.length || 0) / ((jobStages(j).length || 7) + 1)) * 100);
const ago = (iso) => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
const thumb = (j, cls) => `<span class="rp-thumb ${cls || ''}"><b>${esc(((j.topic || '?').trim()[0] || '?').toUpperCase())}</b><img src="/files/${encodeURIComponent(j.id)}/final/thumbnail.png" alt="" loading="lazy" onerror="this.remove()"></span>`;
function renderPicker() {
  const j = selectedJob, btn = $('#jobBtn');
  btn.innerHTML = j ? `${thumb(j, 'sm')}<span class="rp-cur-text"><span class="rp-cur-title">${esc(j.topic || 'Picking a topic…')}</span>
      <span class="rp-cur-sub"><span class="pill ${STATUS_CLASS(j.status)}">${nice(j.status)}</span>${j.dryRun ? '<span class="rp-demo">demo</span>' : ''}<span class="muted">${STATE.jobs.length} reels</span></span></span><span class="rp-caret">▾</span>`
    : '<span class="rp-cur-text"><span class="rp-cur-title">No reels yet</span><span class="rp-cur-sub muted">Press + New reel</span></span>';
  if (!$('#jobMenu').classList.contains('hidden')) renderPickList();
}
function renderPickList() {
  const q = $('#rpSearch').value.trim().toLowerCase();
  const counts = { all: STATE.jobs.length, run: 0, you: 0, good: 0 };
  STATE.jobs.forEach(j => { const g = jobGroup(j); if (g in counts) counts[g]++; });
  document.querySelectorAll('.rp-filters [data-f]').forEach(b => { b.classList.toggle('on', b.dataset.f === pickFilter); b.dataset.n = counts[b.dataset.f] || 0; });
  const list = STATE.jobs.filter(j => (pickFilter === 'all' || jobGroup(j) === pickFilter) && (!q || `${j.topic} ${j.id} ${j.status}`.toLowerCase().includes(q)));
  $('#rpList').innerHTML = list.length ? list.map(j => { const pct = jobPct(j), g = jobGroup(j);
    return `<div class="rp-row${picked.has(j.id) ? ' picked' : ''}"><label class="rp-check" title="Select"><input type="checkbox" data-pick="${esc(j.id)}"${picked.has(j.id) ? ' checked' : ''}></label><button class="rp-item${j.id === selectedJob?.id ? ' sel' : ''}" role="option" data-id="${esc(j.id)}">
      ${thumb(j)}
      <span class="rp-body">
        <span class="rp-title">${esc(j.topic || 'Picking a topic…')}</span>
        <span class="rp-meta"><span class="pill ${STATUS_CLASS(j.status)}">${nice(j.status)}</span>${j.dryRun ? '<span class="rp-demo">demo</span>' : ''}<span class="muted">${ago(j.createdAt)}</span>${j.published?.youtube ? '<span class="rp-pf yt" title="On YouTube">YT</span>' : ''}${j.published?.facebook ? '<span class="rp-pf fb" title="On Facebook">FB</span>' : ''}</span>
        <span class="rp-bar ${g}"><i style="width:${pct}%"></i></span>
      </span></button>${backups[j.id] ? `<span class="rp-busy" title="Backing up to Google Drive">☁ ${backups[j.id].state === 'uploading' ? bkPct(backups[j.id]) + '%' : backups[j.id].state === 'queued' ? 'waiting' : '…'}</span>` : canBackup(j) ? `<button class="rp-backup" data-backup="${esc(j.id)}" title="Back up to Google Drive, then remove from this computer">☁ Backup</button>` : ''}</div>`; }).join('')
    : `<div class="rp-empty muted">${STATE.jobs.length ? 'No reels match.' : 'No reels yet. Press + New reel.'}</div>`;
  $('#rpList').querySelectorAll('.rp-item').forEach(b => b.onclick = () => selectJob(b.dataset.id));
  $('#rpList').querySelectorAll('[data-pick]').forEach(c => c.onchange = () => { c.checked ? picked.add(c.dataset.pick) : picked.delete(c.dataset.pick); renderPickList(); });
  $('#rpList').querySelectorAll('[data-backup]').forEach(b => b.onclick = () => bulk('backup', [b.dataset.backup]));
  // select-all bar (acts on the reels currently shown by the search/filter)
  for (const id of [...picked]) if (!STATE.jobs.some(j => j.id === id)) picked.delete(id);
  const shown = list.map(j => j.id), all = $('#rpAll');
  all.checked = shown.length > 0 && shown.every(id => picked.has(id)); all.indeterminate = !all.checked && shown.some(id => picked.has(id));
  all.disabled = !shown.length;
  $('#rpAllLabel').textContent = picked.size ? `${picked.size} selected` : 'Select all';
  $('#rpBulkBackup').disabled = $('#rpBulkDelete').disabled = !picked.size;
  $('#rpBulkBackup').textContent = `☁ Back up${picked.size ? ` (${picked.size})` : ''}`;
  $('#rpBulkDelete').textContent = `Delete${picked.size ? ` (${picked.size})` : ''}`;
  all.onchange = () => { shown.forEach(id => all.checked ? picked.add(id) : picked.delete(id)); renderPickList(); };
}
async function bulk(action, ids) {
  const list = ids.map(id => STATE.jobs.find(j => j.id === id)).filter(Boolean);
  if (!list.length) return;
  if (action === 'backup' && !confirmBackup(list)) return;
  if (action === 'delete') {
    const live = list.filter(j => /^RUNNING_|^RESUMING$/.test(j.status)).length, pub = list.filter(j => j.published).length;
    if (!confirm(`Delete ${list.length === 1 ? `"${list[0].topic || list[0].id}"` : `${list.length} reels`}?

${live ? `${live} still running; the team will stop working on ${live === 1 ? 'it' : 'them'}. ` : ''}Videos and files move to jobs/.trash on this computer.${pub ? ' Videos already on YouTube/Facebook stay online; remove them there.' : ''}`)) return;
  }
  releaseMedia(ids);
  const msg = (text, bad) => { const el = $('#rpMsg'); el.textContent = text; el.className = `rp-msg${bad ? ' bad' : ''}`; el.hidden = false; clearTimeout(msg.t); msg.t = setTimeout(() => { el.hidden = true; }, 12000); };
  msg(action === 'delete' ? 'Deleting…' : 'Starting backup…');
  try { const r = await api('/api/jobs/bulk', { action, ids }); r.done.forEach(id => picked.delete(id)); toast(r.result); msg(r.result, r.failed?.length > 0); }
  catch (e) { toast(e.message); msg(`Did not work: ${e.message === 'not found' ? 'the studio is running an old version. Close and reopen AI Reel Studio, then try again.' : e.message}`, true); }
  renderPickList();
}
$('#rpBulkBackup').onclick = () => bulk('backup', [...picked]);
$('#rpBulkDelete').onclick = () => bulk('delete', [...picked]);
function openPicker() { $('#jobMenu').classList.remove('hidden'); $('#jobBtn').setAttribute('aria-expanded', 'true'); $('#rpSearch').value = ''; renderPickList(); setTimeout(() => $('#rpSearch').focus(), 0); }
function closePicker() { $('#jobMenu').classList.add('hidden'); $('#jobBtn').setAttribute('aria-expanded', 'false'); }
$('#jobBtn').onclick = (e) => { e.stopPropagation(); $('#jobMenu').classList.contains('hidden') ? openPicker() : closePicker(); };
$('#jobMenu').onclick = (e) => e.stopPropagation();
document.addEventListener('click', closePicker);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePicker(); });
$('#rpSearch').oninput = renderPickList;
$('#rpSearch').onkeydown = (e) => { if (e.key === 'Enter') { const f = $('#rpList .rp-item'); if (f) selectJob(f.dataset.id); } };
document.querySelectorAll('.rp-filters [data-f]').forEach(b => b.onclick = () => { pickFilter = b.dataset.f; renderPickList(); });
$('#newBtn').onclick = () => { $('#newPop').classList.toggle('hidden'); $('#topic').focus(); };
$('#start').onclick = async () => { await api('/api/jobs', { topic: $('#topic').value.trim() }).catch(e => toast(e.message)); $('#newPop').classList.add('hidden'); selectedJob = null; };
$('#logout').onclick = async () => { await api('/api/logout', {}).catch(() => {}); location.reload(); };

// ---------------- boot + live events ----------------
STATE = await api('/api/state');
if (STATE.config.login) $('#logout').classList.remove('hidden');
buildOffice(STATE);
life = createLife({ scene, rooms, agents, goTo, say, box, at, mat, shade, label, ROOM, sun, hemi, people: STATE.people, tz: STATE.config.timezone });
STATE.agents.forEach(buildAgent);
const peopleUI = initPeopleUI({ STATE, agents, life, api, camera, controls, renderer, scene, flyTo, md, say });
initShell({ STATE, api, md, people: peopleUI,
  hooks: { openInsights, openSettings, openReels: () => { renderJob(); if ($('#tab-review').classList.contains('on')) openReview(); } },
  setSceneVisible: (v) => { sceneVisible = v; document.body.classList.toggle('scene-off', !v); if (v) resize(); } });
renderJob(); loadChat();

if (location.search.includes('snapshot')) {
  const tb = new URLSearchParams(location.search).get('tab'); if (tb) setTimeout(() => document.querySelector(`.tabs [data-tab=${tb}]`)?.click(), 300);
  const az = +(new URLSearchParams(location.search).get('az') || 0) * Math.PI / 180;
  camera.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), az); for (let i = 0; i < 60; i++) updateCutaway(1);
  ['researcher', 'scriptwriter', 'voice_artist'].forEach(id => setAgent(id, 'working', { task: 'Working on today\'s reel' }));
}
const es = location.search.includes('snapshot') ? {} : new EventSource('/api/stream');
es.onmessage = (m) => {
  const ev = JSON.parse(m.data);
  if (ev.type === 'job') {
    const i = STATE.jobs.findIndex(j => j.id === ev.job.id);
    if (i >= 0) STATE.jobs[i] = ev.job; else STATE.jobs.unshift(ev.job);
    const switched = !selectedJob || i < 0;
    if (switched || selectedJob.id === ev.job.id) selectedJob = ev.job;
    renderJob(); if (switched) loadChat();
  } else if (ev.type === 'job-deleted') {
    STATE.jobs = STATE.jobs.filter(j => j.id !== ev.id);
    if (selectedJob?.id === ev.id) { selectedJob = STATE.jobs[0] || null; renderJob(); loadChat(); if ($('#tab-review').classList.contains('on')) openReview(); } else renderJob();
  } else if (ev.type === 'backup') {
    onBackup(ev.item);
    if (!$('#jobMenu').classList.contains('hidden')) renderPickList();
    if (selectedJob?.id === ev.item.id) renderJob();
  } else if (ev.type === 'agent') { setAgent(ev.agent, ev.state, ev); if (ev.state === 'working') feed(ev.agent, `started: ${ev.task}`); }
  else if (ev.type === 'activity') { const a = agents[ev.agent]; if (a) say(a, ev.text.slice(0, 110), '', 8000); feed(ev.agent, ev.text); }
  else if (ev.type === 'handoff') handoff(ev.from, ev.to);
  else if (ev.type === 'person' || ev.type === 'task' || ev.type === 'career') peopleUI.onEvent(ev);
  else if (ev.type === 'frontdesk') dispatchEvent(new CustomEvent('frontdesk', { detail: ev }));
  else if (ev.type === 'qa') feed('qa', `${ev.gate} → ${ev.verdict} (${ev.score}/10)${ev.fixes?.length ? ': ' + ev.fixes.join('; ') : ''}`);
  else if (ev.type === 'chat' && ev.jobId === chatKey() && !ev.typing && !typing) loadChat();
};

// ---------------- settings: YouTube + Facebook credentials ----------------
let SET = null;
function sMsg(text, ok = true) { const m = $('#settingsMsg'); m.textContent = text; m.className = `smsg ${ok ? 'ok' : 'err'}`; }
const secretPh = (has) => has ? 'Saved ✓ (type to replace)' : '';
// ---- live connection indicators (top bar + Settings) ----
function connPill(svc, connected, label) {
  const c = CONN?.[svc];
  if (!connected) return '<span class="status"><span class="cdot"></span>Not connected</span>';
  if (CONN_BUSY || !c) return `<span class="status"><span class="cdot wait"></span>${label}</span>`;
  return c.ok ? `<span class="status on"><span class="cdot ok"></span>${label}</span>` : '<span class="status bad"><span class="cdot bad"></span>Connection broken</span>';
}
let CONN = null;            // { youtube: {ok, detail}, facebook: {ok, detail}, checkedAt } from a real API check
let CONN_BUSY = false;
function connLine(k) {
  if (CONN_BUSY) return '<div class="livecheck muted"><span class="cdot wait"></span> Checking with ' + (k === 'youtube' ? 'YouTube' : 'Facebook') + '…</div>';
  const c = CONN?.[k]; if (!c) return '';
  const when = CONN.checkedAt ? new Date(CONN.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  return c.ok ? `<div class="livecheck ok">✔ Working: verified live as "${esc(c.detail)}" at ${when}</div>`
    : c.detail === 'not connected' ? '' : `<div class="livecheck bad">✖ Not working: ${esc(c.detail)} (checked ${when}). Try Reconnect.</div>`;
}
function paintConn() {
  for (const [k, id, name] of [['youtube', 'ytDot', 'YouTube'], ['facebook', 'fbDot', 'Facebook']]) {
    const d = $('#' + id); if (!d) continue; const c = CONN?.[k];
    d.className = 'cdot ' + (CONN_BUSY ? 'wait' : !c ? '' : c.ok ? 'ok' : c.detail === 'not connected' ? '' : 'bad');
    d.title = CONN_BUSY ? `${name}: checking…` : !c ? `${name}: unknown` : c.ok ? `${name}: working (${c.detail})` : `${name}: ${c.detail}`;
  }
  if (SET && $('#ytPill')) {   // update only the status bits so typed fields are not wiped
    $('#ytPill').innerHTML = connPill('youtube', SET.youtube.connected, `Connected: ${esc(SET.youtube.channel)}`);
    $('#fbPill').innerHTML = connPill('facebook', SET.facebook.connected, `Connected: ${esc(SET.facebook.page || SET.facebook.pageId)}`);
    $('#ytLive').innerHTML = SET.youtube.connected ? connLine('youtube') : '';
    $('#fbLive').innerHTML = SET.facebook.connected ? connLine('facebook') : '';
  }
}
async function checkConnections(fresh = false) {
  CONN_BUSY = true; paintConn();
  try { CONN = await api('/api/connections' + (fresh ? '?fresh=1' : '')); } catch { /* keep last result */ }
  CONN_BUSY = false; paintConn();
}
$('#connBtn').onclick = () => checkConnections(true);
checkConnections();
setInterval(() => checkConnections(), 10 * 60_000);

function renderSettings() {
  const y = SET.youtube, f = SET.facebook;
  const pill = connPill;
  $('#settingsBody').innerHTML = `
  <section class="svc yt">
    <div class="svc-head"><span class="svc-ico">▶</span><h3>YouTube</h3>
      <span id="ytPill" class="pillbox">${pill('youtube', y.connected, `Connected: ${esc(y.channel)}`)}</span></div>
    <div id="ytLive">${y.connected ? connLine('youtube') : ''}</div>
    <div class="fields">
      <div class="field"><label>Client ID</label><input id="YT_CLIENT_ID" value="${esc(y.clientId)}" placeholder="…apps.googleusercontent.com" autocomplete="off"></div>
      <div class="field"><label>Client secret</label><input id="YT_CLIENT_SECRET" type="password" placeholder="${secretPh(y.hasSecret)}" autocomplete="new-password"></div>
      <div class="field wide"><label>Authorized redirect URI (add this in Google Cloud)</label>
        <div class="copy"><input id="redir" value="${esc(SET.redirectUri)}" readonly><button data-copy>Copy</button></div>
        <small>Create the OAuth client as <b>Web application</b> and paste this under "Authorized redirect URIs". When you host online, add your https address too.</small></div>
      <div class="field"><label>Privacy of uploads</label><select id="ytPrivacy">${['public', 'unlisted', 'private'].map(p => `<option ${y.privacy === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
      <div class="field"><label>&nbsp;</label><label class="toggle"><input type="checkbox" id="ytEnabled" ${y.enabled ? 'checked' : ''}> Upload to YouTube</label></div>
    </div>
    <div class="btns"><button class="primary" data-save="youtube">Save</button><button class="ok" id="ytConnect">${y.connected ? 'Reconnect' : 'Connect YouTube'}</button>
      ${y.connected ? '<button data-disc="youtube">Disconnect</button>' : ''}</div>
    <details class="howto"><summary>How to get these</summary><ol>
      <li>console.cloud.google.com → new project → enable <b>YouTube Data API v3</b> and <b>YouTube Analytics API</b>.</li>
      <li>OAuth consent screen: External, add yourself as a test user, then <b>Publish app</b> (stops weekly sign-outs).</li>
      <li>Credentials → Create OAuth client ID → <b>Web application</b> → add the redirect URI above → copy the ID and secret here.</li>
      <li>Save, then Connect YouTube, pick your channel and click Allow. On "Google hasn't verified this app": Advanced → continue (it is your own app).</li></ol></details>
  </section>

  <section class="svc fb">
    <div class="svc-head"><span class="svc-ico">f</span><h3>Facebook Page</h3>
      <span id="fbPill" class="pillbox">${pill('facebook', f.connected, `Connected: ${esc(f.page || f.pageId)}`)}</span></div>
    <div id="fbLive">${f.connected ? connLine('facebook') : ''}</div>
    <div class="fields">
      <div class="field"><label>App ID</label><input id="FB_APP_ID" value="${esc(f.appId)}" autocomplete="off"></div>
      <div class="field"><label>App secret</label><input id="FB_APP_SECRET" type="password" placeholder="${secretPh(f.hasSecret)}" autocomplete="new-password"></div>
      <div class="field"><label>Page ID <span class="muted">(optional if you have one Page)</span></label><input id="FB_PAGE_ID" value="${esc(f.pageId)}" inputmode="numeric" autocomplete="off"></div>
      <div class="field"><label>User access token <span class="muted">(short-lived is fine)</span></label><input id="FB_USER_TOKEN" type="password" placeholder="${secretPh(f.hasUserToken)}" autocomplete="new-password"></div>
      <div class="field wide"><label class="toggle"><input type="checkbox" id="fbEnabled" ${f.enabled ? 'checked' : ''}> Upload to my Facebook Page as a Reel</label></div>
    </div>
    <div class="btns"><button class="primary" data-save="facebook">Save</button><button class="ok" id="fbConnect">${f.connected ? 'Reconnect' : 'Connect Facebook'}</button>
      ${f.connected ? '<button data-disc="facebook">Disconnect</button>' : ''}</div>
    <div id="fbPages" class="pages"></div>
    <details class="howto"><summary>How to get these</summary><ol>
      <li>developers.facebook.com/apps → Create app (Business). Settings → Basic: copy the App ID and App secret.</li>
      <li>Graph API Explorer → your app → Get User Access Token with <b>pages_show_list, pages_read_engagement, pages_manage_posts, read_insights</b> (and publish_video if offered) → pick your Page.</li>
      <li>Paste the token here, Save, then Connect Facebook. The studio swaps it for a long-lived Page token and deletes the short one.</li></ol></details>
  </section>

  <section class="svc pub">
    <div class="svc-head"><span class="svc-ico">📈</span><h3>Growth &amp; autopilot</h3>
      <span class="status ${SET.autopilot ? 'on' : ''}">${SET.autopilot ? 'Autopilot on' : 'Autopilot off'}</span></div>
    <div class="fields">
      <div class="field wide"><label>Your niche keywords <span class="muted">(comma separated, max 5)</span></label><input id="niche" value="${esc(SET.niche)}" placeholder="science facts, food myths, tech explained"></div>
      <div class="field"><label>Audience country <span class="muted">(2 letters, optional)</span></label><input id="region" value="${esc(SET.region)}" placeholder="PH" maxlength="2"></div>
      <div class="field"><label>&nbsp;</label><label class="toggle"><input type="checkbox" id="autopilot" ${SET.autopilot ? 'checked' : ''}> Autopilot: analyse + make a reel every day</label></div>
      <div class="field"><label>Analyse at</label><input id="analyzeTime" type="time" value="${esc(SET.analyzeTime)}"></div>
      <div class="field"><label>Start the daily reel at</label><input id="dailyRunTime" type="time" value="${esc(SET.dailyRunTime)}"></div>
    </div>
    <small class="muted">Autopilot makes real reels and uses Claude or Codex for the script, scenes and QA (free models do the rest). Every reel still waits for your approval before it is published.</small>
    <div class="btns"><button class="primary" data-save="growth">Save</button></div>
  </section>

  <section class="svc pub">
    <div class="svc-head"><span class="svc-ico">★</span><h3>Publishing</h3></div>
    <label class="toggle"><input type="checkbox" id="onApprove" ${SET.onApprove ? 'checked' : ''}> Publish automatically when I click "Approve &amp; publish"</label>
    <div class="btns"><button class="primary" data-save="publishing">Save</button><button id="testConn">Test connections</button></div>
    <div id="testOut" class="muted" style="margin-top:8px;font-size:13px"></div>
  </section>`;

  const payload = () => {
    const b = { youtube: { enabled: $('#ytEnabled').checked, privacy: $('#ytPrivacy').value }, facebook: { enabled: $('#fbEnabled').checked }, onApprove: $('#onApprove').checked,
      niche: $('#niche').value, region: $('#region').value.trim(), autopilot: $('#autopilot').checked, analyzeTime: $('#analyzeTime').value, dailyRunTime: $('#dailyRunTime').value };
    for (const k of ['YT_CLIENT_ID', 'YT_CLIENT_SECRET', 'FB_APP_ID', 'FB_APP_SECRET', 'FB_PAGE_ID', 'FB_USER_TOKEN']) { const v = $('#' + k).value.trim(); if (v) b[k] = v; }
    return b;
  };
  const save = async () => { SET = await api('/api/settings', payload()); };
  $('#settingsBody').querySelectorAll('[data-save]').forEach(b => b.onclick = async () => {
    try { await save(); renderSettings(); sMsg('Saved.'); } catch (e) { sMsg(e.message, false); } });
  $('#settingsBody').querySelector('[data-copy]').onclick = () => { navigator.clipboard?.writeText(SET.redirectUri); sMsg('Redirect URI copied.'); };
  $('#ytConnect').onclick = async () => {
    try { await save(); const { url } = await api('/api/settings/youtube/connect', {}); location.href = url; } catch (e) { renderSettings(); sMsg(e.message, false); } };
  const fbConnect = async (pageId) => {
    try {
      await save(); const r = await api('/api/settings/facebook/connect', { pageId });
      if (r.choose) {
        $('#fbPages').innerHTML = '<small class="muted">Pick your Page:</small>' + r.choose.map(p => `<button data-page="${esc(p.id)}">${esc(p.name)} <span class="muted">${esc(p.id)}</span></button>`).join('');
        $('#fbPages').querySelectorAll('[data-page]').forEach(b => b.onclick = () => fbConnect(b.dataset.page)); return;
      }
      SET = await api('/api/settings'); renderSettings(); sMsg(`Facebook connected to "${r.page}".`); checkConnections(true);
    } catch (e) { sMsg(e.message, false); }
  };
  $('#fbConnect').onclick = () => fbConnect();
  $('#settingsBody').querySelectorAll('[data-disc]').forEach(b => b.onclick = async () => {
    SET = await api('/api/settings/disconnect', { service: b.dataset.disc }); renderSettings(); sMsg(`${b.dataset.disc} disconnected.`); checkConnections(true); });
  $('#testConn').onclick = async () => {
    $('#testOut').textContent = 'Testing…';
    const r = await api('/api/settings/test', {}).catch(e => ({ error: e.message }));
    if (!r.error) { CONN = r; paintConn(); }
    $('#testOut').innerHTML = r.error ? esc(r.error) : ['youtube', 'facebook'].map(k => `${r[k].ok ? '✅' : '⚠️'} ${k === 'youtube' ? 'YouTube' : 'Facebook'}: ${esc(r[k].detail)}`).join('<br>');
  };
}
async function openSettings(msg) {
  SET = await api('/api/settings'); renderSettings();
  $('#settingsMsg').classList.add('hidden'); if (msg) sMsg(msg.text, msg.ok);
  if (msg && document.body.dataset.page !== 'settings') window.officeGo?.('settings', true, true);   // after OAuth: show the page without re-rendering
  checkConnections(!!msg);   // after the YouTube OAuth redirect (msg set) force a fresh check
}
{ // back from Google sign-in
  const s = new URLSearchParams(location.search).get('settings');
  if (s) {
    history.replaceState(null, '', '/');
    const [kind, ...rest] = s.split(':'), detail = rest.join(':');
    openSettings(kind === 'youtube-ok' ? { text: `YouTube connected to "${detail}".`, ok: true } : { text: `YouTube sign-in failed: ${detail}`, ok: false });
  }
}

// ---------------- insights (Analytics Lab) ----------------
const fmt = (n) => n == null ? '—' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n);
function md(text) {   // tiny, safe markdown: ## headings, - bullets, **bold**
  const lines = esc(text || '').split('\n'); let out = '', inList = false;
  for (const l of lines) {
    const b = l.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    if (/^#{1,3}\s/.test(l)) { if (inList) { out += '</ul>'; inList = false; } out += `<h2>${b.replace(/^#+\s/, '')}</h2>`; }
    else if (/^\s*([-*]|\d+\.)\s/.test(l)) { if (!inList) { out += '<ul>'; inList = true; } out += `<li>${b.replace(/^\s*([-*]|\d+\.)\s/, '')}</li>`; }
    else if (l.trim()) { if (inList) { out += '</ul>'; inList = false; } out += `<p>${b}</p>`; }
  }
  return `<div class="md">${out}${inList ? '</ul>' : ''}</div>`;
}
async function openInsights() {
  const box = $('#insightsBody');
  let d; try { d = await api('/api/insights'); } catch (e) { box.textContent = e.message; return; }
  const st = d.status?.status, busy = st === 'COLLECTING' || st === 'ANALYSING';
  const parts = [`<div class="ins-head"><h3>Analytics Lab</h3><span class="muted" style="font-size:12px">${d.id ? `last run ${d.id.replace(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})$/, '$1-$2-$3 $4:$5')}` : 'never run'}${st ? ` · ${nice(st)}` : ''}</span><span class="sp"></span>
    <button class="primary" id="runInsights" ${busy ? 'disabled' : ''}>${busy ? 'Analysing…' : 'Analyse now'}</button></div>`];
  if (!d.niche.length) parts.push(`<div class="notes">Tip: set your niche keywords in ⚙ Settings → Growth (e.g. "science facts, food myths") so the Analyst tracks what is trending for you.</div>`);
  if (d.notes?.length) parts.push(`<details class="notes"><summary>${d.notes.length} data warning${d.notes.length > 1 ? "s" : ""} (e.g. missing Facebook permissions)</summary>${d.notes.map(esc).join("<br>")}</details>`);
  if (d.kpis) parts.push(`<div class="kpis">
    <div class="kpi"><b>${fmt(d.kpis.subscribers)}</b><span>Subscribers</span></div>
    <div class="kpi"><b>${fmt(d.kpis.views28d)}</b><span>Views · 28 days</span></div>
    <div class="kpi"><b>${d.kpis.subs28d == null ? '—' : '+' + fmt(d.kpis.subs28d)}</b><span>New subs · 28 days</span></div>
    <div class="kpi"><b>${d.kpis.avgViewPct == null ? '—' : d.kpis.avgViewPct + '%'}</b><span>Avg. viewed</span></div></div>`);
  parts.push(`<div class="ins-sub"><h4>Next reels the Analyst recommends <span class="muted">(${d.ideas?.length || 0})</span></h4>
    <button id="runCheck" class="ghost" title="Content Checker: compare ideas with what is already on your channel">🔎 Check my channel</button></div>`);
  if (d.ideas?.length) d.ideas.forEach((i) => parts.push(`<div class="idea" data-idea="${esc(i.id)}">
      <div class="row" style="margin:0"><span class="t">${esc(i.title || i.topic)}</span><span class="prio">${'★'.repeat(Math.max(1, Math.min(5, i.priority || 3)))}</span>
        <button class="x" data-act="reject" title="Reject this idea">✕</button></div>
      ${i.hook ? `<div class="hook">“${esc(i.hook)}”</div>` : ''}<div class="why">${esc(i.why || i.angle || '')}</div>
      ${i.evidence ? `<div class="ev">Evidence: ${esc(i.evidence)}</div>` : ''}
      <div class="row">${i.format ? `<span class="chip">${esc(i.format)}</span>` : ''}${i.runs?.length > 1 ? `<span class="chip seen">suggested ${i.runs.length}×</span>` : ''}
        ${i.checkedAt ? '<span class="chip ok-chip" title="Content Checker: not on your channel yet">✓ new for you</span>' : ''}<span class="sp" style="flex:1"></span>
        <button data-act="queue">Add to queue</button><button class="ok" data-act="make">Make it now</button></div></div>`));
  else parts.push('<p class="muted" style="font-size:13px">No open ideas. Press Analyse now for fresh ones.</p>');
  if (d.hidden?.length) parts.push(`<details class="hiddenideas"><summary>🔎 Content Checker hid ${d.hidden.length} idea${d.hidden.length > 1 ? 's' : ''} already on your account</summary>
    ${d.hidden.map(h => `<div class="hid" data-idea="${esc(h.id)}"><div><b>${esc(h.title)}</b><br><span class="muted">matches ${esc(h.duplicateOf?.platform || '')}: ${h.duplicateOf?.url ? `<a href="${esc(h.duplicateOf.url)}" target="_blank" rel="noopener">${esc(h.duplicateOf.title)}</a>` : esc(h.duplicateOf?.title || '')}</span></div>
      <button data-act="restore">Show anyway</button></div>`).join('')}</details>`);
  if (d.report) parts.push(`<h4>Report</h4>${md(d.report)}`);
  if (d.videos?.length) parts.push(`<h4>Your videos</h4><table class="tbl"><tr><th>Video</th><th>Views</th><th>/day</th><th>Viewed</th><th>Subs</th></tr>${d.videos.map(v =>
    `<tr><td><a href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.title.slice(0, 48))}</a></td><td>${fmt(v.views)}</td><td>${fmt(v.viewsPerDay)}</td><td>${v.avgViewPct ? v.avgViewPct.toFixed(0) + '%' : '—'}</td><td>${v.subsGained ?? '—'}</td></tr>`).join('')}</table>`);
  if (d.trends?.length) parts.push(`<h4>Rising in your niche (7 days)</h4>${d.trends.map(t => `<div class="trend"><b>${esc(t.keyword)}</b>${t.videos.map(v =>
    `<div>↗ <a href="${esc(v.url)}" target="_blank" rel="noopener">${esc(v.title.slice(0, 60))}</a> <span class="muted">${esc(v.channel)} · ${fmt(v.viewsPerDay)}/day</span></div>`).join('')}</div>`).join('')}`);
  if (d.queue?.length) parts.push(`<h4>Your topic queue</h4>${d.queue.map(q => `<div class="trend">• ${esc(q)}</div>`).join('')}`);
  if (!d.id && !busy) parts.push(`<div class="empty"><b>No analysis yet</b>Connect YouTube/Facebook in Settings, then press Analyse now. With no data yet, the Analyst researches what is trending in your niche.</div>`);
  box.innerHTML = parts.join('');
  $('#runInsights').onclick = async () => { await api('/api/insights/run', {}).catch(e => toast(e.message)); setTimeout(openInsights, 800); };
  $('#runCheck').onclick = async (e) => { e.target.disabled = true; e.target.textContent = 'Checking…'; await api('/api/insights/check', {}).catch(er => toast(er.message)); };
  box.querySelectorAll('[data-idea] [data-act]').forEach(b => b.onclick = async () => {
    const card = b.closest('[data-idea]'), act = b.dataset.act;
    card.querySelectorAll('button').forEach(x => x.disabled = true);
    try {
      await api('/api/insights/idea', { id: card.dataset.idea, action: act });
      if (act === 'make') selectedJob = null;
      card.classList.add(act === 'reject' ? 'out-left' : 'out-right');           // stays until YOU act on it
      setTimeout(openInsights, 320);
    } catch (e) { toast(e.message); card.querySelectorAll('button').forEach(x => x.disabled = false); }
  });
}
es.addEventListener?.('message', (m) => { const ev = JSON.parse(m.data); if (ev.type === 'insights' && document.body.dataset.page === 'social') openInsights(); if (ev.type === 'accounts') dispatchEvent(new CustomEvent('accounts-live')); });

// ---------------- Owner Approval: click the room -> fly to the TV -> full-screen swipe review ----------------
const NEEDS_YOU = (j) => /^AWAITING_OWNER/.test(j.status) || ['NEEDS_OWNER', 'FAILED', 'PUBLISH_FAILED'].includes(j.status);
const pending = () => STATE.jobs.filter(NEEDS_YOU);

// TV text: "N to approve"
const tvCanvas = document.createElement('canvas'); tvCanvas.width = 512; tvCanvas.height = 280;
const tvTex = new THREE.CanvasTexture(tvCanvas); tvTex.colorSpace = THREE.SRGBColorSpace;
let tvPlane = null, tvLast = -1;
function updateTv() {
  if (!ownerScreen) return;
  if (!tvPlane) {
    tvPlane = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 1.95), new THREE.MeshBasicMaterial({ map: tvTex, toneMapped: false }));
    tvPlane.position.copy(ownerScreen.position).add(new THREE.Vector3(0, 0, .09));
    scene.add(tvPlane);
  }
  const n = pending().length; if (n === tvLast) return; tvLast = n;
  const g = tvCanvas.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 512, 280); grd.addColorStop(0, n ? '#3b2a06' : '#06281a'); grd.addColorStop(1, '#0b0d14');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 280);
  g.textAlign = 'center'; g.fillStyle = n ? '#fde047' : '#86efac';
  g.font = '800 120px Inter, sans-serif'; g.fillText(n ? String(n) : '✓', 256, 145);
  g.font = '700 34px Inter, sans-serif'; g.fillStyle = '#ffffff'; g.fillText(n ? (n === 1 ? 'reel to approve' : 'reels to approve') : 'All caught up', 256, 205);
  g.font = '500 22px Inter, sans-serif'; g.fillStyle = 'rgba(255,255,255,.6)'; g.fillText('click to review', 256, 245);
  tvTex.needsUpdate = true;
  const badge = $('#apBadge'); if (badge) { badge.textContent = n; badge.classList.toggle('hidden', !n); }
}
setInterval(updateTv, 1500); updateTv();

// camera flight
let flying = false, savedView = null;
function flyTo(pos, target, ms = 1100) {
  return new Promise((done) => {
    const p0 = camera.position.clone(), t0 = controls.target.clone(), start = performance.now();
    flying = true; controls.enabled = false;
    const step = (now) => {
      const k = Math.min(1, (now - start) / ms), e = k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      camera.position.lerpVectors(p0, pos, e); controls.target.lerpVectors(t0, target, e);
      if (k < 1) requestAnimationFrame(step); else { flying = false; controls.enabled = true; done(); }
    };
    requestAnimationFrame(step);
  });
}
async function openApprovals() {
  if (!$('#approvals').classList.contains('hidden')) return;
  savedView = { pos: camera.position.clone(), target: controls.target.clone() };
  if (ownerScreen) {
    const t = ownerScreen.position.clone();
    await flyTo(t.clone().add(new THREE.Vector3(0, .3, 5.4)), t, 1000);
  }
  $('#apFeed').innerHTML = '<section class="ap-card ap-empty"><div><div class="typing"><span></span><span></span><span></span></div><p>Loading your reels…</p></div></section>';
  $('#approvals').classList.remove('hidden');
  requestAnimationFrame(() => $('#approvals').classList.add('in'));
  try { await renderApprovals(); }
  catch (e) { $('#apFeed').innerHTML = `<section class="ap-card ap-empty"><div><b>Could not load approvals</b><p>${esc(e.message)}</p></div></section>`; console.error(e); }
}
async function closeApprovals() {
  $('#approvals').classList.remove('in');
  document.querySelectorAll('#apFeed video').forEach(v => v.pause());
  setTimeout(() => $('#approvals').classList.add('hidden'), 250);
  if (savedView) await flyTo(savedView.pos, savedView.target, 900);
}

// click (not drag) on the Owner Approval room or its TV opens the review
{
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || flying) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hitTv = tvPlane && ray.intersectObjects([tvPlane, ownerScreen], false).length;
    const p = new THREE.Vector3(); ray.ray.intersectPlane(floor, p);
    const [gx, gz] = gridOf(p), o = rooms.owner?.grid;
    if (hitTv || (o && gx === o[0] && gz === o[1])) openApprovals();
  });
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (e.buttons) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera); const p = new THREE.Vector3(); ray.ray.intersectPlane(floor, p);
    const [gx, gz] = gridOf(p), o = rooms.owner?.grid;
    const over = !!(o && gx === o[0] && gz === o[1]);
    renderer.domElement.style.cursor = over ? 'pointer' : ''; window.__ownerHover?.(over);
  });
}

// full-screen review feed: scroll up/down between reels, swipe right = approve, swipe left = request changes
const FIX_STAGES = [['auto', 'Not sure — AI decides'], ['script', 'Story / script'], ['clips', 'YouTube clips (clip-mix)'], ['scenes', 'Visuals'], ['sound', 'Voice & music'], ['final', 'Captions & final edit']];
let apCurrent = null;
function primaryLabel(j) {
  return j.status === 'AWAITING_OWNER_APPROVAL' ? '✓ Approve & publish' : /^AWAITING_OWNER_/.test(j.status) ? '✓ Approve & continue'
    : j.status === 'PUBLISH_FAILED' ? '↻ Publish again' : '↻ Retry';
}
function primaryAct(j) { return /^AWAITING_OWNER/.test(j.status) ? 'approve' : j.status === 'PUBLISH_FAILED' ? 'publish' : 'retry'; }

async function renderApprovals() {
  const list = pending(), feed = $('#apFeed');
  $('#apCount').textContent = list.length ? `${list.length} waiting for you` : 'All caught up';
  if (!list.length) { feed.innerHTML = `<section class="ap-card ap-empty"><div><div class="big">✓</div><b>Nothing needs your approval</b><p>New reels land here when the team finishes them.</p><button id="apBack">Back to the office</button></div></section>`; $('#apBack').onclick = closeApprovals; return; }
  const cards = await Promise.all(list.map(async (j) => {
    const files = await api(`/api/jobs/${j.id}/files`).catch(() => []), url = (f) => `/files/${j.id}/${f}`;
    let media;
    if (files.includes('final/reel.mp4')) media = `<video src="${url('final/reel.mp4')}" playsinline loop muted preload="metadata" poster="${files.includes('final/thumbnail.png') ? url('final/thumbnail.png') : ''}"></video><button class="ap-mute" title="Sound">🔇</button>`;
    else if (files.some(f => /^scenes\/sheet/.test(f))) media = `<div class="ap-sheets">${files.filter(f => /^scenes\/sheet.*\.(png|jpg)$/.test(f)).map(f => `<img src="${url(f)}" loading="lazy">`).join('')}</div>`;
    else if (files.includes('script.md')) media = `<pre class="ap-script">${esc(await (await fetch(url('script.md'))).text())}</pre>`;
    else media = `<div class="ap-blocked"><b>${esc(nice(j.status))}</b><p>${esc(j.blockedReason || (j.publishErrors || []).join(' · ') || 'The team needs you.')}</p></div>`;
    const qa = Object.entries(j.qa || {}).map(([g, q]) => `<span class="qa-chip ${q.verdict}">${g} ${q.score ?? ''}</span>`).join('');
    const caption = files.includes('final/post_facebook.md') ? esc((await (await fetch(url('final/post_facebook.md'))).text()).slice(0, 600)) : '';
    return `<section class="ap-card" data-id="${j.id}">
      <div class="ap-swipe">
        <div class="ap-media">${media}</div>
        <div class="ap-stamp ok">APPROVE</div><div class="ap-stamp no">CHANGES</div>
        <div class="ap-info">
          <div class="ap-title">${esc(j.topic || j.id)}</div>
          <div class="ap-meta"><span class="pill ${STATUS_CLASS(j.status)}">${esc(nice(j.status))}</span><span>$${(j.costUsd ?? 0).toFixed(2)}</span>${qa}</div>
          ${caption ? `<details class="ap-cap"><summary>Post caption</summary><pre>${caption}</pre></details>` : ''}
        </div>
      </div>
      <div class="ap-actions"><button class="no" data-fix>✎ Needs changes</button><button class="ok" data-go>${primaryLabel(j)}</button></div>
      <div class="ap-fix">
        <h4>What should the team improve?</h4>
        <textarea placeholder="Type your changes… e.g. “The hook is slow — open with the 2 kg turkey fact. Make captions bigger and the voice warmer.”"></textarea>
        <div class="ap-stages">${FIX_STAGES.map(([id, l], i) => `<button data-stage="${id}" class="${i ? '' : 'on'}">${l}</button>`).join('')}</div>
        <div class="ap-fix-btns"><button data-cancel>Cancel</button><button class="primary" data-send>Send to the team</button></div>
      </div>
    </section>`;
  }));
  feed.innerHTML = cards.join('');
  feed.scrollTop = 0;
  feed.querySelectorAll('.ap-card[data-id]').forEach(wireCard);
  const io = new IntersectionObserver((ents) => ents.forEach(en => {
    const v = en.target.querySelector('video');
    if (en.isIntersecting) { apCurrent = en.target; v?.play().catch(() => {}); } else v?.pause();
  }), { root: feed, threshold: .6 });
  feed.querySelectorAll('.ap-card').forEach(c => io.observe(c));
}

function wireCard(card) {
  const job = () => STATE.jobs.find(j => j.id === card.dataset.id), sw = card.querySelector('.ap-swipe');
  const v = card.querySelector('video'), mute = card.querySelector('.ap-mute');
  if (mute) mute.onclick = (e) => { e.stopPropagation(); v.muted = !v.muted; mute.textContent = v.muted ? '🔇' : '🔊'; };
  if (v) v.onclick = () => (v.paused ? v.play() : v.pause());
  // swipe
  let sx = null, dx = 0, moved = false;
  sw.addEventListener('pointerdown', (e) => { if (e.target.closest('button,summary,details pre')) return; sx = e.clientX; dx = 0; moved = false; sw.setPointerCapture(e.pointerId); sw.style.transition = 'none'; });
  sw.addEventListener('pointermove', (e) => {
    if (sx == null) return; dx = e.clientX - sx; if (Math.abs(dx) > 8) moved = true;
    sw.style.transform = `translateX(${dx}px) rotate(${dx / 40}deg)`;
    card.querySelector('.ap-stamp.ok').style.opacity = Math.max(0, Math.min(1, dx / 120));
    card.querySelector('.ap-stamp.no').style.opacity = Math.max(0, Math.min(1, -dx / 120));
  });
  const end = () => {
    if (sx == null) return; sx = null; sw.style.transition = '';
    if (dx > 120) go(); else if (dx < -120) { reset(); openFix(); } else reset();
    if (moved && v) setTimeout(() => {}, 0);
  };
  sw.addEventListener('pointerup', end); sw.addEventListener('pointercancel', end);
  const reset = () => { sw.style.transform = ''; card.querySelectorAll('.ap-stamp').forEach(s => s.style.opacity = 0); };
  const flyOff = (dir) => { sw.style.transform = `translateX(${dir * 120}vw) rotate(${dir * 18}deg)`; setTimeout(async () => { card.classList.add('gone'); setTimeout(() => { card.remove(); if (!$('#apFeed .ap-card[data-id]')) renderApprovals(); else $('#apCount').textContent = `${$('#apFeed').querySelectorAll('.ap-card[data-id]').length} waiting for you`; }, 300); }, 250); };
  async function go() {
    const j = job(); if (!j) return;
    try { const r = await api(`/api/jobs/${j.id}/${primaryAct(j)}`, {}); toast(r.result); flyOff(1); }
    catch (e) { reset(); toast(e.message); alertCard(e.message); }
  }
  const alertCard = (m) => { const a = card.querySelector('.ap-actions'); a.dataset.err = m; a.classList.add('err'); setTimeout(() => a.classList.remove('err'), 3000); };
  // changes sheet
  const fix = card.querySelector('.ap-fix'), ta = fix.querySelector('textarea');
  let stage = 'auto';
  function openFix() { fix.classList.add('open'); setTimeout(() => ta.focus(), 250); }
  fix.querySelectorAll('[data-stage]').forEach(b => b.onclick = () => { stage = b.dataset.stage; fix.querySelectorAll('[data-stage]').forEach(x => x.classList.toggle('on', x === b)); });
  fix.querySelector('[data-cancel]').onclick = () => fix.classList.remove('open');
  fix.querySelector('[data-send]').onclick = async (e) => {
    const note = ta.value.trim(), j = job(); if (!note) { ta.focus(); ta.classList.add('shake'); setTimeout(() => ta.classList.remove('shake'), 400); return; }
    const btn = e.target; btn.disabled = true; btn.textContent = stage === 'auto' ? 'Producer is reading…' : 'Sending…';
    try {
      let from = stage;
      if (stage === 'auto') {   // let the Executive Producer choose the stage, then confirm it (your Send = the confirmation)
        const m = await api('/api/chat', { jobId: j.id, message: `Owner change request from the approval screen: ${note}` });
        if (m.action?.type === 'revise') { await api('/api/chat/act', { jobId: j.id, msgId: m.id, decision: 'confirm' }); toast(`Sent: redo from ${nice(m.action.fromStage)}`); flyOff(-1); return; }
        from = 'final';
      }
      const r = await api(`/api/jobs/${j.id}/revise`, { fromStage: from, note }); toast(r.result); flyOff(-1);
    } catch (err) { btn.disabled = false; btn.textContent = 'Send to the team'; alertCard(err.message); }
  };
  card.querySelector('[data-go]').onclick = go;
  card.querySelector('[data-fix]').onclick = openFix;
  card._go = go; card._fix = openFix;
}

$('#apClose').onclick = closeApprovals;
$('#apBtn').onclick = openApprovals;
addEventListener('keydown', (e) => {
  if ($('#approvals').classList.contains('hidden') || e.target.closest('textarea,input')) return;
  if (e.key === 'Escape') { const open = $('#apFeed .ap-fix.open'); open ? open.classList.remove('open') : closeApprovals(); }
  if (e.key === 'ArrowRight' && apCurrent?._go) apCurrent._go();
  if (e.key === 'ArrowLeft' && apCurrent?._fix) apCurrent._fix();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); $('#apFeed').scrollBy({ top: (e.key === 'ArrowDown' ? 1 : -1) * innerHeight, behavior: 'smooth' }); }
});
if (new URLSearchParams(location.search).get('approvals') !== null) setTimeout(openApprovals, 600);

// ---------------- hover animation on the Owner Approval room ----------------
{
  const gold = new THREE.Color('#facc15');
  const frameMat = new THREE.MeshBasicMaterial({ color: gold, transparent: true, opacity: 0, toneMapped: false, depthWrite: false });
  const frame = new THREE.Group(); scene.add(frame);
  let tag = null, h = 0, target = 0;
  function build() {
    const o = rooms.owner; if (!o || frame.children.length) return;
    const s = ROOM - .5, t = .24, y = .14;
    for (const [w, d, x, z] of [[s, t, 0, -s / 2], [s, t, 0, s / 2], [t, s, -s / 2, 0], [t, s, s / 2, 0]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, .03, d), frameMat); m.position.set(x, y, z); frame.add(m);
    }
    frame.position.set(o.center.x, 0, o.center.z);
    tag = label('Click to review ★', 'hovertag'); tag.position.set(o.center.x, 4.6, o.center.z - 1.5); scene.add(tag);
  }
  window.__ownerHover = (on) => { target = on ? 1 : 0; };
  window.__ownerHoverTick = (dt, now) => {
    build(); if (!rooms.owner) return;
    h += (target - h) * Math.min(1, dt * 7);                        // smooth ease in/out
    const pulse = .75 + Math.sin(now * 5) * .25;
    frameMat.opacity = h * pulse;
    const fm = rooms.owner.floor?.material;
    if (fm) { fm.emissive.copy(gold); fm.emissiveIntensity = h * .3; }
    if (ownerScreen) {                                                 // TV leans toward you a little
      const s = 1 + h * .06;
      ownerScreen.scale.setScalar(s); if (tvPlane) tvPlane.scale.setScalar(s);
      const lift = h * .12; ownerScreen.position.y = 2.1 + lift; if (tvPlane) tvPlane.position.y = 2.1 + lift;
    }
    if (tag) { tag.element.style.opacity = h; tag.element.style.transform = `translateY(${(1 - h) * 8}px)`; tag.visible = h > .02; }
  };
}

renderer.domElement.addEventListener('pointerleave', () => window.__ownerHover?.(false));
if (location.search.includes('snapshot') && location.search.includes('hover')) window.__ownerHover?.(true);
