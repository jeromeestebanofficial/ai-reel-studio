// People & work UI: click a character to see what they're thinking and customise them; Team and Work tabs.
import * as THREE from 'three';
import { icon } from './shell.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ACT_LABEL = { coffee: 'Getting coffee', snack: 'Grabbing a snack', lunch: 'Lunch break', sofa: 'Relaxing on the sofa', nap: 'Power nap',
  read: 'Reading', window: 'Looking out the window', pingpong: 'Playing ping-pong', chat: 'Chatting', desk: 'Tidying up at the desk',
  phone: 'On their phone', stretch: 'Stretching', home: 'Heading home' };
const TRAITS = [['social', 'Introvert', 'Extrovert'], ['focus', 'Distractible', 'Deep focus'], ['humor', 'Serious', 'Joker'], ['calm', 'Anxious', 'Zen'], ['curiosity', 'Practical', 'Curious']];
const HAIRS = ['short', 'long', 'bob', 'bun', 'ponytail', 'curly', 'spiky', 'bald'];
const ACCS = ['none', 'glasses', 'headphones', 'cap', 'beard', 'tie'];
const SKINS = ['#f5d6c6', '#f1c9a5', '#e0ac69', '#d4a373', '#c68642', '#8d5524'];
const TIERS = [['', 'Default'], ['free', 'Free models first'], ['claude:haiku', 'Claude Haiku (fast)'], ['claude:sonnet', 'Claude Sonnet (smart)'], ['claude:opus', 'Claude Opus (best)']];
const STATUS = (s) => s === 'DONE' ? 'good' : s === 'FAILED' || s === 'CANCELLED' ? 'bad' : s === 'WAITING_SHIFT' || s === 'QUEUED' ? 'wait' : 'run';
const STATUS_TEXT = { QUEUED: 'Queued', WAITING_SHIFT: 'Waiting for shift', STARTING: 'Starting', RUNNING: 'Working', DONE: 'Ready for you', FAILED: 'Failed', CANCELLED: 'Cancelled' };
const hh = (h) => `${String(Math.floor(h) % 24).padStart(2, '0')}:00`;

