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
    MD.disc = new Set(r.rows.map(x => `${x[0]}|${String(x[2]).trim()}|${mdMon(x[1])}`));
    MD.discRows = r.rows.map(x => ({ a: x[0], m: mdMon(x[1]), y: String(x[2]).trim(), t: x[3] || '' }));
    MD.upd = new Date(); mdIndex(); renderMd();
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
  MD.paid = new Map(); Object.values(P.data).flat().forEach(x => { const k = `${x['Account Number']}|${String(x.Year).trim()}|${String(x.Month).trim()}`; (MD.paid.get(k) || MD.paid.set(k, []).get(k)).push(x); });
  MD.ov = new Map(); O.data.forEach(o => { if (o.Gamot === 'TRUE') return; const k = `${o['Account #']}|${o.Year}|${o.Month}`, p = MD.ov.get(k); if (!p || (o.Status === 'Extended' && p.Status !== 'Extended')) MD.ov.set(k, o); }); // any unpaid Overdue record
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
  const o = MD.ov.get(k); return o ? (o.Status === 'Extended' ? 'Unpaid Ext' : 'Unpaid') : 'Unpaid'; // no Overdue record: shown as Unpaid (override)
}
function mdTip(m, mi, yr, st) {
  const k = `${m.a}|${yr}|${MONTHS[mi]}`, inst = m.inst.t ? `${m.inst.m + 1}/${m.inst.d}/${m.inst.y}` : '';
  if (st === 'Paid') return 'Payment found: ' + MD.paid.get(k).map(x => `${x.Source} ${x.Amount}`).join(', ');
  if (st === 'Disconnected') return 'DC \u2014 Disconnected (listed in Disconnected Data)';
  if (st === 'Unpaid' && !MD.ov.get(k)) return 'OVERRIDDEN: no Overdue record found, shown as UNPAID because no payment was found for this month (to be fixed later)';
  if (st === 'Unpaid' || st === 'Unpaid Ext') return `Overdue record: ${MD.ov.get(k).Status}`;
  if (st === 'New') return 'Installed ' + inst; if (st === 'No Record') return 'Not yet a member (installed ' + inst + ')';
  return '';
}

function mdFilters() {
  const n = new Date().getFullYear(), yrs = []; for (let y = n; y >= 2024; y--) yrs.push(y);
  const opts = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const grp = (k, label, list, cls) => `<div class="frow ${cls || ''}"><span>${label}</span><div class="seg" data-k="${k}">` + [['', 'All'], ...list.map(v => [v, v])].map(([v, l]) => `<button data-v="${v}" class="${(MD.f[k] || '') === v ? 'on' : ''}">${l}</button>`).join('') + '</div></div>';
  $('#mFilterRows').innerHTML =
    `<div class="frow md-row1"><span>Year</span><select id="mYear" aria-label="Year">${opts(yrs.map(y => [y, y]), MD.year)}</select>` +
    `<span class="in">Month</span><select id="mMonth" aria-label="Month">${opts([['', 'All'], ...MONTHS.map(m => [m, m])], MD.f.Month || '')}</select>` +
    `<span class="in">Status</span><select id="mStatus" aria-label="Status">${opts([['', 'All'], ...MD_STATUS.map(s => [s, s === 'Disconnected' ? 'DC (Disconnected)' : s])], MD.f.Status || '')}</select>` +
    '<span class="grow"></span><button id="mClear" class="ghost pill">Clear filters</button><button id="mRefresh" class="ghost pill">Refresh</button></div>' +
    grp('Due', 'Due Date', ['AKINSE', 'ATRENTA'], 'md-row2');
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
  const nf = x => x.toLocaleString('en-PH'), badge = s => `<span class="mbadge ${mdCls(s)}">${s === 'Disconnected' ? 'DC' : s} <b>${nf(cnt[s] || 0)}</b></span>`;
  $('#mStats').innerHTML = MD_STATUS.filter(s => s !== 'No Record').map(badge).join('');
  if (all) { $('#mPager').innerHTML = `<span class="meta">Showing all ${nf(rows.length)} members</span>`; return; }
  const p = MD.page, s0 = Math.max(1, Math.min(p - 2, pages - 4)), e0 = Math.min(pages, s0 + 4);
  const pb = (l, k, off, on) => `<button class="ghost${on ? ' on' : ''}" data-p="${k}"${off ? ' disabled' : ''}>${l}</button>`;
  let ph = pb('First', 1, p <= 1) + pb('Previous', p - 1, p <= 1); for (let i = s0; i <= e0; i++) ph += pb(i, i, false, i === p);
  $('#mPager').innerHTML = ph + pb('Next', p + 1, p >= pages) + pb('Last', pages, p >= pages) + `<span class="meta">Page ${p} of ${pages}</span>`;
}

