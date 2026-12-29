const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLS = ['Status', 'Account Number', 'Member Name', 'PPPoE Name', 'Area', 'Due Date', 'Membership Level'];
const GROUPS = {
  'Contact': ['Phone Number', 'Email', 'Address', 'LatLong'],
  'Account': ['Member ID', 'Status', 'Date of Install', 'Submission Date', 'Server'],
  'Service': ['PPPoE Name', 'MAC Address', 'PON', 'NAP', 'PORT', 'Modem Type'],
  'Membership and fees': ['Membership', 'Membership Fee', 'Additional Equipments', 'Additional Fee', 'Promo Duration', 'Receipt No.'],
  'Referral': ['Referral Fullname', 'Referral Status', 'Referral Fee', 'Referral Log'],
  'Logs': ['Last Update Log', 'Last User Update']
};
const FILTERS = { Area: '#fArea', 'Due Date': '#fDue', 'Membership Level': '#fLevel' };
const S = { all: [], view: [], q: '', f: {}, key: 'recent', dir: -1, page: 1, size: 25 };
function ts(s) {
  s = String(s || '').trim();
  if (!s) return 0;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s)) {
    const p = Date.parse(s);
    return isNaN(p) ? 0 : p;
  }
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}):(\d{2}))?/);
  if (m) return new Date(+m[3], +m[1] - 1, +m[2], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2}):(\d{2}))?/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime() : 0;
}
function renderSeg() {
  const n = s => S.all.filter(o => o.Status === s).length, cur = S.f.Status || '';
  $('#fStatus').innerHTML = [['', 'All', S.all.length], ['Active', 'Active', n('Active')], ['Inactive', 'Inactive', n('Inactive')]]
    .map(([v, l, c]) => `<button data-v="${v}" class="${cur === v ? 'on' : ''}">${l} <span>${c}</span></button>`).join('');
}
const norm = s => String(s).toLowerCase().replace(/\s+/g, ' ');
const fmtUpd = d => d.toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Display-only cleanup; the sheet is never changed.
function tidy(h, v) {
  if (h === 'Membership' && v) return v.charAt(0).toUpperCase() + v.slice(1).toLowerCase();
  if (h === 'PON') return v.replace(/^PON\s*(\d+)/i, 'PON $1');
  return v;
}

async function loadDB(quiet, throwErr) {
  if (!quiet || !S.all.length) { $('#meta').textContent = 'Loading…'; $('#db').classList.add('loading'); }
  try {
    const r = await API.get('customers');
    S.all = r.rows.map((a, idx) => {
      const o = {};
      r.headers.forEach((h, i) => o[h] = tidy(h, a[i]));
      o['Member Name'] = [o['First Name'], o['Middle Name'], o['Last Name'], o['Suffix']].filter(Boolean).join(' ');
      o._i = idx; o._t = ts(o['Submission Date']);
      o._s = norm([o['Member Name'], o['Account Number'], o['PPPoE Name'], o['Phone Number'], o['Address']].join(' '));
      return o;
    });
    S.updated = new Date(r.updated);
    fillFilters(); render();
    document.dispatchEvent(new Event('db-changed'));
    return true;
  } catch (e) {
    $('#db').classList.remove('loading');
    $('#meta').innerHTML = `<span class="err">Could not load data (${esc(e.message)}).</span> Check the Apps Script URL in config.js and that the web app is deployed for “Anyone”.`;
    if (throwErr) throw e;
    return false;
  }
}

