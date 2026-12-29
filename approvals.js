/* Payment Approvals — Review & approve Auto_Reconnect_Payments and Confirmed_Payments -> GCASH sheet + Supabase */
const AP = {
  raw: [],
  rows: [],
  cur: [],
  tab: 'Pending',
  q: '',
  f: { source: '', provider: '', due: '' },
  sel: new Set(),
  selMode: false,
  page: 1,
  size: 20,
  upd: null,
  started: false,
  busy: false
};

const AP_MONTH_SHORT = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function apActor() {
  try {
    const raw = sessionStorage.getItem('tc_user');
    if (!raw) return 'Admin';
    const u = JSON.parse(raw);
    return (u && (u.name || u.username)) || 'Admin';
  } catch (e) {
    return sessionStorage.getItem('tc_user') || 'Admin';
  }
}

function parseBotDate(rawStr, fallbackTs) {
  const tryParse = s => {
    s = String(s || '').trim();
    if (!s) return null;
    // Strip " at " (e.g. "01 Dec 2026 at 10:17 AM")
    const cleaned = s.replace(/\s+at\s+/i, ' ');
    let m = cleaned.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    m = cleaned.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) return new Date(+m[3], +m[1] - 1, +m[2]);
    // "Dec 28, 2026 ..." or "01 Dec 2026 ..."
    m = cleaned.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/);
    if (m) {
      const mi = AP_MONTH_SHORT.indexOf(m[1].slice(0, 3).toLowerCase());
      if (mi > -1) return new Date(+m[3], mi, +m[2]);
    }
    m = cleaned.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/);
    if (m) {
      const mi = AP_MONTH_SHORT.indexOf(m[2].slice(0, 3).toLowerCase());
      if (mi > -1) return new Date(+m[3], mi, +m[1]);
    }
    const p = Date.parse(cleaned);
    if (!isNaN(p)) { const d = new Date(p); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
    return null;
  };

  let d = tryParse(rawStr);
  let missingDate = false;
  if (!d) {
    missingDate = true;
    d = tryParse(fallbackTs) || new Date();
  }
  const y = d.getFullYear(), mo = d.getMonth() + 1, day = d.getDate();
  return {
    date: d,
    iso: `${y}-${String(mo).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    mdy: `${mo}/${day}/${y}`,
    missingDate
  };
}

function apAllPayments() {
  return ['GCASH', 'POS1', 'POS2'].flatMap(t => P.data[t] || []).filter(x => !isVoidedPay(x));
}

const apNormRef = r => {
  const s = String(r || '').replace(/\s/g, '');
  if (!s) return '';
  return /^\d+$/.test(s) ? (s.replace(/^0+/, '') || '0') : s.toUpperCase();
};

function apBuildRefMap() {
  const map = new Map();
  apAllPayments().forEach(x => {
    const k = apNormRef(x['Reference Number']);
    if (!k) return;
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(x);
  });
  return map;
}

function apDupWhere(hits) {
  if (!hits || !hits.length) return '';
  const x = hits[0];
  const parts = [x.Source, `${x.Month || ''} ${x.Year || ''}`.trim(), x['Account Number'], x.Fullname, x['Received Date']].filter(Boolean);
  return parts.join(' \u00B7 ') + (hits.length > 1 ? ` (+${hits.length - 1} more)` : '');
}

function apDupCardHtml(ref, hits) {
  if (!hits || !hits.length) return '';
  return `<section class="grp ap-dup-card">
    <h3><span class="hic ic-red"><i data-lucide="alert-triangle"></i></span>Duplicate Reference Found in Payments (${esc(ref)})</h3>
    <div class="payh">
      <p class="warn">This Reference Number already exists in Payments. Review where it is recorded below — duplicate posting is blocked.</p>
      <div class="pt-scroll" style="margin-top:10px"><table class="pt">
        <thead><tr><th>Source</th><th>Account</th><th>Fullname</th><th>Period</th><th>Received</th><th>Amount</th><th>Receipt / Timestamp</th></tr></thead>
        <tbody>${hits.map(x => `<tr>
          <td><span class="b sm ${/^gcash$/i.test(x.Source) ? 'blue' : ''}">${esc(x.Source)}</span></td>
          <td class="mono">${esc(x['Account Number'] || '\u2014')}</td>
          <td><b>${esc(x.Fullname || '\u2014')}</b></td>
          <td>${esc(`${x.Month || ''} ${x.Year || ''}`.trim() || '\u2014')}</td>
          <td>${esc(x['Received Date'] || '\u2014')}</td>
          <td><b>${esc(x.Amount || '\u2014')}</b></td>
          <td>${esc(x['Receipt No.'] || x.Timestamp || '\u2014')}</td>
        </tr>`).join('')}</tbody>
      </table></div>
    </div>
  </section>`;
}

function apSuggestPeriod(acct, refDate) {
  const mine = apAllPayments().filter(x => x['Account Number'] === acct && MONTHS.indexOf(x.Month) > -1 && +x.Year > 2000);
  const rdKey = refDate.getFullYear() * 12 + refDate.getMonth();
  let latest = -1;
  mine.forEach(x => {
    const k = (+x.Year) * 12 + MONTHS.indexOf(x.Month);
    if (k > latest) latest = k;
  });
  let targetKey = rdKey;
  if (latest > -1) {
    const nextKey = latest + 1;
    // Use next unpaid month if within 3 months of received date; otherwise use received date's month
    if (Math.abs(nextKey - rdKey) <= 3) targetKey = nextKey;
  }
  const yr = Math.floor(targetKey / 12);
  const mo = MONTHS[targetKey % 12];
  return { month: mo, year: String(yr) };
}

function apDueCycleFor(acct, rawDue, member) {
  let best = null;
  for (const x of apAllPayments()) {
    if (x['Account Number'] === acct && x['Due Date'] && !x._pend) {
      const k = +x.Year * 12 + x._m;
      if (!best || k > best.k || (k === best.k && (x._d > best.d || (x._d === best.d && x._t > best.t)))) {
        best = { k, d: x._d, t: x._t, v: x['Due Date'] };
      }
    }
  }
  if (best) return best.v;
  const d = String((member && member['Due Date']) || rawDue || '').toUpperCase();
  if (d === 'AKINSE' || d.startsWith('15')) return '15th';
  if (d === 'ATRENTA' || d.startsWith('30')) return '30th';
  return '';
}

function apFindMatchingOverdue(acct, month, year) {
  if (typeof O === 'undefined' || !Array.isArray(O.data)) return null;
  return O.data.find(x =>
    x.account_number === acct &&
    x.stage !== 'PAID' &&
    x.billing_month === month &&
    String(x.billing_year) === String(year)
  ) || null;
}

function apQueuedKeys() {
  const set = new Set();
  if (typeof Q !== 'undefined' && Array.isArray(Q.items)) {
    Q.items.forEach(it => {
      if ((it.kind === 'approvePayment' || it.kind === 'rejectPayment') && ['pending', 'syncing'].includes(it.status)) {
        if (it.ctx && it.ctx.apId) set.add(it.ctx.apId);
        if (it.payload) set.add(`${it.payload.sourceTab}|${it.payload.timestamp}|${it.payload.accountNumber}`);
      }
    });
  }
  return set;
}

function apEnrichAll() {
  const refMap = apBuildRefMap();
  const queued = apQueuedKeys();
  const memberByAcct = new Map();
  (S.all || []).forEach(m => memberByAcct.set(String(m['Account Number'] || '').trim(), m));

  // Detect duplicate reference numbers within the bot queue itself
  const botRefCounts = new Map();
  AP.raw.forEach(r => {
    const k = apNormRef(r.referenceNumber);
    if (k) botRefCounts.set(k, (botRefCounts.get(k) || 0) + 1);
  });

  AP.rows = AP.raw.map((r, idx) => {
    const acct = String(r.accountNumber || '').trim();
    const cleanRef = String(r.referenceNumber || '').replace(/\s/g, '');
    const normRef = apNormRef(cleanRef);
    const dupHits = normRef ? (refMap.get(normRef) || []) : [];
    const member = memberByAcct.get(acct) || null;
    const parsed = parseBotDate(r.receivedDate, r.timestamp);
    const numAmt = amt(r.amount);
    const planMatch = member && String(member['Membership Level'] || '').match(/(\d+)\s*$/);
    const planAmt = planMatch ? Number(planMatch[1]) : 0;
    const rawMode = String(r.modeOfPayment || '').trim().toUpperCase();
    const mappedMode = rawMode === 'GCASH' ? 'GCASH' : 'Bank Transfer';
    const dueCycle = apDueCycleFor(acct, r.dueDate, member);
    const suggested = apSuggestPeriod(acct, parsed.date);
    const remark = autoRemark(dueCycle, suggested.month, suggested.year, parsed.date);

    const id = `${r.sourceTab}|${r.rowIndex}|${cleanRef || idx}`;
    const qKey = `${r.sourceTab}|${r.timestamp}|${acct}`;
    const isSyncing = queued.has(id) || queued.has(qKey);

    const rawSt = String(r.approvalStatus || '').trim();
    let status = 'Pending';
    if (isSyncing) status = 'Syncing';
    else if (/^approved$/i.test(rawSt)) status = 'Approved';
    else if (/^rejected$/i.test(rawSt)) status = 'Rejected';
    else if (dupHits.length) status = 'Already Recorded';

    const flags = [];
    if (status === 'Pending') {
      if (!member) flags.push('Account not in Database');
      else if (!['Active', 'Inactive'].includes(member.Status)) flags.push(`Status: ${member.Status}`);
      if (!cleanRef) flags.push('Missing Reference No.');
      if (normRef && (botRefCounts.get(normRef) || 0) > 1) flags.push('Duplicate Ref in Bot Queue');
      if (parsed.missingDate) flags.push('Missing Received Date');
      if (rawMode !== 'GCASH') flags.push('OTHERS \u2192 Bank Transfer');
      if (planAmt && numAmt !== planAmt) flags.push(`Amount ${peso(numAmt)} \u2260 Plan ${peso(planAmt)}`);
      if (/suspected_tampered_receipt/i.test(r.botRemarks || '')) flags.push('Suspected tampered receipt');
      if (/gcash_recipient_mismatch/i.test(r.botRemarks || '')) flags.push('Recipient mismatch');
    }

    const displayName = (member && member['Member Name']) || r.fullname || acct;
    const matchingOv = status === 'Pending' ? apFindMatchingOverdue(acct, suggested.month, suggested.year) : null;

    return {
      ...r,
      id,
      _i: idx,
      _t: ts(r.timestamp),
      _a: numAmt,
      _pend: isSyncing,
      _s: norm([displayName, r.fullname, r.facebookName, acct, cleanRef, r.paymentProvider, r.confirmedBy, apDupWhere(dupHits)].join(' ')),
      cleanRef,
      dupHits,
      dupWhere: apDupWhere(dupHits),
      member,
      displayName,
      planAmt,
      rawMode,
      mappedMode,
      dueCycle,
      receivedIso: parsed.iso,
      receivedMdy: parsed.mdy,
      missingDate: parsed.missingDate,
      suggestedMonth: suggested.month,
      suggestedYear: suggested.year,
      autoRemark: remark,
      status,
      flags,
      isClean: status === 'Pending' && flags.length === 0,
      matchingOv
    };
  });

  // Sort newest first by bot timestamp
  AP.rows.sort((a, b) => (b._t - a._t) || (b._i - a._i));

  // Prune selections that are no longer clean/pending
  const cleanIds = new Set(AP.rows.filter(r => r.isClean).map(r => r.id));
  for (const id of [...AP.sel]) if (!cleanIds.has(id)) AP.sel.delete(id);

  updateApBadge();
}

function updateApBadge() {
  const el = $('#sbApBadge');
  if (!el) return;
  const cnt = AP.rows.filter(r => r.status === 'Pending').length;
  el.textContent = cnt > 99 ? '99+' : String(cnt);
  el.hidden = cnt === 0;
}

async function loadApprovals(quiet, force) {
  AP.started = true;
  if (!quiet || !AP.raw.length) $('#ap').classList.add('loading');
  if (!quiet && $('#apMeta')) $('#apMeta').textContent = '';
  try {
    // Ensure Database + Payments are loaded for accurate cross-checking
    await Promise.all([
      S.all.length ? 0 : loadDB(true),
      ensureAll(false),
      (typeof O !== 'undefined' && !O.started) ? loadOv(true).catch(() => {}) : 0
    ]);
    if (force || !AP.raw.length) {
      const res = await API.get('approvals');
      AP.raw = Array.isArray(res.rows) ? res.rows : [];
      AP.upd = new Date(res.updated || Date.now());
    }
    apEnrichAll();
    fillApFilters();
    renderApprovals();
    if (typeof Q !== 'undefined') Q.render();
    $('#ap').classList.remove('loading');
    return true;
  } catch (e) {
    $('#ap').classList.remove('loading');
    if ($('#apMeta')) $('#apMeta').innerHTML = `<span class="err">Could not load payment approvals (${esc(e.message)}).</span>`;
    return false;
  }
}

function fillApFilters() {
  const providers = [...new Set(AP.rows.map(r => r.paymentProvider).filter(Boolean))].sort();
  const sel = (k, label, list, fmt = v => v) => {
    const cur = AP.f[k] || '';
    return `<label class="fblk"><span class="fl">${label}</span><select data-k="${k}" aria-label="${label}"><option value="">All</option>` +
      list.map(v => `<option value="${esc(v)}"${cur === v ? ' selected' : ''}>${esc(fmt(v))}</option>`).join('') + '</select></label>';
  };
  $('#apFilters').innerHTML =
    sel('source', 'Source Tab', ['Auto_Reconnect_Payments', 'Confirmed_Payments'], v => v === 'Auto_Reconnect_Payments' ? 'Auto Reconnect' : 'Confirmed Payments') +
    sel('provider', 'Payment Provider', providers) +
    sel('due', 'Due Cycle', ['AKINSE', 'ATRENTA'], v => v === 'AKINSE' ? 'AKINSE (15th)' : 'ATRENTA (30th)') +
    '<div class="fbtns"><button id="apClear" class="ghost pill">Clear filters</button><button id="apRefresh" class="ghost pill">Refresh</button></div>';

  const btn = $('#apFilterToggle');
  if (btn) {
    const cnt = Object.values(AP.f).filter(Boolean).length;
    const em = btn.querySelector('.ft-cnt');
    if (em) { em.textContent = String(cnt); em.hidden = !cnt; }
    btn.classList.toggle('has-active', cnt > 0);
  }
}

function apFilteredRows() {
  const q = norm(AP.q.trim());
  return AP.rows.filter(r => {
    if (AP.tab === 'Needs Attention' && !(r.status === 'Pending' && r.flags.length)) return false;
    else if (AP.tab === 'Pending' && !(r.status === 'Pending' || r.status === 'Syncing')) return false;
    else if (AP.tab !== 'All' && AP.tab !== 'Needs Attention' && AP.tab !== 'Pending' && r.status !== AP.tab) return false;
    if (AP.f.source && r.sourceTab !== AP.f.source) return false;
    if (AP.f.provider && r.paymentProvider !== AP.f.provider) return false;
    if (AP.f.due && String(r.dueDate || '').toUpperCase() !== AP.f.due) return false;
    if (q && !r._s.includes(q)) return false;
    return true;
  });
}

function renderApprovals() {
  const pending = AP.rows.filter(r => r.status === 'Pending');
  const clean = pending.filter(r => r.isClean);
  const warn = pending.filter(r => r.flags.length > 0);
  const approved = AP.rows.filter(r => r.status === 'Approved');
  const rejected = AP.rows.filter(r => r.status === 'Rejected');
  const recorded = AP.rows.filter(r => r.status === 'Already Recorded');

  // 4 Liquid Glass KPI cards
  $('#apStats').innerHTML = `
    <div class="st st-pending"><small>Pending Review</small><b>${pending.length.toLocaleString('en-PH')}</b><span class="sub">${peso(pending.reduce((s, r) => s + r._a, 0))} total</span></div>
    <div class="st st-clean"><small>Ready for Bulk Approve</small><b>${clean.length.toLocaleString('en-PH')}</b><span class="sub">Zero warnings \u00B7 Verified</span></div>
    <div class="st st-warn"><small>Needs Attention</small><b>${warn.length.toLocaleString('en-PH')}</b><span class="sub">Missing date / Bank / Mismatch</span></div>
    <div class="st st-done"><small>Approved / Recorded</small><b>${(approved.length + recorded.length).toLocaleString('en-PH')}</b><span class="sub">${approved.length} approved \u00B7 ${recorded.length} already in GCASH</span></div>
  `;

  // Status tabs
  const tabs = [
    ['Pending', 'Pending', pending.length, 't-pending'],
    ['Needs Attention', 'Needs Attention', warn.length, 't-warn'],
    ['Approved', 'Approved', approved.length, 't-approved'],
    ['Already Recorded', 'Already Recorded', recorded.length, ''],
    ['Rejected', 'Rejected', rejected.length, 't-rejected'],
    ['All', 'All', AP.rows.length, '']
  ];
  $('#apTabs').innerHTML = tabs.map(([k, l, c, cls]) =>
    `<button data-t="${k}" class="${AP.tab === k ? 'on ' + cls : ''}">${l} <span>${c.toLocaleString('en-PH')}</span></button>`
  ).join('');

  const rows = apFilteredRows();
  const pages = Math.max(1, Math.ceil(rows.length / AP.size));
  AP.page = Math.min(AP.page, pages);
  AP.cur = rows.slice((AP.page - 1) * AP.size, AP.page * AP.size);

  // Update top Select Ready Rows button state
  const selBtn = $('#apSelectClean');
  if (selBtn) {
    selBtn.innerHTML = AP.selMode
      ? '<i data-lucide="x"></i>Cancel Select'
      : '<i data-lucide="check-check"></i>Select Ready Rows';
    selBtn.classList.toggle('danger', AP.selMode);
  }

  // Bulk bar
  const bulkBar = $('#apBulk');
  if (bulkBar) {
    const n = AP.sel.size;
    bulkBar.hidden = !AP.selMode;
    if (AP.selMode) {
      bulkBar.innerHTML = `<b>${n} row${n === 1 ? '' : 's'} selected</b><span>Clean, verified rows will post to <b>GCASH</b> sheet &amp; sync to <b>Supabase</b>.</span><span class="grow"></span><button type="button" class="ghost sm" id="apBulkClear">Cancel</button><button type="button" class="solid green sm" id="apBulkGo"${!n || AP.busy ? ' disabled' : ''}>${AP.busy ? 'Approving\u2026' : `Bulk Approve (${n})`}</button>`;
    }
  }

  // Table head (checkbox column hidden until Select Ready Rows is active)
  const pageClean = AP.cur.filter(r => r.isClean);
  const allPageChecked = pageClean.length > 0 && pageClean.every(r => AP.sel.has(r.id));
  $('#apHead').innerHTML = `<tr>
    ${AP.selMode ? `<th class="ck" style="width:36px"><input type="checkbox" id="apCkAll" aria-label="Select clean rows on page"${allPageChecked ? ' checked' : ''}${pageClean.length ? '' : ' disabled'}></th>` : ''}
    <th style="width:118px">Source</th>
    <th style="width:112px">Timestamp</th>
    <th style="width:86px">Account</th>
    <th class="l">Member / FB Name</th>
    <th style="width:78px">Due</th>
    <th style="width:112px">Provider</th>
    <th style="width:126px">Reference No.</th>
    <th style="width:104px">Received Date</th>
    <th style="width:112px">Suggested Period</th>
    <th style="width:84px">Amount</th>
    <th style="width:140px">Flags / Status</th>
    <th style="width:94px">Action</th>
  </tr>`;

  const colSpan = AP.selMode ? 13 : 12;
  $('#apBody').innerHTML = AP.cur.length ? AP.cur.map((r, i) => {
    const srcBadge = r.sourceTab === 'Auto_Reconnect_Payments'
      ? '<span class="b sm blue">Auto Reconnect</span>'
      : `<span class="b sm src" title="Confirmed by ${esc(r.confirmedBy || 'Admin')}">Confirmed${r.confirmedBy ? ' \u00B7 ' + esc(r.confirmedBy.replace(/^@/, '').slice(0, 10)) : ''}</span>`;
    const provBadge = `<span class="b sm ${r.mappedMode === 'GCASH' ? 'blue' : 'st-extended'}">${esc(r.paymentProvider || r.rawMode || '\u2014')}</span>` +
      (r.mappedMode !== r.rawMode ? `<span class="ap-sub">\u2192 ${esc(r.mappedMode)}</span>` : '');
    const dupSrc = r.dupHits && r.dupHits.length ? r.dupHits[0].Source : 'Payments';
    const flagHtml = r.status === 'Syncing'
      ? '<span class="b sm blue">Syncing\u2026</span>'
      : r.status === 'Approved'
      ? `<span class="b sm">Approved</span>${r.approvedBy ? `<span class="ap-sub">${esc(r.approvedBy)}</span>` : ''}`
      : r.status === 'Rejected'
      ? `<span class="b sm red">Rejected</span>${r.rejectionReason ? `<span class="ap-sub" title="${esc(r.rejectionReason)}">${esc(r.rejectionReason)}</span>` : ''}`
      : r.status === 'Already Recorded'
      ? `<span class="b sm red" title="${esc(r.dupWhere)}">Duplicate \u00B7 ${esc(dupSrc)}</span><span class="ap-sub ap-dup-loc" title="${esc(r.dupWhere)}">${esc(r.dupWhere)}</span>`
      : r.flags.length
      ? `<div class="ap-flags">${r.flags.map(f => `<span class="b sm st-extended">${esc(f)}</span>`).join('')}</div>`
      : '<span class="b sm">Ready \u00B7 Unique Ref</span>';
    const locked = r.status !== 'Pending' || r._pend;
    const actBtn = !locked
      ? (r.isClean
        ? `<button type="button" class="solid green sm" data-quick="${i}">Approve</button>`
        : `<button type="button" class="ghost sm ap-rev-btn" data-rev="${i}">Review</button>`)
      : `<button type="button" class="ghost sm ap-locked-btn" disabled>${r.status === 'Syncing' ? 'Syncing\u2026' : r.status === 'Approved' ? 'Approved' : r.status === 'Already Recorded' ? 'Recorded' : 'Rejected'}</button>`;
    const rowCls = (r.flags.length && r.status === 'Pending' ? 'ap-warn ' : '') + (r._pend ? 'ap-pend ' : '') + (locked ? 'ap-done' : '');

    return `<tr data-i="${i}" class="${rowCls.trim()}"${locked ? ' data-locked="1"' : ''}>
      ${AP.selMode ? `<td class="ck" data-col="Select">${r.isClean ? `<input type="checkbox" data-ck="${esc(r.id)}"${AP.sel.has(r.id) ? ' checked' : ''}>` : ''}</td>` : ''}
      <td data-col="Source">${srcBadge}</td>
      <td class="mono" data-col="Timestamp">${esc(r.timestamp.slice(5, 16) || r.timestamp)}</td>
      <td class="mono" data-col="Account">${esc(r.accountNumber)}</td>
      <td class="l" data-col="Member" title="${esc(r.displayName)}"><b>${esc(r.displayName)}</b>${r.facebookName ? `<span class="ap-sub">FB: ${esc(r.facebookName)}</span>` : ''}</td>
      <td data-col="Due"><span class="b sm src">${esc(r.dueDate || '\u2014')}</span></td>
      <td data-col="Provider">${provBadge}</td>
      <td class="mono" data-col="Reference No.">${esc(r.cleanRef || '\u2014')}</td>
      <td data-col="Received Date">${r.missingDate ? '<span class="b sm st-extended">Blank</span>' : esc(r.receivedMdy)}</td>
      <td data-col="Period"><b>${esc(r.suggestedMonth.slice(0, 3))} ${esc(r.suggestedYear)}</b>${r.autoRemark ? `<span class="ap-sub">${esc(r.autoRemark)}</span>` : ''}</td>
      <td class="amt" data-col="Amount">${peso(r._a)}</td>
      <td data-col="Status">${flagHtml}</td>
      <td data-col="Action">${actBtn}</td>
    </tr>`;
  }).join('') : `<tr class="empty-row"><td colspan="${colSpan}">No payment approvals match your current filter.</td></tr>`;

  const cntEl = $('#apCount');
  if (cntEl) {
    const nf = x => x.toLocaleString('en-PH');
    cntEl.textContent = rows.length === AP.rows.length
      ? `${nf(rows.length)} bot payment records`
      : `${nf(rows.length)} of ${nf(AP.rows.length)} bot payment records`;
  }

  // Pager
  const p = AP.page, s0 = Math.max(1, Math.min(p - 2, pages - 4)), e0 = Math.min(pages, s0 + 4);
  const m0 = Math.max(1, Math.min(p - 1, pages - 2)), m1 = Math.min(pages, m0 + 2);
  const pb = (l, ico, k, off, on, ex) => `<button class="ghost${on ? ' on' : ''}${ico ? ' pg-nav' : ' pg-num'}${ex ? ' pg-extra' : ''}" data-p="${k}"${off ? ' disabled' : ''}${ico ? ` aria-label="${l} page"` : ''}>${ico ? `<span class="pg-lbl">${l}</span><span class="pg-ico" aria-hidden="true">${ico}</span>` : l}</button>`;
  let ph = pb('First', '\u00AB', 1, p <= 1) + pb('Previous', '\u2039', p - 1, p <= 1);
  for (let i = s0; i <= e0; i++) ph += pb(i, '', i, false, i === p, i < m0 || i > m1);
  $('#apPager').innerHTML = `<div class="pg-bar">${ph}${pb('Next', '\u203A', p + 1, p >= pages)}${pb('Last', '\u00BB', pages, p >= pages)}</div><span class="meta pg-info">Page ${p} of ${pages}</span>`;

  if (window.lucide) lucide.createIcons();
}

function openApprovalReview(r) {
  if (!r || r.status !== 'Pending' || r._pend) return;
  const dlg = $('#apdetail');
  const initials = (r.displayName || 'P').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || 'P';
  const editable = r.status === 'Pending';
  const opt = (list, cur) => list.map(v => `<option${v === cur ? ' selected' : ''}>${esc(v)}</option>`).join('');

  const banner = r.status === 'Approved'
    ? `<p class="warn ok">Approved by <b>${esc(r.approvedBy || 'Admin')}</b>${r.approvedAt ? ' on ' + esc(r.approvedAt) : ''}. Already posted to GCASH sheet &amp; Supabase.</p>`
    : r.status === 'Rejected'
    ? `<p class="warn">Rejected by <b>${esc(r.approvedBy || 'Admin')}</b>${r.approvedAt ? ' on ' + esc(r.approvedAt) : ''}${r.rejectionReason ? ' \u2014 Reason: ' + esc(r.rejectionReason) : ''}.</p>`
    : r.status === 'Already Recorded'
    ? `<p class="warn ok">Reference Number <b>${esc(r.cleanRef)}</b> is already recorded in Payments (GCASH/POS1/POS2). No duplicate action needed.</p>`
    : r.flags.length
    ? `<p class="warn">Review needed before approving: ${esc(r.flags.join(' \u00B7 '))}</p>`
    : `<p class="warn ok">All automated checks passed \u2014 ready to post to GCASH sheet &amp; Supabase.</p>`;

  const payRows = apAllPayments()
    .filter(x => x['Account Number'] === r.accountNumber)
    .map(x => [x.Source, x.Month, x.Year, x['Received Date'], x.Amount, x['Mode of Payment'], x['Reference Number'], x.Remarks]);

  dlg.innerHTML = `
    <div class="mh"><div class="m-hero">
      <div class="m-tile ${r.flags.length ? 't-amber' : 't-blue'}" aria-hidden="true">${esc(initials)}</div>
      <div class="m-id">
        <h2>${esc(r.displayName)}</h2>
        <div class="m-sub">
          <span class="m-acct">${esc(r.accountNumber)}</span>
          <span class="b sm ${r.sourceTab === 'Auto_Reconnect_Payments' ? 'blue' : 'src'}">${r.sourceTab === 'Auto_Reconnect_Payments' ? 'Auto Reconnect' : 'Confirmed by ' + esc(r.confirmedBy || 'Admin')}</span>
          <span class="b sm src">${esc(r.dueDate || '\u2014')}</span>
        </div>
      </div>
      <button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button>
    </div></div>
    <div class="dbody">
      ${banner}
      <div class="addbody">
        <div class="addmain">
          <section class="grp">
            <h3><span class="hic ic-blue"><i data-lucide="file-check"></i></span>Payment to Record (GCASH Tab + Supabase)</h3>
            <div class="form">
              <label>Billing Month<select id="apMonth"${editable ? '' : ' disabled'}>${opt(MONTHS, r.suggestedMonth)}</select></label>
              <label>Billing Year<input id="apYear" type="number" value="${esc(r.suggestedYear)}"${editable ? '' : ' disabled'}></label>
              <label>Received Date<input id="apDate" type="date" value="${esc(r.receivedIso)}"${editable ? '' : ' disabled'}></label>
              <label>Amount (\u20B1)<input id="apAmt" type="number" step="0.01" min="0" value="${r._a}"${editable ? '' : ' disabled'}></label>
              <label>Mode of Payment<select id="apMode"${editable ? '' : ' disabled'}>${opt(['GCASH', 'Bank Transfer'], r.mappedMode)}</select></label>
              <label>Reference Number <b class="req">*</b><input id="apRef" value="${esc(r.cleanRef)}"${editable ? '' : ' disabled'}></label>
              <label>Remarks (auto)<input id="apRem" readonly value="${esc(r.autoRemark)}"></label>
              <label>Facebook Name<input id="apFb" value="${esc(r.facebookName || '')}"${editable ? '' : ' disabled'}></label>
            </div>
          </section>
          <div id="apDupWrap"></div>
          <div id="apOvWrap"></div>
        </div>
        <div class="addside">
          <section class="grp">
            <h3><span class="hic ic-amber"><i data-lucide="bot"></i></span>Bot / Sheet Metadata</h3>
            <dl>
              <dt>Source Tab</dt><dd>${esc(r.sourceTab)}</dd>
              <dt>Provider</dt><dd>${esc(r.paymentProvider || '\u2014')} (raw: ${esc(r.rawMode || '\u2014')})</dd>
              <dt>Bot Timestamp</dt><dd>${esc(r.timestamp || '\u2014')}</dd>
              <dt>Raw Received</dt><dd>${esc(r.receivedDate || '\u2014 (blank in sheet, defaulted to Timestamp)')}</dd>
              <dt>Member Plan</dt><dd>${esc((r.member && r.member['Membership Level']) || '\u2014')}</dd>
              <dt>Bot Remarks</dt><dd style="font-size:12px;color:var(--mute)">${esc(r.botRemarks || '\u2014')}</dd>
            </dl>
          </section>
          <section class="grp">
            <h3><span class="hic ic-green"><i data-lucide="credit-card"></i></span>Member Payment History</h3>
            <div class="payh" id="apPayHist">${typeof payCard === 'function' ? payCard(payRows) : '<p class="hint">No history available.</p>'}</div>
          </section>
        </div>
      </div>
    </div>
    <div class="mf">
      ${editable ? '<button type="button" class="ghost danger" id="apReject">Reject</button>' : ''}
      <span class="ferr" id="apMsg"></span>
      <span class="grow"></span>
      <button type="button" class="ghost" data-x>${editable ? 'Cancel' : 'Close'}</button>
      ${editable ? '<button type="button" class="solid green" id="apApprove">Approve &amp; Post to GCASH + Supabase</button>' : ''}
    </div>`;

  const g = s => dlg.querySelector(s);
  const msg = (t, ok) => { const m = g('#apMsg'); if (m) { m.textContent = t; m.classList.toggle('ok', !!ok); } };

  const renderOvMatch = () => {
    const wrap = g('#apOvWrap');
    if (!wrap || !editable) return;
    const ov = apFindMatchingOverdue(r.accountNumber, g('#apMonth').value, g('#apYear').value.trim());
    if (!ov) { wrap.innerHTML = ''; return; }
    wrap.innerHTML = `<label class="ov-box">
      <input type="checkbox" id="apMarkOv" data-ovid="${esc(ov.id)}">
      <div>
        <b>Matching Unpaid Overdue Found (${esc(ov.billing_month)} ${esc(ov.billing_year)} \u00B7 ${esc(ov.stage)})</b>
        <div class="ov-box-sub">Also mark this Overdue record as <b>Paid</b> upon approval. <b>Skips MikroTik reconnect</b> since the bot already handled reconnection.</div>
      </div>
    </label>`;
  };

  const recompute = () => {
    if (!editable) return;
    const dStr = g('#apDate').value;
    g('#apRem').value = dStr ? autoRemark(r.dueCycle, g('#apMonth').value, g('#apYear').value, new Date(dStr + 'T00:00:00')) : '';
    renderOvMatch();
  };

  const checkRefDup = () => {
    if (!editable) return [];
    const ref = g('#apRef').value.replace(/\s/g, '');
    const normKey = apNormRef(ref);
    const map = apBuildRefMap();
    const hits = normKey ? (map.get(normKey) || []) : [];
    const dupWrap = g('#apDupWrap');
    g('#apRef').classList.toggle('invalid', hits.length > 0);
    if (dupWrap) {
      if (hits.length) {
        dupWrap.innerHTML = apDupCardHtml(ref, hits);
        if (window.lucide) lucide.createIcons();
      } else if (ref) {
        dupWrap.innerHTML = `<p class="warn ok">Duplicate check passed: Reference <b>${esc(ref)}</b> is not yet in GCASH, POS1, or POS2.</p>`;
      } else {
        dupWrap.innerHTML = '';
      }
    }
    if (g('#apApprove')) g('#apApprove').disabled = hits.length > 0;
    if (hits.length) msg(`Duplicate Reference found in ${hits[0].Source} (${apDupWhere(hits)})`);
    else if (/^Duplicate Reference/i.test(g('#apMsg').textContent || '')) msg('');
    return hits;
  };

  if (editable) {
    ['#apMonth', '#apYear', '#apDate'].forEach(s => g(s).oninput = recompute);
    g('#apRef').oninput = checkRefDup;
    renderOvMatch();
    checkRefDup();

    g('#apApprove').onclick = () => {
      const ref = g('#apRef').value.replace(/\s/g, '');
      const amount = g('#apAmt').value;
      const month = g('#apMonth').value;
      const year = g('#apYear').value.trim();
      const rd = mdy(g('#apDate').value);
      const mode = g('#apMode').value;
      const rem = g('#apRem').value;
      const fb = g('#apFb').value.trim();

      if (!ref) { g('#apRef').classList.add('invalid'); g('#apRef').focus(); return msg('Reference Number is required'); }
      const dupHits = checkRefDup();
      if (dupHits.length) return msg(`Duplicate Reference found in ${dupHits[0].Source}: ${apDupWhere(dupHits)}`);
      if (!(+amount > 0)) return msg('Enter a valid Amount');
      if (!month || !year || !rd) return msg('Month, Year and Received Date are required');

      const ovCk = g('#apMarkOv');
      const overdueId = ovCk && ovCk.checked ? ovCk.dataset.ovid : '';

      Q.enqueue({
        kind: 'approvePayment',
        action: 'approvePayment',
        key: 'ap:' + r.sourceTab + '|' + r.timestamp + '|' + r.accountNumber,
        label: `Approve ${r.displayName} \u00B7 ${month} ${year} \u00B7 ${peso(+amount)}`,
        ctx: {
          apId: r.id,
          name: r.displayName,
          due: r.dueCycle,
          level: (r.member && r.member['Membership Level']) || '',
          server: (r.member && r.member.Server) || '',
          status: (r.member && r.member.Status) || 'Active'
        },
        payload: {
          sourceTab: r.sourceTab,
          rowIndex: r.rowIndex,
          timestamp: r.timestamp,
          accountNumber: r.accountNumber,
          referenceNumber: r.referenceNumber,
          account: r.accountNumber,
          approvedBy: apActor(),
          overdueId,
          values: {
            Month: month,
            Year: year,
            'Received Date': rd,
            Amount: amount,
            'Mode of Payment': mode,
            'Reference Number': ref,
            Remarks: rem,
            'Facebook Name': fb
          }
        }
      });
      dlg.close();
    };

    g('#apReject').onclick = () => {
      const reason = prompt('Optional rejection reason (written to the bot sheet):', '');
      if (reason === null) return;
      Q.enqueue({
        kind: 'rejectPayment',
        action: 'rejectPayment',
        key: 'ap:' + r.sourceTab + '|' + r.timestamp + '|' + r.accountNumber,
        label: `Reject ${r.displayName} \u00B7 Ref ${r.cleanRef || '\u2014'}`,
        ctx: { apId: r.id },
        payload: {
          sourceTab: r.sourceTab,
          rowIndex: r.rowIndex,
          timestamp: r.timestamp,
          accountNumber: r.accountNumber,
          referenceNumber: r.referenceNumber,
          approvedBy: apActor(),
          reason: reason.trim()
        }
      });
      dlg.close();
    };
  }

  dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  if (window.lucide) lucide.createIcons();
  dlg.showModal();
}

function runBulkApprove() {
  const picked = AP.rows.filter(r => r.isClean && !r._pend && AP.sel.has(r.id));
  if (!picked.length) return;
  const doRun = () => {
    const actor = apActor();
    picked.forEach(r => {
      Q.enqueue({
        kind: 'approvePayment',
        action: 'approvePayment',
        key: 'ap:' + r.sourceTab + '|' + r.timestamp + '|' + r.accountNumber,
        label: `Approve ${r.displayName} \u00B7 ${r.suggestedMonth} ${r.suggestedYear} \u00B7 ${peso(r._a)}`,
        ctx: {
          apId: r.id,
          name: r.displayName,
          due: r.dueCycle,
          level: (r.member && r.member['Membership Level']) || '',
          server: (r.member && r.member.Server) || '',
          status: (r.member && r.member.Status) || 'Active'
        },
        payload: {
          sourceTab: r.sourceTab,
          rowIndex: r.rowIndex,
          timestamp: r.timestamp,
          accountNumber: r.accountNumber,
          referenceNumber: r.referenceNumber,
          account: r.accountNumber,
          approvedBy: actor,
          overdueId: '',
          values: {
            Month: r.suggestedMonth,
            Year: r.suggestedYear,
            'Received Date': r.receivedMdy,
            Amount: String(r._a),
            'Mode of Payment': r.mappedMode,
            'Reference Number': r.cleanRef,
            Remarks: r.autoRemark,
            'Facebook Name': r.facebookName || ''
          }
        }
      });
    });
    AP.sel.clear();
    AP.selMode = false;
    renderApprovals();
    if ($('#apMeta')) $('#apMeta').textContent = `Queued ${picked.length} payment${picked.length > 1 ? 's' : ''} in Sync \u2014 check Sync Status top-right for live progress.`;
  };

  if (typeof confirmBox === 'function') {
    confirmBox({
      title: `Bulk approve ${picked.length} payment${picked.length > 1 ? 's' : ''}?`,
      body: `This will queue <b>${picked.length}</b> verified payment${picked.length > 1 ? 's' : ''} in Sync, posting each to the <b>GCASH</b> sheet &amp; <b>Supabase</b> one-by-one with live progress (no timeout).`,
      ok: `Approve ${picked.length}`,
      run: doRun
    });
  } else {
    if (confirm(`Queue ${picked.length} verified payments for approval to GCASH + Supabase?`)) doRun();
  }
}

/* ---- Event wiring ---- */
if ($('#apTabs')) $('#apTabs').onclick = e => {
  const b = e.target.closest('button[data-t]'); if (!b) return;
  AP.tab = b.dataset.t; AP.page = 1; renderApprovals();
};
if ($('#apq')) $('#apq').oninput = e => {
  AP.q = e.target.value; AP.page = 1; renderApprovals();
};
if ($('#apFilters')) {
  $('#apFilters').onchange = e => {
    const s = e.target.closest('select'); if (!s) return;
    AP.f[s.dataset.k] = s.value; AP.page = 1; fillApFilters(); renderApprovals();
  };
  $('#apFilters').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'apClear') {
      AP.q = ''; AP.f = { source: '', provider: '', due: '' }; AP.page = 1;
      if ($('#apq')) $('#apq').value = '';
      fillApFilters(); renderApprovals();
    } else if (b.id === 'apRefresh') {
      loadApprovals(false, true);
    }
  };
}
if ($('#apSize')) $('#apSize').onchange = e => { AP.size = +e.target.value; AP.page = 1; renderApprovals(); };
if ($('#apPager')) $('#apPager').onclick = e => { const b = e.target.closest('button[data-p]'); if (b && !b.disabled) { AP.page = +b.dataset.p; renderApprovals(); } };
if ($('#apHead')) $('#apHead').onchange = e => {
  if (e.target && e.target.id === 'apCkAll') {
    const pageClean = AP.cur.filter(r => r.isClean);
    if (e.target.checked) pageClean.forEach(r => AP.sel.add(r.id));
    else pageClean.forEach(r => AP.sel.delete(r.id));
    renderApprovals();
  }
};
function quickApproveRow(r) {
  if (!r || !r.isClean || r._pend) return openApprovalReview(r);
  const dupHits = apBuildRefMap().get(apNormRef(r.cleanRef)) || [];
  if (dupHits.length) return openApprovalReview(r);
  Q.enqueue({
    kind: 'approvePayment',
    action: 'approvePayment',
    key: 'ap:' + r.sourceTab + '|' + r.timestamp + '|' + r.accountNumber,
    label: `Approve ${r.displayName} \u00B7 ${r.suggestedMonth} ${r.suggestedYear} \u00B7 ${peso(r._a)}`,
    ctx: {
      apId: r.id,
      name: r.displayName,
      due: r.dueCycle,
      level: (r.member && r.member['Membership Level']) || '',
      server: (r.member && r.member.Server) || '',
      status: (r.member && r.member.Status) || 'Active'
    },
    payload: {
      sourceTab: r.sourceTab,
      rowIndex: r.rowIndex,
      timestamp: r.timestamp,
      accountNumber: r.accountNumber,
      referenceNumber: r.referenceNumber,
      account: r.accountNumber,
      approvedBy: apActor(),
      overdueId: '',
      values: {
        Month: r.suggestedMonth,
        Year: r.suggestedYear,
        'Received Date': r.receivedMdy,
        Amount: String(r._a),
        'Mode of Payment': r.mappedMode,
        'Reference Number': r.cleanRef,
        Remarks: r.autoRemark,
        'Facebook Name': r.facebookName || ''
      }
    }
  });
}

if ($('#apBody')) $('#apBody').onclick = e => {
  const ck = e.target.closest('input[data-ck]');
  if (ck) { ck.checked ? AP.sel.add(ck.dataset.ck) : AP.sel.delete(ck.dataset.ck); renderApprovals(); return; }
  const qbtn = e.target.closest('button[data-quick]');
  if (qbtn) { const r = AP.cur[+qbtn.dataset.quick]; if (r && r.status === 'Pending' && !r._pend) quickApproveRow(r); return; }
  const btn = e.target.closest('button[data-rev]');
  if (btn) { const r = AP.cur[+btn.dataset.rev]; if (r && r.status === 'Pending' && !r._pend) openApprovalReview(r); return; }
  const tr = e.target.closest('tr[data-i]');
  if (tr && !tr.dataset.locked) { const r = AP.cur[+tr.dataset.i]; if (r && r.status === 'Pending' && !r._pend) openApprovalReview(r); }
};
if ($('#apBulk')) $('#apBulk').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'apBulkClear') { AP.sel.clear(); AP.selMode = false; renderApprovals(); }
  else if (b.id === 'apBulkGo') runBulkApprove();
};
if ($('#apSelectClean')) $('#apSelectClean').onclick = () => {
  if (AP.selMode) {
    AP.selMode = false;
    AP.sel.clear();
  } else {
    AP.selMode = true;
    AP.rows.filter(r => r.isClean && !r._pend).forEach(r => AP.sel.add(r.id));
  }
  renderApprovals();
};
if ($('#apRefreshTop')) $('#apRefreshTop').onclick = () => loadApprovals(false, true);
if ($('#apFilterToggle')) $('#apFilterToggle').onclick = () => {
  const rail = $('#ap .split-rail'); if (!rail) return;
  const open = rail.classList.toggle('filters-open');
  $('#apFilterToggle').setAttribute('aria-expanded', String(open));
};
if ($('#apdetail')) $('#apdetail').onclick = e => { if (e.target === $('#apdetail')) $('#apdetail').close(); };

document.addEventListener('pay-changed', () => {
  if (AP.raw.length) { apEnrichAll(); if (AP.started) renderApprovals(); }
});
document.addEventListener('ov-changed', () => {
  if (AP.raw.length) { apEnrichAll(); if (AP.started) renderApprovals(); }
});
