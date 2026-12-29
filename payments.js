const PAY_FILTER_KEY = 'tc_pay_filters_v1';
const P = { tab: 'ALL', data: {}, upd: null, q: '', f: { Year: String(new Date().getFullYear()) }, key: 'recent', dir: -1, page: 1, size: 20, started: false, yearInit: false, hasSaved: false, cur: [] };
const PCOLS = ['Receipt No.', 'Timestamp', 'Account Number', 'Fullname', 'Month', 'Year', 'Due Date', 'Mode of Payment', 'Reference Number', 'Remarks', 'Received Date', 'Amount', 'Source'];
const PW = { 'Receipt No.': 7, Timestamp: 11, 'Account Number': 7.5, Fullname: 14, Month: 6.5, Year: 4, 'Due Date': 5, 'Mode of Payment': 7, 'Reference Number': 10.5, Remarks: 6.5, 'Received Date': 7.5, Amount: 7.5, Source: 5 };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const amt = v => Number(String(v).replace(/[^0-9.\-]/g, '')) || 0;
const peso = n => '\u20B1' + n.toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const isVoidedPay = o => !!o && /void/i.test(String(o.Remarks || ''));
const normRefKey = r => { const s = String(r || '').replace(/\s/g, ''); if (!s) return ''; return /^\d+$/.test(s) ? (s.replace(/^0+/, '') || '0') : s.toUpperCase(); };
const tabsFor = t => (t === 'ALL' || t === 'VOIDED') ? ['GCASH', 'POS1', 'POS2'] : [t];
const hid = o => o['Customer Status'] && !['Active', 'Inactive'].includes(o['Customer Status']); // Caste/Yearly: own tab later
const isoDate = s => { const m = String(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : ''; };
const mdy = s => { const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${+m[2]}/${+m[3]}/${m[1]}` : ''; };
const rowsNow = () => P.tab === 'VOIDED'
  ? tabsFor('VOIDED').flatMap(t => P.data[t] || []).filter(isVoidedPay)
  : tabsFor(P.tab).flatMap(t => P.data[t] || []).filter(o => !isVoidedPay(o));

function savePayFilters() {
  try {
    localStorage.setItem(PAY_FILTER_KEY, JSON.stringify({
      tab: P.tab, q: P.q, f: P.f, key: P.key, dir: P.dir, size: P.size
    }));
  } catch (e) {}
}
function loadPayFilters() {
  try {
    const raw = localStorage.getItem(PAY_FILTER_KEY);
    if (!raw) return;
    const s = JSON.parse(raw);
    if (s && typeof s === 'object') {
      P.hasSaved = true;
      if (typeof s.tab === 'string' && ['ALL', 'GCASH', 'POS1', 'POS2', 'VOIDED'].includes(s.tab)) P.tab = s.tab;
      if (typeof s.q === 'string') P.q = s.q;
      if (s.f && typeof s.f === 'object') P.f = { ...s.f };
      if (typeof s.key === 'string') P.key = s.key;
      if (s.dir === 1 || s.dir === -1) P.dir = s.dir;
      if (Number(s.size) > 0) P.size = Number(s.size);
      if ($('#pq')) $('#pq').value = P.q;
      if ($('#pSize')) $('#pSize').value = String(P.size);
    }
  } catch (e) {}
}
loadPayFilters();

// Remarks rule: Akinse due 15th-16th; Atrenta due the 30th (last day of Feb) up to the 1st of the next month.
function autoRemark(due, month, year, rd) {
  const mi = MONTHS.indexOf(month), y = +year; if (mi < 0 || !y || !due || isNaN(rd)) return '';
  const day = rd.getDate(), diff = (rd.getFullYear() * 12 + rd.getMonth()) - (y * 12 + mi);
  if (String(due).startsWith('15')) return diff < 0 ? 'Advanced' : diff > 0 ? 'Delayed' : day <= 14 ? 'Advanced' : day <= 16 ? '' : 'Delayed';
  const dueDay = Math.min(30, new Date(y, mi + 1, 0).getDate());
  return diff < 0 ? 'Advanced' : diff === 0 ? (day < dueDay ? 'Advanced' : '') : diff === 1 ? (day <= 1 ? '' : 'Delayed') : 'Delayed';
}

const fin = (o, t, i) => {
  o.Source = t; o._i = i; o._d = ts(o['Received Date']); o._t = ts(o.Timestamp); o._a = amt(o.Amount); o._m = MONTHS.indexOf(o.Month);
  o._s = norm([o.Fullname, o['Account Number'], o['Reference Number']].join(' ')); return o;
};
async function fetchTab(t) {
  const r = await API.get('payments', '&tab=' + t);
  P.data[t] = r.rows.map((a, i) => { const o = {}; r.cols.forEach((c, j) => o[c] = a[j]); return fin(o, t, i); });
  P.upd = new Date();
}
async function ensureAll(force) {
  for (const t of ['GCASH', 'POS1', 'POS2']) {
    if (force || !P.data[t]) await fetchTab(t);
  }
}

async function loadPay(quiet, throwErr, force) {
  P.started = true; renderTabs();
  const need = tabsFor(P.tab).filter(t => force || !P.data[t]);
  if (need.length && (!quiet || !rowsNow().length)) $('#pay').classList.add('loading');
  if (!quiet) $('#pMeta').textContent = '';
  try {
    for (const t of need) await fetchTab(t);
    if (need.length) P.upd = new Date();
    if (!P.yearInit && !P.hasSaved && rowsNow().length) { P.yearInit = true; if (!rowsNow().some(o => String(o.Year) === P.f.Year)) { const y = [...new Set(rowsNow().map(o => String(o.Year)))].sort().pop(); if (y) P.f.Year = y; } }
    fillPF(); renderPay();
    if (typeof Q !== 'undefined') Q.render();
    if (need.length) document.dispatchEvent(new Event('pay-changed'));
    $('#pay').classList.remove('loading');
    return true;
  } catch (e) {
    $('#pMeta').innerHTML = `<span class="err">Could not load payments (${esc(e.message)}).</span>`;
    $('#pay').classList.remove('loading');
    if (throwErr) throw e;
    return false;
  }
}

function renderTabs() {
  const voidCnt = tabsFor('VOIDED').flatMap(t => P.data[t] || []).filter(o => !hid(o) && isVoidedPay(o)).length;
  $('#pTabs').innerHTML = [['ALL', 'All'], ['GCASH', 'GCASH'], ['POS1', 'POS1'], ['POS2', 'POS2'], ['VOIDED', 'Voided']].map(([t, l]) => {
    const cls = [P.tab === t ? 'on' : '', t === 'GCASH' ? 'src-gcash' : (t === 'POS1' || t === 'POS2') ? 'src-cash' : t === 'VOIDED' ? 'src-voided' : ''].filter(Boolean).join(' ');
    const badge = t === 'VOIDED' && voidCnt ? ` <span>${voidCnt.toLocaleString('en-PH')}</span>` : '';
    return `<button data-t="${t}" class="${cls}">${l}${badge}</button>`;
  }).join('');
}

function fillPF() {
  const vis = rowsNow().filter(o => !hid(o)), skip = v => /^cloudnerdz$/i.test(v) || /^combined months/i.test(v);
  const vals = k => [...new Set(vis.map(o => o[k]).filter(v => v && !skip(v)))];
  const ctl = (k, label, list, fmt = v => v) => {
    const cur = String(P.f[k] || ''), items = [...list];
    if (cur && !items.includes(cur)) items.unshift(cur);
    return `<label class="fblk"><span class="fl">${label}</span><select data-k="${k}" aria-label="${label}"><option value="">All</option>` +
      items.map(v => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(fmt(v))}</option>`).join('') + '</select></label>';
  };
  const rem = vals('Remarks').sort(); if (vis.some(o => !o.Remarks)) rem.push('(none)');
  const years = [...new Set(vals('Year').map(String).concat([String(new Date().getFullYear())]))].sort().reverse();
  $('#pFilters').innerHTML = ctl('Month', 'Month', MONTHS.filter(m => vals('Month').includes(m))) +
    ctl('Year', 'Year', years) +
    ctl('Mode of Payment', 'Mode of Payment', vals('Mode of Payment').sort()) +
    ctl('Remarks', 'Remarks', rem, v => v === '(none)' ? 'None' : v) +
    '<div class="fbtns"><button id="pClear" class="ghost pill">Clear filters</button><button id="pRefresh" class="ghost pill">Refresh</button></div>';
  updatePayFilterCount();
}

