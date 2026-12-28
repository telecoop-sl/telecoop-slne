const C = {
  data: {},
  upd: null,
  f: {
    schedule: 'Akinse',
    year: String(new Date().getFullYear()),
    dueMonth: new Date().getMonth()
  },
  started: false,
  yearInit: false,
};

const C_SCHEDULES = [
  { key: 'Akinse', label: 'Akinse' },
  { key: 'Akinse - GP', label: 'Akinse - GP' },
  { key: 'Atrenta', label: 'Atrenta' },
  { key: 'Atrenta GP', label: 'Atrenta GP' }
];

function cDefaultDay(schedKey) {
  if (schedKey === 'Akinse') return 16;
  if (schedKey === 'Akinse - GP') return 20;
  if (schedKey === 'Atrenta') return 1;
  if (schedKey === 'Atrenta GP') return 5;
  return 16;
}

function cIsGracePeriod(schedKey) {
  return schedKey === 'Akinse - GP' || schedKey === 'Atrenta GP';
}

const C_STORAGE_KEY = 'telecoop_collection_days';
const SAL_STORAGE_KEY = 'telecoop_salary_employees';
const EXP_STORAGE_KEY = 'telecoop_collection_expenses';
const SUM_STORAGE_KEY = 'telecoop_collection_overrides';

function expScopeKey(sched, year, dueMonth) {
  return `${sched}|${year}|${dueMonth}`;
}

function expGetAll() {
  try { return JSON.parse(localStorage.getItem(EXP_STORAGE_KEY) || '{}'); } catch (e) { return {}; }
}

function expGetList(sched, year, dueMonth) {
  const all = expGetAll();
  const list = all[expScopeKey(sched, year, dueMonth)];
  return Array.isArray(list) ? list : [];
}

function expSaveList(sched, year, dueMonth, list) {
  const all = expGetAll();
  all[expScopeKey(sched, year, dueMonth)] = list;
  try { localStorage.setItem(EXP_STORAGE_KEY, JSON.stringify(all)); } catch (e) {}
}

function sumGetOverrides() {
  try { return JSON.parse(localStorage.getItem(SUM_STORAGE_KEY) || '{}'); } catch (e) { return {}; }
}

function sumGetOverride(sched, year, dueMonth) {
  const all = sumGetOverrides();
  const v = all[expScopeKey(sched, year, dueMonth)];
  return (v === null || v === undefined || v === '') ? null : Number(v);
}

function sumSaveOverride(sched, year, dueMonth, amount) {
  const all = sumGetOverrides();
  const k = expScopeKey(sched, year, dueMonth);
  if (amount === null || amount === undefined || amount === '') delete all[k];
  else all[k] = Number(amount);
  try { localStorage.setItem(SUM_STORAGE_KEY, JSON.stringify(all)); } catch (e) {}
}

const cPos1Valid = () => (C.data.POS1 || []).filter(r => !(typeof isVoidedPos1 === 'function' ? isVoidedPos1(r) : /\bvoided\b/i.test(String(r.Remarks || ''))));

function cMonthCollection(monthIdx) {
  const pos1Rows = cPos1Valid();
  const target = cGetTarget(C.f.schedule, C.f.year, monthIdx);
  return pos1Rows
    .filter(r => {
      if (!r['Received Date']) return false;
      const dt = mdDate(r['Received Date']);
      return dt && dt.y === target.year && dt.m === target.monthIdx && dt.d === target.day;
    })
    .reduce((sum, r) => sum + (r._a || amt(r.Amount)), 0);
}

function cGetStoredDays() {
  try {
    return JSON.parse(localStorage.getItem(C_STORAGE_KEY) || '{}');
  } catch (e) {
    return {};
  }
}

function cSaveTarget(schedKey, year, monthIdx, target) {
  const all = cGetStoredDays();
  const k = `${schedKey}|${year}|${monthIdx}`;
  if (!target) delete all[k];
  else all[k] = target;
  try { localStorage.setItem(C_STORAGE_KEY, JSON.stringify(all)); } catch (e) {}
}