function fillFilters() {
  for (const [k, sel] of Object.entries(FILTERS)) {
    const vals = [...new Set(S.all.map(o => o[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const cur = S.f[k] || '';
    $(sel).innerHTML = '<option value="">All</option>' + vals.map(v => `<option${v === cur ? ' selected' : ''}>${esc(v)}</option>`).join('');
  }
}

function render() {
  $('#db').classList.remove('loading');
  const q = norm(S.q.trim());
  S.view = S.all.filter(o => (!q || o._s.includes(q)) && Object.entries(S.f).every(([k, v]) => !v || o[k] === v));
  S.view.sort(S.key === 'recent' ? (a, b) => (b._t - a._t) || (b._i - a._i)
    : (a, b) => S.dir * String(a[S.key] || '').localeCompare(String(b[S.key] || ''), undefined, { numeric: true }));
  renderSeg();
  if (q) { const i = S.view.findIndex(o => o['Account Number'] === S.q.trim()); if (i > 0) S.view.unshift(...S.view.splice(i, 1)); }
  const pages = Math.max(1, Math.ceil(S.view.length / S.size));
  S.page = Math.min(S.page, pages);
  const rows = S.view.slice((S.page - 1) * S.size, S.page * S.size);
  $('#thead').innerHTML = '<tr>' + COLS.map(c => `<th data-k="${c}" class="${S.key === c ? 's' + (S.dir < 0 ? ' d' : '') : ''}">${c}</th>`).join('') + '</tr>';
  $('#tbody').innerHTML = rows.length ? rows.map(o => '<tr data-a="' + esc(o['Account Number']) + '">' + COLS.map(c => {
    const raw = o[c] || '';
    return c === 'Status'
      ? `<td data-col="Status"><span class="b ${raw === 'Active' ? '' : 'i'}">${esc(raw)}</span></td>`
      : `<td data-col="${esc(c)}"${!raw ? ' data-empty="1"' : ''}>${esc(raw || '—')}</td>`;
  }).join('') + '</tr>').join('')
    : `<tr class="empty-row"><td colspan="${COLS.length}">No customers match. Clear the search or filters.</td></tr>`;
  updateDbFilterCount();
  $('#meta').textContent = `${S.view.length} of ${S.all.length} customers · ${S.key === 'recent' ? 'Newest first · ' : ''}Updated ${S.updated.toLocaleTimeString()}`;
  const p = S.page, s0 = Math.max(1, Math.min(p - 2, pages - 4)), e0 = Math.min(pages, s0 + 4);
  const m0 = Math.max(1, Math.min(p - 1, pages - 2)), m1 = Math.min(pages, m0 + 2);
  const pb = (l, ico, n, off, on, ex) => `<button class="ghost${on ? ' on' : ''}${ico ? ' pg-nav' : ' pg-num'}${ex ? ' pg-extra' : ''}" data-p="${n}"${off ? ' disabled' : ''}${ico ? ` aria-label="${l} page"` : ''}>${ico ? `<span class="pg-lbl">${l}</span><span class="pg-ico" aria-hidden="true">${ico}</span>` : l}</button>`;
  let ph = pb('First', '\u00AB', 1, p <= 1) + pb('Previous', '\u2039', p - 1, p <= 1);
  for (let i = s0; i <= e0; i++) ph += pb(i, '', i, false, i === p, i < m0 || i > m1);
  $('#pager').innerHTML = `<div class="pg-bar">${ph}${pb('Next', '\u203A', p + 1, p >= pages)}${pb('Last', '\u00BB', pages, p >= pages)}</div><span class="meta pg-info">Page ${p} of ${pages}</span>`;
}

function openDetail(acct) {
  const o = S.all.find(x => x['Account Number'] === acct); if (!o) return;
  const dlg = $('#detail');
  const initials = (o['Member Name'] || 'M').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'M';
  const val = (k, v) => {
    if (!v) return '\u2014';
    if (k === 'LatLong') {
      return `<span>${esc(v)}</span>` + (/^-?\d+(\.\d+)?\s*,\s*-?\d+/.test(v) ? `<button type="button" class="chip-act" data-map="${esc(v)}">Maps \u2197</button>` : '');
    }
    if (k === 'PPPoE Name') {
      return `<span>${esc(v)}</span><button type="button" class="chip-act" data-copy="${esc(v)}">Copy</button>`;
    }
    if (k === 'Phone Number' && /\d{7,}/.test(v)) {
      const tel = String(v).replace(/[^+\d]/g, '');
      return `<a class="tel-link" href="tel:${esc(tel)}">${esc(v)}</a>`;
    }
    return esc(v);
  };
  const card = (t, keys) => `<section class="lm-card"><h3><span class="lm-dot" aria-hidden="true"></span>${esc(t)}</h3><dl class="lm-kv">` +
    keys.map(k => `<dt>${esc(k)}</dt><dd>${val(k, o[k])}</dd>`).join('') + '</dl></section>';
  const known = new Set(Object.values(GROUPS).flat().concat(['Account Number', 'Area', 'Due Date', 'Membership Level', 'Member Name', 'First Name', 'Middle Name', 'Last Name', 'Suffix']));
  const rest = Object.keys(o).filter(k => k[0] !== '_' && !known.has(k));
  const kpis = [
    ['Account #', o['Account Number']],
    ['Area', o.Area],
    ['Due Date', o['Due Date']],
    ['Plan', o['Membership Level']]
  ];
  dlg.innerHTML = `
    <div class="mh">
      <div class="m-hero">
        <div class="m-tile t-red" aria-hidden="true">${esc(initials)}</div>
        <div class="m-id">
          <h2>${esc(o['Member Name'])}</h2>
          <div class="m-sub">
            <span class="m-acct">${esc(o['Account Number'] || '\u2014')}</span>
            <button type="button" class="chip-act" data-copy="${esc(o['Account Number'] || '')}">Copy</button>
            <span class="b sm ${o.Status === 'Active' ? '' : 'i'}">${esc(o.Status || '\u2014')}</span>
          </div>
        </div>
        <button type="button" class="xbtn" id="close" aria-label="Close">\u00D7</button>
      </div>
      <div class="lm-kpis">${kpis.map(([l, v]) => `<div class="lm-kpi"><small>${esc(l)}</small><b title="${esc(v || '')}">${esc(v || '\u2014')}</b></div>`).join('')}</div>
      <div class="lm-tabs" role="tablist" aria-label="Member details">
        <button type="button" role="tab" data-tab="overview" class="on" aria-selected="true">Overview</button>
        <button type="button" role="tab" data-tab="tech" aria-selected="false">Technical</button>
        <button type="button" role="tab" data-tab="billing" aria-selected="false">Billing &amp; Logs</button>
      </div>
    </div>
    <div class="dbody">
      <div class="lm-pane" data-pane="overview">
        <div class="lm-bento">
          ${card('Contact', GROUPS.Contact)}
          ${card('Account', GROUPS.Account)}
        </div>
      </div>
      <div class="lm-pane" data-pane="tech" hidden>
        ${card('Service & Network', GROUPS.Service)}
      </div>
      <div class="lm-pane" data-pane="billing" hidden>
        <div class="lm-bento">
          ${card('Membership and fees', GROUPS['Membership and fees'])}
          ${card('Referral', GROUPS.Referral)}
        </div>
        ${card('Logs', GROUPS.Logs)}
        ${rest.length ? card('Other', rest) : ''}
      </div>
    </div>`;
  dlg.querySelectorAll('.lm-tabs button').forEach(btn => {
    btn.onclick = () => {
      const t = btn.dataset.tab;
      dlg.querySelectorAll('.lm-tabs button').forEach(b => {
        const on = b.dataset.tab === t;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', String(on));
      });
      dlg.querySelectorAll('.lm-pane').forEach(p => { p.hidden = p.dataset.pane !== t; });
      const body = dlg.querySelector('.dbody'); if (body) body.scrollTop = 0;
    };
  });
  dlg.showModal();
  $('#close').onclick = () => dlg.close();
}

function updateDbFilterCount() {
  const btn = $('#dbFilterToggle'); if (!btn) return;
  const cnt = ['Area', 'Due Date', 'Membership Level'].filter(k => !!S.f[k]).length;
  const em = btn.querySelector('.ft-cnt');
  if (em) { em.textContent = String(cnt); em.hidden = !cnt; }
  btn.classList.toggle('has-active', cnt > 0);
}
if ($('#dbFilterToggle')) $('#dbFilterToggle').onclick = () => {
  const sec = $('#db'); if (!sec) return;
  const open = sec.classList.toggle('filters-open');
  $('#dbFilterToggle').setAttribute('aria-expanded', String(open));
};
$('#q').oninput = e => { S.q = e.target.value; S.page = 1; render(); };
for (const [k, sel] of Object.entries(FILTERS)) $(sel).onchange = e => { S.f[k] = e.target.value; S.page = 1; render(); };
$('#thead').onclick = e => { const k = e.target.closest('th')?.dataset.k; if (!k) return; S.dir = S.key === k ? -S.dir : 1; S.key = k; render(); };
$('#tbody').onclick = e => { const a = e.target.closest('tr')?.dataset.a; if (a) openDetail(a); };
$('#pager').onclick = e => { const b = e.target.closest('button'); if (b && !b.disabled) { S.page = +b.dataset.p; render(); } };
$('#refresh').onclick = loadDB;
$('#fStatus').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.f.Status = b.dataset.v; S.page = 1; render(); };
$('#clear').onclick = () => { S.q = ''; S.f = {}; S.key = 'recent'; S.dir = -1; S.page = 1; $('#q').value = ''; fillFilters(); render(); };
$('#detail').onclick = e => {
  if (e.target === $('#detail')) $('#detail').close();
  const m = e.target.closest('[data-map]');
  if (m) window.open('https://www.google.com/maps?q=' + encodeURIComponent(m.dataset.map), '_blank', 'noopener');
  const cp = e.target.closest('[data-copy]');
  if (cp && cp.dataset.copy) {
    const txt = cp.dataset.copy;
    const done = () => { const prev = cp.textContent; cp.textContent = 'Copied'; cp.classList.add('copied'); setTimeout(() => { cp.textContent = prev; cp.classList.remove('copied'); }, 1400); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done).catch(done);
    else done();
  }
};