function updatePayFilterCount() {
  const btn = $('#pFilterToggle'); if (!btn) return;
  const cnt = Object.values(P.f).filter(Boolean).length;
  const em = btn.querySelector('.ft-cnt');
  if (em) { em.textContent = String(cnt); em.hidden = !cnt; }
  btn.classList.toggle('has-active', cnt > 0);
}

function renderPay() {
  const vis = rowsNow().filter(o => !hid(o)), q = norm(P.q.trim());
  const rows = vis.filter(o => (!q || o._s.includes(q)) && Object.entries(P.f).every(([k, v]) => !v || (v === '(none)' ? !o[k] : o[k] === v)));
  const sv = (o, k) => k === 'Received Date' ? o._d : k === 'Timestamp' ? o._t : k === 'Amount' ? o._a : k === 'Month' ? o._m : k === 'Year' ? +o.Year : o[k] || '';
  rows.sort(P.key === 'recent' ? (a, b) => (b._d - a._d) || (b._t - a._t) || (b._i - a._i)
    : (a, b) => { const x = sv(a, P.key), y = sv(b, P.key); return P.dir * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })); });
  const cols = PCOLS.filter(c => c !== 'Source' || P.tab === 'ALL' || P.tab === 'VOIDED'), tw = cols.reduce((s, c) => s + PW[c], 0);
  const pages = Math.max(1, Math.ceil(rows.length / P.size)); P.page = Math.min(P.page, pages);
  P.cur = rows.slice((P.page - 1) * P.size, P.page * P.size);
  $('#pCols').innerHTML = cols.map(c => `<col style="width:${(PW[c] / tw * 100).toFixed(2)}%">`).join('');
  $('#pHead').innerHTML = '<tr>' + cols.map(c => `<th data-k="${c}" class="${P.key === c ? 's' + (P.dir < 0 ? ' d' : '') : ''}">${c}</th>`).join('') + '</tr>';
  const cell = (o, c) => c === 'Reference Number' && o['Mode of Payment'] === 'CASH' ? '' : (o[c] || '');
  const badge = (v, cls) => `<span class="b sm${cls ? ' ' + cls : ''}">${esc(v)}</span>`;
  const cellHtml = (o, c) => {
    const v = cell(o, c); if (!v) return '';
    if (c === 'Mode of Payment') return badge(v, /^gcash$/i.test(v) || /^bank transfer$/i.test(v) ? 'blue' : /^cash$/i.test(v) ? '' : 'src');
    if (c === 'Source') return badge(v, /^gcash$/i.test(v) ? 'blue' : '');
    if (c === 'Remarks') return (/^delayed$/i.test(v) || /void/i.test(v)) ? badge(v, 'red') : /^advanced$/i.test(v) ? badge(v, '') : esc(v);
    return esc(v);
  };
  $('#pBody').innerHTML = P.cur.length ? P.cur.map((o, i) => `<tr data-i="${i}" title="${['GCASH', 'POS2'].includes(o.Source) ? 'Click to edit' : 'Click to view'}"${(c => c ? ` class="${c}"` : '')((['GCASH', 'POS2'].includes(o.Source) ? 'edit ' : '') + (o._pend ? 'pend' : ''))}>` + cols.map(c => {
    const v = cell(o, c);
    return `<td class="${c === 'Fullname' ? 'l' : c === 'Amount' ? 'amt' : ''}" data-col="${esc(c)}"${!v ? ' data-empty="1"' : ''} title="${c === 'Fullname' ? esc(o[c]) : ''}">${cellHtml(o, c)}</td>`;
  }).join('') + '</tr>').join('')
    : `<tr class="empty-row"><td colspan="${cols.length}">No payments match. Clear the search or filters.</td></tr>`;
  renderTabs();
  const cntEl = $('#pCount');
  if (cntEl) {
    const nf = x => x.toLocaleString('en-PH');
    const lbl = P.tab === 'ALL' ? 'payments' : P.tab === 'VOIDED' ? 'Voided payments' : `${P.tab} payments`;
    cntEl.textContent = rows.length === vis.length ? `${nf(rows.length)} ${lbl}` : `${nf(rows.length)} of ${nf(vis.length)} ${lbl}`;
  }
  const p = P.page, s0 = Math.max(1, Math.min(p - 2, pages - 4)), e0 = Math.min(pages, s0 + 4);
  const m0 = Math.max(1, Math.min(p - 1, pages - 2)), m1 = Math.min(pages, m0 + 2);
  const pb = (l, ico, k, off, on, ex) => `<button class="ghost${on ? ' on' : ''}${ico ? ' pg-nav' : ' pg-num'}${ex ? ' pg-extra' : ''}" data-p="${k}"${off ? ' disabled' : ''}${ico ? ` aria-label="${l} page"` : ''}>${ico ? `<span class="pg-lbl">${l}</span><span class="pg-ico" aria-hidden="true">${ico}</span>` : l}</button>`;
  let ph = pb('First', '\u00AB', 1, p <= 1) + pb('Previous', '\u2039', p - 1, p <= 1);
  for (let i = s0; i <= e0; i++) ph += pb(i, '', i, false, i === p, i < m0 || i > m1);
  $('#pPager').innerHTML = `<div class="pg-bar">${ph}${pb('Next', '\u203A', p + 1, p >= pages)}${pb('Last', '\u00BB', pages, p >= pages)}</div><span class="meta pg-info">Page ${p} of ${pages}</span>`;
}

