/* Monthly Dashboard: the status of every Active member for each month of the selected year, worked out in the browser from
   the Database, the payment tabs, the Overdues and the "Disconnected Data" tab (nothing is copied). */
const MD = { year: String(new Date().getFullYear()), q: '', f: {}, key: 'install', dir: 1, page: 1, size: Infinity, started: false, disc: new Set(), discRows: [], list: [], upd: null, cur: [], paid: new Map(), ov: new Map() };
const MD_SEV = { Disconnected: 0, 'Unpaid Ext': 1, Unpaid: 2, New: 3, Paid: 4, 'No Record': 5, '': 6 };
const MD_STATUS = ['Paid', 'Unpaid', 'Unpaid Ext', 'Disconnected', 'New', 'No Record'];
const mdMon = s => { s = String(s).trim(); if (/^\d{1,2}$/.test(s)) return MONTHS[+s - 1] || ''; return MONTHS.find(m => m.toLowerCase().startsWith(s.slice(0, 3).toLowerCase())) || ''; };
const mdDate = s => { const m = String(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? { y: +m[3], m: +m[1] - 1, d: +m[2], t: new Date(+m[3], +m[1] - 1, +m[2]).getTime() } : { y: 0, m: 0, d: 0, t: 0 }; };
const mdCls = st => 'c-' + (st || 'blank').replace(' ', '');
const mdMode = k => { const ps = MD.paid.get(k) || []; const g = ps.some(x => x.Source === 'GCASH'), c = ps.some(x => x.Source === 'POS1' || x.Source === 'POS2'); return g && c ? 'p-mixed' : g ? 'p-gcash' : c ? 'p-cash' : ''; }; // which channel paid this month (cell hover color)
const mdNow = () => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() }; };

function parseDiscRows(rows) {
  return (rows || []).map(x => ({
    a: String(x[0] || '').trim(),
    m: mdMon(x[1]),
    y: String(x[2] || '').trim(),
    t: x[3] || '',
    uid: x[4] || '',
    name: x[5] || '',
    user: x[6] || ''
  }));
}

async function loadDisconnectedRows(quiet, opts = {}) {
  try {
    if (!opts.skipPrereqs) {
      if (!S.all.length) await loadDB(true, true);
      if (typeof ensureAll === 'function' && !opts.skipPayments) {
        try { await ensureAll(!!opts.forcePayments); } catch (e) { /* non-fatal for DC view */ }
      }
    }
    const r = await API.get('disconnected');
    MD.discRows = parseDiscRows(r.rows);
    MD.disc = new Set(MD.discRows.map(x => `${x.a}|${x.y}|${x.m}`));
    MD.upd = new Date();
    mdIndex();
    if (MD.started) renderMd();
    document.dispatchEvent(new Event('disc-changed'));
    if (typeof Q !== 'undefined') Q.render();
    return true;
  } catch (e) {
    if (opts.throwErr) throw e;
    return false;
  }
}

async function loadMd(quiet, opts = {}) {
  MD.started = true;
  if (!quiet || !MD.list.length) $('#mdView').classList.add('loading');
  if (!quiet) $('#mMeta').textContent = '';
  try {
    if (!opts.skipPrereqs) {
      if (!S.all.length) await loadDB(true, true);
      if (!O.started) await loadOv(true, true);
      await ensureAll(!!opts.forcePayments);
    }
    const r = await API.get('disconnected');
    MD.discRows = parseDiscRows(r.rows);
    MD.disc = new Set(MD.discRows.map(x => `${x.a}|${x.y}|${x.m}`));
    MD.upd = new Date(); mdIndex(); renderMd();
    document.dispatchEvent(new Event('disc-changed'));
    if (typeof Q !== 'undefined') Q.render();
    $('#mdView').classList.remove('loading');
    return true;
  } catch (e) {
    $('#mMeta').innerHTML = `<span class="err">Could not load the Monthly Dashboard (${esc(e.message)}).</span>`;
    $('#mdView').classList.remove('loading');
    if (opts.throwErr) throw e;
    return false;
  }
}

function mdIndex() {
  MD.paid = new Map(); Object.values(P.data).flat().filter(x => !isVoidedPay(x)).forEach(x => { const k = `${x['Account Number']}|${String(x.Year).trim()}|${String(x.Month).trim()}`; (MD.paid.get(k) || MD.paid.set(k, []).get(k)).push(x); });
  MD.ov = new Map(); O.data.forEach(o => { if (o.stage === 'PAID' || o.Gamot === 'TRUE') return; const acct = o.account_number || o['Account #'], yr = String(o.billing_year || o.Year), mo = o.billing_month || o.Month, isExt = o.record_type === 'EXTENDED' || o.Status === 'Extended'; const k = `${acct}|${yr}|${mo}`, p = MD.ov.get(k); if (!p || (isExt && !(p.record_type === 'EXTENDED' || p.Status === 'Extended'))) MD.ov.set(k, o); }); // any unpaid Overdue record
  MD.list = S.all.filter(o => o.Status === 'Active').map(o => ({ a: o['Account Number'], name: o['Member Name'], due: o['Due Date'], inst: mdDate(o['Date of Install']), sub: ts(o['Submission Date']) }))
    .sort((x, y) => (x.inst.t - y.inst.t) || (x.sub - y.sub) || x.a.localeCompare(y.a)); // earliest Date of Install first
}

// first match wins: Paid, No Record, New, (future months stay blank), Disconnected, Unpaid Ext / Unpaid
function mdCell(m, mi, yr) {
  const k = `${m.a}|${yr}|${MONTHS[mi]}`, M = yr * 12 + mi, n = mdNow();
  if (MD.paid.has(k)) return 'Paid';
  if (m.inst.t) { const I = m.inst.y * 12 + m.inst.m; if (M < I) return 'No Record'; if (M === I && m.inst.d >= 8) return 'New'; }
  if (M > n.y * 12 + n.m) return '';
  if (MD.disc.has(k)) return 'Disconnected';
  const o = MD.ov.get(k); return o ? ((o.record_type === 'EXTENDED' || o.Status === 'Extended') ? 'Unpaid Ext' : 'Unpaid') : 'Unpaid'; // no Overdue record: shown as Unpaid (override)
}
function mdTip(m, mi, yr, st) {
  const k = `${m.a}|${yr}|${MONTHS[mi]}`, inst = m.inst.t ? `${m.inst.m + 1}/${m.inst.d}/${m.inst.y}` : '';
  if (st === 'Paid') return 'Payment found: ' + MD.paid.get(k).map(x => `${x.Source} ${x.Amount}`).join(', ');
  if (st === 'Disconnected') return 'DC \u2014 Disconnected (listed in Disconnected Data)';
  if (st === 'Unpaid' && !MD.ov.get(k)) return 'OVERRIDDEN: no Overdue record found, shown as UNPAID because no payment was found for this month (to be fixed later)';
  if (st === 'Unpaid' || st === 'Unpaid Ext') { const ov = MD.ov.get(k); return `Overdue record: ${ov.record_type === 'EXTENDED' ? 'Extended' : (ov.Status || 'Disconnect')}`; }
  if (st === 'New') return 'Installed ' + inst; if (st === 'No Record') return 'Not yet a member (installed ' + inst + ')';
  return '';
}