function cGetTarget(schedKey, year, monthIdx) {
  const all = cGetStoredDays();
  const k = `${schedKey}|${year}|${monthIdx}`;
  const stored = all[k];
  const defDay = cDefaultDay(schedKey);
  if (stored) {
    if (typeof stored === 'object') {
      return {
        year: Number(stored.year || year),
        monthIdx: Number(stored.monthIdx !== undefined ? stored.monthIdx : monthIdx),
        day: Number(stored.day || defDay),
        custom: true
      };
    }
    return {
      year: Number(year),
      monthIdx: Number(monthIdx),
      day: Number(stored),
      custom: true
    };
  }
  return {
    year: Number(year),
    monthIdx: Number(monthIdx),
    day: defDay,
    custom: false
  };
}

function cResetAllDays(schedKey, year) {
  const all = cGetStoredDays(), prefix = `${schedKey}|${year}|`;
  Object.keys(all).forEach(k => { if (k.startsWith(prefix)) delete all[k]; });
  try { localStorage.setItem(C_STORAGE_KEY, JSON.stringify(all)); } catch (e) {}
}

/* Salary Management */
function salGetEmployees() {
  try {
    const list = JSON.parse(localStorage.getItem(SAL_STORAGE_KEY));
    if (Array.isArray(list) && list.length) return list;
  } catch (e) {}
  return [
    { id: '1', name: 'Eron', salary: 0, singil: 0, advances: 0 },
    { id: '2', name: 'Staff 1', salary: 0, singil: 300, advances: 0 }
  ];
}

function salSaveEmployees(list) {
  try { localStorage.setItem(SAL_STORAGE_KEY, JSON.stringify(list)); } catch (e) {}
}

function syncColFromPos1() {
  if (typeof P === 'undefined' || !P.data || !P.data.POS1) return false;
  C.started = true;
  C.data.POS1 = P.data.POS1;
  C.upd = P.upd || new Date();
  const rows = cPos1Valid();
  if (!C.yearInit && rows.length) {
    C.yearInit = true;
    if (!rows.some(o => String(o.Year) === C.f.year)) {
      const y = [...new Set(rows.map(o => String(o.Year)))].filter(Boolean).sort().pop();
      if (y) C.f.year = y;
    }
  }
  renderColFilters();
  renderCol();
  renderSal();
  renderSum();
  $('#col').classList.remove('loading');
  if (typeof Q !== 'undefined') Q.render();
  return true;
}

async function loadCol(quiet, force) {
  C.started = true;
  if (!quiet || !(C.data.POS1 && C.data.POS1.length)) $('#col').classList.add('loading');
  if (!quiet) $('#cMeta').textContent = '';
  try {
    let fetched = false;
    if (!force && typeof P !== 'undefined' && P.data && P.data.POS1 && P.data.POS1.length) {
      C.data.POS1 = P.data.POS1;
    } else {
      const r = await API.get('payments', '&tab=POS1');
      const rows = r.rows.map((a, i) => {
        const o = {};
        r.cols.forEach((c, j) => o[c] = a[j]);
        return fin(o, 'POS1', i);
      });
      C.data.POS1 = rows;
      if (typeof P !== 'undefined') { P.data.POS1 = rows; P.upd = new Date(); }
      fetched = true;
    }
    C.upd = new Date();
    syncColFromPos1();
    if (fetched) document.dispatchEvent(new Event('pay-changed'));
  } catch (e) {
    $('#cMeta').innerHTML = `<span class="err">Could not load POS1 collection data (${esc(e.message)}).</span>`;
  }
  $('#col').classList.remove('loading');
}

function renderColFilters() {
  const pos1Rows = cPos1Valid();
  const curY = String(new Date().getFullYear());
  const rowYears = pos1Rows.map(o => String(o.Year)).filter(Boolean);
  const years = [...new Set([curY, ...rowYears])].sort().reverse();

  const schedOpts = C_SCHEDULES.map(s =>
    `<option value="${esc(s.key)}"${C.f.schedule === s.key ? ' selected' : ''}>${esc(s.label)}</option>`
  ).join('');

  const yearOpts = years.map(y =>
    `<option value="${esc(y)}"${C.f.year === y ? ' selected' : ''}>${esc(y)}</option>`
  ).join('');

  $('#cFilters').innerHTML =
    `<div class="fblk"><span class="fl">Collection Schedule :</span><select id="cSchedule" aria-label="Collection Schedule">${schedOpts}</select></div>` +
    `<div class="fblk"><span class="fl">Year :</span><select id="cYear" aria-label="Year">${yearOpts}</select></div>` +
    `<div class="fbtns"><button id="cClear" class="ghost pill">Reset days</button><button id="cRefresh" class="ghost pill">Refresh</button></div>`;
}