function payHero(o, srcLabel) {
  const initials = (o.Fullname || 'P').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'P';
  const isGc = /^gcash$/i.test(srcLabel);
  return `<div class="mh"><div class="m-hero"><div class="m-tile ${isGc ? 't-blue' : 't-green'}" aria-hidden="true">${esc(initials)}</div><div class="m-id"><h2>${esc(o.Fullname)}</h2><div class="m-sub"><span class="m-acct">${esc(o['Account Number'])}</span><span class="b sm ${isGc ? 'blue' : ''}">${esc(srcLabel)}</span></div></div><button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button></div></div>`;
}

function openPay(o) {
  const dlg = $('#pdetail'), d0 = isoDate(o['Received Date']);
  const opts = (list, cur) => (!cur || list.includes(cur) ? list : [cur, ...list]).map(v => `<option${v === cur ? ' selected' : ''}>${esc(v)}</option>`).join('');
  const lock = ['Timestamp', 'Account Number', 'Due Date', 'Membership Level', 'Server'];
  dlg.innerHTML = `${payHero(o, o.Source)}
    <div class="dbody"><section class="grp"><h3><span class="hic ic-blue"><i data-lucide="file-text"></i></span>Payment details</h3><dl>${lock.map(k => `<dt>${k}</dt><dd>${esc(o[k] || '\u2014')}</dd>`).join('')}</dl></section>
    <section class="grp"><h3><span class="hic ic-blue"><i data-lucide="pencil"></i></span>Edit payment</h3><div class="form">
      <label>Month<select id="eMonth">${opts(MONTHS, o.Month)}</select></label>
      <label>Year<input id="eYear" type="number" value="${esc(o.Year)}"></label>
      <label>Received Date<input id="eDate" type="date" value="${d0}"></label>
      <label>Amount<input id="eAmt" type="number" step="0.01" min="0" value="${amt(o.Amount)}"></label>
      <label>Mode of Payment<select id="eMode">${opts(['GCASH', 'Bank Transfer'], o['Mode of Payment'])}</select></label>
      <label>Reference Number <b class="req">*</b><input id="eRef" required value="${esc(o['Reference Number'])}"></label>
      <label>Remarks (auto)<input id="eRem" readonly value="${esc(o.Remarks)}"></label>
      <label>Facebook Name<input id="eFb" value="${esc(o['Facebook Name'])}"></label></div></section></div>
    <div class="mf"><button class="ghost danger" id="eDel">Delete</button><span class="ferr" id="eMsg"></span><span class="grow"></span><button class="solid" id="eSave">Save changes</button></div>`;
  const g = s => dlg.querySelector(s), msg = t => { g('#eMsg').textContent = t; };
  const val = () => ({ Month: g('#eMonth').value, Year: g('#eYear').value.trim(), 'Received Date': mdy(g('#eDate').value), Amount: g('#eAmt').value,
    'Mode of Payment': g('#eMode').value, 'Reference Number': g('#eRef').value.replace(/\s/g, ''), 'Facebook Name': g('#eFb').value.trim() });
  const orig = { Month: o.Month, Year: o.Year, 'Received Date': o['Received Date'], Amount: o.Amount, 'Mode of Payment': o['Mode of Payment'],
    'Reference Number': o['Reference Number'], Remarks: o.Remarks, 'Facebook Name': o['Facebook Name'] };
  const recompute = () => {
    const v = val(), moved = v.Month !== o.Month || v.Year !== o.Year || g('#eDate').value !== d0;
    g('#eRem').value = moved ? autoRemark(o['Due Date'], v.Month, v.Year, new Date(g('#eDate').value + 'T00:00:00')) : (o.Remarks || '');
  };
  ['#eMonth', '#eYear', '#eDate'].forEach(s => g(s).oninput = recompute);
  g('#eRef').oninput = () => g('#eRef').classList.remove('invalid');
  const run = async fn => {
    g('#eSave').disabled = g('#eDel').disabled = true; msg('Saving…');
    try { await fn(); dlg.close(); await fetchTab('GCASH'); fillPF(); renderPay(); document.dispatchEvent(new Event('pay-changed')); }
    catch (e) { msg(e.message === 'cancelled' ? '' : e.message); g('#eSave').disabled = g('#eDel').disabled = false; }
  };
  g('#eSave').onclick = () => {
    const v = val(), ch = {};
    if (!v['Reference Number']) { g('#eRef').classList.add('invalid'); g('#eRef').focus(); return msg('Reference Number is required'); }
    if (!(+v.Amount > 0)) return msg('Enter a valid Amount');
    if (!v.Month || !v.Year || !v['Received Date']) return msg('Month, Year and Received Date are required');
    if (Object.values(P.data).flat().some(x => x !== o && !isVoidedPay(x) && normRefKey(x['Reference Number']) === normRefKey(v['Reference Number']))) return msg('Reference Number already exists');
    for (const k in v) { const same = k === 'Amount' ? +v[k] === amt(o[k]) : k === 'Received Date' ? g('#eDate').value === d0 : String(v[k]) === String(o[k] || ''); if (!same) ch[k] = v[k]; }
    if (g('#eRem').value !== (o.Remarks || '')) ch.Remarks = g('#eRem').value;
    if (!Object.keys(ch).length) return msg('No changes to save');
    Q.enqueue({ kind: 'updatePayment', action: 'updatePayment', payload: { account: o['Account Number'], stamp: o.Timestamp, orig, changes: ch }, key: 'gc:' + o['Account Number'] + '|' + o.Timestamp, label: `Edit GCASH payment \u00B7 ${o.Fullname} \u00B7 ${o.Month} ${o.Year}` }); dlg.close();
  };
  g('#eDel').onclick = e => {
    const b = e.target; if (!b.dataset.arm) { b.dataset.arm = 1; b.textContent = 'Click again to confirm'; setTimeout(() => { delete b.dataset.arm; b.textContent = 'Delete'; }, 4000); return; }
    run(async () => { await Q.idle(); await API.post('deletePayment', { account: o['Account Number'], stamp: o.Timestamp, orig }); });
  };
  dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  if (window.lucide) lucide.createIcons();
  dlg.showModal();
}

