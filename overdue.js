const OV_FILTER_KEY = 'tc_ov_filters_v1';
const O = { data: [], upd: null, stage: 'ALL', q: '', f: { Year: String(new Date().getFullYear()) }, key: 'recent', dir: -1, page: 1, size: 20, started: false, yearInit: false, hasSaved: false, cur: [], sel: new Set(), selMode: false, bulk: '', pay: {} };
const STAGES = [['ALL', 'All'], ['Overdue', 'Overdue'], ['Disabled', 'Disabled'], ['Disconnected', 'Disconnected'], ['For Claim', 'For Claim'], ['Paid', 'Paid']];
const OCOLS = [['Stage', 8.5], ['Account Number', 8], ['Member Name', 14], ['PPPoE Name', 14], ['Month', 6.5], ['Year', 4], ['Due Date', 6.5], ['Status', 7.5], ['Date', 11], ['Remarks', 11], ['Modem', 9]];
const sod2 = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const fmtS = ms => new Date(ms).toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const paidCls = o => o.MOP === 'GCASH' ? 'PaidG' : 'PaidC'; // paid via GCASH = GCash blue, CASH (POS1/POS2) = green
const stageCls = o => stageOf(o) === 'Paid' ? paidCls(o) : stageOf(o);
const stageOf = o => o.Gamot === 'TRUE' ? 'Paid' : o.TOD === 'TRUE' ? 'Disconnected' : o.Disabled === 'TRUE' ? 'Disabled' : 'Overdue';
const extOf = o => o.Gamot === 'TRUE' ? 'Paid' : o.TOD === 'TRUE' ? 'Disconnected' : o.Disabled === 'TRUE' ? 'Disabled' : o.Status === 'Extended' ? 'Extended' : 'Overdue';
const ovVal = (o, k) => k === 'Ext' ? extOf(o) : o[k];
const stageOk = (o, s) => s === 'ALL' || (s === 'For Claim' ? stageOf(o) === 'Disconnected' && o._modem === 'FOR CLAIM' : stageOf(o) === s);
const discDays = o => o.TOD === 'TRUE' && o.Gamot !== 'TRUE' && o._tod ? Math.round((sod2(new Date()) - sod2(new Date(o._tod))) / 864e5) : null;
const oStamp = (o, k) => k === 'tod' ? (o._tod ? fmtS(o._tod) : o['Time of Death']) : (o._gd ? fmtS(o._gd) : o['Gamot Done']);
const extTag = o => { // unpaid Extended: days left on the Extension Date
  const m = String(o.Date).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); if (o.Status !== 'Extended' || o.Gamot === 'TRUE' || !m) return '';
  const d = Math.round((new Date(+m[3], m[1] - 1, +m[2]) - sod2(new Date())) / 864e5);
  return d < 0 ? '<small class="xt late">Extension passed</small>' : `<small class="xt">${d ? 'in ' + d + ' day' + (d > 1 ? 's' : '') : 'due today'}</small>`;
};

function saveOvFilters() {
  try {
    localStorage.setItem(OV_FILTER_KEY, JSON.stringify({
      stage: O.stage, q: O.q, f: O.f, key: O.key, dir: O.dir, size: O.size
    }));
  } catch (e) {}
}
function loadOvFilters() {
  try {
    const raw = localStorage.getItem(OV_FILTER_KEY);
    if (!raw) return;
    const s = JSON.parse(raw);
    if (s && typeof s === 'object') {
      O.hasSaved = true;
      if (typeof s.stage === 'string') O.stage = s.stage;
      if (typeof s.q === 'string') O.q = s.q;
      if (s.f && typeof s.f === 'object') O.f = { ...s.f };
      if (typeof s.key === 'string') O.key = s.key;
      if (s.dir === 1 || s.dir === -1) O.dir = s.dir;
      if (Number(s.size) > 0) O.size = Number(s.size);
      if ($('#oq')) $('#oq').value = O.q;
      if ($('#oSize')) $('#oSize').value = String(O.size);
    }
  } catch (e) {}
}
loadOvFilters();

async function loadOv(quiet, throwErr) {
  O.started = true;
  if (!quiet || !O.data.length) $('#od').classList.add('loading');
  if (!quiet) $('#oMeta').textContent = '';
  try {
    const r = await API.get('overdues');
    O.data = r.rows.map((a, i) => {
      const o = {}; r.cols.forEach((c, j) => o[c] = a[j]); const c = r.comp[i];
      Object.assign(o, { _modem: c[0], _rem: c[1], _fc: c[2], _tod: c[3] ? Date.parse(c[3]) : 0, _gd: c[4] ? Date.parse(c[4]) : 0, _i: i, _t: ts(o.Timestamp) });
      o._dirty = !!c[5] && (c[0] !== o['Modem Status'] || String(c[1]) !== o['Remaining Days'] || c[2] !== o['For Claim']);
      o._s = norm([o['Member Name'], o['Account #'], o['Account Name']].join(' ')); return o;
    });
    O.upd = new Date(); O.sel = new Set([...O.sel].filter(id => O.data.some(o => o.ID === id)));
    if (!O.yearInit && !O.hasSaved && O.data.length) { O.yearInit = true; if (!O.data.some(o => String(o.Year) === O.f.Year)) { const y = [...new Set(O.data.map(o => String(o.Year)))].sort().pop(); if (y) O.f.Year = y; } }
    renderOv();
    if (typeof Q !== 'undefined') Q.render();
    document.dispatchEvent(new Event('ov-changed'));
    if (O.data.some(o => o._dirty)) API.post('syncModem', {}, true).catch(() => {}); // write the computed modem values back to the sheet
    $('#od').classList.remove('loading');
    return true;
  } catch (e) {
    $('#oMeta').innerHTML = `<span class="err">Could not load overdues (${esc(e.message)}).</span>`;
    $('#od').classList.remove('loading');
    if (throwErr) throw e;
    return false;
  }
}