export function initPeopleUI({ STATE, agents, life, api, camera, controls, renderer, scene, flyTo, md, say }) {
  let people = STATE.people || {}, tasks = STATE.tasks || [], depts = null, dept = 'dev', openId = null, draft = null, tab = 'about';
  const drawer = $('#person');

  // ---------------- click / hover a character ----------------
  const ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
  const hitAgent = (e) => {
    const r = renderer.domElement.getBoundingClientRect();
    ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ptr, camera);
    const meshes = []; for (const a of Object.values(agents)) if (a.g.visible) a.g.traverse(o => o.isMesh && meshes.push(o));
    return ray.intersectObjects(meshes, false)[0]?.object.userData.agentId;
  };
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 6) return;
    const id = hitAgent(e); if (id) openPerson(id, true);
  });
  let hoverT = 0;
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (performance.now() - hoverT < 80) return; hoverT = performance.now();
    renderer.domElement.style.cursor = hitAgent(e) ? 'pointer' : '';
  });

  // ---------------- person drawer ----------------
  function focusOn(a) {
    const pos = a.g.position.clone(), off = camera.position.clone().sub(controls.target).setLength(22);
    flyTo(pos.clone().add(off), pos.clone().setY(1.2), 900);
  }
  function openPerson(id, fly) {
    const a = agents[id]; if (!a) return;
    openId = id; draft = structuredClone(people[id] || a.p); tab = tab || 'about';
    drawer.classList.remove('hidden'); render();
    if (fly && a.g.visible) focusOn(a);
  }
  function close() { if (openId && draft) life.applyLook(agents[openId], people[openId] || agents[openId].p); openId = null; drawer.classList.add('hidden'); }

  function status(a) {
    const L = a.life;
    if (L.home) return { t: 'At home', d: `Off duty · back at ${hh(a.p.schedule.start)}` };
    if (a.state === 'working') return { t: 'Working', d: L.lastTaskTitle || 'On a task' };
    if (L.convo) return { t: `Chatting with ${L.convo.other.p.name}`, d: '' };
    return { t: ACT_LABEL[L.act] || 'Walking around', d: '' };
  }
  function live() {                                    // the part of the drawer that changes every second
    const a = agents[openId]; if (!a) return '';
    const n = a.life.needs, m = life.mood(a), s = status(a);
    const bar = (k, label, v, inv) => `<div class="need"><span>${label}</span><div><i style="width:${Math.round(inv ? 100 - v : v)}%" class="${(inv ? 100 - v : v) < 30 ? 'low' : ''}"></i></div></div>`;
    const bubble = a.bubble.element.classList.contains('hide') ? '' : a.bubble.element.textContent;
    return `<div class="pstatus"><b>${m.e} ${esc(s.t)}</b>${s.d ? `<span class="muted">${esc(s.d)}</span>` : ''}</div>
      ${bubble ? `<div class="pthought">${esc(bubble)}</div>` : ''}
      <div class="needs">${bar('energy', 'Energy', n.energy)}${bar('hunger', 'Fed', n.hunger, true)}${bar('social', 'Social', n.social)}${bar('fun', 'Fun', n.fun)}${bar('stress', 'Calm', n.stress, true)}</div>`;
  }
  function render() {
    const a = agents[openId]; if (!a) return;
    const d = draft, myTasks = tasks.filter(t => t.agent === openId || (t.dept === 'direct' && t.agent === openId)).slice(0, 8);
    const color = (k, v) => `<input type="color" data-look="${k}" value="${v}">`;
    drawer.innerHTML = `
      <div class="phead">
        <div class="pavatar" style="background:${d.look.shirt}"><span style="background:${d.look.skin}"></span></div>
        <div><h3>${esc(d.name)}</h3><div class="muted">${esc(a.name)} · ${esc(STATE.rooms.find(r => r.id === a.room)?.name || '')}</div></div>
        <button class="ghost" id="pClose" aria-label="Close">✕</button>
      </div>
      <div id="pLive">${live()}</div>
      <nav class="ptabs">${[['about', 'Profile'], ['mind', 'Personality'], ['look', 'Look'], ['life', 'Schedule'], ['ask', 'Give task']].map(([k, l]) => `<button data-pt="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</nav>
      <div class="pbody">
      ${tab === 'about' ? `
        <label>Name<input data-f="name" value="${esc(d.name)}" maxlength="40"></label>
        <label>Bio<textarea data-f="bio" rows="2" maxlength="600">${esc(d.bio)}</textarea></label>
        <label>Catchphrase<input data-f="catchphrase" value="${esc(d.catchphrase)}" maxlength="80"></label>
        <div class="two"><label>Favourite drink<input data-f="drink" value="${esc(d.drink)}" maxlength="40"></label>
        <label>Hobby<input data-f="hobby" value="${esc(d.hobby)}" maxlength="60"></label></div>
        <label>Work style <span class="muted">(added to their AI instructions)</span><textarea data-f="workStyle" rows="2" maxlength="600" placeholder="e.g. Always gives three options. Writes short bullet summaries.">${esc(d.workStyle || '')}</textarea></label>
        <label>Quirks<input data-f="quirks" value="${esc(d.quirks || '')}" maxlength="200" placeholder="e.g. Hums while thinking, hates Mondays"></label>` : ''}
      ${tab === 'mind' ? `<p class="muted small">Personality changes how they spend free time, who they talk to, how fast they tire, and the tone of their work.</p>
        ${TRAITS.map(([k, lo, hi]) => `<div class="trait"><div><span>${lo}</span><b>${k[0].toUpperCase() + k.slice(1)}</b><span>${hi}</span></div><input type="range" min="0" max="100" data-trait="${k}" value="${d.traits[k]}"></div>`).join('')}
        <label>AI engine for their real work<select data-f="tier">${TIERS.map(([v, l]) => `<option value="${v}" ${(d.tier || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>` : ''}
      ${tab === 'look' ? `
        <label>Skin</label><div class="swatches">${SKINS.map(c => `<button data-skin="${c}" style="background:${c}" class="${d.look.skin === c ? 'on' : ''}" aria-label="Skin ${c}"></button>`).join('')}${color('skin', d.look.skin)}</div>
        <label>Hair</label><div class="chips">${HAIRS.map(h => `<button data-hair="${h}" class="${d.look.hair === h ? 'on' : ''}">${h}</button>`).join('')}</div>
        <div class="two"><label>Hair colour ${color('hairColor', d.look.hairColor)}</label><label>Shirt ${color('shirt', d.look.shirt)}</label><label>Trousers ${color('pants', d.look.pants)}</label></div>
        <label>Accessory</label><div class="chips">${ACCS.map(h => `<button data-acc="${h}" class="${d.look.accessory === h ? 'on' : ''}">${h}</button>`).join('')}</div>` : ''}
      ${tab === 'life' ? `<p class="muted small">Work-life balance: outside these hours they go home and new tasks wait for their next shift (unless marked urgent or they're on call). Weekends are off.</p>
        <div class="two"><label>Starts<select data-s="start">${opts(d.schedule.start)}</select></label><label>Goes home<select data-s="end">${opts(d.schedule.end, 1)}</select></label><label>Lunch<select data-s="lunch">${opts(d.schedule.lunch)}</select></label></div>
        <label class="check"><input type="checkbox" data-s="onCall" ${d.schedule.onCall ? 'checked' : ''}> On call (works any time, skips going home)</label>` : ''}
      ${tab === 'ask' ? `<label>Ask ${esc(d.name)} directly<textarea id="pAsk" rows="3" placeholder="e.g. Draft 5 hook ideas about black holes"></textarea></label>
        <label class="check"><input type="checkbox" id="pUrgent"> Urgent (call them in even off-shift)</label>
        <button class="primary" id="pAskGo">Send task</button>
        <div class="plist">${myTasks.map(taskRow).join('') || '<p class="muted small">No tasks yet.</p>'}</div>` : ''}
      </div>
      ${tab !== 'ask' ? `<div class="pfoot"><button class="ghost" id="pReset">Reset to default</button><button class="primary" id="pSave">Save</button></div>` : ''}`;
    $('#pClose', drawer).onclick = close;
    drawer.querySelectorAll('[data-pt]').forEach(b => b.onclick = () => { tab = b.dataset.pt; render(); });
    drawer.querySelectorAll('[data-f]').forEach(i => i.oninput = () => { draft[i.dataset.f] = i.value; });
    drawer.querySelectorAll('[data-trait]').forEach(i => i.oninput = () => { draft.traits[i.dataset.trait] = +i.value; });
    drawer.querySelectorAll('[data-s]').forEach(i => i.onchange = () => { draft.schedule[i.dataset.s] = i.type === 'checkbox' ? i.checked : +i.value; });
    const look = (k, v) => { draft.look[k] = v; life.applyLook(agents[openId], draft); };
    drawer.querySelectorAll('[data-look]').forEach(i => i.oninput = () => look(i.dataset.look, i.value));
    drawer.querySelectorAll('[data-skin]').forEach(b => b.onclick = () => { look('skin', b.dataset.skin); render(); });
    drawer.querySelectorAll('[data-hair]').forEach(b => b.onclick = () => { look('hair', b.dataset.hair); render(); });
    drawer.querySelectorAll('[data-acc]').forEach(b => b.onclick = () => { look('accessory', b.dataset.acc); render(); });
    const save = $('#pSave', drawer); if (save) save.onclick = async () => {
      save.disabled = true;
      try { const p = await api(`/api/people/${openId}`, draft); applyPerson(openId, p); say(agents[openId], pick(['Thanks! Feeling like a new person.', 'Love it.', 'Noted, boss!']), '', 3000); }
      catch (e) { alert(e.message); } finally { save.disabled = false; }
    };
    const reset = $('#pReset', drawer); if (reset) reset.onclick = async () => { const p = await api(`/api/people/${openId}`, { reset: true }); applyPerson(openId, p); };
    const go = $('#pAskGo', drawer); if (go) go.onclick = async () => {
      const request = $('#pAsk', drawer).value.trim(); if (!request) return;
      go.disabled = true;
      try { await api('/api/tasks', { dept: 'direct', agent: openId, request, urgent: $('#pUrgent', drawer).checked }); $('#pAsk', drawer).value = ''; }
      catch (e) { alert(e.message); } finally { go.disabled = false; }
    };
    wireTaskRows(drawer);
  }
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const opts = (v, from = 0) => Array.from({ length: 24 }, (_, i) => i + from).map(h => `<option value="${h}" ${h === v ? 'selected' : ''}>${hh(h)}</option>`).join('');
  function applyPerson(id, p) {
    people[id] = p; const a = agents[id]; if (!a) return;
    a.p = p; life.applyLook(a, p);
    a.nameLabel.element.innerHTML = `<span class="mood"></span>${esc(p.name)}<i>${esc(a.name)}</i>`;
    if (openId === id) { draft = structuredClone(p); render(); }
    renderTeam();
  }

  // live refresh: mood emoji on name labels, drawer status, team list
  const onPage = (p) => document.body.dataset.page === p;
  setInterval(() => {
    for (const a of Object.values(agents)) { const s = a.nameLabel?.element.querySelector('.mood'); if (s && a.life) s.textContent = life.mood(a).e; }
    if (openId) { const el = $('#pLive', drawer); if (el) el.innerHTML = live(); }
    if (onPage('team')) renderTeam();
  }, 1500);

  // ---------------- Team page ----------------
  function teamSummary() {
    const all = Object.values(agents);
    return { total: all.length, working: all.filter(a => a.state === 'working').length, home: all.filter(a => a.life?.home).length,
      people: all.filter(a => a.state === 'working').map(a => ({ id: a.id, name: a.p.name, role: a.name, task: a.life.lastTaskTitle || '' })) };
  }
  function renderTeam() {
    const root = $('#teamBody'), byRoom = {}, s = teamSummary();
    for (const a of Object.values(agents)) (byRoom[a.room] ||= []).push(a);
    const keep = root.scrollTop;
    root.innerHTML = `<div class="stats">
        <div class="stat"><b>${s.total}</b><span>People</span></div><div class="stat"><b>${s.working}</b><span>Working now</span></div>
        <div class="stat"><b>${s.total - s.home - s.working}</b><span>On a break</span></div><div class="stat"><b>${s.home}</b><span>At home</span></div></div>
      <div class="teamtop"><span class="muted small">Click anyone to see what they're thinking and customise them.</span>
      <label class="check small"><input type="checkbox" id="lapse" ${life.clock.lapse ? 'checked' : ''}> Time-lapse (1 s = 1 min)</label></div>
      <div class="teamgrid">` +
      STATE.rooms.filter(r => byRoom[r.id]).map(r => `<div class="troom"><h4 style="--c:${r.color}">${esc(r.name)}</h4>${byRoom[r.id].map(a => {
        const st = status(a), cls = a.state === 'working' ? 'work' : a.life.home ? 'home' : 'break';
        return `<button class="tperson" data-pid="${a.id}"><span class="avatar" style="background:${a.p.look.shirt}">${esc(a.p.name[0])}</span>
          <span class="tmeta"><b>${esc(a.p.name)} <span class="emo">${life.mood(a).e}</span></b><span class="muted">${esc(a.name)}</span></span>
          <span class="tstate ${cls}">${esc(st.t)}</span></button>`;
      }).join('')}</div>`).join('') + '</div>';
    root.scrollTop = keep;
    root.querySelectorAll('[data-pid]').forEach(b => b.onclick = () => openPerson(b.dataset.pid, false));
    $('#lapse', root).onchange = (e) => life.setLapse(e.target.checked);
  }

  // ---------------- department pages (Work hub, Career, Social) ----------------
  async function loadDepts() { if (!depts) depts = await api('/api/departments'); return depts; }
  // "2h ago" in the row, the full date on hover
  const when = (ts) => { const d = new Date(ts), s = (Date.now() - d) / 1000;
    return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : s < 7 * 86400 ? `${Math.floor(s / 86400)} d ago`
      : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
  function taskRow(t) {
    const m = /^([^:]{3,40}):\s+(.+)$/s.exec(t.title || ''), kind = m ? m[1] : '', text = m ? m[2] : t.title;
    return `<div class="trow" data-tid="${t.id}" role="button" tabindex="0"><div class="tr-main">${kind ? `<span class="tr-kind">${esc(kind)}</span>` : ''}<b>${esc(text)}</b>
      <small class="tr-meta" title="${esc(new Date(t.createdAt).toLocaleString())}">${when(t.createdAt)}${t.waitNote && t.status === 'WAITING_SHIFT' ? ' · ' + esc(t.waitNote) : ''}${t.costUsd ? ` · $${t.costUsd.toFixed(2)}` : ''}</small></div>
      <span class="pill ${STATUS(t.status)}">${STATUS_TEXT[t.status] || t.status}</span></div>`;
  }
  function wireTaskRows(root) { root.querySelectorAll('[data-tid]').forEach(r => { r.onclick = () => openTask(r.dataset.tid);
    if (r.tagName !== 'BUTTON') r.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTask(r.dataset.tid); } }; }); }
  const ROOTS = { work: '#workBody', career: '#careerBody', social: '#socialTasks' };
  const PLACEHOLDER = { dev: 'e.g. Add a dark mode toggle to the settings page', career: 'e.g. Remote frontend roles, Manila or Singapore, 80k+ PHP/month',
    social: 'e.g. Focus on YouTube Shorts this week', assistant: 'e.g. Anything from my bank this week?' };
  // page: 'work' (all departments, chips) | 'career' | 'social'
  async function renderDept(page) {
    const root = $(ROOTS[page]); if (!root) return;
    for (const [p, sel] of Object.entries(ROOTS)) if (p !== page) $(sel).innerHTML = '';   // one form in the DOM at a time
    if (page === 'career') return renderCareerPage(root);
    const D = (await loadDepts()).departments, dk = page === 'work' ? dept : page, d = D[dk];
    const field = (k) => k === 'project' ? `<label>Project folder<select id="wProject">${depts.projects.map(p => `<option>${esc(p)}</option>`).join('')}</select></label>`
      : `<label>Details <span class="muted">(optional for preset jobs)</span><textarea id="wReq" rows="3" placeholder="${PLACEHOLDER[dk] || ''}"></textarea></label>`;
    root.innerHTML = `
      ${page === 'work' ? `<div class="depts">${Object.entries(D).map(([k, v]) => `<button data-dept="${k}" class="${k === dk ? 'on' : ''}">${v.icon} ${esc(v.name)}</button>`).join('')}<button data-dept="direct" class="${dk === 'direct' ? 'on' : ''}">🙋 Direct asks</button></div>` : ''}
      ${dk === 'direct' ? '<p class="muted small">Tasks you gave to one person. Open Team, click someone, then "Give task".</p>' : `
      <div class="wform">
        <div class="two"><label>What do you need?<select id="wKind">${Object.entries(d.kinds).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></label>
        <div class="who" id="wWho"></div></div>
        ${d.fields.map(field).join('')}
        <div class="wrow"><label class="check" title="Start now, even outside their working hours"><input type="checkbox" id="wUrgent"> Urgent</label><button class="primary" id="wGo">Assign</button></div>
        <div id="wMsg" class="small"></div>
      </div>
      ${dk === 'assistant' ? '<p class="muted small">Grace uses the Google account from Settings → Connections. She only reads and drafts; nothing is ever sent.</p>' : ''}`}
      <section class="panel"><div class="sechead"><h3>Recent tasks</h3><span class="muted small" id="wCount"></span></div><div class="plist" id="workList"></div></section>`;
    renderWorkList();
    root.querySelectorAll('[data-dept]').forEach(b => b.onclick = () => { dept = b.dataset.dept; renderDept('work'); });
    if (dk === 'direct') return;
    const who = () => { const ag = d.kinds[$('#wKind', root).value].agents; $('#wWho', root).innerHTML = ag.map(id => `<span class="chipp" style="--c:${agents[id]?.p.look.shirt}">${esc(agents[id]?.p.name)} <i>${esc(agents[id]?.name)}</i></span>`).join('<span class="arrow">→</span>'); };
    $('#wKind', root).onchange = who; who();
    $('#wGo', root).onclick = async () => {
      const b = { dept: dk, kind: $('#wKind', root).value, request: $('#wReq', root)?.value || '', project: $('#wProject', root)?.value, urgent: $('#wUrgent', root).checked, dryRun: false };
      try { const t = await api('/api/tasks', b); $('#wMsg', root).textContent = t.status === 'WAITING_SHIFT' ? 'Queued for their next shift.' : 'Assigned. They\'re on it.'; if ($('#wReq', root)) $('#wReq', root).value = ''; }
      catch (e) { $('#wMsg', root).textContent = e.message; }
    };
  }
  const curDept = () => onPage('work') ? dept : onPage('career') ? 'career' : onPage('social') ? 'social' : null;
  function renderWorkList() {
    const el = $('#workList'), dk = curDept(); if (!el || !dk) return;
    const list = tasks.filter(t => !t.archived && t.dept === dk);
    el.innerHTML = list.map(taskRow).join('') || '<p class="empty-s">No tasks yet.</p>';
    const c = $('#wCount'); if (c) c.textContent = list.length ? `${list.length}` : '';
    wireTaskRows(el);
  }
  // ---------------- Job hunt page: Marco finds jobs (on demand + daily), you pick ----------------
  const JOB_TABS = [['foryou', 'For you', ['new']], ['saved', 'Saved', ['saved']], ['applied', 'Applied', ['applied']],
    ['interview', 'Interviews', ['interview', 'offer']], ['closed', 'Not for me', ['hidden', 'rejected']]];
  const JOB_STATUS = { new: 'New', saved: 'Saved', applied: 'Applied', interview: 'Interview', offer: 'Offer', rejected: 'Rejected', hidden: 'Not for me' };
  const NEXT = {          // what you can do with a job in each state: [label, new status, style]
    new: [['Save', 'saved', ''], ['✕', 'hidden', 'ghost x']],
    saved: [['I applied', 'applied', ''], ['✕', 'hidden', 'ghost x']],
    applied: [['Got an interview', 'interview', ''], ['Rejected', 'rejected', 'ghost']],
    interview: [['Got an offer', 'offer', 'ok'], ['Rejected', 'rejected', 'ghost']],
    offer: [['Back to saved', 'saved', 'ghost']], rejected: [['Back to saved', 'saved', 'ghost']], hidden: [['Restore', 'new', 'ghost']],
  };
  let jobTab = 'foryou', career = null;
  const since = (iso) => { if (!iso) return ''; const m = (Date.now() - new Date(iso)) / 60000; return m < 1 ? 'just now' : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
  const fitClass = (f) => f >= 80 ? 'hi' : f >= 60 ? 'mid' : 'lo';

  async function renderCareerPage(root) {
    root.innerHTML = `<div id="careerLive" class="stack"><p class="empty-s">Loading your jobs…</p></div>
      <details class="panel fold" id="cProfileBox"><summary><span><b>Your profile &amp; search preferences</b><small class="muted">What Marco looks for</small></span></summary><div id="cProfileForm"></div></details>
      <section class="panel"><div class="sechead"><h3>More help from the Career Office</h3></div>
        <div class="formgrid"><label>What do you need?<select id="cKind"><option value="prep">Interview prep for a company</option><option value="resume">Improve my resume</option></select></label>
        <label>Details<input id="cReq" placeholder="e.g. Product designer at Canva, interview on Friday"></label></div>
        <div class="wrow"><span id="cKindMsg" class="small muted"></span><button class="primary" id="cKindGo">Ask Elena</button></div>
        <div class="sechead"><h3>Career tasks</h3><span class="muted small" id="wCount"></span></div><div class="plist" id="workList"></div></section>`;
    $('#cKindGo', root).onclick = async () => {
      try { await api('/api/tasks', { dept: 'career', kind: $('#cKind', root).value, request: $('#cReq', root).value, urgent: true }); $('#cReq', root).value = ''; $('#cKindMsg', root).textContent = 'Elena is on it. The result shows in the list below.'; }
      catch (e) { $('#cKindMsg', root).textContent = e.message; }
    };
    renderWorkList();
    await renderCareer();
    renderProfileForm();
  }

  function renderProfileForm() {
    const box = $('#cProfileForm'); if (!box || !career) return;
    const p = career.prefs, empty = !career.profile.trim() && !p.roles;
    $('#cProfileBox').open = empty;
    box.innerHTML = `<div class="formgrid">
        <label>Roles you want<input id="pfRoles" value="${esc(p.roles)}" placeholder="e.g. Video editor, motion designer, content producer"></label>
        <label>Locations<input id="pfLoc" value="${esc(p.locations)}" placeholder="e.g. Manila, Cebu, anywhere in PH"></label>
        <label>Work setup<select id="pfRemote">${[['any', 'Any'], ['remote', 'Remote only'], ['hybrid', 'Hybrid'], ['onsite', 'On-site']].map(([v, l]) => `<option value="${v}" ${p.remote === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Minimum salary<input id="pfSal" value="${esc(p.minSalary)}" placeholder="e.g. 60,000 PHP / month"></label>
        <label class="span2">Avoid<input id="pfAvoid" value="${esc(p.avoid)}" placeholder="e.g. night shift, sales quotas, agencies"></label>
        <label class="span2">Resume and experience <span class="muted">(paste your resume; the more detail, the better the matches)</span>
          <textarea id="pfResume" rows="8" placeholder="Paste your resume here: experience, skills, tools, education, achievements.">${esc(career.profile)}</textarea></label></div>
      <div class="wrow"><label class="check"><input type="checkbox" id="pfAuto" ${p.autoHunt ? 'checked' : ''}> Find new jobs for me every day at</label>
        <input type="time" id="pfTime" value="${esc(p.huntTime)}" class="timein"><span id="pfMsg" class="small muted"></span>
        <button class="primary" id="pfSave">${empty ? 'Save and find jobs' : 'Save'}</button></div>`;
    $('#pfSave').onclick = async () => {
      const b = $('#pfSave'); b.disabled = true;
      try {
        await api('/api/career/prefs', { roles: $('#pfRoles').value, locations: $('#pfLoc').value, remote: $('#pfRemote').value, minSalary: $('#pfSal').value, avoid: $('#pfAvoid').value, autoHunt: $('#pfAuto').checked, huntTime: $('#pfTime').value });
        await api('/api/career/profile', { profile: $('#pfResume').value });
        if (empty || !career.leads.length) await api('/api/career/hunt', {}).catch(() => {});
        $('#pfMsg').textContent = 'Saved ✓';
        await renderCareer(); renderProfileForm();
      } catch (e) { $('#pfMsg').textContent = e.message; } finally { b.disabled = false; }
    };
  }

  async function renderCareer() {
    const box = $('#careerLive'); if (!box) return;
    try { career = await api('/api/career'); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    const c = career, p = c.prefs, hasProfile = !!(c.profile.trim() || p.roles);
    const marco = Object.values(agents).find(a => a.id === 'job_scout'), mName = marco?.p.name || 'Marco';
    const count = (k) => c.leads.filter(l => JOB_TABS.find(t => t[0] === k)[2].includes(l.status)).length;
    const list = c.leads.filter(l => JOB_TABS.find(t => t[0] === jobTab)[2].includes(l.status)).sort((a, b) => (+b.fit || 0) - (+a.fit || 0));
    const fresh = c.leads.filter(l => l.status === 'new' && Date.now() - new Date(l.foundAt) < 864e5).length;
    const h = c.hunting;
    const statusLine = h ? (h.status === 'WAITING_SHIFT' ? `${esc(h.waitNote || `${mName} starts at his next shift`)}. Press "Search now" to start right away.` : `${esc(mName)} is searching job boards for you right now…`)
      : !hasProfile ? 'Tell me what you want below, and I will find matching jobs for you.'
      : c.lastHuntAt ? `Last search ${since(c.lastHuntAt)}${fresh ? ` · <b>${fresh} new today</b>` : ''}${p.autoHunt ? ` · next automatic search at ${esc(p.huntTime)}` : ''}`
      : 'Ready when you are.';
    box.innerHTML = `
      <section class="panel hunt ${h ? 'busy' : ''}">
        <span class="avatar" style="background:${marco?.p.look.shirt || '#3B82F6'}">${esc(mName[0])}</span>
        <div class="hunt-text"><b>${h ? `${esc(mName)} is on it` : hasProfile ? `${esc(mName)}, your job scout` : 'Let’s find your next job'}</b><span class="muted">${statusLine}</span></div>
        <div class="hunt-act">
          ${h ? (h.status === 'WAITING_SHIFT' ? `<button class="primary" data-hurry="${h.id}">Search now</button>` : '<span class="spinner" aria-label="Searching"></span>')
            : `<button class="primary" id="huntGo" ${hasProfile ? '' : 'disabled'}>${icon('career')} Find jobs now</button>`}
        </div>
      </section>
      ${c.leads.length ? `<nav class="seg" role="tablist">${JOB_TABS.map(([k, l]) => `<button role="tab" data-jt="${k}" class="${k === jobTab ? 'on' : ''}">${l}<i>${count(k)}</i></button>`).join('')}</nav>
      <div class="jobs">${list.map(jobCard).join('') || `<p class="empty-s">${jobTab === 'foryou' ? 'No new matches right now. Press “Find jobs now” or wait for the daily search.' : 'Nothing here yet.'}</p>`}</div>`
      : hasProfile ? `<div class="panel cta">${icon('career', 'big')}<h3>${h ? 'Searching…' : 'No jobs yet'}</h3><p class="muted">${h ? 'New matches appear here as soon as the search finishes. You can leave this page.' : 'Press “Find jobs now” and your matches appear here, ranked by how well they fit you.'}</p></div>` : ''}`;
    const go = $('#huntGo', box); if (go) go.onclick = async () => { go.disabled = true; try { await api('/api/career/hunt', {}); } catch (e) { alert(e.message); } renderCareer(); };
    box.querySelectorAll('[data-hurry]').forEach(b => b.onclick = async () => { await api(`/api/tasks/${b.dataset.hurry}/urgent`, {}); renderCareer(); });
    box.querySelectorAll('[data-jt]').forEach(b => b.onclick = () => { jobTab = b.dataset.jt; renderCareer(); });
    box.querySelectorAll('[data-st]').forEach(b => b.onclick = async () => {
      const card = b.closest('[data-url]'); card.classList.add('leaving');
      await api('/api/career/lead', { url: card.dataset.url, status: b.dataset.st }); renderCareer();
    });
    box.querySelectorAll('[data-kit]').forEach(b => b.onclick = async () => {
      const card = b.closest('[data-url]');
      if (b.dataset.kit) return openTask(b.dataset.kit);
      b.disabled = true; b.textContent = 'Elena is writing…';
      try { await api('/api/career/kit', { url: card.dataset.url }); } catch (e) { alert(e.message); }
      renderCareer();
    });
  }
  function jobCard(l) {
    const f = Math.round(+l.fit || 0), url = /^https?:/.test(l.url) ? l.url : '#';
    const kit0 = l.kitTaskId ? tasks.find(t => t.id === l.kitTaskId) : null, kit = kit0 && !['FAILED', 'CANCELLED'].includes(kit0.status) ? kit0 : null, kitReady = kit?.status === 'DONE';
    const remote = l.remote === true || /remote/i.test(String(l.remote)) ? 'Remote' : '';
    return `<article class="job" data-url="${esc(l.url)}">
      <div class="job-top"><div class="fit ${fitClass(f)}" style="--f:${f}" title="Fit score: ${f} of 100">${f}</div>
        <div class="job-title"><a href="${esc(url)}" target="_blank" rel="noopener">${esc(l.title)}</a><span>${esc(l.company)}</span></div>
        ${l.status !== 'new' ? `<span class="pill ${l.status === 'offer' ? 'good' : l.status === 'interview' ? 'run' : ['hidden', 'rejected'].includes(l.status) ? '' : 'wait'}">${JOB_STATUS[l.status]}</span>` : ''}</div>
      <div class="tags">${[l.location, remote, l.salary, l.posted && `Posted ${l.posted}`].filter(Boolean).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
      ${l.why ? `<p class="job-why">${esc(l.why)}</p>` : ''}${l.gaps ? `<p class="job-gap"><b>Gap:</b> ${esc(l.gaps)}</p>` : ''}
      <div class="job-act"><a class="btn primary" href="${esc(url)}" target="_blank" rel="noopener">View job ↗</a>
        <button data-kit="${kit ? esc(kit.id) : ''}" ${kit && !kitReady ? 'disabled' : ''}>${kitReady ? 'Open application kit' : kit ? 'Elena is writing…' : 'Cover letter'}</button>
        <span class="sp"></span>${(NEXT[l.status] || []).map(([t, st, cls]) => `<button class="${cls}" data-st="${st}" ${t === '✕' ? 'title="Not for me" aria-label="Not for me"' : ''}>${t}</button>`).join('')}</div>
    </article>`;
  }
  async function openTask(id) {
    const t = await api(`/api/tasks/${id}`), m = $('#taskModal');
    m.classList.remove('hidden');
    const files = t.files.filter(f => !/^(job\.json|events\.jsonl)$/.test(f));
    $('#taskSheet').innerHTML = `<div class="sheet-head"><h2>${esc(t.title)}</h2><button class="ghost" id="tClose">✕</button></div>
      <div class="meta"><span class="pill ${STATUS(t.status)}">${STATUS_TEXT[t.status] || t.status}</span><span class="muted">${t.projectDir ? esc(t.projectDir) + ' · ' : ''}${t.costUsd ? `$${t.costUsd.toFixed(2)}` : ''}</span></div>
      ${t.error ? `<div class="smsg err">${esc(t.error)}</div>` : ''}${t.waitNote && t.status === 'WAITING_SHIFT' ? `<div class="smsg ok">${esc(t.waitNote)}. Their evening is protected.</div>` : ''}
      ${t.request ? `<details><summary><b>Request</b></summary><p>${esc(t.request)}</p></details>` : ''}
      ${t.result ? md(t.result) : '<p class="muted">No result yet.</p>'}
      ${t.result ? '<button id="tCopy" class="ghost">Copy result</button>' : ''}
      ${files.length ? `<h4>Files</h4><ul>${files.map(f => `<li><a href="/tfiles/${t.id}/${f.split('/').map(encodeURIComponent).join('/')}" target="_blank">${esc(f)}</a></li>`).join('')}</ul>` : ''}
      ${t.log?.length ? `<details><summary>Log</summary><pre class="tlog">${esc(t.log.join('\n'))}</pre></details>` : ''}
      <div class="row">${t.status === 'WAITING_SHIFT' ? '<button data-act="urgent">Do it now (overtime)</button>' : ''}
      ${['RUNNING', 'STARTING', 'QUEUED', 'WAITING_SHIFT'].includes(t.status) ? '<button data-act="cancel">Cancel</button>' : ''}
      ${['FAILED', 'CANCELLED'].includes(t.status) ? '<button data-act="retry" class="primary">Retry</button>' : ''}
      ${['DONE', 'FAILED', 'CANCELLED'].includes(t.status) ? '<button data-act="archive" class="ghost">Archive</button>' : ''}</div>`;
    $('#tClose').onclick = () => m.classList.add('hidden');
    const cp = $('#tCopy'); if (cp) cp.onclick = () => { navigator.clipboard?.writeText(t.result); cp.textContent = 'Copied ✓'; };
    $('#taskSheet').querySelectorAll('[data-act]').forEach(b => b.onclick = async () => { await api(`/api/tasks/${id}/${b.dataset.act}`, {}); if (b.dataset.act === 'archive') m.classList.add('hidden'); else openTask(id); });
  }
  $('#taskModal').addEventListener('click', (e) => { if (e.target.id === 'taskModal') e.target.classList.add('hidden'); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && openId) close(); });

  const readyCount = () => tasks.filter(t => t.status === 'DONE' && !t.archived).length;
  const listeners = new Set();
  function onEvent(ev) {
    if (ev.type === 'person') applyPerson(ev.id, ev.person);
    if (ev.type === 'career' && onPage('career')) renderCareer();
    if (ev.type === 'task') {
      const i = tasks.findIndex(t => t.id === ev.task.id); if (i >= 0) tasks[i] = ev.task; else tasks.unshift(ev.task);
      renderWorkList(); if (onPage('career') && ev.task.dept === 'career') renderCareer();
      if (openId && tab === 'ask') render();
      listeners.forEach(f => f(ev));
    }
  }
  return { onEvent, openPerson, openTask, renderTeam, renderDept, teamSummary, tasks: () => tasks, readyCount, onTask: (f) => listeners.add(f), taskRow, wireTaskRows };
}