// POS1 / POS2: same details, read-only.
function viewPay(o) {
  const dlg = $('#pdetail');
  const row = k => `<dt>${k}</dt><dd>${esc(k === 'Reference Number' && o['Mode of Payment'] === 'CASH' ? '' : o[k]) || '\u2014'}</dd>`;
  const grp = (t, ic, keys) => `<section class="grp"><h3><span class="hic ic-green"><i data-lucide="${ic}"></i></span>${t}</h3><dl>${keys.map(row).join('')}</dl></section>`;
  dlg.innerHTML = `${payHero(o, o.Source)}
    <div class="dbody"><p class="note">View only: ${esc(o.Source)} payments can't be edited here.</p>
    ${grp('Customer', 'user', ['Account Number', 'Fullname', 'Due Date', 'Membership Level', 'Server'])}
    ${grp('Payment', 'credit-card', ['Month', 'Year', 'Received Date', 'Amount', 'Mode of Payment', 'Reference Number', 'Remarks'])}
    ${grp('Record', 'receipt', ['Receipt No.', 'Timestamp', 'Source'])}</div>`;
  dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  if (window.lucide) lucide.createIcons();
  dlg.showModal();
}

// POS2 (cash): edit only, no delete from here.
function openPos2(o) {
  const dlg = $('#pdetail'), d0 = isoDate(o['Received Date']);
  const opts = (list, cur) => (!cur || list.includes(cur) ? list : [cur, ...list]).map(v => `<option${v === cur ? ' selected' : ''}>${esc(v)}</option>`).join('');
  const lock = ['Timestamp', 'Account Number', 'Due Date', 'Membership Level', 'Server'];
  dlg.innerHTML = `${payHero(o, 'POS2')}
    <div class="dbody"><section class="grp"><h3><span class="hic ic-green"><i data-lucide="file-text"></i></span>Payment details</h3><dl>${lock.map(k => `<dt>${k}</dt><dd>${esc(o[k] || '\u2014')}</dd>`).join('')}</dl></section>
    <section class="grp"><h3><span class="hic ic-green"><i data-lucide="pencil"></i></span>Edit payment</h3><div class="form">
      <label>Receipt No.<input id="eRcpt" value="${esc(o['Receipt No.'])}" autocomplete="off"></label>
      <label>Month<select id="eMonth">${opts(MONTHS, o.Month)}</select></label>
      <label>Year<input id="eYear" type="number" value="${esc(o.Year)}"></label>
      <label>Received Date<input id="eDate" type="date" value="${d0}"></label>
      <label>Amount<input id="eAmt" type="number" step="0.01" min="0" value="${amt(o.Amount)}"></label>
      <label>Remarks (auto)<input id="eRem" readonly value="${esc(o.Remarks)}"></label></div></section></div>
    <div class="mf"><span class="ferr" id="eMsg"></span><span class="grow"></span><button class="solid" id="eSave">Save changes</button></div>`;
  const g = s => dlg.querySelector(s), msg = t => { g('#eMsg').textContent = t; };
  const orig = { 'Receipt No.': o['Receipt No.'], Month: o.Month, Year: o.Year, 'Received Date': o['Received Date'], Amount: o.Amount, Remarks: o.Remarks };
  const recompute = () => {
    const moved = g('#eMonth').value !== o.Month || g('#eYear').value.trim() !== o.Year || g('#eDate').value !== d0;
    g('#eRem').value = moved ? autoRemark(o['Due Date'], g('#eMonth').value, g('#eYear').value, new Date(g('#eDate').value + 'T00:00:00')) : (o.Remarks || '');
  };
  ['#eMonth', '#eYear', '#eDate'].forEach(s => g(s).oninput = recompute);
  g('#eSave').onclick = () => {
    const v = { 'Receipt No.': g('#eRcpt').value.trim(), Month: g('#eMonth').value, Year: g('#eYear').value.trim(), 'Received Date': mdy(g('#eDate').value), Amount: g('#eAmt').value }, ch = {};
    if (!v['Receipt No.']) return msg('Receipt No. is required');
    if (v['Receipt No.'] !== String(o['Receipt No.']).trim() && (P.data.POS2 || []).some(x => x !== o && String(x['Receipt No.']).trim() === v['Receipt No.'])) return msg('Receipt No. is already used by another POS2 payment');
    if (!(+v.Amount > 0)) return msg('Enter a valid Amount');
    if (!v.Month || !v.Year || !v['Received Date']) return msg('Month, Year and Received Date are required');
    for (const k in v) { const same = k === 'Amount' ? +v[k] === amt(o[k]) : k === 'Received Date' ? g('#eDate').value === d0 : String(v[k]) === String(o[k] || '').trim(); if (!same) ch[k] = v[k]; }
    if (g('#eRem').value !== (o.Remarks || '')) ch.Remarks = g('#eRem').value;
    if (!Object.keys(ch).length) return msg('No changes to save');
    Q.enqueue({ kind: 'updatePayment', action: 'updatePayment', payload: { tab: 'POS2', account: o['Account Number'], stamp: o.Timestamp, orig, changes: ch }, key: 'p2:' + o['Account Number'] + '|' + o.Timestamp, label: `Edit POS2 payment \u00B7 ${o.Fullname} \u00B7 ${o.Month} ${o.Year}` });
    dlg.close();
  };
  dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  if (window.lucide) lucide.createIcons();
  dlg.showModal();
}