function renderCol() {
  const pos1Rows = cPos1Valid();
  const schedKey = C.f.schedule;
  const yearStr = C.f.year;

  const titleEl = $('#cTableTitle');
  if (titleEl) titleEl.textContent = `Collections for ${schedKey}`;

  const monthRows = MONTHS.map((monthName, mi) => {
    const target = cGetTarget(schedKey, yearStr, mi);
    const isCustom = target.custom;

    const collected = pos1Rows
      .filter(r => {
        if (!r['Received Date']) return false;
        const dt = mdDate(r['Received Date']);
        return dt && dt.y === target.year && dt.m === target.monthIdx && dt.d === target.day;
      })
      .reduce((sum, r) => sum + (r._a || amt(r.Amount)), 0);

    const dayLabel = isCustom && target.monthIdx !== mi
      ? `${MONTHS[target.monthIdx].slice(0, 3)} ${target.day}`
      : String(target.day);

    return {
      month: monthName,
      monthIdx: mi,
      target,
      dayLabel,
      isCustom,
      total: collected
    };
  });

  $('#cBody').innerHTML = monthRows.map(row => {
    const dayPill = `<button class="col-day-btn${row.isCustom ? ' custom' : ''}" data-mi="${row.monthIdx}" title="Click to change collection date">` +
      `<span>${row.dayLabel}</span>` +
      `<i data-lucide="calendar"></i>` +
      `</button>`;

    return `<tr data-mi="${row.monthIdx}" title="Click row to view payments for this day">` +
      `<td class="col-month"><b>${esc(row.month)}</b></td>` +
      `<td style="text-align:center">${dayPill}</td>` +
      `<td class="col-amt">${peso(row.total)}</td>` +
      `</tr>`;
  }).join('');

  if (window.lucide) lucide.createIcons();
}

function openColEdit(monthIdx) {
  const mi = Number(monthIdx);
  const monthName = MONTHS[mi];
  const schedKey = C.f.schedule;
  const yearStr = C.f.year;
  const curTarget = cGetTarget(schedKey, yearStr, mi);
  const defDay = cDefaultDay(schedKey);

  const mOpts = MONTHS.map((m, idx) =>
    `<option value="${idx}"${idx === curTarget.monthIdx ? ' selected' : ''}>${esc(m)}</option>`
  ).join('');

  const curYearNum = Number(yearStr);
  const yOpts = [curYearNum - 1, curYearNum, curYearNum + 1].map(y =>
    `<option value="${y}"${y === curTarget.year ? ' selected' : ''}>${y}</option>`
  ).join('');

  const dlg = $('#cedit');
  dlg.innerHTML = `<div class="mh"><div class="m-hero"><span class="m-tile t-green" aria-hidden="true"><i data-lucide="calendar"></i></span><div class="m-id"><h2>Edit Collection Date</h2><div class="m-sub">${esc(monthName)} ${esc(yearStr)} \u00B7 ${esc(schedKey)}</div></div><button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button></div></div>` +
    `<div class="dbody">` +
    `<section class="grp"><h3><span class="hic ic-green"><i data-lucide="calendar-days"></i></span>Schedule Override</h3>` +
    `<div class="form" style="grid-template-columns:1fr 1fr;gap:12px">` +
    `<p class="hint">Adjust collection date for <b>${esc(monthName)} ${esc(yearStr)}</b> (${esc(schedKey)}). Default is day <b>${defDay}</b>.</p>` +
    `<label>Month<select id="ceMonth">${mOpts}</select></label>` +
    `<label>Year<select id="ceYear">${yOpts}</select></label>` +
    `<label style="grid-column:1/-1">Day of Month (1 - 31)` +
    `<input id="ceDay" type="number" min="1" max="31" placeholder="Enter day (e.g. ${curTarget.day})" autofocus required>` +
    `</label>` +
    `</div></section>` +
    `</div>` +
    `<div class="mf"><button type="button" class="ghost" id="ceReset">Reset (${defDay})</button><span class="grow"></span><button type="button" class="ghost" data-x>Cancel</button><button type="button" class="solid" id="ceSave">Save Date</button></div>`;
  if (window.lucide) lucide.createIcons();

  dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());

  const inp = dlg.querySelector('#ceDay');
  const selM = dlg.querySelector('#ceMonth');
  const selY = dlg.querySelector('#ceYear');

  const save = () => {
    let dayVal = Number(inp.value);
    if (!dayVal) dayVal = curTarget.day;
    if (dayVal < 1 || dayVal > 31) { inp.focus(); return; }

    const targetM = Number(selM.value);
    const targetY = Number(selY.value);

    if (dayVal === defDay && targetM === mi && targetY === Number(yearStr)) {
      cSaveTarget(schedKey, yearStr, mi, null);
    } else {
      cSaveTarget(schedKey, yearStr, mi, { year: targetY, monthIdx: targetM, day: dayVal });
    }
    dlg.close();
    renderCol();
    renderSum();
  };

  dlg.querySelector('#ceSave').onclick = save;
  dlg.querySelector('#ceReset').onclick = () => {
    cSaveTarget(schedKey, yearStr, mi, null);
    dlg.close();
    renderCol();
    renderSum();
  };
  inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); save(); } };

  dlg.showModal();
}