function updateMdFilterCount() {
  const btn = $('#mFilterToggle'); if (!btn) return;
  const cnt = [MD.f.Month, MD.f.Status].filter(Boolean).length + (String(MD.year) !== String(mdNow().y) ? 1 : 0);
  const em = btn.querySelector('.ft-cnt');
  if (em) { em.textContent = String(cnt); em.hidden = !cnt; }
  btn.classList.toggle('has-active', cnt > 0);
}

function mdFilters() {
  const n = new Date().getFullYear(), yrs = []; for (let y = n; y >= 2024; y--) yrs.push(y);
  const opts = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const ctl = (id, label, list, cur) => `<label class="fblk"><span class="fl">${label}</span><select id="${id}" aria-label="${label}">${opts(list, cur)}</select></label>`;
  const curDue = MD.f.Due || '';
  $('#mDueTabs').innerHTML = [['', 'All'], ['AKINSE', 'AKINSE'], ['ATRENTA', 'ATRENTA']]
    .map(([v, l]) => `<button type="button" data-v="${v}" class="${curDue === v ? 'on' : ''}">${l}</button>`).join('');
  $('#mFilters').innerHTML =
    ctl('mYear', 'Year', yrs.map(y => [y, y]), MD.year) +
    ctl('mMonth', 'Month', [['', 'All'], ...MONTHS.map(m => [m, m])], MD.f.Month || '') +
    ctl('mStatus', 'Status', [['', 'All'], ...MD_STATUS.map(s => [s, s === 'Disconnected' ? 'DC (Disconnected)' : s])], MD.f.Status || '') +
    '<div class="fbtns"><button id="mClear" class="ghost pill">Clear filters</button><button id="mRefresh" class="ghost pill">Refresh</button></div>';
  updateMdFilterCount();
}

function renderMd() {
  mdFilters();
  const yr = +MD.year, q = norm(MD.q.trim()), n = mdNow(), mi = MD.f.Month ? MONTHS.indexOf(MD.f.Month) : -1;
  let rows = MD.list.map(m => ({ m, cells: MONTHS.map((_, i) => mdCell(m, i, yr)) }));
  rows = rows.filter(r => (!q || norm(r.m.name + ' ' + r.m.a).includes(q)) && (!MD.f.Due || r.m.due === MD.f.Due) &&
    (!MD.f.Status || (mi >= 0 ? r.cells[mi] === MD.f.Status : r.cells.includes(MD.f.Status))));
  const key = MD.key, mk = MONTHS.indexOf(key);
  if (key !== 'install') rows.sort((a, b) => { const x = mk >= 0 ? MD_SEV[a.cells[mk]] : { 'Account Number': a.m.a, 'Member Name': a.m.name, 'Due Date': a.m.due }[key], y = mk >= 0 ? MD_SEV[b.cells[mk]] : { 'Account Number': b.m.a, 'Member Name': b.m.name, 'Due Date': b.m.due }[key];
    return MD.dir * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })); });
  else if (MD.dir < 0) rows.reverse();
  const all = MD.size === Infinity, pages = all ? 1 : Math.max(1, Math.ceil(rows.length / MD.size)); MD.page = Math.min(MD.page, pages);
  MD.cur = all ? rows : rows.slice((MD.page - 1) * MD.size, MD.page * MD.size);
  const W = [['Account Number', 9], ['Member Name', 18], ['Due Date', 7]], tw = W.reduce((s, c) => s + c[1], 0) + 12 * 6.2;
  $('#mCols').innerHTML = W.map(c => `<col style="width:${(c[1] / tw * 100).toFixed(2)}%">`).join('') + MONTHS.map(() => `<col style="width:${(6.2 / tw * 100).toFixed(2)}%">`).join('');
  const arrow = k => MD.key === k ? ' class="s' + (MD.dir < 0 ? ' d' : '') + '"' : '';
  $('#mHead').innerHTML = '<tr>' + W.map(c => `<th data-k="${c[0]}"${arrow(c[0])}>${c[0]}</th>`).join('') + MONTHS.map(m => `<th class="mo${MD.key === m ? ' s' + (MD.dir < 0 ? ' d' : '') : ''}" data-k="${m}">${m}</th>`).join('') + '</tr>';
  $('#mBody').innerHTML = MD.cur.length ? MD.cur.map((r, i) => `<tr data-i="${i}" title="Click to see this member's payments"><td class="b8">${esc(r.m.a)}</td><td class="l">${esc(r.m.name)}</td><td>${esc(r.m.due)}</td>` +
    r.cells.map((st, j) => { const k = `${r.m.a}|${yr}|${MONTHS[j]}`, fut = !st && yr * 12 + j > n.y * 12 + n.m;
      return `<td class="${mdCls(st)}${st === 'Paid' ? ' ' + mdMode(k) : ''}${fut ? ' fut' : ''}" title="${esc(mdTip(r.m, j, yr, st))}"><span class="mcell">${st === 'Disconnected' ? 'DC' : st}</span></td>`; }).join('') + '</tr>').join('')
    : `<tr><td colspan="15">No members match. Clear the search or filters.</td></tr>`;
  const sm = mi >= 0 ? mi : (yr === n.y ? n.m : 11), cnt = {}; rows.forEach(r => cnt[r.cells[sm]] = (cnt[r.cells[sm]] || 0) + 1);
  const nf = x => x.toLocaleString('en-PH');
  const statBtn = s => {
    const lbl = s === 'Disconnected' ? 'DC' : s;
    const on = MD.f.Status === s;
    return `<button type="button" class="st md-st ${mdCls(s)}${on ? ' on' : ''}" data-st="${esc(s)}" aria-pressed="${on}" title="Filter by ${esc(s)}"><small>${lbl}</small><b>${nf(cnt[s] || 0)}</b></button>`;
  };
  $('#mStats').innerHTML = MD_STATUS.filter(s => s !== 'No Record').map(statBtn).join('');
  if (all) { $('#mPager').innerHTML = `<span class="meta">Showing all ${nf(rows.length)} members</span>`; return; }
  const p = MD.page, s0 = Math.max(1, Math.min(p - 2, pages - 4)), e0 = Math.min(pages, s0 + 4);
  const m0 = Math.max(1, Math.min(p - 1, pages - 2)), m1 = Math.min(pages, m0 + 2);
  const pb = (l, ico, k, off, on, ex) => `<button class="ghost${on ? ' on' : ''}${ico ? ' pg-nav' : ' pg-num'}${ex ? ' pg-extra' : ''}" data-p="${k}"${off ? ' disabled' : ''}${ico ? ` aria-label="${l} page"` : ''}>${ico ? `<span class="pg-lbl">${l}</span><span class="pg-ico" aria-hidden="true">${ico}</span>` : l}</button>`;
  let ph = pb('First', '\u00AB', 1, p <= 1) + pb('Previous', '\u2039', p - 1, p <= 1);
  for (let i = s0; i <= e0; i++) ph += pb(i, '', i, false, i === p, i < m0 || i > m1);
  $('#mPager').innerHTML = `<div class="pg-bar">${ph}${pb('Next', '\u203A', p + 1, p >= pages)}${pb('Last', '\u00BB', pages, p >= pages)}</div><span class="meta pg-info">Page ${p} of ${pages}</span>`;
}

