// App shell: sidebar navigation + Home, Inbox, Calendar and Connections pages.
// Reels, Work, Career, Social and Team reuse the office/people modules; the 3D Office is the "office" page.
const $ = (s, r = document) => r.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NEEDS_YOU = (j) => /^AWAITING_OWNER/.test(j.status) || ['NEEDS_OWNER', 'FAILED', 'PUBLISH_FAILED'].includes(j.status);

const ICON = {
  desk: '<path d="M4 18v-1a8 8 0 0 1 16 0v1"/><path d="M2 18h20"/><path d="M12 9V7"/><circle cx="12" cy="5.5" r="1.5"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  office: '<path d="M3 21V8l9-5 9 5v13"/><path d="M9 21v-6h6v6"/><path d="M8 10h.01M12 10h.01M16 10h.01"/>',
  reels: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 9 5 3-5 3z"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13l3.5 7v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  work: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
  career: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  social: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.2a5 5 0 0 1 5.5 4.8"/>',
  plug: '<path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0z"/><path d="M12 17v5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
  collapse: '<path d="M15 6l-6 6 6 6"/>', menu: '<path d="M4 7h16M4 12h16M4 17h10"/>', refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>', check: '<path d="M20 6 9 17l-5-5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>', auto: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>', plus: '<path d="M12 5v14M5 12h14"/>',
};
export const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n] || ''}</svg>`;

const ago = (ms) => { const s = (Date.now() - ms) / 1000; return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
const timeOf = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

// ---------------- appearance: system / light / dark (first paint is set by the script in index.html <head>) ----------------
function initTheme() {
  const root = document.documentElement, mq = matchMedia('(prefers-color-scheme: dark)');
  const meta = document.querySelector('meta[name=theme-color]');
  const saved = () => { const p = localStorage.getItem('theme'); return p === 'light' || p === 'dark' ? p : 'system'; };
  const apply = () => {
    const pick = saved(), t = pick === 'system' ? (mq.matches ? 'dark' : 'light') : pick;
    root.classList.add('theme-switching');
    root.dataset.theme = t;
    if (meta) meta.content = t === 'dark' ? '#0f0f0e' : '#f2f1ee';
    document.querySelectorAll('[data-theme-pick]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.themePick === pick)));
    window.dispatchEvent(new CustomEvent('themechange', { detail: t }));
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
  };
  document.querySelectorAll('[data-theme-pick]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.themePick === 'system') localStorage.removeItem('theme'); else localStorage.setItem('theme', b.dataset.themePick);
    apply();
  }));
  // arrow keys move between the three options, as a radio group should
  document.querySelector('.themeseg')?.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const bs = [...document.querySelectorAll('[data-theme-pick]')], i = bs.indexOf(document.activeElement);
    const n = bs[(i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? bs.length - 1 : 1)) % bs.length];
    e.preventDefault(); n.focus(); n.click();
  });
  mq.addEventListener('change', () => { if (saved() === 'system') apply(); });
  apply();
}

export function initShell({ STATE, api, md, people, hooks, setSceneVisible }) {
  document.querySelectorAll('[data-icon]').forEach(el => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)));
  initTheme();
  const PAGES = ['desk', 'home', 'office', 'reels', 'clips', 'inbox', 'calendar', 'work', 'reports', 'career', 'social', 'accounts', 'team', 'connections', 'settings'];
  let google = { connected: false }, mail = null, mailBox = 'inbox', mailQ = '', openMail = null, cal = null;

  // ---------------- router ----------------
  const NAV_OF = { reports: 'work', clips: 'reels', connections: 'settings' };
  function go(page, push = true, skipRender = false) {
    if (!PAGES.includes(page)) page = 'home';
    document.body.dataset.page = page;
    const navPage = NAV_OF[page] || page;                 // merged pages light up their parent in the sidebar
    document.querySelectorAll('#sidebar [data-page]').forEach(b => b.classList.toggle('on', b.dataset.page === navPage));
    document.querySelectorAll('.subnav [data-page]').forEach(b => { const on = b.dataset.page === page; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'page' : 'false'); });
    document.querySelectorAll('.page').forEach(p => p.classList.toggle('on', p.id === `page-${page}`));
    setSceneVisible(page === 'office');
    if (push) history.replaceState(null, '', page === 'home' ? '/' : `/?page=${page}`);
    if (!skipRender) ({ desk: renderDesk, home: renderHome, settings: () => hooks.openSettings(), reels: hooks.openReels, clips: renderClips, inbox: renderInbox, calendar: renderCalendar, work: () => people.renderDept('work'), reports: renderReports,
      career: () => people.renderDept('career'), social: () => { people.renderDept('social'); hooks.openInsights(); }, team: people.renderTeam, accounts: renderAccounts,
      connections: renderConnections }[page] || (() => {}))();
    document.body.classList.remove('nav-open'); $('#menuBtn')?.setAttribute('aria-expanded', 'false');
    const label = document.querySelector(`#sidebar [data-page="${navPage}"] span`)?.textContent || 'AI Office';
    $('#mTitle').textContent = label; document.title = `${label} · AI Office`;
    $('.page.on')?.scrollTo?.(0, 0);
  }
  document.querySelectorAll('button[data-page]').forEach(b => b.addEventListener('click', () => go(b.dataset.page)));
  $('#navToggle').onclick = () => { document.body.classList.toggle('nav-mini'); try { localStorage.setItem('nav.mini', document.body.classList.contains('nav-mini') ? '1' : ''); } catch {} };
  $('#menuBtn').onclick = (e) => { e.stopPropagation(); const open = document.body.classList.toggle('nav-open'); e.currentTarget.setAttribute('aria-expanded', String(open)); };
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('nav-open')) { document.body.classList.remove('nav-open'); $('#menuBtn').focus(); } });
  $('#main').addEventListener('click', () => document.body.classList.remove('nav-open'));
  try { if (localStorage.getItem('nav.mini')) document.body.classList.add('nav-mini'); } catch {}
  addEventListener('keydown', (e) => {
    if (e.target.closest('input,textarea,select') || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = { d: 'desk', g: 'home', h: 'home', o: 'office', r: 'reels', i: 'inbox', c: 'calendar', w: 'work', j: 'career', s: 'social', t: 'team' }[e.key];
    if (k && document.body.dataset.gpending) { delete document.body.dataset.gpending; go(k); }
    else if (e.key === 'g') { document.body.dataset.gpending = '1'; setTimeout(() => delete document.body.dataset.gpending, 900); }
  });

  // ---------------- badges ----------------
  function badges() {
    const set = (id, n) => {
      const els = [$(id), ...document.querySelectorAll(`[data-mirror="${id.slice(1)}"]`)].filter(Boolean);
      els.forEach(b => { b.textContent = n > 99 ? '99+' : n; b.classList.toggle('hidden', !n); });
    };
    set('#bReels', STATE.jobs.filter(NEEDS_YOU).length);
    const unseen = unseenReports().length;               // Tasks and its Results tab show the same number
    set('#bWork', unseen);
    set('#bReports', unseen);
    set('#bDesk', document.body.dataset.page === 'desk' ? 0 : deskUnread);
    set('#bInbox', mail?.unread || 0);
    const s = people.teamSummary(); $('#officeStat').textContent = `${s.working} working · ${s.total - s.working - s.home} on a break · ${s.home} at home`;
  }
  setInterval(badges, 3000);
  people.onTask(() => { badges(); if (document.body.dataset.page === 'home') renderHome(); if (document.body.dataset.page === 'reports') renderReports(); });

  // ---------------- Google data ----------------
  async function loadGoogle() { google = await api('/api/google/status').catch(() => ({ connected: false })); return google; }
  async function loadMail(force) {
    if (!google.connected) return null;
    try { mail = await api(`/api/mail?box=${mailBox}&q=${encodeURIComponent(mailQ)}${force ? '&t=' + Date.now() : ''}`); }
    catch (e) { mail = { error: e.message, messages: [] }; }
    badges(); return mail;
  }
  async function loadCal() { if (!google.connected) return null; try { cal = await api('/api/calendar?days=7'); } catch (e) { cal = { error: e.message }; } return cal; }
  const connectCard = (what) => `<div class="cta">${icon('mail', 'big')}<h3>Connect your Google account</h3>
    <p class="muted">See your ${what} here, get AI reply drafts, and let Grace plan your day. Read and drafts only: the office never sends email.</p>
    <button class="primary" data-gconnect>Connect Google</button><button class="ghost" data-page-go="connections">Setup help</button></div>`;
  const wireCta = (root) => {
    root.querySelectorAll('[data-gconnect]').forEach(b => b.onclick = connectGoogle);
    root.querySelectorAll('[data-page-go]').forEach(b => b.onclick = () => go(b.dataset.pageGo));
  };
  async function connectGoogle() {
    try { const { url } = await api('/api/google/connect', {}); location.href = url; }
    catch (e) { go('connections'); flash(e.message, false); }
  }
  function flash(text, ok = true) { const f = $('#flash'); f.textContent = text; f.className = `flash ${ok ? 'ok' : 'err'}`; clearTimeout(flash.t); flash.t = setTimeout(() => f.classList.add('hidden'), 6000); }

  // ---------------- Home ----------------
  async function renderHome() {
    const root = $('#homeBody'), h = new Date().getHours();
    const s = people.teamSummary(), tasks = people.tasks(), needs = STATE.jobs.filter(NEEDS_YOU);
    const running = tasks.filter(t => ['RUNNING', 'STARTING'].includes(t.status)), ready = tasks.filter(t => t.status === 'DONE' && !t.archived);
    const live = STATE.jobs.filter(j => /RUNNING|RESUMING|QUEUED/.test(j.status));
    const reels = [...needs, ...live.filter(j => !needs.includes(j))].slice(0, 4);
    const today = (cal && !cal.error ? cal : []).filter(e => new Date(e.start).toDateString() === new Date().toDateString());
    const reelPill = (j) => `<span class="pill ${/RUNNING|QUEUED|RESUMING/.test(j.status) ? 'run' : NEEDS_YOU(j) ? 'wait' : 'good'}">${NEEDS_YOU(j) ? 'Needs you' : 'In progress'}</span>`;
    const stats = [
      [needs.length, 'Reels need you', 'reels', needs.length > 0],
      [unseenReports().length, 'New results', 'reports'],
      google.connected && [mail?.unread != null ? Number(mail.unread).toLocaleString() : '…', 'Unread emails', 'inbox'],
      google.connected && [today.length, 'Events today', 'calendar'],
      [`${s.working}<small>/${s.total}</small>`, 'People working', 'team'],
    ].filter(Boolean);
    root.innerHTML = `
      <header class="hello"><p class="eyebrow">${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        <h1>Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}.</h1>
        <p class="lede">${needs.length ? `<button class="mark" data-go="reels">${needs.length} ${needs.length === 1 ? 'reel needs' : 'reels need'} your review</button>` : 'Nothing is waiting for you'}${unseenReports().length ? `, ${unseenReports().length} new ${unseenReports().length === 1 ? 'result' : 'results'} to read` : ''}. ${s.working ? `${s.working} of your team ${s.working === 1 ? 'is' : 'are'} working.` : 'Your team is resting.'}</p></header>
      <form class="ask" id="homeAsk">
        <label for="homeAskIn">What do you need?</label>
        <div class="ask-row"><textarea id="homeAskIn" rows="1" placeholder="e.g. a reel about why cats purr…"></textarea><button class="primary">Ask Ava</button></div>
        <div class="ask-hints">${['Make a reel', 'Build or fix a website', 'Find me jobs', 'Plan my social posts'].map(o => `<button type="button" data-ask="${o}">${o}</button>`).join('')}</div>
      </form>
      <div class="stats">${stats.map(([n, l, g, hot]) => `<button class="stat ${hot ? 'hot' : ''}" data-go="${g}"><b>${n}</b><span>${l}</span></button>`).join('')}</div>
      <div class="cols">
        <section class="panel"><div class="sechead"><h3>Reels</h3><button class="link" data-go="reels">Open reels</button></div>
          ${reels.map(j => `<button class="reelcard" data-go="reels"><b>${esc(j.topic || j.id)}</b>${reelPill(j)}</button>`).join('')
            || `<p class="empty-s">No reel in progress.</p><button class="ghost slim" data-newreel>Start a reel</button>`}</section>
        <section class="panel"><div class="sechead"><h3>Tasks</h3><button class="link" data-go="work">All tasks</button></div>
          <div class="plist" id="homeTasks">${[...running, ...ready].slice(0, 5).map(people.taskRow).join('') || '<p class="empty-s">Nothing running. Ask Ava or assign a task.</p>'}</div>
          ${s.people.length ? `<div class="sechead"><h3>Working now</h3><button class="link" data-go="team">Team</button></div>
          ${s.people.slice(0, 4).map(p => `<div class="mini"><b>${esc(p.name)}</b> <span class="muted">${esc(p.role)}</span><small>${esc(p.task)}</small></div>`).join('')}` : ''}</section>
        ${google.connected ? `<section class="panel"><div class="sechead"><h3>Today</h3><button class="link" data-go="calendar">Calendar</button></div>
          ${cal?.error ? `<p class="err">${esc(cal.error)}</p>` : today.map(evRow).join('') || '<p class="empty-s">Nothing scheduled today.</p>'}
          <div class="sechead"><h3>Inbox</h3><button class="link" data-go="inbox">Open inbox</button></div>
          ${mail?.error ? `<p class="err">${esc(mail.error)}</p>` : (mail?.messages || []).slice(0, 4).map(mailRow).join('') || '<p class="empty-s">Inbox zero.</p>'}</section>` : ''}
      </div>
      ${google.connected ? '' : `<div class="connect-strip">${icon('mail')}<div><b>Connect Google</b><span class="muted">See your inbox and calendar here. The office only reads mail and saves drafts; it never sends.</span></div><button data-gconnect>Connect</button></div>`}`;
    root.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
    root.querySelectorAll('[data-newreel]').forEach(b => b.onclick = () => { go('reels'); setTimeout(() => $('#newBtn').click(), 50); });
    root.querySelectorAll('[data-mid]').forEach(b => b.onclick = () => { go('inbox'); showMail(b.dataset.mid); });
    const inp = $('#homeAskIn'), size = () => { inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 140) + 'px'; };
    inp.addEventListener('input', size);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#homeAsk').requestSubmit(); } });
    $('#homeAsk').onsubmit = (e) => { e.preventDefault(); const t = inp.value.trim(); if (t) askAva(t); else inp.focus(); };
    root.querySelectorAll('[data-ask]').forEach(b => b.onclick = () => askAva(b.dataset.ask));
    people.wireTaskRows($('#homeTasks'));
    wireCta(root);
  }
  // Home hands a request straight to the front desk and opens the conversation.
  async function askAva(text) { go('desk', true, true); await renderDesk(); if (!deskTyping) deskSay(text); }
  const mailRow = (m) => `<button class="mrow ${m.unread ? 'unread' : ''} ${openMail?.id === m.id ? 'on' : ''}" data-mid="${m.id}">
    <span class="avatar" style="background:hsl(${[...m.from].reduce((a, c) => a + c.charCodeAt(0), 0) % 360} 55% 45%)">${esc((m.from[0] || '?').toUpperCase())}</span>
    <span class="mmeta"><span class="mtop"><b>${esc(m.from)}</b><small>${ago(m.date)}</small></span><span class="msub">${m.important ? '<i class="imp"></i>' : ''}${esc(m.subject)}</span><small class="muted">${esc(m.snippet)}</small></span></button>`;
  const evRow = (e) => `<a class="evrow" href="${esc(e.link || '#')}" target="_blank" rel="noopener"><span class="etime">${e.allDay ? 'All day' : `${timeOf(e.start)}<small>${timeOf(e.end)}</small>`}</span>
    <span><b>${esc(e.title)}</b>${e.location ? `<small class="muted">${esc(e.location)}</small>` : ''}${e.meet ? '<small class="meet">Video call</small>' : ''}</span></a>`;

  // ---------------- Reports: every finished task reports back here ----------------
  const FINISHED = ['DONE', 'FAILED', 'CANCELLED'];
  const seenSet = () => { try { return new Set(JSON.parse(localStorage.getItem('reports.seen') || '[]')); } catch { return new Set(); } };
  const markSeen = (ids) => { const s = seenSet(); ids.forEach(i => s.add(i)); try { localStorage.setItem('reports.seen', JSON.stringify([...s].slice(-500))); } catch {} };
  const finishedTasks = () => people.tasks().filter(t => FINISHED.includes(t.status) && !t.archived)
    .sort((a, b) => new Date(b.finishedAt || b.updatedAt) - new Date(a.finishedAt || a.updatedAt));
  const unseenReports = () => { const s = seenSet(); return finishedTasks().filter(t => !s.has(t.id)); };
  const summaries = {};
  const gist = (md) => (md || '').split(/\r?\n/).map(l => l.replace(/^#+\s*|\*\*|`/g, '').trim()).filter(Boolean).slice(0, 3).join(' ').slice(0, 220);
  async function renderReports() {
    const root = $('#reportsBody'), list = finishedTasks(), seen = seenSet();
    const row = (t) => `<button class="repcard ${seen.has(t.id) ? '' : 'new'}" data-tid="${t.id}">
      <span class="rtop"><b>${esc(t.title)}</b><span class="pill ${t.status === 'DONE' ? 'good' : 'bad'}">${t.status === 'DONE' ? 'Done' : t.status === 'FAILED' ? 'Failed' : 'Cancelled'}</span></span>
      <small class="muted">${esc(t.dept || '')} · finished ${(w => w === 'now' ? 'just now' : w + ' ago')(ago(new Date(t.finishedAt || t.updatedAt).getTime()))}${t.costUsd ? ` · $${t.costUsd.toFixed(2)}` : ''}</small>
      <span class="rsum" data-sum="${t.id}">${esc(t.status === 'FAILED' ? (t.error || '') : (summaries[t.id] ?? ''))}</span></button>`;
    root.innerHTML = list.map(row).join('') || '<p class="empty-s">Nothing has finished yet. Tasks you assign report here when they are done.</p>';
    root.querySelectorAll('[data-tid]').forEach(b => b.onclick = () => { markSeen([b.dataset.tid]); b.classList.remove('new'); badges(); people.openTask(b.dataset.tid); });
    for (const t of list.slice(0, 40)) {                                    // load the one-line summary of each finished task
      if (t.status !== 'DONE' || summaries[t.id] !== undefined) continue;
      api(`/api/tasks/${t.id}`).then(r => { summaries[t.id] = gist(r.result); const el = root.querySelector(`[data-sum="${t.id}"]`); if (el) el.textContent = summaries[t.id]; }).catch(() => {});
    }
  }
  $('#repReadAll').onclick = () => { markSeen(finishedTasks().map(t => t.id)); badges(); renderReports(); };

  // ---------------- Inbox ----------------
  async function renderInbox(force) {
    const root = $('#inboxBody');
    if (!google.connected) { root.innerHTML = connectCard('inbox'); wireCta(root); return; }
    if (!$('#mList', root)) {
      root.innerHTML = `<div class="mailwrap"><div class="mside">
        <div class="mtools"><input id="mSearch" type="search" placeholder="Search mail" value="${esc(mailQ)}"><button class="iconbtn" id="mRefresh" title="Refresh">${icon('refresh')}</button></div>
        <div class="chips" id="mBoxes">${[['inbox', 'All'], ['unread', 'Unread'], ['important', 'Important'], ['starred', 'Starred'], ['sent', 'Sent']].map(([k, l]) => `<button data-box="${k}" class="${k === mailBox ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="mmeta-line muted small" id="mInfo"></div><div id="mList" class="mlist"><p class="empty-s">Loading…</p></div></div>
        <div class="mread" id="mRead"><div class="empty">${icon('mail', 'big')}<b>Pick an email</b>Read it here, then write a reply or ask Grace to draft one.</div></div></div>`;
      $('#mRefresh', root).onclick = () => renderInbox(true);
      let t; $('#mSearch', root).oninput = (e) => { clearTimeout(t); t = setTimeout(() => { mailQ = e.target.value.trim(); renderInbox(true); }, 400); };
      root.querySelectorAll('[data-box]').forEach(b => b.onclick = () => { mailBox = b.dataset.box; root.querySelectorAll('[data-box]').forEach(x => x.classList.toggle('on', x === b)); renderInbox(true); });
      force = true;
    }
    if (force || !mail) { $('#mList', root).innerHTML = '<p class="empty-s">Loading…</p>'; await loadMail(force); }
    $('#mInfo', root).textContent = mail.error ? '' : `${mail.unread ?? 0} unread in inbox`;
    $('#mList', root).innerHTML = mail.error ? `<p class="err">${esc(mail.error)}</p>` : mail.messages.map(mailRow).join('') || '<p class="empty-s">No messages here.</p>';
    $('#mList', root).querySelectorAll('[data-mid]').forEach(b => b.onclick = () => showMail(b.dataset.mid));
  }
  async function showMail(id) {
    const box = $('#mRead'); if (!box) return;
    document.querySelectorAll('.mrow').forEach(r => r.classList.toggle('on', r.dataset.mid === id));
    box.innerHTML = '<p class="empty-s">Opening…</p>';
    let m; try { m = await api(`/api/mail/${id}`); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    openMail = m;
    box.innerHTML = `<div class="mhead"><h2>${esc(m.subject || '(no subject)')}</h2>
        <div class="mfrom"><b>${esc(m.from)}</b> <span class="muted">${esc(/<([^>]+)>/.exec(m.fromRaw)?.[1] || '')}</span><small class="muted">${new Date(m.date).toLocaleString()}</small></div>
        <a class="link" href="https://mail.google.com/mail/u/0/#all/${esc(m.threadId)}" target="_blank" rel="noopener">Open in Gmail ↗</a></div>
      <div class="mbody">${esc(m.text) || '<span class="muted">(no text content)</span>'}</div>
      <div class="reply"><div class="sechead"><h3>Reply</h3><span class="muted small">Saved to Gmail as a draft. You send it from Gmail.</span></div>
        <textarea id="rText" rows="6" placeholder="Write your reply, or ask Grace to draft it…"></textarea>
        <div class="wrow"><button id="rAsk">✨ Ask Grace to draft</button><span id="rMsg" class="small muted"></span><button class="primary" id="rSave">Save as draft</button></div></div>`;
    $('#rSave').onclick = async () => {
      const text = $('#rText').value.trim(); if (!text) return;
      try { await api(`/api/mail/${id}/draft`, { text }); $('#rMsg').textContent = 'Draft saved in Gmail ✓'; } catch (e) { $('#rMsg').textContent = e.message; }
    };
    $('#rAsk').onclick = async () => {
      $('#rAsk').disabled = true; $('#rMsg').textContent = 'Grace is writing…';
      try {
        const t = await api(`/api/mail/${id}/ask`, { note: $('#rText').value.trim() ? `My notes for the reply: ${$('#rText').value.trim()}` : '' });
        pendingDraft = { taskId: t.id, mailId: id };
      } catch (e) { $('#rMsg').textContent = e.message; $('#rAsk').disabled = false; }
    };
  }
  let pendingDraft = null;
  people.onTask(async (ev) => {
    if (!pendingDraft || ev.task.id !== pendingDraft.taskId) return;
    if (ev.task.status === 'DONE') {
      const t = await api(`/api/tasks/${ev.task.id}`);
      if (openMail?.id === pendingDraft.mailId && $('#rText')) { $('#rText').value = (t.result || '').replace(/^#.*\n/, '').trim(); $('#rMsg').textContent = 'Draft ready. Edit it, then save.'; $('#rAsk').disabled = false; }
      pendingDraft = null;
    } else if (['FAILED', 'CANCELLED'].includes(ev.task.status)) { if ($('#rMsg')) { $('#rMsg').textContent = `Grace couldn't draft it: ${ev.task.error || ev.task.status}`; $('#rAsk').disabled = false; } pendingDraft = null; }
  });

  // ---------------- Account manager (Facebook + YouTube + Telegram) ----------------
  let acc = null, accFilter = 'all', accOpen = null, accDraft = null;
  const PLAT = { facebook: ['Facebook', '#4f8cff'], youtube: ['YouTube', '#ff5a5a'], telegram: ['Telegram', '#29a9eb'] };
  const accRow = (m) => `<button class="mrow ${accOpen?.id === m.id ? 'on' : ''} ${m.replied || m.own ? '' : 'unread'}" data-aid="${esc(m.id)}">
    <span class="avatar" style="background:${PLAT[m.platform][1]}">${esc((m.author[0] || '?').toUpperCase())}</span>
    <span class="mmeta"><span class="mtop"><b>${esc(m.author)}</b><small>${ago(m.at)}</small></span>
    <span class="msub"><small>${PLAT[m.platform][0]} · ${m.kind}</small>${m.replied ? ' <small class="muted">✓ replied</small>' : ''}</span><small class="muted">${esc(m.text.slice(0, 110))}</small></span></button>`;
  async function renderAccounts(force) {
    const root = $('#accBody');
    if (!$('#aList', root)) {
      root.innerHTML = `<div class="mailwrap"><div class="mside">
        <div class="mtools"><button id="aNew">+ New Telegram message</button><button class="iconbtn" id="aRefresh" title="Refresh">${icon('refresh')}</button></div>
        <div class="chips" id="aFilters">${[['all', 'All'], ['todo', 'Needs reply'], ['facebook', 'Facebook'], ['youtube', 'YouTube'], ['telegram', 'Telegram']].map(([k, l]) => `<button data-f="${k}" class="${k === accFilter ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="mmeta-line muted small" id="aInfo"></div><div id="aList" class="mlist"><p class="empty-s">Loading…</p></div></div>
        <div class="mread" id="aRead"><div class="empty">${icon('chat', 'big')}<b>Pick a comment or message</b>Read it here, then reply, or ask Jay to draft one.</div></div></div>`;
      $('#aRefresh', root).onclick = () => renderAccounts(true);
      $('#aNew', root).onclick = () => newTelegram();
      root.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { accFilter = b.dataset.f; root.querySelectorAll('[data-f]').forEach(x => x.classList.toggle('on', x === b)); paintAccList(); });
      force = true;
    }
    if (force || !acc) { $('#aList', root).innerHTML = '<p class="empty-s">Loading…</p>'; try { acc = await api(`/api/accounts${force ? '?fresh=1' : ''}`); } catch (e) { $('#aList', root).innerHTML = `<p class="err">${esc(e.message)}</p>`; return; } }
    paintAccList();
  }
  function paintAccList() {
    const st = acc.status, none = !st.facebook.connected && !st.youtube.connected && !st.telegram.connected;
    const items = acc.items.filter(m => accFilter === 'all' ? true : accFilter === 'todo' ? !m.replied && !m.own : m.platform === accFilter);
    const todo = acc.items.filter(m => !m.replied && !m.own).length;
    const b = $('#bAcc'); if (b) { b.textContent = todo; b.classList.toggle('hidden', !todo); }
    $('#aInfo').textContent = none ? '' : `${todo} waiting for a reply · ${['facebook', 'youtube', 'telegram'].filter(k => st[k].connected).map(k => PLAT[k][0]).join(', ')}`;
    const errs = Object.entries(acc.errors || {}).map(([k, v]) => `<p class="err small"><b>${PLAT[k][0]}:</b> ${esc(v)}</p>`).join('');
    $('#aList').innerHTML = (none ? '<p class="empty-s">No accounts connected yet. Connect Facebook, YouTube or a Telegram bot on the Connections page.</p>' : '')
      + errs + items.map(accRow).join('') + (!none && !items.length ? '<p class="empty-s">Nothing here.</p>' : '');
    $('#aList').querySelectorAll('[data-aid]').forEach(x => x.onclick = () => showAcc(x.dataset.aid));
  }
  async function showAcc(id) {
    const m = acc.items.find(x => x.id === id); if (!m) return; accOpen = m;
    document.querySelectorAll('#aList .mrow').forEach(r => r.classList.toggle('on', r.dataset.aid === id));
    const box = $('#aRead'); box.innerHTML = '<p class="empty-s">Opening…</p>';
    let msgs = []; if (m.kind === 'message') { try { msgs = (await api(`/api/accounts/thread?id=${encodeURIComponent(id)}`)).messages; } catch (e) { msgs = [{ from: 'error', text: e.message, at: Date.now() }]; } }
    const body = m.kind === 'message' ? msgs.map(x => `<div class="mbody" style="${x.out ? 'text-align:right;opacity:.85' : ''}"><small class="muted">${esc(x.out ? 'You' : x.from)} · ${new Date(x.at).toLocaleString()}</small><br>${esc(x.text)}</div>`).join('') : `<div class="mbody">${esc(m.text)}</div>`;
    box.innerHTML = `<div class="mhead"><h2>${esc(m.author)}</h2>
        <div class="mfrom"><b>${PLAT[m.platform][0]} ${m.kind}</b>${m.context ? ` <span class="muted">on ${esc(m.context)}</span>` : ''}<small class="muted">${new Date(m.at).toLocaleString()}</small></div>
        ${m.url ? `<a class="link" href="${esc(m.url)}" target="_blank" rel="noopener">Open original ↗</a>` : ''}</div>${body}
      <div class="reply"><div class="sechead"><h3>Reply</h3><span class="muted small">Sent to ${PLAT[m.platform][0]} as soon as you press Send.</span></div>
        <textarea id="aText" rows="5" placeholder="Write your reply, or ask Jay to draft it…"></textarea>
        <div class="wrow"><button id="aAsk">✨ Ask Jay to draft</button><span id="aMsg" class="small muted"></span><button class="primary" id="aSend">Send reply</button></div></div>`;
    $('#aSend').onclick = async () => {
      const text = $('#aText').value.trim(); if (!text) return;
      if (!confirm(`Send this reply to ${m.author} on ${PLAT[m.platform][0]}?\n\n${text.slice(0, 300)}`)) return;
      $('#aSend').disabled = true; $('#aMsg').textContent = 'Sending…';
      try { await api('/api/accounts/reply', { id, text }); acc = await api('/api/accounts?fresh=1'); paintAccList(); showAcc(id); }
      catch (e) { $('#aMsg').textContent = e.message; $('#aSend').disabled = false; }
    };
    $('#aAsk').onclick = async () => {
      $('#aAsk').disabled = true; $('#aMsg').textContent = 'Jay is writing…';
      try { const t = await api('/api/accounts/draft', { platform: m.platform, kind: m.kind, author: m.author, context: m.context, text: m.text, note: $('#aText').value.trim() ? `My notes for the reply: ${$('#aText').value.trim()}` : '' }); accDraft = { taskId: t.id, id }; }
      catch (e) { $('#aMsg').textContent = e.message; $('#aAsk').disabled = false; }
    };
  }
  addEventListener('accounts-live', () => { if (document.body.dataset.page === 'accounts' && !accOpen) renderAccounts(true); });
  function newTelegram() {
    const chats = acc?.status?.telegram?.chats || [];
    if (!acc?.status?.telegram?.connected) { alert('Connect a Telegram bot first (Connections page).'); return; }
    const box = $('#aRead'); accOpen = null;
    box.innerHTML = `<div class="mhead"><h2>New Telegram message</h2><small class="muted">A bot can only message people or groups that have messaged it first, or a channel it is an admin of.</small></div>
      <div class="reply"><label class="small muted">To</label><select id="tTo">${chats.map(c => `<option value="${esc(c.id)}">${esc(c.title)} (${esc(c.type)})</option>`).join('')}<option value="">Other chat id or @channel…</option></select>
        <input id="tOther" class="hidden" placeholder="e.g. 123456789 or @mychannel">
        <textarea id="tText" rows="5" placeholder="Message"></textarea><div class="wrow"><span id="tMsg" class="small muted"></span><button class="primary" id="tSend">Send</button></div></div>`;
    const sel = $('#tTo'), other = $('#tOther'); const sync = () => other.classList.toggle('hidden', sel.value !== ''); sel.onchange = sync; sync();
    $('#tSend').onclick = async () => {
      const to = sel.value || other.value.trim(), text = $('#tText').value.trim(); if (!to || !text) return;
      if (!confirm(`Send this Telegram message?\n\n${text.slice(0, 300)}`)) return;
      try { await api('/api/accounts/send', { platform: 'telegram', to, text }); $('#tMsg').textContent = 'Sent ✓'; $('#tText').value = ''; acc = await api('/api/accounts?fresh=1'); paintAccList(); }
      catch (e) { $('#tMsg').textContent = e.message; }
    };
  }
  people.onTask(async (ev) => {
    if (!accDraft || ev.task.id !== accDraft.taskId) return;
    if (ev.task.status === 'DONE') {
      const t = await api(`/api/tasks/${ev.task.id}`);
      if (accOpen?.id === accDraft.id && $('#aText')) { $('#aText').value = (t.result || '').replace(/^#.*\n/, '').trim(); $('#aMsg').textContent = 'Draft ready. Edit it, then press Send.'; $('#aAsk').disabled = false; }
      accDraft = null;
    } else if (['FAILED', 'CANCELLED'].includes(ev.task.status)) { if ($('#aMsg')) { $('#aMsg').textContent = `Jay couldn't draft it: ${ev.task.error || ev.task.status}`; $('#aAsk').disabled = false; } accDraft = null; }
  });

  // ---------------- Calendar ----------------
  async function renderCalendar() {
    const root = $('#calBody');
    if (!google.connected) { root.innerHTML = connectCard('calendar'); wireCta(root); return; }
    root.innerHTML = '<p class="empty-s">Loading…</p>';
    await loadCal();
    if (cal.error) { root.innerHTML = `<p class="err">${esc(cal.error)}</p>`; return; }
    const days = {};
    for (let i = 0; i < 7; i++) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + i); days[d.toDateString()] = []; }
    for (const e of cal) (days[new Date(e.start).toDateString()] ||= []).push(e);
    root.innerHTML = `<div class="wrow"><span class="muted small">Next 7 days · ${cal.length} events</span><button id="cPlan" class="primary">✨ Ask Grace to plan my day</button></div>
      <div class="agenda">${Object.entries(days).map(([d, list], i) => `<section class="day ${i === 0 ? 'today' : ''}"><h4>${i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : new Date(d).toLocaleDateString(undefined, { weekday: 'long' })}<small>${new Date(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</small></h4>
        ${list.map(evRow).join('') || '<p class="empty-s">Free</p>'}</section>`).join('')}</div>`;
    $('#cPlan').onclick = async () => { try { await api('/api/tasks', { dept: 'assistant', kind: 'day', urgent: true }); flash('Grace is planning your day. The result appears in Work.'); } catch (e) { flash(e.message, false); } };
  }

  // ---------------- Connections ----------------

  // ---------------- Clip Studio: reels that mix our own 3D edit + voice with related YouTube clips ----------------
  let clipsTimer = null;
  const GATE_STAGE = { AWAITING_OWNER_SCRIPT: 'script', AWAITING_OWNER_CLIPS: 'clips', AWAITING_OWNER_SCENES: 'scenes', AWAITING_OWNER_SOUND: 'sound' };
  async function renderClips() {
    const root = $('#clipsBody'); clearInterval(clipsTimer);
    if (!root.dataset.ready) {
      root.dataset.ready = '1';
      root.innerHTML = `<section class="panel"><div class="sechead"><h3>New clip-mix reel</h3></div>
        <form id="clipForm" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
          <input id="clipTopic" type="text" placeholder="e.g. why we sleep, or the day compound interest changed a life" style="flex:1;min-width:260px" required>
          <button class="primary" id="clipGo">Create</button></form>
        <p class="muted" style="margin:10px 0 4px">Stop for my approval at:</p>
        <label><input type="checkbox" class="clipGate" value="script" checked> Script (narrator lines, what to show, which YouTube clips)</label>
        <label style="margin-left:14px" title="Always on for clip-mix reels"><input type="checkbox" checked disabled> Clip reel (the YouTube clips, before any scene is built)</label>
        <label style="margin-left:14px"><input type="checkbox" class="clipGate" value="scenes"> Scenes</label>
        <label style="margin-left:14px"><input type="checkbox" class="clipGate" value="sound"> Sound</label>
        <p class="muted" style="margin-top:10px">YouTube clips are short excerpts with credit. Only publish what you have the right to use.</p></section>
        <div id="clipJobs" style="margin-top:16px"></div>`;
      $('#clipForm').onsubmit = async (e) => {
        e.preventDefault(); const gates = [...root.querySelectorAll('.clipGate:checked')].map(c => c.value);
        $('#clipGo').disabled = true;
        try { await api('/api/jobs', { topic: $('#clipTopic').value.trim(), clipmix: true, gates }); $('#clipTopic').value = ''; flash('Started. The team is on it.'); }
        catch (err) { flash(err.message, false); }
        $('#clipGo').disabled = false; setTimeout(drawClipJobs, 1500);
      };
      root.addEventListener('click', clipClick);
    }
    drawClipJobs();
    clipsTimer = setInterval(() => { if (document.body.dataset.page !== 'clips') return clearInterval(clipsTimer); drawClipJobs(); }, 6000);
  }
  async function clipClick(e) {
    const b = e.target.closest('[data-cact]'); if (!b) return;
    const id = b.dataset.id, act = b.dataset.cact;
    try {
      if (act === 'approve') await api(`/api/jobs/${id}/approve`, {});
      if (act === 'change') { const note = prompt('What should change?'); if (!note) return; await api(`/api/jobs/${id}/revise`, { fromStage: b.dataset.stage, note }); }
      if (act === 'reels') return go('reels');
      flash('Sent.'); drawClipJobs();
    } catch (err) { flash(err.message, false); }
  }
  async function drawClipJobs() {
    const box = $('#clipJobs'); if (!box) return;
    const st = await api('/api/state').catch(() => null); if (!st) return;
    const jobs = st.jobs.filter(j => j.clipMix);
    if (!jobs.length) { box.innerHTML = '<p class="empty-s">No clip-mix reels yet. Create one above.</p>'; return; }
    const open = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.k));
    const cards = await Promise.all(jobs.map(async (j) => {
      const get = (f) => fetch(`/files/${j.id}/${f}`).then(r => r.ok ? r : null).catch(() => null);
      const [script, ins] = await Promise.all([get('script.md').then(r => r && r.text()), get('inserts/inserts.json').then(r => r && r.json())]);
      const gate = GATE_STAGE[j.status], done = j.status === 'AWAITING_OWNER_APPROVAL';
      const det = (k, title, inner) => `<details data-k="${j.id}-${k}" ${open.has(`${j.id}-${k}`) || (k === 'i' && gate === 'clips') ? 'open' : ''} style="margin-top:8px"><summary>${title}</summary>${inner}</details>`;
      return `<section class="panel" style="margin-bottom:14px"><div class="sechead"><h3>${esc(j.topic || j.id)}</h3><span class="pill">${esc(String(j.status).replace(/_/g, ' ').toLowerCase())}</span></div>
        ${script ? det('s', 'Script: what the narrator says, what to show, sound', `<pre style="white-space:pre-wrap;max-height:380px;overflow:auto;font-size:13px">${esc(script)}</pre>`) : '<p class="muted">Script is being written…</p>'}
        ${ins && ins.length ? det('i', `YouTube clips (${ins.length})`, `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:10px">${ins.map(i => `<div><video controls preload="metadata" style="width:100%;border-radius:8px" src="/files/${j.id}/inserts/${esc(i.file)}"></video><small>${esc(i.channel)} - <a href="${esc(i.url)}" target="_blank" rel="noopener">source</a><br>"${esc(i.quote.slice(0, 120))}"</small></div>`).join('')}</div>`) : ''}
        ${gate === 'clips' ? `<div style="margin-top:10px"><b>Clip reel to approve</b> <span class="muted small">(every YouTube insert in story order, before the team builds scenes)</span><br><video controls preload="metadata" style="max-height:520px;margin-top:6px;border-radius:10px" src="/files/${j.id}/inserts/preview.mp4"></video></div>` : ''}
        ${done ? `<video controls preload="metadata" style="max-height:520px;margin-top:10px;border-radius:10px" src="/files/${j.id}/final/reel.mp4"></video>` : ''}
        <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
          ${gate ? `<button class="primary" data-cact="approve" data-id="${j.id}">Approve ${GATE_STAGE[j.status]}</button><button class="ghost" data-cact="change" data-id="${j.id}" data-stage="${gate}">Request changes</button>` : ''}
          ${done ? `<button class="primary" data-cact="approve" data-id="${j.id}">Approve &amp; publish</button><button class="ghost" data-cact="change" data-id="${j.id}" data-stage="script">Request changes</button>` : ''}
          <button class="ghost" data-cact="reels" data-id="${j.id}">Open in Reels</button></div></section>`;
    }));
    box.innerHTML = cards.join('');
  }

  async function renderConnections() {
    const root = $('#connBody');
    root.innerHTML = '<p class="empty-s">Checking connections…</p>';
    const [g, st, sys, live, am] = await Promise.all([loadGoogle(), api('/api/settings').catch(() => ({})), api('/api/system').catch(() => ({})), api('/api/connections').catch(() => ({})), api('/api/accounts').catch(() => ({}))]);
    const tgs = am.status?.telegram || {};
    const card = (ic, title, ok, detail, actions, note = '') => `<section class="conn ${ok ? 'ok' : ''}"><div class="chead">${icon(ic)}<div><h3>${title}</h3><span class="cstate">${ok ? '● Connected' : ic === 'plug' ? 'Managed on claude.ai' : '○ Not connected'}</span></div></div>
      <p class="muted small">${detail}</p>${note ? `<p class="small note">${note}</p>` : ''}<div class="wrow">${actions}</div></section>`;
    root.innerHTML = `<div class="conngrid">
      ${card('mail', 'Google: Gmail, Calendar + Drive backups', g.connected, g.connected ? `Signed in as <b>${esc(g.address)}</b>. Used by the Inbox and Calendar pages <b>and</b> by Grace's background tasks. Belongs to the office, not to your Claude account, so switching Claude accounts changes nothing. Drafts only, never sends.` : 'Connect once: the Inbox, Calendar, Home pages and Grace’s tasks all use this account, whichever Claude account you are logged into.',
        g.connected ? '<button data-act="gconnect">Reconnect</button><button class="ghost" data-act="gdisconnect">Disconnect</button>' : `<button class="primary" data-act="gconnect" ${g.clientReady ? '' : 'disabled'}>Connect Google</button>`,
        g.clientReady ? 'Uses your existing Google Cloud OAuth client. In that project, enable the <b>Gmail API</b>, <b>Google Calendar API</b> and <b>Google Drive API</b> (reel backups), and add your email under OAuth consent screen → Test users.' : 'First add a Google OAuth Client ID + secret in Settings → YouTube (the same client is used here).')}
      ${card('reels', 'YouTube channel', !!live.youtube?.ok, live.youtube?.ok ? esc(live.youtube.detail || st.youtube?.channel || '') : esc(live.youtube?.detail || 'Used to publish Shorts and read analytics.'), '<button data-act="settings">Manage</button>')}
      ${card('social', 'Facebook Page', !!live.facebook?.ok, live.facebook?.ok ? esc(live.facebook.detail || st.facebook?.page || '') : esc(live.facebook?.detail || 'Used to publish Reels and read insights.'), '<button data-act="settings">Manage</button>')}
      ${card('chat', 'Telegram bot', !!tgs.connected, tgs.connected ? `Bot <b>${esc(tgs.name)}</b> is receiving messages. Use the Accounts page to read, reply and send.${tgs.error ? ' <span class="err">' + esc(tgs.error) + '</span>' : ''}` : 'Create a bot with @BotFather on Telegram (send /newbot), then paste its token here. Anyone who messages the bot shows up in Accounts.',
        tgs.connected ? `<select id="tgOwner"><option value="">Which chat is you?</option>${(tgs.chats || []).filter(c => c.type === 'private').map(c => `<option value="${esc(c.id)}" ${String(c.id) === String(tgs.owner) ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}</select><label class="small"><input type="checkbox" id="tgNotify" ${tgs.notify ? 'checked' : ''}> Notify me</label><button data-act="tgtest">Send test</button><button class="ghost" data-act="tgdisconnect">Disconnect</button>` :'<input id="tgToken" type="password" placeholder="Bot token from @BotFather" autocomplete="off"><button class="primary" data-act="tgconnect">Connect Telegram</button>', '<span id="tgMsg"></span>')}
      ${card('work', 'AI engines', !!(sys.claude || sys.codex), `Claude Code CLI: <b>${sys.claude ? 'ready' : 'not found'}</b> · Codex fallback: <b>${sys.codex ? 'signed in' : 'missing or signed out'}</b> · Free models (opencode): <b>${sys.opencode ? `${sys.freeModels} configured` : 'not found'}</b> · ffmpeg: <b>${sys.ffmpeg ? 'ready' : 'not found'}</b>`, '')}
    </div>`;
    root.querySelectorAll('[data-act]').forEach(b => b.onclick = async () => {
      const a = b.dataset.act;
      if (a === 'gconnect') connectGoogle();
      if (a === 'gdisconnect') { await api('/api/google/disconnect', {}); mail = cal = null; await loadGoogle(); renderConnections(); badges(); }
      if (a === 'settings') go('settings');
      if (a === 'tgconnect') { const t = $('#tgToken').value.trim(); if (!t) return; try { await api('/api/accounts/telegram/connect', { token: t }); acc = null; renderConnections(); } catch (e) { $('#tgMsg').textContent = e.message; $('#tgMsg').className = 'err small'; } }
      if (a === 'tgtest') { try { await api('/api/accounts/telegram/owner', { chatId: $('#tgOwner').value || null, notify: $('#tgNotify').checked }); await api('/api/accounts/telegram/test', {}); $('#tgMsg').textContent = 'Test sent. Check Telegram.'; } catch (e) { $('#tgMsg').textContent = e.message; $('#tgMsg').className = 'err small'; } }
      if (a === 'tgdisconnect') { await api('/api/accounts/telegram/disconnect', {}); acc = null; renderConnections(); }
    });
  }


  // ---------------- Front desk (Ava): clarify first, then hand off ----------------
  let desk = { messages: [], name: 'Ava' }, deskTyping = false, deskWired = false, deskUnread = 0;
  const PAGE_LABEL = { reels: 'Reels', work: 'Work', career: 'Job hunt', social: 'Social media' };
  const person = (id) => STATE.people?.[id] || {};
  async function renderDesk() {
    try { desk = await api('/api/frontdesk'); } catch (e) { $('#deskMsgs').innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    if (!deskWired) wireDesk();
    deskUnread = 0; badges();
    paintDesk(); paintDeskSide(); setTimeout(() => $('#deskIn')?.focus(), 50);
  }
  function wireDesk() {
    deskWired = true;
    const inp = $('#deskIn'), size = () => { inp.style.height = 'auto'; inp.style.height = Math.min(inp.scrollHeight, 160) + 'px'; };
    inp.addEventListener('input', size);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#deskForm').requestSubmit(); } });
    $('#deskForm').onsubmit = (e) => { e.preventDefault(); const t = inp.value.trim(); if (t && !deskTyping) { inp.value = ''; size(); deskSay(t); } };
    $('#deskNew').onclick = async () => { await api('/api/frontdesk/reset', {}); renderDesk(); };
  }
  addEventListener('frontdesk', (e) => {               // live updates (e.g. a handoff sent from another window)
    const ev = e.detail;
    if (ev.msg && !desk.messages.some(m => m.id === ev.msg.id) && ev.msg.role !== 'owner') {
      desk.messages.push(ev.msg);
      if (document.body.dataset.page !== 'desk') { deskUnread++; badges(); }
    }
    if (ev.update) { const i = desk.messages.findIndex(m => m.id === ev.update.id); if (i >= 0) desk.messages[i] = ev.update; }
    if (document.body.dataset.page === 'desk' && !deskTyping) { paintDesk(); paintDeskSide(); }
  });
  async function deskSay(text) {
    deskTyping = true; desk.messages.push({ id: 'tmp' + Date.now(), role: 'owner', text, t: Date.now() }); paintDesk();
    try { await api('/api/frontdesk', { text }); desk = await api('/api/frontdesk'); }
    catch (e) { desk.messages.push({ id: 'e' + Date.now(), role: 'system', text: `${person('receptionist').name || 'Ava'} couldn't answer: ${e.message}` }); }
    deskTyping = false; paintDesk(); paintDeskSide();
  }
  const whoChain = (ids) => ids.map(id => `<span class="chipp" style="--c:${person(id).look?.shirt || '#8B5CF6'}">${esc(person(id).name || id)} <i>${esc(person(id).role || '')}</i></span>`).join('<span class="arrow">→</span>');
  function handoffCard(m) {
    const h = m.handoff, st = m.handoffState || 'proposed';
    return `<div class="handoff ${st}" data-hid="${esc(m.id)}">
      <div class="ho-top"><span class="ho-room">${esc(h.room)}</span><b>${esc(h.title)}</b></div>
      <div class="who">${whoChain(h.who || [])}</div>
      ${h.project ? `<div class="small muted">Project folder: <b>${esc(h.project)}</b></div>` : ''}
      <div class="ho-brief">${esc(h.brief)}</div>
      ${st === 'proposed' ? `<textarea class="ho-edit hidden" rows="9">${esc(h.brief)}</textarea>
        <div class="ho-act"><button class="primary" data-ho="send">Send to ${esc(h.room)}</button><button data-ho="edit">Edit brief</button><span class="sp"></span><button class="ghost" data-ho="dismiss">Not yet</button></div>`
      : st === 'sent' ? '<div class="ho-done">✓ Sent to the team</div>' : '<div class="ho-done muted">Not sent</div>'}
    </div>`;
  }
  function paintDesk() {
    const box = $('#deskMsgs'); if (!box) return;
    const ava = person('receptionist'), avaName = esc(desk.name || ava.name || 'Ava');
    const av = `<span class="avatar" style="background:${ava.look?.shirt || '#8B5CF6'}">${avaName[0]}</span>`;
    const intro = `<div class="dm ava">${av}<div class="bub">Hi, I'm ${avaName} at the front desk. Tell me what you need: a reel, a website or app change, email and calendar help, a job search, or social media work. I'll ask about anything that's missing, then pass it to the right team.</div></div>`;
    box.innerHTML = intro + desk.messages.map(m => m.role === 'owner' ? `<div class="dm me"><div class="bub">${esc(m.text)}</div></div>`
      : m.role === 'system' ? `<div class="dm sys"><span>${esc(m.text)}</span>${m.page ? ` <button class="link" data-go="${esc(m.page)}">Open ${esc(PAGE_LABEL[m.page] || m.page)} →</button>` : ''}</div>`
      : `<div class="dm ava">${av}<div class="bub">${esc(m.text)}${m.handoff ? handoffCard(m) : ''}</div></div>`).join('')
      + (deskTyping ? `<div class="dm ava">${av}<div class="bub typing" aria-label="Typing"><span></span><span></span><span></span></div></div>` : '');
    box.scrollTop = box.scrollHeight;
    const last = [...desk.messages].reverse().find(m => m.role !== 'system');
    const opts = deskTyping ? [] : last?.role === 'ava' && last.handoffState !== 'proposed' ? (last.options || [])
      : desk.messages.length ? [] : ['Make a reel', 'Build or fix a website', 'Find me jobs', 'Plan my social posts', 'Check my email'];
    $('#deskChips').innerHTML = opts.map(o => `<button data-opt="${esc(o)}">${esc(o)}</button>`).join('');
    $('#deskChips').querySelectorAll('[data-opt]').forEach(b => b.onclick = () => deskSay(b.dataset.opt));
    $('#deskSend').disabled = deskTyping;
    box.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
    box.querySelectorAll('[data-hid]').forEach(card => card.querySelectorAll('[data-ho]').forEach(b => b.onclick = async () => {
      const id = card.dataset.hid, act = b.dataset.ho, ed = card.querySelector('.ho-edit');
      if (act === 'edit') { ed.classList.toggle('hidden'); card.querySelector('.ho-brief').classList.toggle('hidden'); b.textContent = ed.classList.contains('hidden') ? 'Edit brief' : 'Done editing'; return; }
      b.disabled = true;
      try {
        if (act === 'send') { const r = await api('/api/frontdesk/send', { id, brief: ed && !ed.classList.contains('hidden') ? ed.value : undefined }); flash(`Sent.${PAGE_LABEL[r.page] ? ` Track it in ${PAGE_LABEL[r.page]}.` : ''}`); }
        else await api('/api/frontdesk/dismiss', { id });
        desk = await api('/api/frontdesk'); paintDesk(); paintDeskSide();
      } catch (e) { flash(e.message, false); b.disabled = false; }
    }));
  }
  function paintDeskSide() {
    const side = $('#deskSide'); if (!side) return;
    const ava = person('receptionist'), n = esc(ava.name || 'Ava'), sent = desk.messages.filter(m => m.handoffState === 'sent').slice(-6).reverse();
    side.innerHTML = `<div class="ava-card"><span class="avatar big" style="background:${ava.look?.shirt || '#8B5CF6'}">${n[0]}</span>
        <div><b>${n}</b><span class="muted small">Front desk · Reception</span></div></div>
      <ol class="steps"><li><b>You ask</b><span>in your own words</span></li><li><b>${n} clarifies</b><span>only what the team needs to know</span></li>
        <li><b>You check the brief</b><span>edit it if you like</span></li><li><b>She hands it off</b><span>to the right room and people</span></li></ol>
      <div class="sechead"><h3>Recently handed off</h3></div>
      ${sent.map(m => `<div class="mini"><b>${esc(m.handoff.title)}</b><small>${esc(m.handoff.room)} · ${new Date(m.sentAt || m.t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small></div>`).join('') || '<p class="empty-s">Nothing yet.</p>'}`;
  }

  // ---------------- boot ----------------
  const q = new URLSearchParams(location.search), gmsg = q.get('google');
  if (gmsg) flash(gmsg.startsWith('ok:') ? `Connected ${gmsg.slice(3)} ✓` : `Google: ${gmsg.slice(6)}`, gmsg.startsWith('ok:'));
  go(q.get('page') || (q.has('approvals') ? 'reels' : 'home'), false);
  loadGoogle().then(async () => { if (google.connected) { await Promise.all([loadMail(), loadCal()]); if (document.body.dataset.page === 'home') renderHome(); } badges(); });
  setInterval(async () => { if (google.connected) { await loadMail(true); if (document.body.dataset.page === 'home') renderHome(); } }, 120_000);
  window.officeGo = go;
  return { go, badges };
}