$('#cFilters').onchange = e => {
  const sched = $('#cSchedule');
  const yr = $('#cYear');
  if (sched && sched.value) C.f.schedule = sched.value;
  if (yr && yr.value) C.f.year = yr.value;
  renderCol();
  renderSum();
};

$('#cFilters').onclick = e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'cClear') {
    cResetAllDays(C.f.schedule, C.f.year);
    renderCol();
    renderSum();
  } else if (b.id === 'cRefresh') {
    if (typeof Q !== 'undefined' && Q.active && Q.active()) {
      $('#cMeta').textContent = 'Sync in progress \u2014 refresh after it finishes.';
      return;
    }
    loadCol(false, true);
  }
};
document.addEventListener('pay-changed', () => {
  if (typeof P !== 'undefined' && P.data && P.data.POS1 && P.data.POS1.length) syncColFromPos1();
});

function renderSal() {
  const emps = salGetEmployees();
  const tb = $('#salBody');
  if (!tb) return;
  if (!emps.length) {
    tb.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:16px;color:var(--mute)">No employees added yet. Click "+ Add Employee".</td></tr>';
    return;
  }
  tb.innerHTML = emps.map(emp => {
    const s = Number(emp.salary) || 0;
    const singil = Number(emp.singil) || 0;
    const adv = Number(emp.advances) || 0;
    const rem = (s + singil) - adv;
    return `<tr class="sal-row" data-id="${esc(emp.id)}" title="Click to edit employee salary">` +
      `<td class="emp-name"><b>${esc(emp.name)}</b></td>` +
      `<td class="amt">${peso(s)}</td>` +
      `<td class="amt">${peso(singil)}</td>` +
      `<td class="amt">${peso(adv)}</td>` +
      `<td class="rem">${peso(rem)}</td>` +
      `</tr>`;
  }).join('');
}