function mdOpen(r) {
  const dlg = $('#mdmodal'), mm = r.m, a = mm.a; let yr = MD.year;
  const rowsOf = () => Object.values(P.data).flat().filter(x => !isVoidedPay(x) && x['Account Number'] === a).map(x => [x.Source, x.Month, x.Year, x['Received Date'], x.Amount, x['Mode of Payment'], x['Reference Number'], x.Remarks]);
  const ovs = O.data.filter(o => (o.account_number || o['Account #']) === a).sort((x, y) => (+(y.billing_year || y.Year) * 12 + MONTHS.indexOf(y.billing_month || y.Month)) - (+(x.billing_year || x.Year) * 12 + MONTHS.indexOf(x.billing_month || x.Month))).slice(0, 12);
  const dis = MD.discRows.filter(x => x.a === a).sort((x, y) => (+y.y * 12 + MONTHS.indexOf(y.m)) - (+x.y * 12 + MONTHS.indexOf(x.m)));
  const yrs = []; for (let y = new Date().getFullYear(); y >= 2024; y--) yrs.push(y);
  const initials = (mm.name || 'M').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'M';
  dlg.innerHTML = `<div class="mh">
      <div class="m-hero">
        <div class="m-tile t-red" aria-hidden="true">${esc(initials)}</div>
        <div class="m-id">
          <h2>${esc(mm.name)}</h2>
          <div class="m-sub">
            <span class="m-acct">${esc(a)}</span>
            <span>\u00B7</span>
            <span>${esc(mm.due)}</span>
            <label class="m-yr-pill">Year <select id="mdYr" aria-label="Year">${yrs.map(y => `<option${String(y) === yr ? ' selected' : ''}>${y}</option>`).join('')}</select></label>
          </div>
        </div>
        <button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button>
      </div>
    </div>
    <div class="dbody">
      <div class="addbody">
        <div class="addmain">
          <section class="grp"><h3><span class="hic"><i data-lucide="credit-card"></i></span>Payment History</h3><div class="payh" id="mdHist"></div></section>
        </div>
        <div class="addside">
          <section class="grp"><h3><span class="hic"><i data-lucide="calendar-days"></i></span>Overdue records</h3><div class="payh">${ovs.length ? `<table class="pt"><thead><tr><th>For</th><th>Status</th><th>Stage</th></tr></thead><tbody>${ovs.map(o => `<tr><td>${esc(o.billing_month || o.Month)} ${esc(o.billing_year || o.Year)}</td><td>${esc(o.record_type === 'EXTENDED' ? 'Extended' : (o.Status || 'Disconnect'))}</td><td>${stageOf(o)}</td></tr>`).join('')}</tbody></table>` : '<p class="hint">No overdue records.</p>'}</div></section>
          <section class="grp"><h3><span class="hic"><i data-lucide="alert-triangle"></i></span>Disconnected months</h3><div class="payh">${dis.length ? `<table class="pt"><thead><tr><th>Month</th><th>Year</th><th>Recorded</th></tr></thead><tbody>${dis.map(x => `<tr><td>${esc(x.m)}</td><td>${esc(x.y)}</td><td>${esc(x.t) || '\u2014'}</td></tr>`).join('')}</tbody></table>` : '<p class="hint">None listed in Disconnected Data.</p>'}</div></section>
        </div>
      </div>
    </div>
    <div class="mf">
      <span class="hint">Member payment history &amp; overdue summary</span>
      <span class="grow"></span>
      <button type="button" id="mdPay" class="addpay sm"><svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="10" fill="#fff"/><path d="M10 5.5v9M5.5 10h9" stroke="#15803D" stroke-width="2.2" stroke-linecap="round"/></svg>Add Payment</button>
    </div>`;
  const hist = () => { dlg.querySelector('#mdHist').innerHTML = payHTML(rowsOf(), '', yr, true); }; // the whole history follows the selected year
  hist();
  if (window.lucide) lucide.createIcons();
  dlg.querySelector('#mdYr').onchange = e => { yr = e.target.value; hist(); };
  dlg.querySelector('#mdPay').onclick = () => payChoose({ account: a, year: yr }); // the account number is filled in from this member
  const onPC = () => { if (dlg.hasAttribute('open')) hist(); };
  document.addEventListener('pay-changed', onPC); dlg.onclose = () => document.removeEventListener('pay-changed', onPC);
  dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close()); dlg.showModal();
}

$('#mdq').oninput = e => { MD.q = e.target.value; MD.page = 1; renderMd(); };
$('#mFilters').onchange = e => {
  const s = e.target.closest('select'); if (!s) return;
  if (s.id === 'mYear') MD.year = s.value; else if (s.id === 'mMonth') MD.f.Month = s.value; else if (s.id === 'mStatus') MD.f.Status = s.value;
  MD.page = 1; renderMd();
};
$('#mDueTabs').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  MD.f.Due = b.dataset.v;
  MD.page = 1; renderMd();
};
$('#mStats').onclick = e => {
  const b = e.target.closest('button[data-st]'); if (!b) return;
  MD.f.Status = MD.f.Status === b.dataset.st ? '' : b.dataset.st;
  MD.page = 1; renderMd();
};
if ($('#mFilterToggle')) $('#mFilterToggle').onclick = () => {
  const rail = $('#mdView .split-rail'); if (!rail) return;
  const open = rail.classList.toggle('filters-open');
  $('#mFilterToggle').setAttribute('aria-expanded', String(open));
};
$('#mFilters').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'mClear') { MD.q = ''; MD.f = {}; MD.year = String(mdNow().y); MD.key = 'install'; MD.dir = 1; $('#mdq').value = ''; }
  else if (b.id === 'mRefresh') { if (Q.active()) { $('#mMeta').textContent = 'Sync in progress \u2014 refresh after it finishes.'; return; } loadMd(false, { forcePayments: true }); return; }
  MD.page = 1; renderMd();
};
$('#mHead').onclick = e => { const k = e.target.closest('th')?.dataset.k; if (!k) return; MD.dir = MD.key === k ? -MD.dir : 1; MD.key = k; renderMd(); };
$('#mPager').onclick = e => { const b = e.target.closest('button'); if (b && !b.disabled) { MD.page = +b.dataset.p; renderMd(); } };
$('#mSize').onchange = e => { MD.size = e.target.value === 'all' ? Infinity : +e.target.value; MD.page = 1; renderMd(); };
$('#mBody').onclick = e => { const tr = e.target.closest('tr[data-i]'); if (tr) mdOpen(MD.cur[+tr.dataset.i]); };
$('#mdmodal').onclick = e => { if (e.target === $('#mdmodal')) $('#mdmodal').close(); };
const mdLiveSync = () => { if (MD.started) { mdIndex(); renderMd(); } };
['pay-changed', 'ov-changed', 'db-changed', 'disc-changed'].forEach(ev => document.addEventListener(ev, mdLiveSync));