// Add Payment: choose where the payment goes, then open that form (Liquid Glass Channel Picker)
function payChoose(opts = {}) {
  const dlg = $('#paychoose');
  dlg.innerHTML = `<div class="mh"><div class="m-hero"><span class="m-tile t-green" aria-hidden="true"><i data-lucide="credit-card"></i></span><div class="m-id"><h2>Add Payment</h2><div class="m-sub">Select the payment channel to record</div></div><button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button></div></div>
    <div class="dbody">
      <div class="ch-grid">
        <button class="popt ch-card gc" data-k="GCASH">
          <span class="ch-ico gc"><i data-lucide="smartphone"></i></span>
          <div class="ch-txt"><b>GCASH</b><small>GCASH or Bank Transfer with Reference No.</small></div>
          <span class="ch-go">Continue \u2192</span>
        </button>
        <button class="popt ch-card cs" data-k="POS2">
          <span class="ch-ico cs"><i data-lucide="banknote"></i></span>
          <div class="ch-txt"><b>POS2 (Cash)</b><small>Cash collection with auto-numbered Receipt No.</small></div>
          <span class="ch-go">Continue \u2192</span>
        </button>
      </div>
    </div>`;
  if (window.lucide) lucide.createIcons();
  dlg.onclick = e => { const b = e.target.closest('.popt'); if (b) { dlg.close(); openAdd({ ...opts, pos2: b.dataset.k === 'POS2' }); } else if (e.target === dlg) dlg.close(); };
  dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  dlg.showModal();
}