function openColPayments(monthIdx) {
  const mi = Number(monthIdx);
  const monthName = MONTHS[mi];
  const schedKey = C.f.schedule;
  const yearStr = C.f.year;
  const target = cGetTarget(schedKey, yearStr, mi);

  const pos1Rows = cPos1Valid();
  const matched = pos1Rows.filter(r => {
    if (!r['Received Date']) return false;
    const dt = mdDate(r['Received Date']);
    return dt && dt.y === target.year && dt.m === target.monthIdx && dt.d === target.day;
  });

  const totalSum = matched.reduce((s, r) => s + (r._a || amt(r.Amount)), 0);
  const dlg = $('#cdetail');

  const rowsHtml = matched.length ? matched.map((r, i) => {
    const rcpt = r['Receipt No.'] || '—';
    const acct = r['Account Number'] || '—';
    const name = r.Fullname || '—';
    const time = r.Timestamp ? r.Timestamp.split(' ')[1] || r.Timestamp : '—';
    const a = peso(r._a || amt(r.Amount));
    const rem = r.Remarks ? `<span class="b sm">${esc(r.Remarks)}</span>` : '—';
    return `<tr>` +
      `<td>${i + 1}</td>` +
      `<td><b>${esc(rcpt)}</b></td>` +
      `<td>${esc(acct)}</td>` +
      `<td><b>${esc(name)}</b></td>` +
      `<td class="amt">${a}</td>` +
      `<td>${rem}</td>` +
      `<td><small style="color:var(--mute)">${esc(time)}</small></td>` +
      `</tr>`;
  }).join('') : `<tr><td colspan="7" style="text-align:center;padding:24px 16px;color:var(--mute)">No POS1 payments recorded for this date.</td></tr>`;

  const dateSub = target.custom && (target.monthIdx !== mi || target.year !== Number(yearStr))
    ? `${MONTHS[target.monthIdx]} ${target.day}, ${target.year} (for ${monthName} ${yearStr}) · ${schedKey} · POS1`
    : `${MONTHS[target.monthIdx]} ${target.day}, ${target.year} · ${schedKey} · POS1`;

  dlg.innerHTML = `<div class="mh"><div class="m-hero">` +
    `<span class="m-tile t-green" aria-hidden="true"><i data-lucide="receipt"></i></span>` +
    `<div class="m-id"><h2>Collection Payments</h2>` +
    `<div class="m-sub">${esc(dateSub)}</div></div>` +
    `<button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button>` +
    `</div>` +
    `<div class="cdet-chips">` +
    `<span class="cdet-chip">Records <b>${matched.length}</b></span>` +
    `<span class="cdet-chip tot">Total <b>${peso(totalSum)}</b></span>` +
    `${target.custom ? '<span class="b sm st-extended">Moved Date</span>' : ''}` +
    `</div>` +
    `</div>` +
    `<div class="dbody">` +
    `<div class="m-tbl-card"><div class="m-tbl-scroll">` +
    `<table class="cbreak-table">` +
    `<thead><tr>` +
    `<th style="width:36px">#</th>` +
    `<th>Receipt No.</th>` +
    `<th>Account #</th>` +
    `<th>Fullname</th>` +
    `<th style="text-align:right">Amount</th>` +
    `<th>Remarks</th>` +
    `<th>Time</th>` +
    `</tr></thead>` +
    `<tbody>${rowsHtml}</tbody>` +
    `</table>` +
    `</div></div>` +
    `</div>`;

  if (window.lucide) lucide.createIcons();
  dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  dlg.showModal();
}

$('#cBody').onclick = e => {
  const btn = e.target.closest('.col-day-btn');
  if (btn) {
    e.stopPropagation();
    openColEdit(btn.dataset.mi);
    return;
  }
  const tr = e.target.closest('tr[data-mi]');
  if (tr) {
    openColPayments(tr.dataset.mi);
  }
};

$('#cdetail').onclick = e => {
  if (e.target === $('#cdetail')) $('#cdetail').close();
};

$('#cedit').onclick = e => {
  if (e.target === $('#cedit')) $('#cedit').close();
};