/* ---- Add Disconnected (writes to the Disconnected Data tab through the background queue) ---- */
async function mdAddOpen() {
  const dlg = $('#mdadd'); let pick = null; const sel = new Set(), cy = new Date().getFullYear();
  const head = '<div class="mh"><div class="m-hero"><span class="m-tile t-red" aria-hidden="true"><i data-lucide="unplug"></i></span><div class="m-id"><h2>Add Disconnected Data</h2><div class="m-sub">Record disconnected months for a member</div></div><button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button></div></div>';
  const wire = () => dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  dlg.innerHTML = head + '<div class="dbody"><p class="hint">Please wait, gathering data\u2026</p></div>'; wire();
  if (window.lucide) lucide.createIcons();
  dlg.showModal();
  if (!S.all.length) { try { await loadDB(); } catch (e) { /* shown below */ } }
  const yrs = []; for (let y = cy; y >= 2024; y--) yrs.push(y);
  dlg.innerHTML = head + `<div class="dbody">
    <section class="grp"><h3><span class="hic"><i data-lucide="users"></i></span>Member</h3><div class="mbody">
      <div class="msearch"><input id="dq" type="search" placeholder="Search member by name or account number" autocomplete="off" aria-label="Search member by name or account number"><div class="ares" id="dres"></div></div>
      <div class="picked" id="dPick" hidden></div>
      <p class="ferr" id="dErrPick" hidden></p>
      <dl id="dDl"></dl>
    </div></section>
    <section class="grp"><h3><span class="hic"><i data-lucide="calendar-x"></i></span>Disconnected months</h3>
      <div class="form">
        <label class="inline-lbl">Year <b class="req">*</b><select id="dYear">${yrs.map(y => `<option${String(y) === MD.year ? ' selected' : ''}>${y}</option>`).join('')}</select></label>
        <label class="wide">Months <b class="req">*</b><div class="mchips" id="dMon"></div></label>
      </div>
      <div class="payh" id="dList"></div>
    </section>
  </div>
  <div class="mf"><span class="ferr" id="dMsg"></span><span class="grow"></span><button class="ghost pill" id="dMore">Save and add another</button><button class="solid pill" id="dSave">Save</button></div>`;
  wire();
  if (window.lucide) lucide.createIcons();
  const g = s => dlg.querySelector(s), msg = (t, ok) => { const e = g('#dMsg'); e.textContent = t; e.classList.toggle('ok', !!ok); };
  const badge = m => m && m.Status ? `<i class="b ${m.Status === 'Active' ? '' : 'i'}">${esc(m.Status)}</i>` : '';
  const key = i => `${pick['Account Number']}|${g('#dYear').value}|${MONTHS[i]}`;
  const draw = () => {
    g('#dDl').innerHTML = [['Account Number', pick && pick['Account Number']], ['Due Date', pick && pick['Due Date']]].map(([k, v]) => `<dt>${k}</dt><dd>${esc(v || '\u2014')}</dd>`).join('');
    g('#dMon').innerHTML = MONTHS.map((mn, i) => {
      const yr = g('#dYear').value;
      const listed = pick && MD.disc.has(`${pick['Account Number']}|${yr}|${mn}`);
      const paid = pick && MD.paid && MD.paid.has(`${pick['Account Number']}|${yr}|${mn}`);
      const disabled = !pick || listed || paid;
      const title = listed ? 'Already listed in Disconnected Data' : paid ? 'Has payment recorded for this month' : mn;
      return `<button type="button" class="chip${sel.has(i) ? ' on' : ''}" data-i="${i}"${disabled ? ' disabled' : ''} title="${title}">${mn.slice(0, 3)}</button>`;
    }).join('');
    const mine = pick ? MD.discRows.filter(x => x.a === pick['Account Number']).sort((x, y) => (+y.y * 12 + MONTHS.indexOf(y.m)) - (+x.y * 12 + MONTHS.indexOf(x.m))) : [];
    g('#dList').innerHTML = mine.length ? `<p class="hint">Already listed for this member:</p><table class="pt"><thead><tr><th>Month</th><th>Year</th><th>Recorded</th></tr></thead><tbody>${mine.map(x => `<tr><td>${esc(x.m)}</td><td>${esc(x.y)}</td><td>${esc(x.t) || '\u2014'}</td></tr>`).join('')}</tbody></table>` : (pick ? '<p class="hint">Nothing is listed yet for this member.</p>' : '<p class="hint">Select a member first. Name and account number come from the Database.</p>');
  };
  const reset = () => {
    pick = null; sel.clear();
    g('#dq').value = ''; g('#dres').innerHTML = '';
    g('#dPick').hidden = true; g('#dPick').innerHTML = '';
    g('.msearch').hidden = false;
    msg(''); draw();
  };
  const choose = o => {
    pick = o; sel.clear(); g('#dq').value = ''; g('#dres').innerHTML = '';
    g('#dPick').innerHTML = `<b>${esc(o['Member Name'])}</b><span class="grow"></span>${badge(o)}<button class="ghost pill" id="dChange">Change</button>`;
    g('#dPick').hidden = false; g('.msearch').hidden = true;
    msg(''); draw();
    g('#dChange').onclick = reset;
  };
  g('#dq').oninput = e => {
    const q = norm(e.target.value.trim()); if (!q) { g('#dres').innerHTML = ''; return; }
    const hits = S.all.filter(o => (o._n || (o._n = norm(o['Member Name'] + ' ' + o['Account Number']))).includes(q)).slice(0, 8);
    g('#dres').innerHTML = hits.length ? hits.map(o => `<button data-a="${esc(o['Account Number'])}"><b>${esc(o['Member Name'])}</b><span>${esc(o['Account Number'])}</span><i class="b ${o.Status === 'Active' ? '' : 'i'}">${esc(o.Status)}</i></button>`).join('') : '<p>No member found</p>';
  };
  g('#dq').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); g('#dres button')?.click(); } };
  g('#dres').onclick = e => { const b = e.target.closest('button'); if (b) choose(S.all.find(o => o['Account Number'] === b.dataset.a)); };
  g('#dMon').onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; const i = +b.dataset.i; sel.has(i) ? sel.delete(i) : sel.add(i); msg(''); draw(); };
  g('#dYear').onchange = () => { sel.clear(); draw(); };
  const save = again => {
    if (!pick) return msg('Select a member first');
    const year = g('#dYear').value, months = [...sel].sort((a, b) => a - b).map(i => MONTHS[i]);
    if (!/^\d{4}$/.test(year)) return msg('Year is required');
    if (!months.length) return msg('Select at least one month');
    const nm = pick['Member Name'];
    Q.enqueue({ kind: 'addDisconnected', action: 'addDisconnected', payload: { account: pick['Account Number'], months, year }, ctx: { name: nm }, key: 'dd:' + pick['Account Number'] + year, label: `Disconnected \u00B7 ${nm} \u00B7 ${months.map(x => x.slice(0, 3)).join(', ')} ${year}` });
    if (again) { reset(); msg(`Saved: ${nm} (syncing in the background)`, true); g('#dq').focus(); } else dlg.close();
  };
  g('#dSave').onclick = () => save(false); g('#dMore').onclick = () => save(true);
  draw(); g('#dq').focus();
}
$('#mAdd').onclick = mdAddOpen;
$('#mPay').onclick = () => payChoose();
$('#mdadd').onclick = e => { if (e.target === $('#mdadd')) $('#mdadd').close(); };