function renderFilters() {
  const q = norm(O.q.trim()), n = x => x.toLocaleString('en-PH'), uniq = k => [...new Set(O.data.map(o => o[k]).filter(Boolean))];
  const hit = (o, k, v) => String(ovVal(o, k)) === String(v);
  const pass = (o, skip) => (skip === 'stage' || stageOk(o, O.stage)) && Object.entries(O.f).every(([k, v]) => k === skip || !v || hit(o, k, v)) && (!q || o._s.includes(q));
  const cnt = (skip, fn) => O.data.filter(o => pass(o, skip) && fn(o)).length; // counts follow the other active filters
  $('#oStages').innerHTML = STAGES.map(([s, l]) => `<button data-s="${s}" class="${O.stage === s ? 'on' : ''}">${s === 'ALL' ? '' : `<i class="dot dot-${s.replace(' ', '')}"></i>`}${l} <span>${n(cnt('stage', o => stageOk(o, s)))}</span></button>`).join('');
  const opts = (k, list) => {
    const cur = String(O.f[k] || ''), vals = list.map(String);
    if (cur && !vals.includes(cur)) vals.unshift(cur);
    return ['<option value="">All</option>'].concat(vals.map(v => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(v)} (${n(cnt(k, o => hit(o, k, v)))})</option>`)).join('');
  };
  const ctl = (k, label, list) => `<label class="fblk"><span class="fl">${label}</span><select data-k="${k}" aria-label="${label}">${opts(k, list)}</select></label>`;
  const months = MONTHS.filter(m => uniq('Month').includes(m) || m === O.f.Month);
  const years = [...new Set(uniq('Year').map(String).concat([O.f.Year, String(new Date().getFullYear())]).filter(Boolean))].sort().reverse();
  const ext = ['Overdue', 'Disabled', 'Disconnected', 'Extended', 'Paid'].filter(v => cnt('Ext', o => extOf(o) === v) || String(O.f.Ext || '') === v);
  $('#oFilters').innerHTML = ctl('Due', 'Due Date', uniq('Due').sort()) + ctl('Status', 'Status', uniq('Status').sort()) +
    ctl('Ext', 'Account state', ext) + ctl('Month', 'Month', months) + ctl('Year', 'Year', years) +
    '<div class="fbtns"><button id="oClear" class="ghost pill">Clear filters</button><button id="oRefresh" class="ghost pill">Refresh</button></div>';
  updateOvFilterCount();
}

function updateOvFilterCount() {
  const btn = $('#oFilterToggle'); if (!btn) return;
  const cnt = Object.values(O.f).filter(Boolean).length;
  const em = btn.querySelector('.ft-cnt');
  if (em) { em.textContent = String(cnt); em.hidden = !cnt; }
  btn.classList.toggle('has-active', cnt > 0);
}

function renderBulk() {
  const el = $('#oBulk'); el.hidden = !O.selMode; $('#oSelect').textContent = O.selMode ? 'Cancel select' : 'Select'; if (!O.selMode) return;
  const rec = [...O.sel].map(id => O.data.find(o => o.ID === id)).filter(Boolean), elig = op => rec.filter(o => stageOf(o) === (op === 'disable' ? 'Overdue' : 'Disabled'));
  if (O.bulk) { const e = elig(O.bulk); el.innerHTML = `<b>${O.bulk === 'disable' ? 'Disable' : 'Disconnect'} ${e.length} record(s)?</b><span>${rec.length - e.length} will be skipped (wrong stage) &middot; applies to MikroTik via n8n</span><span class="grow"></span><span class="ferr" id="oBMsg"></span><button class="ghost" id="oBNo">Back</button><button class="solid" id="oBOk"${e.length ? '' : ' disabled'}>Confirm</button>`; }
  else el.innerHTML = `<b>${rec.length} selected</b><span>Disable works on Overdue records, Disconnect on Disabled records (applies to MikroTik via n8n)</span><span class="grow"></span><button class="ghost" data-b="disable">Disable</button><button class="ghost" data-b="disconnect">Disconnect</button>`;
}

function renderOv() {
  renderFilters(); renderBulk();
  const q = norm(O.q.trim());
  const rows = O.data.filter(o => stageOk(o, O.stage) && Object.entries(O.f).every(([k, v]) => !v || String(ovVal(o, k)) === String(v)) && (!q || o._s.includes(q)));
  const sv = (o, k) => ({ Stage: ['Overdue', 'Disabled', 'Disconnected', 'Paid'].indexOf(stageOf(o)), 'Account Number': o['Account #'], 'PPPoE Name': o['Account Name'], Month: MONTHS.indexOf(o.Month), Year: +o.Year, 'Due Date': o.Due, Date: ts(o.Date), Modem: o._modem }[k] ?? o[k] ?? '');
  rows.sort(O.key === 'recent' ? (a, b) => (b._t - a._t) || (b._i - a._i)
    : (a, b) => { const x = sv(a, O.key), y = sv(b, O.key); return O.dir * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })); });
  const cols = (O.selMode ? [['', 3]] : []).concat(OCOLS), tw = cols.reduce((s, c) => s + c[1], 0), pages = Math.max(1, Math.ceil(rows.length / O.size)); O.page = Math.min(O.page, pages);
  O.cur = rows.slice((O.page - 1) * O.size, O.page * O.size);
  $('#oCols').innerHTML = cols.map(c => `<col style="width:${(c[1] / tw * 100).toFixed(2)}%">`).join('');
  $('#oHead').innerHTML = '<tr>' + cols.map(c => c[0] === '' ? `<th class="ck"><input type="checkbox" id="oAll" aria-label="Select all on this page"${O.cur.length && O.cur.every(o => O.sel.has(o.ID)) ? ' checked' : ''}></th>`
    : `<th data-k="${c[0]}" class="${O.key === c[0] ? 's' + (O.dir < 0 ? ' d' : '') : ''}">${c[0]}</th>`).join('') + '</tr>';
  const cell = (o, l) => ({
    Stage: () => `<span class="sg sg-${stageCls(o)}"${stageOf(o) === 'Paid' ? ` title="Paid via ${esc(o.MOP || 'unknown')}"` : ''}>${stageOf(o)}</span>`, Status: () => `<span class="b ${o.Status === 'Disconnect' ? 'st-disconnect' : 'st-extended'}">${esc(o.Status)}</span>`,
    Date: () => esc(o.Date) + extTag(o), Remarks: () => `<span title="${esc(o.Remarks)}">${esc(o.Remarks)}</span>`,
    Modem: () => o._modem ? `<span class="mb ${o._modem === 'FOR CLAIM' ? 'fc' : ''}">${esc(o._modem)}${o._rem ? ' \u00B7 ' + esc(o._rem) + 'd' : ''}</span>` : '',
  }[l] || (() => esc({ 'Account Number': o['Account #'], 'PPPoE Name': o['Account Name'], 'Due Date': o.Due }[l] ?? o[l])))();
  $('#oBody').innerHTML = O.cur.length ? O.cur.map((o, i) => {
    const rcls = [o._pend ? 'pend' : '', O.selMode && O.sel.has(o.ID) ? 'sel-on' : ''].filter(Boolean).join(' ');
    return `<tr data-i="${i}"${rcls ? ` class="${rcls}"` : ''} title="${O.selMode ? 'Click to select' : 'Click to view / manage'}">` + (O.selMode ? `<td class="ck" data-col="Select"><input type="checkbox" ${O.sel.has(o.ID) ? 'checked' : ''} tabindex="-1"></td>` : '') +
      OCOLS.map(c => {
        const html = cell(o, c[0]);
        const empty = !String(html).replace(/<[^>]*>/g, '').trim();
        return `<td class="${c[0] === 'Member Name' || c[0] === 'PPPoE Name' ? 'l' : ''}" data-col="${esc(c[0])}"${empty ? ' data-empty="1"' : ''}>${html}</td>`;
      }).join('') + '</tr>';
  }).join('')
    : `<tr class="empty-row"><td colspan="${cols.length}">No overdue records match. Clear the search or filters.</td></tr>`;
  const n = x => x.toLocaleString('en-PH'), st = (l, v, c) => `<div class="st${c ? ' ' + c : ''}"><small>${l}</small><b>${v}</b></div>`;
  $('#oStats').innerHTML =
    st('Overdue', n(rows.filter(o => stageOf(o) === 'Overdue').length), 'st-overdue') +
    st('Disconnected', n(rows.filter(o => stageOf(o) === 'Disconnected').length), 'st-disconnected') +
    st('Paid', n(rows.filter(o => stageOf(o) === 'Paid').length), 'st-paid');
  const p = O.page, s0 = Math.max(1, Math.min(p - 2, pages - 4)), e0 = Math.min(pages, s0 + 4);
  const m0 = Math.max(1, Math.min(p - 1, pages - 2)), m1 = Math.min(pages, m0 + 2);
  const pb = (l, ico, k, off, on, ex) => `<button class="ghost${on ? ' on' : ''}${ico ? ' pg-nav' : ' pg-num'}${ex ? ' pg-extra' : ''}" data-p="${k}"${off ? ' disabled' : ''}${ico ? ` aria-label="${l} page"` : ''}>${ico ? `<span class="pg-lbl">${l}</span><span class="pg-ico" aria-hidden="true">${ico}</span>` : l}</button>`;
  let ph = pb('First', '\u00AB', 1, p <= 1) + pb('Previous', '\u2039', p - 1, p <= 1);
  for (let i = s0; i <= e0; i++) ph += pb(i, '', i, false, i === p, i < m0 || i > m1);
  $('#oPager').innerHTML = `<div class="pg-bar">${ph}${pb('Next', '\u203A', p + 1, p >= pages)}${pb('Last', '\u00BB', pages, p >= pages)}</div><span class="meta pg-info">Page ${p} of ${pages}</span>`;
}

/* ---- payment lookup (POS1, POS2, GCASH) ---- */
async function payFetch(acct, force) {
  const c = O.pay[acct]; if (!force && c && Date.now() - c.t < 120000) return c.rows;
  const r = await API.get('memberPayments', '&account=' + encodeURIComponent(acct)); O.pay[acct] = { t: Date.now(), rows: r.rows }; return r.rows;
}
const payRows = rows => rows
  .filter(r => !(r[0] === 'POS1' && /\bvoided\b/i.test(String(r[7] || ''))))
  .map(r => ({ src: r[0], m: r[1], y: r[2], d: r[3], a: amt(r[4]), mode: r[5], ref: r[6], rem: r[7], fb: r[8] || '', ts: ts(r[3]), mi: MONTHS.indexOf(r[1]) }));
const payNow = (rows, m, y) => payRows(rows).filter(r => r.m === m && r.y === String(y));
const payBlue = r => r.src === 'GCASH' || r.mode === 'GCASH' || r.mode === 'Bank Transfer';
// Payment History: warning for the selected month, most recent payment (one-row table), 12 small month cards, legend, and the latest payments.
// yearMode: show only the selected year (used by the member pop-up in the Monthly Dashboard).
function payHTML(rows, month, year, yearMode) {
  const R = payRows(rows); if (!R.length) return '<p class="hint">No payments found for this account.</p>';
  const y = String(year || ''), by = (a, b) => (b.ts - a.ts) || ((+b.y * 12 + b.mi) - (+a.y * 12 + a.mi));
  const sorted = [...(yearMode ? R.filter(r => r.y === y) : R)].sort(by), hit = month ? payNow(rows, month, year) : [];
  const warn = !month ? '' : hit.length ? `<p class="warn ok">Payment found for ${esc(month)} ${esc(year)}: ${hit.map(r => `${peso(r.a)} ${esc(r.mode)} on ${esc(r.d)}`).join('; ')}</p>` : `<p class="warn">No payment found for ${esc(month)} ${esc(year)}.</p>`;
  const rc = r => esc(r.src === 'GCASH' ? r.ref : ''); // Reference No.: blank for POS1 and POS2
  const one = r => `<div class="pt-scroll"><table class="pt one"><thead><tr><th>Amount</th><th>Received</th><th>For</th><th>Reference No.</th><th>Source</th><th>Remarks</th></tr></thead><tbody><tr><td>${peso(r.a)}</td><td>${esc(r.d)}</td><td>${esc(r.m)} ${esc(r.y)}</td><td>${rc(r)}</td><td>${esc(r.src)}</td><td>${esc(r.rem)}</td></tr></tbody></table></div>`;
  const strip = MONTHS.map(m => {
    const h = R.filter(r => r.m === m && r.y === y), tot = h.reduce((s, r) => s + r.a, 0), c = !h.length ? '' : h.some(r => r.rem === 'Delayed') ? ' late' : h.some(payBlue) ? ' gc' : ' cash';
    return `<div class="mc${m === month ? ' sel' : ''}${c}" title="${esc(h.length ? m + ': ' + h.map(r => `${peso(r.a)} ${r.src}${r.rem ? ' (' + r.rem + ')' : ''}`).join(', ') : m + ': no payment')}"><small>${m.slice(0, 3)}</small><b>${h.length ? tot.toLocaleString('en-PH') : '\u2014'}</b></div>`;
  }).join('');
  const legend = `<p class="legend"><i>${esc(y)} \u2014</i><span class="lg y"></span><i>Delayed</i><span class="lg g"></span><i>CASH</i><span class="lg lg-b"></span><i>GCASH</i></p>`;
  const list = sorted.slice(0, yearMode ? 12 : 5);
  return warn + `<p class="lbl">Most recent payment${yearMode ? ' in ' + esc(y) : ''}</p>` + (sorted[0] ? one(sorted[0]) : `<p class="hint">No payments in ${esc(y)}.</p>`) +
    `<div class="strip">${strip}</div>${legend}` +
    (list.length ? `<div class="pt-scroll"><table class="pt"><thead><tr><th>Received</th><th>For</th><th>Amount</th><th>Reference No.</th><th>Source</th><th>Remarks</th></tr></thead><tbody>` +
      list.map(r => `<tr><td>${esc(r.d)}</td><td>${esc(r.m)} ${esc(r.y)}</td><td>${peso(r.a)}</td><td>${rc(r)}</td><td>${esc(r.src)}</td><td>${esc(r.rem)}</td></tr>`).join('') + '</tbody></table></div>' : '');
}

// Compact payment card for the Add Overdue dialog: highlighted most recent payment, then the remaining rows.
const srcBadge = s => !s ? '' : /^gcash$/i.test(s) ? `<span class="b sm blue">${esc(s)}</span>` : /^(pos1|pos2)$/i.test(s) ? `<span class="b sm">${esc(s)}</span>` : esc(s);
function payCard(rows) {
  const R = payRows(rows); if (!R.length) return '<p class="hint">No payments recorded for this member.</p>';
  const by = (a, b) => (b.ts - a.ts) || ((+b.y * 12 + b.mi) - (+a.y * 12 + a.mi)), sorted = [...R].sort(by);
  const rc = r => esc(r.src === 'GCASH' ? r.ref : '');
  const cols = '<colgroup><col style="width:15%"><col style="width:15%"><col style="width:17%"><col style="width:20%"><col style="width:13%"><col style="width:20%"></colgroup>';
  const head = '<thead><tr><th>Date</th><th>Amount</th><th>Month Year</th><th>Reference No.</th><th>Source</th><th>Remarks</th></tr></thead>';
  const tds = r => {
    const ref = rc(r), rem = esc(r.rem);
    return `<td data-col="Date">${esc(r.d)}</td><td data-col="Amount">${peso(r.a)}</td><td data-col="Month Year">${esc(r.m)} ${esc(r.y)}</td><td data-col="Reference No."${!ref ? ' data-empty="1"' : ''}>${ref}</td><td data-col="Source">${srcBadge(r.src)}</td><td data-col="Remarks"${!rem ? ' data-empty="1"' : ''}>${rem}</td>`;
  };
  const rest = sorted.slice(1, 6);
  return `<p class="lbl">Most recent payment</p><div class="lastp"><div class="pt-scroll"><table class="pt one">${cols}<tbody><tr>${tds(sorted[0])}</tr></tbody></table></div></div>` +
    (rest.length ? `<div class="pt-scroll"><table class="pt">${cols}${head}<tbody>${rest.map(r => `<tr>${tds(r)}</tr>`).join('')}</tbody></table></div>` : '<p class="hint">No earlier payments.</p>');
}

/* ---- confirmation pop-up (used by every action button) ---- */
function confirmBox({ title, subtitle = 'Please confirm this action', body = '', fields = '', ok = 'Confirm', warn = '', tone = 'red', icon = 'alert-triangle', wide = false, check, after, run }) {
  const dlg = $('#oconfirm');
  dlg.classList.toggle('wide-confirm', !!wide);
  dlg.innerHTML = `<div class="mh"><div class="m-hero"><span class="m-tile t-${esc(tone)}" aria-hidden="true"><i data-lucide="${esc(icon)}"></i></span><div class="m-id"><h2>${esc(title)}</h2>${subtitle ? `<div class="m-sub">${esc(subtitle)}</div>` : ''}</div><button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button></div></div>
    <div class="dbody">${warn ? `<p class="warn">${esc(warn)}</p>` : ''}${body ? `<div class="cbody-txt">${body}</div>` : ''}${fields ? `<section class="grp"><div class="form">${fields}</div></section>` : ''}</div>
    <div class="mf"><span class="ferr" id="cMsg"></span><span class="grow"></span><button type="button" class="ghost" id="cNo">Cancel</button><button type="button" class="solid" id="cOk">${esc(ok)}</button></div>`;
  const g = s => dlg.querySelector(s), msg = t => { g('#cMsg').textContent = t; };
  dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  g('#cNo').onclick = () => dlg.close();
  g('#cOk').onclick = async () => {
    const err = check ? check(g) : ''; if (err) return msg(err);
    g('#cOk').disabled = g('#cNo').disabled = true; msg('Saving\u2026');
    try { await run(g); dlg.close(); } catch (e) { msg(e.message === 'cancelled' ? '' : e.message); g('#cOk').disabled = g('#cNo').disabled = false; }
  };
  if (after) after(g);
  if (window.lucide) lucide.createIcons();
  dlg.showModal();
}

/* ---- record view (pop-up with tabs; the buttons stay at the lower right) ---- */
function openOv(o, startTab, note) {
  const dlg = $('#odetail'), st = stageOf(o), ext = o.Status === 'Extended', mod = o._modem, acct = o['Account #'], mem = S.all.find(x => x['Account Number'] === acct), dd = discDays(o);
  const tmp = String(o.ID).startsWith('tmp-'); // just added, not saved to the sheet yet
  let tab = startTab || 'info'; O.openId = o.ID; O.openTab = tab;
  const row = (l, v, cls) => `<dt>${l}</dt><dd${cls ? ` class="${cls}"` : ''}>${esc(v) || '\u2014'}</dd>`, yn = b => b ? 'YES' : 'NO';
  const order = ['Overdue', 'Disabled', 'Disconnected', 'Paid'], at = order.indexOf(st);
  let btn = '';
  if (st === 'Overdue') btn = '<button class="ghost" id="oDis">Disable</button>' + (ext ? '<button class="solid" id="oPaid">Paid</button>' : '');
  if (st === 'Disabled') btn = '<button class="ghost" id="oEna">Enable</button><button class="solid" id="oDisc">Disconnect</button>';
  if (st === 'Disconnected') btn = (['FOR CLAIM', 'UNABLE TO CLAIM'].includes(mod) ? '<button class="ghost" id="oClaim">Claimed</button><button class="ghost danger" id="oUnable">Unable to Claim</button>' : '') + '<button class="ghost" id="oRecon">Recon</button><button class="solid" id="oPaid">Paid</button>';
  if (tmp) btn = '';
  const initials = (o['Member Name'] || 'M').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'M';
  dlg.innerHTML = `<div class="mh"><div class="m-hero"><div class="m-tile t-red" aria-hidden="true">${esc(initials)}</div><div class="m-id"><h2>${esc(o['Member Name'])}</h2><div class="m-sub"><span>${esc(o['Account Name'])}</span>${acct ? `<span>\u00B7</span><span class="m-acct">${esc(acct)}</span>` : ''}</div></div><button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button></div>
    <div class="steps ov-steps">${order.map((s, i) => `<span class="step${i < at ? ' done' : ''}${i === at ? ' now c-' + stageCls(o) : ''}">${s}</span>`).join('')}</div>
    <div class="mtabs">${[['info', 'Information'], ['pay', 'Payments'], ['mod', 'Modem']].map(([t, l]) => `<button data-t="${t}" class="${t === tab ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="dbody">
    <div class="pane" data-p="info">
      <section class="grp"><h3><span class="hic"><i data-lucide="info"></i></span>Information &amp; Status</h3>
        <dl>${row('PPPoE Name', o['Account Name']) + row('Account Number', acct) + row('Membership Level', mem && mem['Membership Level']) + row('Month / Year', o.Month + ' ' + o.Year) + row('Due Date', o.Due) + row('Status', o.Status) + row(ext ? 'Extension Date' : 'Disconnection Date', o.Date) + row('Remarks', o.Remarks) + row('Disabled', yn(o.Disabled === 'TRUE'), o.Disabled === 'TRUE' ? 'amber' : '') + row('Disconnected', yn(o.TOD === 'TRUE')) + row('Disconnection Stamp', oStamp(o, 'tod')) + row('Paid', yn(o.Gamot === 'TRUE')) + row('Reconnection Stamp', oStamp(o, 'gd')) + row('Disconnected Days', dd == null ? '' : String(dd))}</dl>
      </section>
    </div>
    <div class="pane" data-p="pay" hidden>
      ${o.Gamot === 'TRUE' ? `<section class="grp"><h3><span class="hic"><i data-lucide="check-circle"></i></span>Payment details</h3><dl>${row('MOP', o.MOP) + row('Location', o.Location) + row('Receiver', o.Receiver) + row('Facebook Name', o.Facebook) + row('Notes', o.Notes)}</dl></section>` : ''}
      <section class="grp"><h3><span class="hic"><i data-lucide="credit-card"></i></span>Payment history</h3><div class="payh" id="oPay"><p class="hint">Please wait, gathering payments\u2026</p></div></section>
    </div>
    <div class="pane" data-p="mod" hidden>
      <section class="grp"><h3><span class="hic"><i data-lucide="router"></i></span>Modem Information</h3>
        <dl>${row('For Claim', yn(o._fc === 'TRUE')) + row('Modem Status', mod) + row('Remaining Days', o._rem) + row('Claimed Date', o['Claimed Date']) + row('Reason', o.Reason)}</dl>
      </section>
    </div></div>
    <div class="mf"><button class="ghost danger" id="oDel"${tmp ? ' disabled' : ''}>Delete</button><span class="ferr" id="oMsg"></span><span class="grow"></span>${btn}</div>`;
  if (window.lucide) lucide.createIcons();
  const g = s => dlg.querySelector(s), on = (s, fn) => { const e = g(s); if (e) e.onclick = fn; };
  const sync = () => { O.openTab = tab; dlg.querySelectorAll('.mtabs button').forEach(b => b.classList.toggle('on', b.dataset.t === tab)); dlg.querySelectorAll('.pane').forEach(p => p.hidden = p.dataset.p !== tab); g('.dbody').scrollTop = 0; };
  dlg.querySelectorAll('.mtabs button').forEach(b => b.onclick = () => { tab = b.dataset.t; sync(); }); sync();
  const busy = tmp || Q.items.some(i => i.key === 'ov:' + o.ID && ['pending', 'syncing'].includes(i.status));
  const fail = Q.items.find(i => i.key === 'ov:' + o.ID && i.status === 'failed');
  const say = (t, ok) => { const m = g('#oMsg'); m.textContent = t; m.classList.toggle('ok', !!ok); if (ok) setTimeout(() => { if (m.isConnected && m.textContent === t) m.textContent = ''; }, 4000); };
  if (note) say(note, true); else if (fail) say('Sync failed: ' + fail.error + ' (use Sync top-right to Retry or Cancel)', false); else if (busy) say(tmp ? 'Saving this record\u2026 actions are available once it is saved.' : 'Syncing in the background\u2026', true);
  let hits = null;
  const histP = payFetch(acct).then(rows => { hits = payNow(rows, o.Month, o.Year); g('#oPay').innerHTML = payCard(rows); }).catch(e => { hits = []; g('#oPay').innerHTML = `<p class="hint err">Could not load payments (${esc(e.message)})</p>`; });
  const hitTxt = () => hits === null ? 'Checking payments\u2026' : hits.length ? `Payment found for ${o.Month} ${o.Year}: ` + hits.map(r => `${peso(r.a)} ${r.mode} on ${r.d}`).join('; ') : '';
  // a confirmed action goes to the background queue; this pop-up redraws at once with the new stage and buttons
  const q = (kind, extra, label, n) => {
    const k = 'ov:' + o.ID;
    if (kind === 'paidOverdue' && Q.items.some(i => i.key === k && i.kind === 'paidOverdue' && ['pending', 'syncing'].includes(i.status))) {
      openOv(O.data.find(x => x.ID === o.ID) || o, tab, 'Paid is already syncing in the background\u2026');
      return;
    }
    Q.enqueue({ kind, action: kind, payload: { id: o.ID, ...extra }, key: k, label: `${label} \u00B7 ${o['Member Name']} \u00B7 ${o.Month} ${o.Year}` });
    openOv(O.data.find(x => x.ID === o.ID) || o, tab, n);
  };
  // MOP = GCASH: add the GCASH payment first (Add GCASH Payment pop-up), then mark this record as Paid
  const gcashPaid = () => openAdd({ account: acct, month: o.Month, year: o.Year, saveLabel: 'Save and mark as Paid',
    onSaved: item => { Q.enqueue({ kind: 'paidOverdue', action: 'paidOverdue', payload: { id: o.ID, mop: 'GCASH', facebook: (item.payload.values || {})['Facebook Name'] || '' }, key: 'ov:' + o.ID, after: item.id, label: `Paid (GCASH) \u00B7 ${o['Member Name']} \u00B7 ${o.Month} ${o.Year}` }); openOv(O.data.find(x => x.ID === o.ID) || o, tab, 'Paid via GCASH \u2014 syncing in the background'); } });
  on('#oDis', () => confirmBox({ title: 'Disable this account?', body: `Record <b>${esc(o['Member Name'])}</b> as disabled (this will automatically disable the PPPoE account in MikroTik via n8n).`, ok: 'Disable', warn: hits === null ? 'Still checking this member\'s payments\u2026' : hits.length ? 'Check first: ' + hitTxt() : '', run: () => q('disableOverdue', {}, 'Disable', 'Disabled \u2014 syncing\u2026') }));
  on('#oEna', () => confirmBox({ title: 'Enable this account?', body: 'Undo the Disable (this will automatically re-enable the PPPoE account in MikroTik via n8n).', ok: 'Enable', run: () => q('enableOverdue', {}, 'Enable', 'Enabled \u2014 syncing\u2026') }));
  on('#oDisc', () => confirmBox({ title: 'Disconnect this account?', body: 'Disconnect active session and disable in MikroTik via n8n. The Disconnection Stamp is set to now and the 30-day modem countdown starts.', ok: 'Disconnect', run: () => q('disconnectOverdue', {}, 'Disconnect', 'Disconnected \u2014 syncing\u2026') }));
  on('#oRecon', () => confirmBox({ title: 'Recon this account?', body: 'Undo the Disconnect and restore the account in MikroTik via n8n: Disabled and the Disconnection Stamp are cleared and modem tracking stops.', ok: 'Recon', run: () => q('reconOverdue', {}, 'Recon', 'Recon done \u2014 syncing\u2026') }));
  on('#oPaid', () => {
    const dl = (id, k) => `<datalist id="${id}">${[...new Set(O.data.map(x => x[k]).filter(Boolean))].map(v => `<option value="${esc(v)}">`).join('')}</datalist>`;
    const gfound = () => (hits || []).find(r => r.src === 'GCASH'); // a GCASH payment already recorded for this month
    confirmBox({ title: 'Mark as Paid', body: 'This will mark the account as paid and automatically enable the PPPoE account in MikroTik via n8n.', warn: hits && hits.length ? hitTxt() : '', ok: 'Paid',
      fields: `<label>MOP<select id="oMop"><option>CASH</option><option>GCASH</option></select></label><p class="hint wide" id="oHint">Choosing GCASH opens the Add GCASH Payment form, unless a GCASH payment for ${esc(o.Month)} ${esc(o.Year)} is already recorded.</p>
        <label class="cashf">Location <b class="req">*</b><input id="oLoc" list="oLocs" autocomplete="off">${dl('oLocs', 'Location')}</label>
        <label class="cashf">Receiver <b class="req">*</b><input id="oRcv" list="oRcvs" autocomplete="off">${dl('oRcvs', 'Receiver')}</label>
        <div class="gcf wide" hidden><p class="warn ok" id="oGInfo"></p><label>Facebook Name <b class="req">*</b><input id="oFb" autocomplete="off"></label><button type="button" class="ghost" id="oNewG">Record a new GCASH payment instead</button></div>`,
      after: c => {
        const cash = () => c('.form').querySelectorAll('.cashf').forEach(l => l.hidden = c('#oMop').value !== 'CASH');
        c('#oNewG').onclick = () => { $('#oconfirm').close(); gcashPaid(); };
        c('#oMop').onchange = async () => {
          cash(); c('.gcf').hidden = true; c('#oFb').classList.remove('invalid'); if (c('#oMop').value !== 'GCASH') return;
          c('#oHint').textContent = 'Checking latest payments from sheet\u2026';
          try { const fresh = await payFetch(acct, true); hits = payNow(fresh, o.Month, o.Year); } catch (e) { await histP; }
          const f = gfound();
          if (!f) { $('#oconfirm').close(); gcashPaid(); return; } // no GCASH payment yet: record it first
          c('#oHint').textContent = ''; c('#oGInfo').textContent = `Already recorded \u2014 GCASH payment found for ${o.Month} ${o.Year}: ${peso(f.a)} on ${f.d}${f.ref ? ' \u00B7 ref ' + f.ref : ''}. Just confirm Facebook Name and click Paid.`;
          c('#oFb').value = f.fb || ''; c('.gcf').hidden = false; c('#oFb').focus();
        };
        cash();
      },
      check: c => {
        if (c('#oMop').value === 'CASH') return !c('#oLoc').value.trim() || !c('#oRcv').value.trim() ? 'Location and Receiver are required for CASH' : '';
        if (c('.gcf').hidden) return 'Checking payments\u2026 please wait';
        if (!c('#oFb').value.trim()) { c('#oFb').classList.add('invalid'); return 'Facebook Name is required'; } return '';
      },
      run: c => q('paidOverdue', { mop: c('#oMop').value, location: c('#oLoc').value.trim(), receiver: c('#oRcv').value.trim(), facebook: c('#oFb').value.trim() }, 'Paid', 'Marked as paid \u2014 syncing\u2026') });
  });
  on('#oClaim', () => confirmBox({ title: 'Modem claimed?', body: 'Mark the modem as CLAIMED. The Claimed Date is set to now.', ok: 'Claimed', run: () => q('modemOverdue', { result: 'CLAIMED' }, 'Modem claimed', 'Modem claimed \u2014 syncing\u2026') }));
  on('#oUnable', () => confirmBox({ title: 'Unable to claim the modem?', ok: 'Unable to Claim', fields: '<label class="wide">Reason <b class="req">*</b><input id="oReason" autocomplete="off"></label>',
    check: c => { if (c('#oReason').value.trim()) return ''; c('#oReason').classList.add('invalid'); return 'Reason is required'; },
    run: c => q('modemOverdue', { result: 'UNABLE TO CLAIM', reason: c('#oReason').value.trim() }, 'Unable to claim', 'Updated \u2014 syncing\u2026') }));
  on('#oDel', () => confirmBox({ title: 'Delete this record?', body: `This removes the overdue record of <b>${esc(o['Member Name'])}</b> (${esc(o.Month)} ${esc(o.Year)}). It cannot be undone.`, ok: 'Delete',
    run: async () => { await Q.idle(); await API.post('deleteOverdue', { id: o.ID }); dlg.close(); loadOv(true); } }));
  dlg.onclose = () => { O.openId = null; };
  dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  if (!dlg.hasAttribute('open')) dlg.showModal();
}

/* ---- Add Overdue ---- */
async function openOvAdd() {
  const dlg = $('#oadd'); let pick = null, rows = null;
  const head = '<div class="mh"><div class="m-hero"><span class="m-tile t-red" aria-hidden="true"><i data-lucide="alarm-clock"></i></span><div class="m-id"><h2>Add Overdue</h2><div class="m-sub">Record an overdue or extended month for one member</div></div><button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button></div></div>';
  const wire = () => dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  dlg.innerHTML = head + '<div class="dbody"><p class="hint">Please wait, gathering data\u2026</p></div>'; wire();
  if (window.lucide) lucide.createIcons();
  dlg.showModal();
  if (!S.all.length) { try { await loadDB(); } catch (e) { /* shown below */ } }
  const now = new Date(), pm = now.getDate() <= 10 ? new Date(now.getFullYear(), now.getMonth() - 1, 1) : now; // Atrenta records are made on the 5th-7th for last month
  const rems = Object.entries(O.data.reduce((m, o) => (o.Remarks && (m[o.Remarks] = (m[o.Remarks] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0]);
  dlg.innerHTML = head + `<div class="dbody">
    <p class="nopay" id="mNoPay" hidden></p>
    <div class="addbody">
    <div class="addmain">
      <section class="grp"><h3><span class="hic"><i data-lucide="users"></i></span>Member</h3><div class="mbody">
        <div class="msearch"><input id="mq" type="search" placeholder="Search member by name or account number" autocomplete="off" aria-label="Search member by name or account number"><div class="ares" id="mres"></div></div>
        <div class="picked" id="mPick" hidden></div>
        <p class="ferr" id="mErrPick" hidden></p>
        <dl id="mDl"></dl>
      </div></section>
      <section class="grp"><h3><span class="hic"><i data-lucide="calendar-days"></i></span>Overdue details</h3><div class="form">
        <label>Month<select id="mMonth">${MONTHS.map(m => `<option${m === MONTHS[pm.getMonth()] ? ' selected' : ''}>${m}</option>`).join('')}</select></label>
        <label>Year<input id="mYear" type="number" value="${pm.getFullYear()}"><span class="ferr" id="mErrYear" hidden></span></label>
        <label class="wide">Status<div class="seg" id="mStatus" role="group" aria-label="Status"><button type="button" data-s="Disconnect" class="on">Disconnect</button><button type="button" data-s="Extended">Extended</button></div></label>
        <div class="extp" id="mExt" hidden>
          <label>Extension Date <b class="req">*</b><input id="mDate" type="date"><span class="ferr" id="mErrDate" hidden></span></label>
          <label>Remarks <b class="req">*</b><input id="mRem" list="mRems" autocomplete="off"><datalist id="mRems">${rems.map(r => `<option value="${esc(r)}">`).join('')}</datalist><span class="ferr" id="mErrRem" hidden></span></label>
          <p class="hint">Remarks and Extension Date are required when the status is Extended.</p>
        </div></div></section>
    </div>
    <div class="addside">
      <p class="warn" id="mDup" hidden></p>
      <section class="grp"><h3><span class="hic"><i data-lucide="credit-card"></i></span>Payment history</h3><div class="payh" id="oaPay"><p class="hint">Select a member to see their payments (POS1, POS2, GCASH).</p></div></section>
    </div>
  </div></div>
  <div class="mf"><span class="ferr" id="mMsg"></span><span class="grow"></span><button class="ghost pill" id="mMore">Save and add another</button><button class="solid pill" id="mSave">Save</button></div>`;
  wire();
  if (window.lucide) lucide.createIcons();
  const g = s => dlg.querySelector(s), msg = (t, ok) => { const m = g('#mMsg'); m.textContent = t; m.classList.toggle('ok', !!ok); };
  const err = (s, t) => { const e = g(s); if (e) { e.textContent = t || ''; e.hidden = !t; } };
  const clearErr = () => ['#mErrPick', '#mErrYear', '#mErrDate', '#mErrRem'].forEach(s => err(s, ''));
  const badge = m => m && m.Status ? `<i class="b ${m.Status === 'Active' ? '' : 'i'}">${esc(m.Status)}</i>` : '';
  const dup = () => pick && O.data.find(x => x['Account #'] === pick['Account Number'] && x.Month === g('#mMonth').value && x.Year === g('#mYear').value.trim());
  const statusVal = () => g('#mStatus').querySelector('button.on')?.dataset.s || 'Disconnect';
  const statusSet = v => g('#mStatus').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.s === v));
  const check = () => {
    const d = dup(); err('#mDup', d ? `Already recorded: ${d.Month} ${d.Year} (${d.Status}, ${d.Gamot === 'TRUE' ? 'paid' : 'unpaid'})` : '');
    g('#mSave').disabled = g('#mMore').disabled = !!d;
    if (!rows) return;
    g('#oaPay').innerHTML = payCard(rows);
    const month = g('#mMonth').value, year = g('#mYear').value.trim(), none = !!pick && !payNow(rows, month, year).length;
    g('#mNoPay').hidden = !none;
    if (none) g('#mNoPay').innerHTML = `<span class="npdot">!</span>No payment found for <b>${esc(month)} ${esc(year)}</b>`;
  };
  const show = () => {
    g('#mDl').innerHTML = [['Account Number', pick && pick['Account Number']], ['PPPoE Name', pick && pick['PPPoE Name']], ['Due Date', pick && pick['Due Date']]]
      .map(([k, v]) => `<dt>${k}</dt><dd>${esc(v || '\u2014')}</dd>`).join('');
    check();
  };
  const reset = () => {
    pick = null; rows = null;
    g('#mq').value = ''; g('#mres').innerHTML = '';
    g('#mPick').hidden = true; g('#mPick').innerHTML = '';
    g('.msearch').hidden = false;
    g('#mNoPay').hidden = true;
    clearErr();
    g('#oaPay').innerHTML = '<p class="hint">Select a member to see their payments (POS1, POS2, GCASH).</p>';
    show();
  };
  const choose = o => {
    pick = o; rows = null; g('#mq').value = ''; g('#mres').innerHTML = ''; err('#mErrPick', ''); g('#mNoPay').hidden = true;
    g('#mPick').innerHTML = `<b>${esc(pick['Member Name'])}</b><span class="grow"></span>${badge(pick)}<button class="ghost pill" id="mChange">Change</button>`;
    g('#mPick').hidden = false; g('.msearch').hidden = true; show();
    g('#mChange').onclick = reset;
    const acct = pick['Account Number'];
    g('#oaPay').innerHTML = '<p class="hint">Please wait, gathering payments\u2026</p>';
    payFetch(acct).then(r => { if (pick && pick['Account Number'] === acct) { rows = r; check(); } }).catch(e => { g('#oaPay').innerHTML = `<p class="hint err">Could not load payments (${esc(e.message)})</p>`; });
  };
  g('#mStatus').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    statusSet(b.dataset.s); const ext = statusVal() === 'Extended';
    g('#mExt').hidden = !ext; err('#mErrRem', ''); err('#mErrDate', '');
    if (ext) g('#mRem').focus();
  };
  ['#mMonth', '#mYear'].forEach(s => g(s).oninput = () => { g('#mYear').classList.remove('invalid'); check(); });
  g('#mRem').oninput = () => { g('#mRem').classList.remove('invalid'); err('#mErrRem', ''); };
  g('#mDate').oninput = () => { g('#mDate').classList.remove('invalid'); err('#mErrDate', ''); };
  g('#mq').oninput = e => {
    const q = norm(e.target.value.trim()); if (!q) { g('#mres').innerHTML = ''; return; }
    const hits = S.all.filter(o => (o._n || (o._n = norm(o['Member Name'] + ' ' + o['Account Number']))).includes(q)).slice(0, 8);
    g('#mres').innerHTML = hits.length ? hits.map(o => `<button data-a="${esc(o['Account Number'])}"><b>${esc(o['Member Name'])}</b><span>${esc(o['Account Number'])}</span><i class="b ${o.Status === 'Active' ? '' : 'i'}">${esc(o.Status)}</i></button>`).join('') : '<p>No member found</p>';
  };
  g('#mq').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); g('#mres button')?.click(); } };
  g('#mres').onclick = e => { const b = e.target.closest('button'); if (!b) return; const o = S.all.find(x => x['Account Number'] === b.dataset.a); if (o) choose(o); };
  const save = again => {
    clearErr();
    const v = { month: g('#mMonth').value, year: g('#mYear').value.trim(), status: statusVal(), remarks: g('#mRem').value.trim(), date: mdy(g('#mDate').value) }, ext = v.status === 'Extended';
    let bad = '';
    if (!pick) { err('#mErrPick', 'Select a member first'); bad = 'Select a member first'; }
    if (!/^\d{4}$/.test(v.year)) { g('#mYear').classList.add('invalid'); err('#mErrYear', 'Enter a valid Year'); bad = bad || 'Enter a valid Year'; }
    if (ext && !v.remarks) { g('#mRem').classList.add('invalid'); err('#mErrRem', 'Remarks is required for Extended'); bad = bad || 'Remarks is required for Extended'; }
    if (ext && !v.date) { g('#mDate').classList.add('invalid'); err('#mErrDate', 'Extension Date is required for Extended'); bad = bad || 'Extension Date is required for Extended'; }
    if (bad) { msg(bad); return; }
    if (dup()) return check();
    const nm = pick['Member Name'];
    Q.enqueue({ kind: 'addOverdue', action: 'addOverdue', payload: { account: pick['Account Number'], ...v }, ctx: { name: nm, pppoe: pick['PPPoE Name'], due: pick['Due Date'] },
      key: 'ov-add:' + pick['Account Number'] + v.month + v.year, label: `Add overdue \u00B7 ${nm} \u00B7 ${v.month} ${v.year}` });
    if (again) {
      reset(); statusSet('Disconnect'); g('#mExt').hidden = true;
      g('#mRem').value = ''; g('#mDate').value = '';
      g('#mRem').classList.remove('invalid'); g('#mDate').classList.remove('invalid'); g('#mYear').classList.remove('invalid');
      msg(`Saved: ${nm} (syncing in the background)`, true); g('#mq').focus();
    }
    else dlg.close();
  };
  g('#mSave').onclick = () => save(false); g('#mMore').onclick = () => save(true);
  reset(); g('#mq').focus();
}

/* ---- events ---- */
const oDefaults = () => ({ Year: String(new Date().getFullYear()) });
function clearOvFilters() {
  O.q = ''; O.f = oDefaults(); O.stage = 'ALL'; O.key = 'recent'; O.dir = -1; O.page = 1; O.hasSaved = false;
  if ($('#oq')) $('#oq').value = '';
  try { localStorage.removeItem(OV_FILTER_KEY); } catch (e) {}
}
$('#oStages').onclick = e => { const b = e.target.closest('button'); if (!b) return; O.stage = b.dataset.s; O.page = 1; saveOvFilters(); renderOv(); };
$('#oq').oninput = e => { O.q = e.target.value; O.page = 1; saveOvFilters(); renderOv(); };
$('#oFilters').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'oClear') { clearOvFilters(); }
  else if (b.id === 'oRefresh') { if (Q.active()) { $('#oMeta').textContent = 'Sync in progress \u2014 refresh after it finishes.'; return; } loadOv(); return; }
  renderOv();
};
$('#oFilters').onchange = e => { const s = e.target.closest('select'); if (!s) return; O.f[s.dataset.k] = s.value; O.page = 1; saveOvFilters(); renderOv(); };
$('#oHead').onclick = e => {
  if (e.target.id === 'oAll') { O.cur.forEach(o => e.target.checked ? O.sel.add(o.ID) : O.sel.delete(o.ID)); renderOv(); return; }
  const k = e.target.closest('th')?.dataset.k; if (!k) return; O.dir = O.key === k ? -O.dir : 1; O.key = k; saveOvFilters(); renderOv();
};
$('#oPager').onclick = e => { const b = e.target.closest('button'); if (b && !b.disabled) { O.page = +b.dataset.p; renderOv(); } };
$('#oSize').onchange = e => { O.size = +e.target.value; O.page = 1; saveOvFilters(); renderOv(); };
$('#oBody').onclick = e => {
  const tr = e.target.closest('tr[data-i]'); if (!tr) return; const o = O.cur[+tr.dataset.i];
  if (O.selMode) { O.sel.has(o.ID) ? O.sel.delete(o.ID) : O.sel.add(o.ID); O.bulk = ''; renderOv(); } else openOv(o);
};
$('#oSelect').onclick = () => { O.selMode = !O.selMode; O.sel.clear(); O.bulk = ''; renderOv(); };
$('#oBulk').onclick = async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.b) { O.bulk = b.dataset.b; renderBulk(); }
  else if (b.id === 'oBNo') { O.bulk = ''; renderBulk(); }
  else if (b.id === 'oBOk') {
    const ids = [...O.sel].filter(id => { const o = O.data.find(x => x.ID === id); return o && stageOf(o) === (O.bulk === 'disable' ? 'Overdue' : 'Disabled'); });
    $('#oBulk').querySelectorAll('button').forEach(x => x.disabled = true); $('#oBMsg').textContent = 'Saving\u2026';
    try { await Q.idle(); const r = await API.post('bulkOverdue', { op: O.bulk, ids }); O.bulk = ''; O.sel.clear(); await loadOv(true); $('#oMeta').textContent = `Done: ${r.done} record(s)` + ((r.skipped || []).length ? `, ${r.skipped.length} skipped` : ''); }
    catch (err) { renderBulk(); ($('#oBMsg') || $('#oMeta')).textContent = err.message === 'cancelled' ? '' : err.message; }
  }
};
$('#oAdd').onclick = openOvAdd;
if ($('#oFilterToggle')) $('#oFilterToggle').onclick = () => {
  const rail = $('#od .split-rail'); if (!rail) return;
  const open = rail.classList.toggle('filters-open');
  $('#oFilterToggle').setAttribute('aria-expanded', String(open));
};
$('#odetail').onclick = e => { if (e.target === $('#odetail')) $('#odetail').close(); };
$('#oadd').onclick = e => { if (e.target === $('#oadd')) $('#oadd').close(); };
$('#oconfirm').onclick = e => { if (e.target === $('#oconfirm')) $('#oconfirm').close(); };
document.addEventListener('pay-changed', () => {
  O.pay = {};
  const dlg = $('#odetail');
  if (dlg && dlg.hasAttribute('open') && O.openId) {
    const cur = O.data.find(x => x.ID === O.openId), box = dlg.querySelector('#oPay');
    if (cur && box) payFetch(cur['Account #']).then(rows => { if (dlg.hasAttribute('open') && O.openId === cur.ID) box.innerHTML = payCard(rows); }).catch(() => {});
  }
});