async function openAdd(opts = {}) { // opts: pos2 (cash form for POS2); account, year, month; saveLabel, onSaved(item) [Overdue]; prefill, fixId [Sync panel]
  const dlg = $('#padd'), P2 = !!opts.pos2; let pick = null;
  const head = `<div class="mh"><div class="m-hero"><span class="m-tile ${P2 ? 't-green' : 't-blue'}" aria-hidden="true"><i data-lucide="${P2 ? 'banknote' : 'smartphone'}"></i></span><div class="m-id"><h2>Add ${P2 ? 'POS2' : 'GCASH'} Payment</h2><div class="m-sub">Record a payment for one member</div></div><button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button></div></div>`;
  const wire = () => dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  dlg.innerHTML = head + '<div class="dbody"><p class="hint">Please wait, gathering data\u2026</p></div>'; wire();
  if (window.lucide) lucide.createIcons();
  dlg.onclose = null;
  dlg.showModal();
  try { await Promise.all([ensureAll(), S.all.length ? 0 : loadDB()]); }
  catch (e) { dlg.querySelector('.dbody').innerHTML = '<p class="hint err">Could not load data (' + esc(e.message) + ')</p>'; return; }
  const now = new Date(), opt = (l, c) => l.map(v => `<option${v === c ? ' selected' : ''}>${v}</option>`).join('');
  const nextRcpt = () => { const n = Math.max(0, ...(P.data.POS2 || []).map(x => parseInt(String(x['Receipt No.']).replace(/\D/g, ''), 10) || 0)); return n ? String(n + 1) : ''; }; // most recent receipt + 1
  const common = `<label>Month<select id="aMonth">${opt(MONTHS, opts.month || MONTHS[now.getMonth()])}</select></label>
      <label>Year<input id="aYear" type="number" value="${opts.year || now.getFullYear()}"></label>
      <label>Received Date<input id="aDate" type="date" value="${isoDate(`${now.getMonth() + 1}/${now.getDate()}/${now.getFullYear()}`)}"></label>
      <label>Amount<input id="aAmt" type="number" step="0.01" min="0"></label>`;
  const form = P2 ? `<label>Receipt No. (auto)<input id="aRcpt" readonly value="${nextRcpt()}"></label>${common}<label>Remarks (auto)<input id="aRem" readonly></label>`
    : `${common}<label>Mode of Payment<select id="aMode">${opt(['GCASH', 'Bank Transfer'], 'GCASH')}</select></label>
      <label>Reference Number <b class="req">*</b><input id="aRef" autocomplete="off" required></label>
      <label>Remarks (auto)<input id="aRem" readonly></label>
      <label>Facebook Name<input id="aFb" autocomplete="off"></label>`;
  dlg.innerHTML = head + `<div class="dbody">
    <p class="nopay" id="pNoPay" hidden></p>
    <div class="addbody">
    <div class="addmain">
      <section class="grp"><h3><span class="hic"><i data-lucide="users"></i></span>Member</h3><div class="mbody">
        <div class="msearch"><input id="aq" type="search" placeholder="Search member by name or account number" autocomplete="off" aria-label="Search member by name or account number"><div class="ares" id="ares"></div></div>
        <div class="picked" id="aPick" hidden></div>
        <p class="ferr" id="aErrPick" hidden></p>
        <dl id="aDl"></dl>
      </div></section>
      <section class="grp"><h3><span class="hic"><i data-lucide="banknote"></i></span>Payment details</h3><div class="form">${form}</div></section>
    </div>
    <div class="addside">
      <section class="grp" id="aDupS" hidden><h3><span class="hic"><i data-lucide="alert-triangle"></i></span>Possible duplicates</h3><div class="payh" id="aDup"></div></section>
      <section class="grp"><h3><span class="hic"><i data-lucide="credit-card"></i></span>Payment history</h3><div class="payh" id="aPay"><p class="hint">Select a member to see their payments (POS1, POS2, GCASH).</p></div></section>
    </div>
  </div></div>
  <div class="mf"><span class="ferr" id="aMsg"></span><span class="grow"></span>${opts.onSaved || opts.fixId ? '' : '<button class="ghost pill" id="aMore">Save and add another</button>'}<button class="solid pill" id="aSave">${opts.saveLabel || 'Save'}</button></div>`;
  wire();
  if (window.lucide) lucide.createIcons();
  const g = s => dlg.querySelector(s), msg = (t, ok) => { const m = g('#aMsg'); m.textContent = t; m.classList.toggle('ok', !!ok); };
  const all = () => Object.values(P.data).flat().filter(x => !isVoidedPay(x)), norm2 = r => String(r).replace(/\s/g, '');
  const refHit = r => { const k = normRefKey(r); return k && all().find(x => normRefKey(x['Reference Number']) === k && !(opts.fixId && x._pend)); };
  const dueFor = o => {
    let b = null;
    for (const x of all()) if (x['Account Number'] === o['Account Number'] && x['Due Date'] && !x._pend) {
      const k = +x.Year * 12 + x._m; if (!b || k > b.k || (k === b.k && (x._d > b.d || (x._d === b.d && x._t > b.t)))) b = { k, d: x._d, t: x._t, v: x['Due Date'] };
    }
    return b ? b.v : ({ AKINSE: '15th', ATRENTA: '30th' }[o['Due Date']] || '');
  };
  const recompute = () => { g('#aRem').value = pick ? autoRemark(pick.due, g('#aMonth').value, g('#aYear').value, new Date(g('#aDate').value + 'T00:00:00')) : ''; };
  // payment history + duplicate entries of the selected member (from the loaded POS1, POS2 and GCASH data)
  const reg = [];
  const dupGroups = acct => {
    const A = all(), mine = A.filter(x => x['Account Number'] === acct), out = [], per = {}, refs = {};
    mine.forEach(x => (per[x.Month + '|' + x.Year] = per[x.Month + '|' + x.Year] || []).push(x));
    Object.values(per).filter(l => l.length > 1).forEach(l => out.push({ why: `Multiple payments for ${l[0].Month} ${l[0].Year}`, rows: l }));
    A.forEach(x => { const r = norm2(x['Reference Number']); if (r) (refs[r] = refs[r] || []).push(x); });
    const seen = new Set(); mine.forEach(x => { const r = norm2(x['Reference Number']); if (r && refs[r].length > 1 && !seen.has(r)) { seen.add(r); out.push({ why: `Reference Number ${r} is used ${refs[r].length} times`, rows: refs[r] }); } });
    return out;
  };
  const badge = m => m && m.Status ? `<i class="b ${m.Status === 'Active' ? '' : 'i'}">${esc(m.Status)}</i>` : '';
  const check = rows => {
    if (!rows) return;
    g('#aPay').innerHTML = payCard(rows);
    const month = g('#aMonth').value, year = g('#aYear').value.trim(), none = !!pick && !payNow(rows, month, year).length;
    g('#pNoPay').hidden = !none;
    if (none) g('#pNoPay').innerHTML = `<span class="npdot">!</span>No payment found for <b>${esc(month)} ${esc(year)}</b>`;
  };
  const hist = () => {
    if (!pick) { g('#aPay').innerHTML = '<p class="hint">Select a member to see their payments (POS1, POS2, GCASH).</p>'; g('#aDupS').hidden = true; g('#pNoPay').hidden = true; return; }
    const acct = pick.o['Account Number'], rows = all().filter(x => x['Account Number'] === acct).map(x => [x.Source, x.Month, x.Year, x['Received Date'], x.Amount, x['Mode of Payment'], x['Reference Number'], x.Remarks]);
    check(rows);
    const gp = dupGroups(acct); reg.length = 0; g('#aDupS').hidden = !gp.length;
    g('#aDup').innerHTML = gp.map(d => `<div class="dg"><p class="warn">${esc(d.why)}</p><table class="pt"><thead><tr><th>Source</th><th>Account</th><th>For</th><th>Received</th><th>Amount</th><th>Reference</th><th></th></tr></thead><tbody>` +
      d.rows.map(x => { reg.push(x); const i = reg.length - 1; return `<tr><td>${esc(x.Source)}</td><td>${esc(x['Account Number'])}</td><td>${esc(x.Month)} ${esc(x.Year)}</td><td>${esc(x['Received Date'])}</td><td>${esc(x.Amount)}</td><td>${esc(x['Reference Number'])}</td>
        <td class="da">${x._pend ? '<small>syncing</small>' : ['GCASH', 'POS2'].includes(x.Source) ? `<button class="ghost" data-a="edit" data-i="${i}">Edit</button><button class="ghost danger" data-a="del" data-i="${i}">Delete</button>` : `<button class="ghost" data-a="view" data-i="${i}">View</button>`}</td></tr>`; }).join('') + '</tbody></table></div>').join('');
  };
  const show = () => {
    const o = pick && pick.o;
    g('#aDl').innerHTML = [['Account Number', o && o['Account Number']], ['PPPoE Name', o && o['PPPoE Name']], ['Due Date', pick && pick.due], ['Membership Level', o && o['Membership Level']], ['Server', o && o.Server]]
      .map(([k, v]) => `<dt>${k}</dt><dd>${esc(v || '\u2014')}</dd>`).join('');
    if (P2) g('#aRcpt').value = nextRcpt();
    recompute(); hist();
  };
  const reset = () => {
    pick = null;
    g('#aq').value = ''; g('#ares').innerHTML = '';
    g('#aPick').hidden = true; g('#aPick').innerHTML = '';
    g('.msearch').hidden = false;
    g('#pNoPay').hidden = true;
    g('#aPay').innerHTML = '<p class="hint">Select a member to see their payments (POS1, POS2, GCASH).</p>';
    g('#aDupS').hidden = true;
    show();
  };
  const choose = o => {
    pick = { o, due: dueFor(o) }; g('#aq').value = ''; g('#ares').innerHTML = ''; g('#pNoPay').hidden = true;
    g('#aPick').innerHTML = `<b>${esc(o['Member Name'])}</b><span class="grow"></span>${badge(o)}<button class="ghost pill" id="aChange">Change</button>`;
    g('#aPick').hidden = false; g('.msearch').hidden = true;
    const m = String(o['Membership Level']).match(/(\d+)\s*$/); if (m) g('#aAmt').value = m[1];
    show(); msg(''); (g('#aRef') || g('#aAmt')).focus();
    g('#aChange').onclick = reset;
  };
  g('#aq').oninput = e => {
    const q = norm(e.target.value.trim()); if (!q) { g('#ares').innerHTML = ''; return; }
    const hits = S.all.filter(o => (o._n || (o._n = norm(o['Member Name'] + ' ' + o['Account Number']))).includes(q)).slice(0, 8);
    g('#ares').innerHTML = hits.length ? hits.map(o => `<button data-a="${esc(o['Account Number'])}"><b>${esc(o['Member Name'])}</b><span>${esc(o['Account Number'])}</span><i class="b ${o.Status === 'Active' ? '' : 'i'}">${esc(o.Status)}</i></button>`).join('') : '<p>No member found</p>';
  };
  g('#aq').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); g('#ares button')?.click(); } };
  g('#ares').onclick = e => { const b = e.target.closest('button'); if (b) choose(S.all.find(o => o['Account Number'] === b.dataset.a)); };
  ['#aMonth', '#aYear', '#aDate'].forEach(s => g(s).oninput = () => { recompute(); hist(); });
  if (g('#aRef')) g('#aRef').oninput = () => { const x = refHit(norm2(g('#aRef').value)); g('#aRef').classList.toggle('invalid', !!x); msg(x ? `Reference Number already used: ${x['Account Number']} (${x.Month} ${x.Year}, ${x.Source})` : ''); };
  g('#aDup').onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const x = reg[+b.dataset.i];
    if (b.dataset.a === 'edit') x.Source === 'POS2' ? openPos2(x) : openPay(x); else if (b.dataset.a === 'view') viewPay(x);
    else confirmBox({ title: 'Delete this payment?', body: `This removes the ${esc(x.Source)} payment of <b>${esc(x.Fullname)}</b> (${esc(x.Month)} ${esc(x.Year)}, ${esc(x.Amount)}${x['Reference Number'] ? ', ref ' + esc(x['Reference Number']) : ''}). It cannot be undone.`, ok: 'Delete',
      run: async () => {
        await Q.idle();
        const orig = x.Source === 'POS2' ? { 'Receipt No.': x['Receipt No.'], Month: x.Month, Year: x.Year, 'Received Date': x['Received Date'], Amount: x.Amount, Remarks: x.Remarks }
          : { Month: x.Month, Year: x.Year, 'Received Date': x['Received Date'], Amount: x.Amount, 'Mode of Payment': x['Mode of Payment'], 'Reference Number': x['Reference Number'], Remarks: x.Remarks, 'Facebook Name': x['Facebook Name'] };
        await API.post('deletePayment', { tab: x.Source, account: x['Account Number'], stamp: x.Timestamp, orig });
        await fetchTab(x.Source); fillPF(); renderPay(); document.dispatchEvent(new Event('pay-changed'));
      } });
  };
  const onPC = () => { if (dlg.hasAttribute('open') && g('#aDup')) hist(); };
  document.addEventListener('pay-changed', onPC); dlg.onclose = () => document.removeEventListener('pay-changed', onPC);
  // the save goes to the background queue; the pop-up closes (or resets) right away
  const save = again => {
    if (!pick) return msg('Select a member first');
    const o = pick.o, base = { Month: g('#aMonth').value, Year: g('#aYear').value.trim(), 'Received Date': mdy(g('#aDate').value), Amount: g('#aAmt').value, Remarks: g('#aRem').value };
    const v = P2 ? base : { ...base, 'Mode of Payment': g('#aMode').value, 'Reference Number': norm2(g('#aRef').value), 'Facebook Name': g('#aFb').value.trim() };
    if (!P2) {
      if (!v['Reference Number']) { g('#aRef').classList.add('invalid'); g('#aRef').focus(); return msg('Reference Number is required'); }
      if (refHit(v['Reference Number'])) { g('#aRef').classList.add('invalid'); return msg('Reference Number already exists'); }
    }
    if (!(+v.Amount > 0)) return msg('Enter a valid Amount');
    if (!v.Year || !v['Received Date']) return msg('Year and Received Date are required');
    const payload = { account: o['Account Number'], values: v }, ctx = { name: o['Member Name'], level: o['Membership Level'], server: o.Server, due: pick.due, status: o.Status, receipt: P2 ? nextRcpt() : '' };
    const label = `${P2 ? 'POS2' : 'GCASH'} payment \u00B7 ${o['Member Name']} \u00B7 ${v.Month} ${v.Year} \u00B7 ${peso(+v.Amount)}`;
    const it = (opts.fixId && Q.fix(opts.fixId, { payload, ctx, label })) || (P2
      ? Q.enqueue({ kind: 'addPos2Payment', action: 'addPos2Payment', payload, ctx, label, key: 'p2-add:' + o['Account Number'] + v.Month + v.Year + ':' + Date.now() })
      : Q.enqueue({ kind: 'addPayment', action: 'addPayment', payload, ctx, label, key: 'gc-add:' + v['Reference Number'] }));
    if (opts.onSaved) { opts.onSaved(it); dlg.close(); }
    else if (again) { pick = null; ['#aRef', '#aAmt', '#aFb'].forEach(s => { if (g(s)) g(s).value = ''; }); show(); msg(`Saved: ${o['Member Name']} (syncing in the background)`, true); g('#aq').focus(); }
    else dlg.close();
  };
  g('#aSave').onclick = () => save(false); if (g('#aMore')) g('#aMore').onclick = () => save(true);
  show();
  const pre = opts.account && S.all.find(o => o['Account Number'] === opts.account);
  if (pre) {
    g('.msearch').hidden = true; choose(pre);
    if (opts.prefill) { const f = opts.prefill; g('#aMonth').value = f.Month; g('#aYear').value = f.Year; g('#aDate').value = isoDate(f['Received Date']); g('#aAmt').value = f.Amount; g('#aMode').value = f['Mode of Payment']; g('#aRef').value = f['Reference Number']; g('#aFb').value = f['Facebook Name'] || ''; recompute(); hist(); }
  } else g('#aq').focus();
}