/* ---- Monthly Overdue Staging (Gather Unpaid -> Temporary Table Modal -> Push to Overdue) ---- */
const MDOV = {
  month: MONTHS[mdNow().m],
  year: String(mdNow().y),
  due: 'AKINSE',
  rows: [],
  skippedExisting: 0,
  handled: { paid: 0, disconnected: 0 },
  dcList: [],
  paidList: [],
  tab: 'ALL',
  lastRemoved: null,
  notice: null
};

function mdOvFmtDate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
}

function mdOvGather(month, year, due) {
  const mi = MONTHS.indexOf(month), yr = +year;
  const byAcct = new Map(S.all.map(x => [x['Account Number'], x]));
  const existing = new Set(O.data.filter(o => (o.billing_month || o.Month) === month && String(o.billing_year || o.Year) === String(year)).map(o => o.account_number || o['Account #']));
  const rows = [];
  let skippedExisting = 0;
  for (const m of MD.list) {
    if (m.due !== due) continue;
    if (mdCell(m, mi, yr) !== 'Unpaid') continue;
    if (existing.has(m.a)) { skippedExisting++; continue; }
    const full = byAcct.get(m.a) || {};
    rows.push({
      account: m.a,
      name: m.name,
      pppoe: full['PPPoE Name'] || '',
      due: m.due,
      plan: full['Membership Level'] || '',
      status: 'Disconnect',
      extDate: '',
      remarks: ''
    });
  }
  return { rows, skippedExisting };
}

