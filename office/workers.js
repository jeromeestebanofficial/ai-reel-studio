const button = document.createElement('button');
button.id = 'workerBot';
button.type = 'button';
button.setAttribute('popovertarget', 'workerPanel');
button.innerHTML = `<svg viewBox="0 0 24 24" width="25" height="25" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
  <rect x="4" y="7" width="16" height="13" rx="5"/>
  <path d="M12 7V4M2 12v3m20-3v3M9 12v2m6-2v2M10 17h4"/>
  <circle cx="12" cy="3" r="1" fill="currentColor"/></svg><span>…</span>`;
const panel = document.createElement('section');
panel.id = 'workerPanel';
panel.popover = 'auto';
panel.setAttribute('aria-label', 'Worker activity');
panel.innerHTML = `<div class="botHead"><strong>Worker activity</strong>
  <button popovertarget="workerPanel" popovertargetaction="hide" aria-label="Close worker activity">×</button></div>
  <div class="botList">Checking workers…</div>`;
document.body.append(button, panel);
const identity = document.createElement('div');
identity.className = 'botIdentity';
panel.querySelector('.botHead').after(identity);
async function refreshIdentity() {
  try {
    const res = await fetch('/api/codex-account', { cache: 'no-store' });
    if (!res.ok) throw new Error();
    const a = await res.json();
    identity.textContent = a.reason || ['Codex · ' + a.model, a.email, a.workspace].filter(Boolean).join('\n');
  } catch { identity.textContent = 'Codex account unavailable'; }
}
const badge = button.querySelector('span');
const list = panel.querySelector('.botList');

function render(data) {
  const rows = data?.workers;
  const active = rows?.filter(r => !r.waiting) || [];
  badge.textContent = rows ? active.length : '?';
  button.classList.toggle('busy', active.length > 0);
  button.title = rows ? 'Active workers: ' + active.length + active.map(r => '\n' + r.name + ' · ' + r.engine).join('') : 'Worker status unavailable';
  button.setAttribute('aria-label', button.title);
  list.textContent = !rows ? 'Unable to check workers. Retrying…' : !active.length ? 'No active workers' : '';
  if (data?.claudeReset) {
    const note = document.createElement('div');
    note.className = 'botNote';
    note.textContent = 'Claude paused until ' + new Date(data.claudeReset).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    list.append(note);
  }

  for (const row of rows || []) {
    const item = document.createElement('div');
    item.className = 'botRow';
    const label = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = row.name === row.role ? row.name : row.name + ' · ' + row.role;
    const title = document.createElement('small');
    title.textContent = row.title;
    title.title = row.id;
    label.append(name, title);
    const chip = document.createElement('span');
    chip.textContent = row.engine;
    chip.dataset.provider = row.engine.split(' ')[0];
    item.append(label, chip);
    list.append(item);
  }
}

let loading = false, previous;
async function refresh() {
  if (document.hidden || loading) return;
  loading = true;
  let rows = null;
  try {
    const response = await fetch('/api/workers', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (response.ok) rows = await response.json();
  } catch {} finally { loading = false; }
  const key = JSON.stringify(rows);
  if (key !== previous) { render(rows); previous = key; }
}
panel.addEventListener('toggle', () => { if (panel.matches(':popover-open')) { refresh(); refreshIdentity(); } });
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 5000);
setInterval(() => { if (!document.hidden && panel.matches(':popover-open')) refreshIdentity(); }, 60000);
refresh();