function mdOpen(r) {
  const dlg = $('#mdmodal'), mm = r.m, a = mm.a; let yr = MD.year;
  const rowsOf = () => Object.values(P.data).flat().filter(x => x['Account Number'] === a).map(x => [x.Source, x.Month, x.Year, x['Received Date'], x.Amount, x['Mode of Payment'], x['Reference Number'], x.Remarks]);
  const ovs = O.data.filter(o => o['Account #'] === a).sort((x, y) => (+y.Year * 12 + MONTHS.indexOf(y.Month)) - (+x.Year * 12 + MONTHS.indexOf(x.Month))).slice(0, 12);
  const dis = MD.discRows.filter(x => x.a === a).sort((x, y) => (+y.y * 12 + MONTHS.indexOf(y.m)) - (+x.y * 12 + MONTHS.indexOf(x.m)));
  const yrs = []; for (let y = new Date().getFullYear(); y >= 2024; y--) yrs.push(y);
  dlg.innerHTML = `<div class="mh"><div class="mt"><h2>Member Payments</h2><button class="ghost xbtn" data-x aria-label="Close">\u00D7</button></div>
      <div class="nm">${esc(mm.name)}</div>
      <div class="ac"><span>${esc(a)} \u00B7 ${esc(mm.due)}</span><label>Year <select id="mdYr" aria-label="Year">${yrs.map(y => `<option${String(y) === yr ? ' selected' : ''}>${y}</option>`).join('')}</select></label></div>
    </div>
    <div class="dbody">
      <div class="addbody">
        <div class="addmain">
          <section class="grp"><h3><span class="hic"><i data-lucide="credit-card"></i></span>Payment History</h3><div class="payh" id="mdHist"></div></section>
        </div>
        <div class="addside">
          <section class="grp"><h3><span class="hic"><i data-lucide="calendar-days"></i></span>Overdue records</h3><div class="payh">${ovs.length ? `<table class="pt"><thead><tr><th>For</th><th>Status</th><th>Stage</th></tr></thead><tbody>${ovs.map(o => `<tr><td>${esc(o.Month)} ${esc(o.Year)}</td><td>${esc(o.Status)}</td><td>${stageOf(o)}</td></tr>`).join('')}</tbody></table>` : '<p class="hint">No overdue records.</p>'}</div></section>
          <section class="grp"><h3><span class="hic"><i data-lucide="alert-triangle"></i></span>Disconnected months</h3><div class="payh">${dis.length ? `<table class="pt"><thead><tr><th>Month</th><th>Year</th><th>Recorded</th></tr></thead><tbody>${dis.map(x => `<tr><td>${esc(x.m)}</td><td>${esc(x.y)}</td><td>${esc(x.t) || '\u2014'}</td></tr>`).join('')}</tbody></table>` : '<p class="hint">None listed in Disconnected Data.</p>'}</div></section>
        </div>
      </div>
    </div>
    <button id="mdPay" class="fab-pay" title="Add Payment" aria-label="Add Payment"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg></button>`;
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
$('#mFilters').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'mClear') { MD.q = ''; MD.f = {}; MD.year = String(mdNow().y); MD.key = 'install'; MD.dir = 1; $('#mdq').value = ''; }
  else if (b.id === 'mRefresh') { if (Q.active()) { $('#mMeta').textContent = 'Sync in progress \u2014 refresh after it finishes.'; return; } loadMd(false, { forcePayments: true }); return; }
  else MD.f[b.parentElement.dataset.k] = b.dataset.v;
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
  const head = '<div class="mh"><div class="mt"><h2>Add Disconnected Data</h2><button class="ghost xbtn" data-x aria-label="Close">\u00D7</button></div><p class="sub">Record disconnected months for a member</p></div>';
  const wire = () => dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  dlg.innerHTML = head + '<div class="dbody"><p class="hint">Please wait, gathering data\u2026</p></div>'; wire();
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