async function mdOvPickOpen() {
  const dlg = $('#mdovpick');
  const head = `<div class="mh"><div class="m-hero"><span class="m-tile t-amber" aria-hidden="true"><i data-lucide="calendar-search"></i></span><div class="m-id"><h2>Gather Overdue Accounts</h2><div class="m-sub">Select month, year, and due date to collect unpaid accounts</div></div><button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button></div></div>`;
  const wire = () => dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  dlg.innerHTML = head + '<div class="dbody"><p class="hint">Please wait, gathering data\u2026</p></div>';
  wire();
  if (window.lucide) lucide.createIcons();
  dlg.showModal();
  if (!MD.list.length || !O.started) {
    try { await loadMd(true); } catch (e) { /* handled below */ }
  }
  const n = mdNow(), yrs = [];
  for (let y = n.y; y >= 2024; y--) yrs.push(String(y));
  const defMonth = MD.f.Month || MDOV.month || MONTHS[n.m];
  const defYear = MD.year || MDOV.year || String(n.y);
  const defDue = MD.f.Due || MDOV.due || 'AKINSE';
  if (!yrs.includes(defYear)) yrs.unshift(defYear);

  dlg.innerHTML = head + `<div class="dbody">
    <section class="grp">
      <h3><span class="hic ic-amber"><i data-lucide="calendar-search"></i></span>Billing Period</h3>
      <div class="form mov-pick-form">
        <label>Month <b class="req">*</b>
          <select id="movPMonth" aria-label="Month">${MONTHS.map(m => `<option value="${esc(m)}"${m === defMonth ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select>
        </label>
        <label>Year <b class="req">*</b>
          <select id="movPYear" aria-label="Year">${yrs.map(y => `<option value="${esc(y)}"${y === defYear ? ' selected' : ''}>${esc(y)}</option>`).join('')}</select>
        </label>
        <label class="wide">Due Date <b class="req">*</b>
          <div class="seg mov-due-seg" id="movPDue" role="group" aria-label="Due Date">
            <button type="button" data-v="AKINSE" class="${defDue === 'AKINSE' ? 'on' : ''}">Akinse (15th)</button>
            <button type="button" data-v="ATRENTA" class="${defDue === 'ATRENTA' ? 'on' : ''}">Atrenta (30th)</button>
          </div>
        </label>
      </div>
    </section>
    <div class="mov-preview" id="movPreview" role="status" aria-live="polite"></div>
  </div>
  <div class="mf"><span class="ferr" id="movPMsg"></span><span class="grow"></span><button type="button" class="ghost pill" data-x>Cancel</button><button type="button" class="solid pill" id="movGather">Gather Accounts</button></div>`;
  wire();
  if (window.lucide) lucide.createIcons();

  const g = s => dlg.querySelector(s);
  const dueVal = () => g('#movPDue button.on')?.dataset.v || 'AKINSE';
  const updatePreview = () => {
    const month = g('#movPMonth').value, year = g('#movPYear').value, due = dueVal();
    const { rows, skippedExisting } = mdOvGather(month, year, due);
    const dueLbl = due === 'AKINSE' ? 'Akinse' : 'Atrenta';
    const prev = g('#movPreview');
    if (rows.length) {
      prev.className = 'mov-preview has-hits';
      prev.innerHTML = `<div class="mov-prev-main"><b>${rows.length.toLocaleString('en-PH')}</b><span>unpaid account${rows.length === 1 ? '' : 's'} ready for <b>${esc(month)} ${esc(year)}</b> (${dueLbl})</span></div>` +
        (skippedExisting ? `<p class="mov-prev-sub">${skippedExisting.toLocaleString('en-PH')} already recorded in Overdue (auto-skipped)</p>` : '');
    } else {
      prev.className = 'mov-preview empty';
      prev.innerHTML = `<div class="mov-prev-main"><b>0</b><span>unpaid accounts to gather for <b>${esc(month)} ${esc(year)}</b> (${dueLbl})</span></div>` +
        (skippedExisting ? `<p class="mov-prev-sub">All ${skippedExisting.toLocaleString('en-PH')} unpaid account${skippedExisting === 1 ? '' : 's'} already have Overdue records.</p>` : '<p class="mov-prev-sub">Try another month, year, or due date.</p>');
    }
    g('#movGather').disabled = !rows.length;
  };

  g('#movPMonth').onchange = updatePreview;
  g('#movPYear').onchange = updatePreview;
  g('#movPDue').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    g('#movPDue').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    updatePreview();
  };
  g('#movGather').onclick = () => {
    const month = g('#movPMonth').value, year = g('#movPYear').value, due = dueVal();
    const { rows, skippedExisting } = mdOvGather(month, year, due);
    if (!rows.length) return;
    MDOV.month = month;
    MDOV.year = year;
    MDOV.due = due;
    MDOV.rows = rows;
    MDOV.skippedExisting = skippedExisting;
    MDOV.handled = { paid: 0, disconnected: 0 };
    MDOV.dcList = [];
    MDOV.paidList = [];
    MDOV.tab = 'ALL';
    MDOV.lastRemoved = null;
    MDOV.notice = null;
    dlg.close();
    mdOvTableOpen();
  };
  updatePreview();
}

function mdOvTableOpen() {
  const dlg = $('#mdovtable');
  const dueLbl = MDOV.due === 'AKINSE' ? 'Akinse' : 'Atrenta';
  dlg.innerHTML = `<div class="mh">
      <div class="m-hero">
        <span class="m-tile t-amber" aria-hidden="true"><i data-lucide="alarm-clock"></i></span>
        <div class="m-id">
          <h2>Overdue Staging &middot; ${esc(MDOV.month)} ${esc(MDOV.year)} &middot; ${dueLbl}</h2>
          <div class="m-sub">Temporary workspace \u2014 review, edit, record payments, disconnect, or extend before pushing to Overdue</div>
        </div>
        <button type="button" class="xbtn" id="movClose" aria-label="Close">\u00D7</button>
      </div>
    </div>
    <div class="mov-bar">
      <div class="seg mov-tabs" id="movTabs" role="group" aria-label="Filter staged status"></div>
      <div class="mov-stats" id="movStats"></div>
    </div>
    <div class="dbody mov-body">
      <div class="wrap mov-wrap">
        <table id="movTbl">
          <colgroup>
            <col style="width:4%">
            <col style="width:11%">
            <col style="width:24%">
            <col style="width:11%">
            <col style="width:22%">
            <col style="width:28%">
          </colgroup>
          <thead>
            <tr>
              <th>#</th>
              <th>Account #</th>
              <th class="l">Member / PPPoE</th>
              <th>Status</th>
              <th class="l">Ext. Date &amp; Remarks</th>
              <th class="r">Actions</th>
            </tr>
          </thead>
          <tbody id="movTbody"></tbody>
        </table>
      </div>
    </div>
    <div class="mf mov-foot">
      <div class="mov-msg" id="movMsg" role="status" aria-live="polite"></div>
      <span class="grow"></span>
      <button type="button" class="ghost pill" id="movBack">Change Period</button>
      <button type="button" class="solid pill" id="movPush">Add to Overdue</button>
    </div>`;

  const g = s => dlg.querySelector(s);
  const tryClose = () => {
    const extCount = MDOV.rows.filter(r => r.status === 'Extended').length;
    if (extCount > 0) {
      confirmBox({
        title: 'Close temporary staging?',
        body: `You have <b>${extCount}</b> staged Extended account${extCount === 1 ? '' : 's'} that haven't been pushed to Overdue yet. Closing will discard these temporary edits.`,
        ok: 'Discard & Close',
        run: () => { dlg.close(); }
      });
    } else {
      dlg.close();
    }
  };
  g('#movClose').onclick = tryClose;
  g('#movBack').onclick = () => { dlg.close(); mdOvPickOpen(); };
  g('#movTabs').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    MDOV.tab = b.dataset.t;
    mdOvTableRender();
  };
  g('#movPush').onclick = mdOvPush;
  g('#movMsg').onclick = e => {
    if (!e.target.closest('#movUndo')) return;
    if (!MDOV.lastRemoved) return;
    const { row, idx } = MDOV.lastRemoved;
    MDOV.rows.splice(Math.min(idx, MDOV.rows.length), 0, row);
    MDOV.lastRemoved = null;
    MDOV.notice = { text: `Restored ${row.name} to the list.`, ok: true };
    mdOvTableRender();
  };
  g('#movTbody').onclick = e => {
    const nmBtn = e.target.closest('[data-hist]');
    if (nmBtn) {
      const m = MD.list.find(x => x.a === nmBtn.dataset.hist);
      if (m) mdOpen({ m });
      return;
    }
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const acct = btn.dataset.a, act = btn.dataset.act;
    const idx = MDOV.rows.findIndex(x => x.account === acct);
    if (idx < 0) return;
    const r = MDOV.rows[idx];

    if (act === 'pay') {
      payChoose({ account: r.account, month: MDOV.month, year: MDOV.year });
    } else if (act === 'extend') {
      mdOvExtOpen(r, 'extend');
    } else if (act === 'edit') {
      mdOvExtOpen(r, 'edit');
    } else if (act === 'disc') {
      confirmBox({
        title: 'Disconnect this account?',
        body: `Save <b>${esc(r.name)}</b> (<b>${esc(r.account)}</b>) directly to the <b>Disconnected Data</b> tab for <b>${esc(MDOV.month)} ${esc(MDOV.year)}</b>?`,
        ok: 'Disconnect',
        run: () => {
          Q.enqueue({
            kind: 'addDisconnected',
            action: 'addDisconnected',
            payload: { account: r.account, months: [MDOV.month], year: MDOV.year },
            ctx: { name: r.name },
            key: 'dd:' + r.account + MDOV.year,
            label: `Disconnected \u00B7 ${r.name} \u00B7 ${MDOV.month.slice(0, 3)} ${MDOV.year}`
          });
          const curIdx = MDOV.rows.findIndex(x => x.account === r.account);
          if (curIdx >= 0) MDOV.rows.splice(curIdx, 1);
          MDOV.handled.disconnected++;
          MDOV.dcList.push({ account: r.account, name: r.name });
          MDOV.lastRemoved = null;
          MDOV.notice = { text: `Disconnected ${r.name} \u2014 saved to Disconnected Data (syncing).`, ok: true };
          mdOvTableRender();
        }
      });
    } else if (act === 'del') {
      MDOV.rows.splice(idx, 1);
      MDOV.lastRemoved = { row: r, idx };
      MDOV.notice = { text: `Removed ${r.name} from temporary list.`, ok: false, undo: true };
      mdOvTableRender();
    }
  };

  // Auto-remove rows when a payment is recorded for the selected month & year
  const onPayChanged = () => {
    if (!dlg.hasAttribute('open')) return;
    mdIndex();
    const paidNames = [];
    MDOV.rows = MDOV.rows.filter(r => {
      const k = `${r.account}|${MDOV.year}|${MDOV.month}`;
      if (MD.paid.has(k)) {
        paidNames.push(r.name);
        MDOV.handled.paid++;
        MDOV.paidList.push({ account: r.account, name: r.name });
        return false;
      }
      return true;
    });
    if (paidNames.length) {
      MDOV.lastRemoved = null;
      MDOV.notice = { text: `Payment recorded for ${paidNames.join(', ')} \u2014 removed from Overdue list.`, ok: true };
      mdOvTableRender();
    }
  };
  document.addEventListener('pay-changed', onPayChanged);
  dlg.onclose = () => document.removeEventListener('pay-changed', onPayChanged);

  mdOvTableRender();
  dlg.showModal();
}