const pDefaults = () => ({ Year: String(new Date().getFullYear()) });
function clearPayFilters() {
  P.q = ''; P.f = pDefaults(); P.key = 'recent'; P.dir = -1; P.page = 1; P.hasSaved = false;
  if ($('#pq')) $('#pq').value = '';
  try { localStorage.removeItem(PAY_FILTER_KEY); } catch (e) {}
}
$('#pTabs').onclick = e => { const b = e.target.closest('button'); if (!b) return; P.tab = b.dataset.t; P.page = 1; savePayFilters(); loadPay(); };
$('#pq').oninput = e => { P.q = e.target.value; P.page = 1; savePayFilters(); renderPay(); };
$('#pFilters').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'pClear') { clearPayFilters(); }
  else if (b.id === 'pRefresh') { if (Q.active()) { $('#pMeta').textContent = 'Sync in progress \u2014 refresh after it finishes.'; return; } loadPay(false, false, true); return; }
  fillPF(); renderPay();
};
$('#pFilters').onchange = e => { const s = e.target.closest('select'); if (!s) return; P.f[s.dataset.k] = s.value; P.page = 1; savePayFilters(); fillPF(); renderPay(); };
$('#pHead').onclick = e => { const k = e.target.closest('th')?.dataset.k; if (!k) return; P.dir = P.key === k ? -P.dir : 1; P.key = k; savePayFilters(); renderPay(); };
$('#pPager').onclick = e => { const b = e.target.closest('button'); if (b && !b.disabled) { P.page = +b.dataset.p; renderPay(); } };
$('#pBody').onclick = e => { const tr = e.target.closest('tr[data-i]'); if (!tr) return; const o = P.cur[+tr.dataset.i]; if (o._pend) return; o.Source === 'GCASH' ? openPay(o) : o.Source === 'POS2' ? openPos2(o) : viewPay(o); };
$('#pSize').onchange = e => { P.size = +e.target.value; P.page = 1; savePayFilters(); renderPay(); };
$('#pAdd').onclick = () => payChoose();
if ($('#pFilterToggle')) $('#pFilterToggle').onclick = () => {
  const rail = $('#pay .split-rail'); if (!rail) return;
  const open = rail.classList.toggle('filters-open');
  $('#pFilterToggle').setAttribute('aria-expanded', String(open));
};
$('#padd').onclick = e => { if (e.target === $('#padd')) $('#padd').close(); };
$('#pdetail').onclick = e => { if (e.target === $('#pdetail')) $('#pdetail').close(); };
document.addEventListener('pay-changed', () => { if (P.started) { fillPF(); renderPay(); } });