function openEmpModal(empId) {
  const emps = salGetEmployees();
  const emp = emps.find(x => x.id === empId);
  const isEdit = !!emp;
  const dlg = $('#cemp');
  dlg.innerHTML = `<div class="mh"><div class="m-hero">` +
    `<span class="m-tile t-green" aria-hidden="true"><i data-lucide="${isEdit ? 'user-pen' : 'user-plus'}"></i></span>` +
    `<div class="m-id"><h2>${isEdit ? 'Edit Employee Salary' : 'Add Employee'}</h2>` +
    `<div class="m-sub">${isEdit ? esc(emp.name) : 'Staff compensation details'}</div></div>` +
    `<button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button>` +
    `</div></div>` +
    `<div class="dbody">` +
    `<section class="grp"><h3><span class="hic ic-green"><i data-lucide="user"></i></span>Compensation Details</h3>` +
    `<div class="form" style="grid-template-columns:1fr;gap:12px">` +
    `<label>Employee Name<input id="seName" type="text" value="${isEdit ? esc(emp.name) : ''}" placeholder="e.g. Juan Dela Cruz" required ${isEdit ? '' : 'autofocus'}></label>` +
    `<label>Salary<input id="seSal" type="number" step="0.01" min="0" value="${isEdit ? (emp.salary || '') : ''}" placeholder="0.00"></label>` +
    `<label>Singil Salary (default 300, 0 for Eron)<input id="seSingil" type="number" step="0.01" min="0" value="${isEdit ? emp.singil : ''}" placeholder="300"></label>` +
    `<label>Advances<input id="seAdv" type="number" step="0.01" min="0" value="${isEdit ? (emp.advances || '') : ''}" placeholder="0.00"></label>` +
    `</div></section>` +
    `</div>` +
    `<div class="mf">${isEdit ? '<button type="button" class="ghost danger" id="seDel">Delete</button>' : ''}<span class="grow"></span><button type="button" class="ghost" data-x>Cancel</button><button type="button" class="solid" id="seSave">Save Employee</button></div>`;
  if (window.lucide) lucide.createIcons();

  dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  const inpName = dlg.querySelector('#seName'), inpSingil = dlg.querySelector('#seSingil');
  inpName.oninput = () => {
    if (!isEdit && !inpSingil.value) {
      if (/^eron$/i.test(inpName.value.trim())) inpSingil.placeholder = '0';
      else inpSingil.placeholder = '300';
    }
  };
  dlg.querySelector('#seSave').onclick = () => {
    const name = inpName.value.trim();
    if (!name) { inpName.focus(); return; }
    const salVal = Number(dlg.querySelector('#seSal').value) || 0;
    const advVal = Number(dlg.querySelector('#seAdv').value) || 0;
    let singilVal = dlg.querySelector('#seSingil').value;
    if (singilVal === '' || singilVal === null || singilVal === undefined) {
      singilVal = /^eron$/i.test(name) ? 0 : 300;
    } else {
      singilVal = Number(singilVal) || 0;
    }
    if (isEdit) {
      emp.name = name; emp.salary = salVal; emp.singil = singilVal; emp.advances = advVal;
    } else {
      emps.push({ id: String(Date.now()), name, salary: salVal, singil: singilVal, advances: advVal });
    }
    salSaveEmployees(emps);
    dlg.close();
    renderSal();
    renderSum();
  };
  const delBtn = dlg.querySelector('#seDel');
  if (delBtn) {
    delBtn.onclick = () => {
      salSaveEmployees(emps.filter(x => x.id !== empId));
      dlg.close();
      renderSal();
      renderSum();
    };
  }
  dlg.showModal();
}

document.addEventListener('click', e => {
  const addBtn = e.target.closest('#cAddEmp');
  if (addBtn) { openEmpModal(null); return; }
  const tr = e.target.closest('#salTable tr.sal-row');
  if (tr && tr.dataset.id) { openEmpModal(tr.dataset.id); }
});

$('#cemp').onclick = e => { if (e.target === $('#cemp')) $('#cemp').close(); };


document.addEventListener('pay-changed', () => {
  if (C.started && !$('#col').hidden) {
    if (typeof P !== 'undefined' && P.data && P.data.POS1) {
      C.data.POS1 = P.data.POS1;
    }
    renderCol();
    renderSum();
  }
});

/* Additional Expenses (shown inside Overall Computation) */
function openExpModal(expId) {
  const list = expGetList(C.f.schedule, C.f.year, C.f.dueMonth);
  const item = list.find(x => x.id === expId);
  const isEdit = !!item;
  const dlg = $('#cexp');
  const dueLabel = `${MONTHS[C.f.dueMonth]} ${C.f.year} · ${C.f.schedule}`;
  dlg.innerHTML = `<div class="mh"><div class="m-hero">` +
    `<span class="m-tile t-green" aria-hidden="true"><i data-lucide="wallet"></i></span>` +
    `<div class="m-id"><h2>${isEdit ? 'Edit Expense' : 'Add Expense'}</h2>` +
    `<div class="m-sub">${esc(dueLabel)}</div></div>` +
    `<button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button>` +
    `</div></div>` +
    `<div class="dbody">` +
    `<section class="grp"><h3><span class="hic ic-green"><i data-lucide="receipt"></i></span>Expense Details</h3>` +
    `<div class="form" style="grid-template-columns:1fr;gap:12px">` +
    `<label>Expense<input id="xeName" type="text" value="${isEdit ? esc(item.name) : ''}" placeholder="e.g. Office supplies" required autofocus></label>` +
    `<label>Amount<input id="xeAmt" type="number" step="0.01" min="0" value="${isEdit ? (item.amount || '') : ''}" placeholder="0.00"></label>` +
    `</div></section></div>` +
    `<div class="mf">${isEdit ? '<button type="button" class="ghost danger" id="xeDel">Delete</button>' : ''}<span class="grow"></span><button type="button" class="ghost" data-x>Cancel</button><button type="button" class="solid" id="xeSave">Save Expense</button></div>`;
  if (window.lucide) lucide.createIcons();

  dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  dlg.querySelector('#xeSave').onclick = () => {
    const name = dlg.querySelector('#xeName').value.trim();
    if (!name) { dlg.querySelector('#xeName').focus(); return; }
    const amount = Number(dlg.querySelector('#xeAmt').value) || 0;
    if (isEdit) { item.name = name; item.amount = amount; }
    else list.push({ id: String(Date.now()), name, amount });
    expSaveList(C.f.schedule, C.f.year, C.f.dueMonth, list);
    dlg.close();
    renderSum();
  };
  const delBtn = dlg.querySelector('#xeDel');
  if (delBtn) {
    delBtn.onclick = () => {
      expSaveList(C.f.schedule, C.f.year, C.f.dueMonth, list.filter(x => x.id !== expId));
      dlg.close();
      renderSum();
    };
  }
  dlg.showModal();
}