function mdOvTableRender() {
  const dlg = $('#mdovtable');
  if (!dlg) return;
  const g = s => dlg.querySelector(s);
  const discCnt = MDOV.rows.filter(r => r.status === 'Disconnect').length;
  const extCnt = MDOV.rows.filter(r => r.status === 'Extended').length;
  const handledTot = MDOV.handled.paid + MDOV.handled.disconnected;
  const nf = x => x.toLocaleString('en-PH');

  g('#movTabs').innerHTML = [
    ['ALL', 'All', MDOV.rows.length, ''],
    ['Disconnect', 'Disconnect', discCnt, 'dot-Disconnected'],
    ['Extended', 'Extended', extCnt, 'dot-Overdue']
  ].map(([t, lbl, cnt, dot]) => `<button type="button" data-t="${t}" class="${MDOV.tab === t ? 'on' : ''}">${dot ? `<i class="dot ${dot}"></i>` : ''}${lbl} <span>${nf(cnt)}</span></button>`).join('');

  g('#movStats').innerHTML =
    (handledTot ? `<span class="mov-chip ch-done">Handled <b>${nf(handledTot)}</b><small>${MDOV.handled.paid ? ` ${MDOV.handled.paid} paid` : ''}${MDOV.handled.paid && MDOV.handled.disconnected ? ' \u00B7' : ''}${MDOV.handled.disconnected ? ` ${MDOV.handled.disconnected} DC` : ''}</small></span>` : '') +
    (MDOV.skippedExisting ? `<span class="mov-chip ch-skip">Skipped <b>${nf(MDOV.skippedExisting)}</b> <small>already in Overdue</small></span>` : '');

  const vis = MDOV.rows.filter(r => MDOV.tab === 'ALL' || r.status === MDOV.tab);

  const tbody = g('#movTbody');
  if (!vis.length) {
    tbody.innerHTML = `<tr class="empty-row"><td colspan="6">${MDOV.rows.length ? 'No accounts in this filter.' : 'All gathered accounts have been handled or removed.'}</td></tr>`;
  } else {
    tbody.innerHTML = vis.map((r, i) => {
      const isExt = r.status === 'Extended';
      const detail = isExt
        ? `<div class="mov-ext-info"><span class="mov-ext-dt">${esc(mdOvFmtDate(r.extDate) || r.extDate)}</span><span class="mov-ext-rem" title="${esc(r.remarks)}">${esc(r.remarks)}</span></div>`
        : '<span class="mov-dash">\u2014</span>';
      return `<tr class="${isExt ? 'is-ext' : ''}">
        <td class="mov-num" data-col="#">${i + 1}</td>
        <td class="b8 mov-acct" data-col="Account #">${esc(r.account)}</td>
        <td class="l mov-member" data-col="Member">
          <button type="button" class="mov-name-btn" data-hist="${esc(r.account)}" title="Click to view Payment History">${esc(r.name)}</button>
          ${r.pppoe ? `<div class="mov-pppoe">${esc(r.pppoe)}</div>` : ''}
        </td>
        <td data-col="Status"><span class="b ${isExt ? 'st-extended' : 'st-disconnect'}">${esc(r.status)}</span></td>
        <td class="l mov-detail" data-col="Ext. Date & Remarks">${detail}</td>
        <td class="r mov-acts" data-col="Actions">
          <div class="mov-act-group">
            <button type="button" class="mov-btn act-pay" data-act="pay" data-a="${esc(r.account)}" title="Mark as Paid (Add Payment &amp; view Payment History)"><i data-lucide="banknote"></i><span>Paid</span></button>
            <button type="button" class="mov-btn act-ext" data-act="extend" data-a="${esc(r.account)}" title="Mark as Extended (Date &amp; Remarks)"><i data-lucide="calendar-clock"></i><span>Extend</span></button>
            <button type="button" class="mov-btn act-edit" data-act="edit" data-a="${esc(r.account)}" title="Edit staged status / remarks" aria-label="Edit ${esc(r.name)}"><i data-lucide="pencil"></i></button>
            <button type="button" class="mov-btn act-disc" data-act="disc" data-a="${esc(r.account)}" title="Save directly to Disconnected Data"><i data-lucide="unplug"></i><span>DC</span></button>
            <button type="button" class="mov-btn act-del" data-act="del" data-a="${esc(r.account)}" title="Remove from temporary list" aria-label="Remove ${esc(r.name)}"><i data-lucide="trash-2"></i></button>
          </div>
        </td>
      </tr>`;
    }).join('');
  }

  const pushBtn = g('#movPush');
  pushBtn.disabled = !MDOV.rows.length;
  pushBtn.textContent = 'Add to Overdue';

  const msgEl = g('#movMsg');
  if (MDOV.notice) {
    msgEl.className = 'mov-msg ' + (MDOV.notice.ok ? 'ok' : 'warn');
    msgEl.innerHTML = `<span>${esc(MDOV.notice.text)}</span>` + (MDOV.notice.undo ? ' <button type="button" class="mini" id="movUndo">Undo</button>' : '');
  } else {
    msgEl.className = 'mov-msg';
    msgEl.innerHTML = '';
  }

  if (window.lucide) lucide.createIcons();
}

function mdOvExtOpen(row, mode) {
  const dlg = $('#mdovext');
  const isExtendMode = mode === 'extend';
  const curStatus = isExtendMode ? 'Extended' : row.status;
  const rems = Object.entries(O.data.reduce((m, o) => { const rm = o.remarks || o.Remarks; if (rm) m[rm] = (m[rm] || 0) + 1; return m; }, {}))
    .sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0]);

  dlg.innerHTML = `<div class="mh">
      <div class="m-hero">
        <span class="m-tile t-amber" aria-hidden="true"><i data-lucide="calendar-clock"></i></span>
        <div class="m-id">
          <h2>${isExtendMode ? 'Extend Account' : 'Edit Staged Account'}</h2>
          <div class="m-sub"><span>${esc(row.name)}</span><span>&middot;</span><span class="m-acct">${esc(row.account)}</span><span>&middot;</span><span>${esc(MDOV.month)} ${esc(MDOV.year)}</span></div>
        </div>
        <button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button>
      </div>
    </div>
    <div class="dbody">
      <section class="grp">
        <h3><span class="hic ic-amber"><i data-lucide="calendar-clock"></i></span>Staging Details</h3>
        <div class="form">
          <label class="wide">Status
            <div class="seg" id="movEStatus" role="group" aria-label="Status">
              <button type="button" data-s="Disconnect" class="${curStatus === 'Disconnect' ? 'on' : ''}">Disconnect</button>
              <button type="button" data-s="Extended" class="${curStatus === 'Extended' ? 'on' : ''}">Extended</button>
            </div>
          </label>
          <div class="extp" id="movEExt"${curStatus === 'Extended' ? '' : ' hidden'}>
            <label>Extension Date <b class="req">*</b>
              <input id="movEDate" type="date" value="${esc(row.extDate || '')}">
              <span class="ferr" id="movEErrDate" hidden></span>
            </label>
            <label>Remarks / Reason <b class="req">*</b>
              <input id="movERem" list="movRems" autocomplete="off" placeholder="Reason for extension" value="${esc(row.remarks || '')}">
              <datalist id="movRems">${rems.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
              <span class="ferr" id="movEErrRem" hidden></span>
            </label>
            <p class="hint">Saved temporarily in the table modal until you click Add to Overdue.</p>
          </div>
        </div>
      </section>
    </div>
    <div class="mf">
      <span class="ferr" id="movEMsg"></span>
      <span class="grow"></span>
      <button type="button" class="ghost pill" data-x>Cancel</button>
      <button type="button" class="solid pill" id="movESave">Save</button>
    </div>`;

  if (window.lucide) lucide.createIcons();
  const g = s => dlg.querySelector(s);
  const stVal = () => g('#movEStatus button.on')?.dataset.s || 'Disconnect';
  const err = (s, t) => { const e = g(s); if (e) { e.textContent = t || ''; e.hidden = !t; } };

  dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  g('#movEStatus').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    g('#movEStatus').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    const ext = stVal() === 'Extended';
    g('#movEExt').hidden = !ext;
    err('#movEErrDate', ''); err('#movEErrRem', ''); g('#movEMsg').textContent = '';
    if (ext) (g('#movEDate').value ? g('#movERem') : g('#movEDate')).focus();
  };
  g('#movEDate').oninput = () => { g('#movEDate').classList.remove('invalid'); err('#movEErrDate', ''); };
  g('#movERem').oninput = () => { g('#movERem').classList.remove('invalid'); err('#movEErrRem', ''); };

  g('#movESave').onclick = () => {
    const st = stVal(), ext = st === 'Extended';
    const dt = g('#movEDate').value, rem = g('#movERem').value.trim();
    err('#movEErrDate', ''); err('#movEErrRem', ''); g('#movEMsg').textContent = '';
    let bad = '';
    if (ext && !dt) { g('#movEDate').classList.add('invalid'); err('#movEErrDate', 'Extension Date is required'); bad = 'Extension Date is required'; }
    if (ext && !rem) { g('#movERem').classList.add('invalid'); err('#movEErrRem', 'Remarks / Reason is required'); bad = bad || 'Remarks / Reason is required'; }
    if (bad) { g('#movEMsg').textContent = bad; return; }
    row.status = st;
    row.extDate = ext ? dt : '';
    row.remarks = ext ? rem : '';
    MDOV.notice = { text: ext ? `Staged ${row.name} as Extended (until ${mdOvFmtDate(dt)}).` : `Updated ${row.name} to Disconnect.`, ok: true };
    dlg.close();
    mdOvTableRender();
  };

  dlg.showModal();
  if (curStatus === 'Extended') (g('#movEDate').value ? g('#movERem') : g('#movEDate')).focus();
}

function mdOvPush() {
  if (!MDOV.rows.length) return;
  const discRows = MDOV.rows.filter(r => r.status === 'Disconnect');
  const extRows = MDOV.rows.filter(r => r.status === 'Extended');
  const dcRows = MDOV.dcList || [];
  const dueLbl = MDOV.due === 'AKINSE' ? 'Akinse' : 'Atrenta';
  const itemRow = (r, extra) => `<li><b>${esc(r.name)}</b> <small>${esc(r.account)}${extra ? ' \u00B7 ' + esc(extra) : ''}</small></li>`;
  const sec = (cls, title, list, fmtExtra) => `<div class="mov-sum-sec ${cls}"><div class="mov-sum-hd"><span>${title}</span><b>${list.length}</b></div>` +
    (list.length ? `<ul class="mov-sum-list">${list.map(r => itemRow(r, fmtExtra ? fmtExtra(r) : '')).join('')}</ul>` : '<p class="mov-sum-empty">None</p>') + '</div>';

  const summaryHtml = `Review summary for <b>${esc(MDOV.month)} ${esc(MDOV.year)} (${dueLbl})</b> before adding to the Overdue sheet:` +
    `<div class="mov-sum-box">` +
      sec('sum-disc', 'For Overdue \u2014 Disconnect', discRows) +
      sec('sum-ext', 'For Overdue \u2014 Extended', extRows, r => `${mdOvFmtDate(r.extDate) || r.extDate}${r.remarks ? ' \u2014 ' + r.remarks : ''}`) +
      sec('sum-dc', 'Already Disconnected (Disconnected Data)', dcRows) +
    `</div>` +
    `<span class="mov-sum-note">Overdue records will sync in the background via the Sync queue.</span>`;

  confirmBox({
    title: 'Add to Overdue Summary',
    subtitle: `${MDOV.month} ${MDOV.year} \u00B7 ${dueLbl}`,
    tone: 'amber',
    icon: 'clipboard-list',
    wide: true,
    body: summaryHtml,
    ok: 'Confirm & Add to Overdue',
    run: () => {
      const existing = new Set(O.data.filter(o => (o.billing_month || o.Month) === MDOV.month && String(o.billing_year || o.Year) === String(MDOV.year)).map(o => o.account_number || o['Account #']));
      let queued = 0;
      for (const r of MDOV.rows) {
        if (existing.has(r.account)) continue;
        const isExt = r.status === 'Extended';
        Q.enqueue({
          kind: 'addOverdue',
          action: 'addOverdue',
          payload: {
            account: r.account,
            month: MDOV.month,
            year: MDOV.year,
            record_type: isExt ? 'EXTENDED' : 'DISCONNECT',
            status: r.status,
            remarks: isExt ? r.remarks : '',
            extension_date: isExt ? r.extDate : ''
          },
          ctx: { name: r.name, pppoe: r.pppoe, due: r.due },
          key: 'ov-add:' + r.account + MDOV.month + MDOV.year,
          label: `Add overdue (${r.status}) \u00B7 ${r.name} \u00B7 ${MDOV.month} ${MDOV.year}`
        });
        queued++;
      }
      MDOV.rows = [];
      MDOV.dcList = [];
      MDOV.paidList = [];
      MDOV.lastRemoved = null;
      $('#mdovtable').close();
      if ($('#mMeta')) $('#mMeta').textContent = queued ? `Added ${queued} overdue record${queued === 1 ? '' : 's'} for ${MDOV.month} ${MDOV.year} (${dueLbl}) \u2014 syncing in the background.` : 'No new overdue records to add.';
    }
  });
}

if ($('#mOverdue')) $('#mOverdue').onclick = mdOvPickOpen;
$('#mdovpick').onclick = e => { if (e.target === $('#mdovpick')) $('#mdovpick').close(); };
$('#mdovext').onclick = e => { if (e.target === $('#mdovext')) $('#mdovext').close(); };