/* Overall Computation */
function openSumEdit() {
  const due = Number(C.f.dueMonth) || 0;
  const lookup = cMonthCollection(due);
  const dlg = $('#csumedit');
  dlg.innerHTML = `<div class="mh"><div class="m-hero">` +
    `<span class="m-tile t-green" aria-hidden="true"><i data-lucide="calculator"></i></span>` +
    `<div class="m-id"><h2>Edit Total Collection</h2>` +
    `<div class="m-sub">${esc(MONTHS[due])} ${esc(C.f.year)} · ${esc(C.f.schedule)}</div></div>` +
    `<button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button>` +
    `</div></div>` +
    `<div class="dbody">` +
    `<section class="grp"><h3><span class="hic ic-green"><i data-lucide="banknote"></i></span>Collection Override</h3>` +
    `<div class="form" style="grid-template-columns:1fr">` +
    `<p class="hint">Looked up from Collections table: <b>${peso(lookup)}</b>. Leave blank and save to use the looked-up value.</p>` +
    `<label>Total Collection Amount<input id="suAmt" type="number" step="0.01" min="0" placeholder="${lookup.toFixed(2)}" autofocus></label>` +
    `</div></section></div>` +
    `<div class="mf"><button type="button" class="ghost" id="suReset">Use Looked-up</button><span class="grow"></span><button type="button" class="ghost" data-x>Cancel</button><button type="button" class="solid" id="suSave">Save</button></div>`;
  if (window.lucide) lucide.createIcons();

  dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
  const inp = dlg.querySelector('#suAmt');
  dlg.querySelector('#suSave').onclick = () => {
    const raw = inp.value.trim();
    if (raw === '') sumSaveOverride(C.f.schedule, C.f.year, due, null);
    else sumSaveOverride(C.f.schedule, C.f.year, due, Number(raw) || 0);
    dlg.close();
    renderSum();
  };
  dlg.querySelector('#suReset').onclick = () => {
    sumSaveOverride(C.f.schedule, C.f.year, due, null);
    dlg.close();
    renderSum();
  };
  inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); dlg.querySelector('#suSave').click(); } };
  dlg.showModal();
}

document.addEventListener('click', e => {
  if (e.target.closest('#cAddExp')) { openExpModal(null); return; }
  if (e.target.closest('#sumEditColl')) { openSumEdit(); return; }
  const expRow = e.target.closest('#sumTable tr.sum-addl[data-exp-id]');
  if (expRow && expRow.dataset.expId) { openExpModal(expRow.dataset.expId); return; }
  const empRow = e.target.closest('#sumTable tr.sum-emp[data-emp-id]');
  if (empRow && empRow.dataset.empId) { openEmpModal(empRow.dataset.empId); }
});

document.addEventListener('change', e => {
  if (e.target && e.target.id === 'sumDue') {
    C.f.dueMonth = Number(e.target.value) || 0;
    renderSum();
  }
});

$('#cexp').onclick = e => { if (e.target === $('#cexp')) $('#cexp').close(); };
$('#csumedit').onclick = e => { if (e.target === $('#csumedit')) $('#csumedit').close(); };



/* Overall Computation — renders #sumBody and #sumPeriod */
function renderSum() {
  const isGP = cIsGracePeriod(C.f.schedule);
  const emps = salGetEmployees();
  const dueMonth = Number(C.f.dueMonth) || 0;
  const dueMonthName = MONTHS[dueMonth] || '\u2014';
  const override = sumGetOverride(C.f.schedule, C.f.year, dueMonth);
  const baseCollection = cMonthCollection(dueMonth);
  const collection = (override !== null && override !== undefined) ? override : baseCollection;

  let advancesTotal = 0;
  let remainingTotal = 0;
  if (!isGP) {
    emps.forEach(function(emp) {
      var s = Number(emp.salary) || 0;
      var singil = Number(emp.singil) || 0;
      var adv = Number(emp.advances) || 0;
      advancesTotal += adv;
      remainingTotal += (s + singil) - adv;
    });
  }

  var additionalExpenses = expGetList(C.f.schedule, C.f.year, dueMonth);
  var additionalTotal = additionalExpenses.reduce(function(t, e) { return t + (Number(e.amount) || 0); }, 0);

  var totalExpenses = remainingTotal + additionalTotal;
  var totalIncome = collection - totalExpenses;

  var tb = $('#sumBody');
  if (!tb) return;

  var dueSelect = $('#sumDue');
  if (dueSelect) {
    var dueOpts = MONTHS.map(function(m, idx) {
      return '<option value="' + idx + '"' + (idx === dueMonth ? ' selected' : '') + '>' + esc(m) + '</option>';
    }).join('');
    dueSelect.innerHTML = dueOpts;
  }

  var empRows = isGP ? '' : emps.map(function(emp) {
    var s = Number(emp.salary) || 0;
    var singil = Number(emp.singil) || 0;
    var adv = Number(emp.advances) || 0;
    var rem = (s + singil) - adv;
    return '<tr class="sum-exp-item sum-emp" data-emp-id="' + esc(emp.id) + '" title="Click to edit">' +
      '<td class="sum-exp-name">' + esc(emp.name) + '</td>' +
      '<td class="sum-amt">' + peso(rem) + '</td>' +
      '</tr>';
  }).join('');

  var addlRows = additionalExpenses.map(function(exp) {
    return '<tr class="sum-exp-item sum-addl" data-exp-id="' + esc(exp.id) + '" title="Click to edit">' +
      '<td class="sum-exp-name">' + esc(exp.name) + '</td>' +
      '<td class="sum-amt">' + peso(Number(exp.amount) || 0) + '</td>' +
      '</tr>';
  }).join('');

  var expenseBody = empRows + addlRows;
  if (isGP && !additionalExpenses.length) {
    expenseBody = '<tr class="sum-exp-empty"><td colspan="2" style="color:var(--mute);font-size:12.5px;text-align:center;padding:10px 8px">No additional expenses yet. Click "+ Add Expense".</td></tr>';
  }

  var editedBadge = (override !== null && override !== undefined)
    ? '<span class="b sm sum-edited" title="Manual override">Edited</span>' : '';

  var advancesRow = isGP ? '' :
    '<tr><td class="sum-label">Advances</td>' +
    '<td class="sum-amt">' + peso(advancesTotal) + '</td></tr>';

  tb.innerHTML =
    '<tr><td class="sum-label">Total Collection</td>' +
    '<td class="sum-amt">' + peso(collection) + ' ' + editedBadge + '</td></tr>' +
    advancesRow +
    '<tr class="sum-exp-hdr"><td colspan="2">Expenses</td></tr>' +
    expenseBody +
    '<tr class="sum-total"><td class="sum-label">Total Expenses</td>' +
    '<td class="sum-amt">' + peso(totalExpenses) + '</td></tr>' +
    '<tr class="sum-income"><td class="sum-label">Total Income</td>' +
    '<td class="sum-amt">' + peso(totalIncome) + '</td></tr>';

  var periodEl = $('#sumPeriod');
  if (periodEl) {
    periodEl.textContent = 'Collection for ' + dueMonthName + ' - ' + C.f.schedule + ' - ' + C.f.year;
  }

  if (window.lucide) lucide.createIcons();
}

