/* ============================================================================
   TELECOOP SLNE — Disconnected Members (#dc)
   Option B: Master-Detail Split Console (Desktop) + Hairline & Bottom Sheet (Mobile)
   Strictly manages `Disconnected Data` (monthly billing-suppression ledger).
   ============================================================================ */

const DC = {
  started: false,
  view: 'member', // 'member' | 'entries'
  q: '',
  year: String(new Date().getFullYear()),
  month: '',
  due: '',
  source: '', // '' | 'manual' | 'auto-rollover'
  sortKey: 'recent',
  sortDir: -1,
  selAcct: '',
  editorYear: String(new Date().getFullYear()),
  selUids: new Set(),
  draft: new Set(),
  draftKey: '',
  mobileSheetOpen: false,
  mobileFiltersOpen: false,
  mobileSelectMode: false,
  err: ''
};

const DC_MS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dcShortMon(m) {
  const idx = MONTHS.indexOf(m);
  return idx >= 0 ? DC_MS[idx] : String(m || '').slice(0, 3);
}

function dcSourceOf(row) {
  const u = String(row && row.user || '').toLowerCase();
  if (u.includes('auto') || u.includes('rollover')) return 'auto-rollover';
  return 'manual';
}

function dcIsPend(row) {
  return !!(row && (row._pend || String(row.uid || '').startsWith('pend-')));
}

function dcMemberInfo(acct, fallbackName) {
  const a = String(acct || '').trim();
  const m = (typeof S !== 'undefined' && Array.isArray(S.all))
    ? S.all.find(x => String(x['Account Number'] || '').trim() === a)
    : null;
  return {
    acct: a,
    name: (m && m['Member Name']) || fallbackName || a || 'Unknown Member',
    due: (m && m['Due Date']) || '',
    status: (m && m['Status']) || ''
  };
}

function dcIsPaid(acct, year, month) {
  if (typeof MD !== 'undefined' && MD.paid && MD.paid.size) {
    return MD.paid.has(`${acct}|${year}|${month}`);
  }
  if (typeof P !== 'undefined' && P.data) {
    const all = Object.values(P.data).flat();
    return all.some(x =>
      !(typeof isVoidedPay === 'function' && isVoidedPay(x)) &&
      String(x['Account Number'] || '').trim() === String(acct) &&
      String(x.Year || '').trim() === String(year) &&
      String(x.Month || '').trim() === String(month)
    );
  }
  return false;
}

function dcFormatTs(raw) {
  if (!raw) return '—';
  if (String(raw).includes('syncing')) return 'Syncing…';
  const t = typeof ts === 'function' ? ts(raw) : 0;
  if (!t) return String(raw);
  return new Date(t).toLocaleString('en-PH', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'
  });
}

function dcYearsList() {
  const cur = new Date().getFullYear();
  const set = new Set();
  for (let y = cur; y >= 2024; y--) set.add(String(y));
  (MD.discRows || []).forEach(r => { if (/^\d{4}$/.test(String(r.y || ''))) set.add(String(r.y)); });
  return [...set].sort((a, b) => b.localeCompare(a));
}

function dcActiveFilterCount() {
  let c = 0;
  if (DC.year !== String(new Date().getFullYear())) c++;
  if (DC.month) c++;
  if (DC.due) c++;
  if (DC.source) c++;
  return c;
}

function dcGetFilteredRows() {
  const q = norm(DC.q.trim());
  const rows = (MD.discRows || []).map((r, i) => {
    const info = dcMemberInfo(r.a, r.name);
    const src = dcSourceOf(r);
    return {
      ...r,
      _idx: i,
      _name: info.name,
      _due: info.due,
      _status: info.status,
      _src: src,
      _t: typeof ts === 'function' ? ts(r.t) : 0,
      _mIdx: MONTHS.indexOf(r.m)
    };
  });

  const filtered = rows.filter(r => {
    if (DC.year && r.y !== DC.year) return false;
    if (DC.month && r.m !== DC.month) return false;
    if (DC.due && r._due !== DC.due) return false;
    if (DC.source && r._src !== DC.source) return false;
    if (q) {
      const hay = norm([r._name, r.a, r.uid, r.m, r.y, r.user].join(' '));
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const dir = DC.sortDir;
  filtered.sort((a, b) => {
    if (DC.sortKey === 'member') return dir * a._name.localeCompare(b._name);
    if (DC.sortKey === 'account') return dir * String(a.a).localeCompare(String(b.a), undefined, { numeric: true });
    if (DC.sortKey === 'period') {
      const pa = Number(a.y || 0) * 12 + (a._mIdx >= 0 ? a._mIdx : 0);
      const pb = Number(b.y || 0) * 12 + (b._mIdx >= 0 ? b._mIdx : 0);
      return dir * (pa - pb);
    }
    if (DC.sortKey === 'source') return dir * a._src.localeCompare(b._src);
    if (DC.sortKey === 'uid') return dir * String(a.uid || '').localeCompare(String(b.uid || ''));
    // default 'recent'
    return dir * ((a._t - b._t) || (Number(a.y || 0) - Number(b.y || 0)) || (a._mIdx - b._mIdx) || (a._idx - b._idx));
  });

  return filtered;
}

function dcGroupByMember(rows) {
  const map = new Map();
  rows.forEach(r => {
    const k = String(r.a || '').trim();
    if (!map.has(k)) {
      map.set(k, {
        acct: k,
        name: r._name,
        due: r._due,
        status: r._status,
        rows: []
      });
    }
    map.get(k).rows.push(r);
  });
  const list = [...map.values()];
  list.forEach(g => {
    g.rows.sort((a, b) => b.y.localeCompare(a.y) || (a._mIdx - b._mIdx));
  });
  list.sort((a, b) => a.name.localeCompare(b.name));
  return list;
}

function dcGetKpis() {
  const base = (MD.discRows || []).filter(r => !DC.year || r.y === DC.year);
  const members = new Set(base.map(r => String(r.a || '').trim()).filter(Boolean));
  let manual = 0, auto = 0;
  base.forEach(r => { if (dcSourceOf(r) === 'auto-rollover') auto++; else manual++; });
  return { total: base.length, members: members.size, manual, auto };
}

function dcSyncDraft(acct, year) {
  const key = `${acct}|${year}`;
  if (DC.draftKey !== key) {
    DC.draftKey = key;
    DC.draft = new Set(
      (MD.discRows || [])
        .filter(r => String(r.a) === String(acct) && String(r.y) === String(year) && r.m)
        .map(r => r.m)
    );
  }
}

async function loadDc(quiet, opts = {}) {
  DC.started = true;
  DC.err = '';
  const sec = $('#dc');
  if (sec && (!quiet || !(MD.discRows && MD.discRows.length))) {
    sec.classList.add('loading');
    renderDc();
  }
  try {
    if (typeof loadDisconnectedRows === 'function') {
      await loadDisconnectedRows(quiet, opts);
    } else if (typeof loadMd === 'function') {
      await loadMd(quiet, opts);
    }
    DC.draftKey = '';
    if (sec) sec.classList.remove('loading');
    renderDc();
    if (typeof Q !== 'undefined') Q.render();
    return true;
  } catch (e) {
    DC.err = e && e.message ? e.message : 'Failed to load Disconnected Data';
    if (sec) sec.classList.remove('loading');
    renderDc();
    if (opts.throwErr) throw e;
    return false;
  }
}

/* ---------- Inline 12-Month Editor Markup (Shared by Desktop Right Pane & Mobile Bottom Sheet) ---------- */
function dcRenderEditorHtml(acct, year, isSheet) {
  const info = dcMemberInfo(acct);
  const yr = year || String(new Date().getFullYear());
  dcSyncDraft(acct, yr);

  const memberYearRows = (MD.discRows || [])
    .filter(r => String(r.a) === String(acct) && String(r.y) === String(yr))
    .sort((a, b) => MONTHS.indexOf(a.m) - MONTHS.indexOf(b.m));

  const origMonths = new Set(memberYearRows.map(r => r.m));
  const pendMonths = new Set(memberYearRows.filter(dcIsPend).map(r => r.m));
  const missingUidMonths = new Set(memberYearRows.filter(r => !r.uid && !dcIsPend(r)).map(r => r.m));

  const added = [...DC.draft].filter(m => !origMonths.has(m));
  const removed = [...origMonths].filter(m => !DC.draft.has(m));
  const hasDiff = added.length > 0 || removed.length > 0;
  const yrs = dcYearsList();
  const removableIds = memberYearRows.filter(r => r.uid && !dcIsPend(r)).map(r => r.uid);

  return `
    <div class="dc-ed-head">
      <div class="dc-ed-id">
        <div class="dc-ed-name">${esc(info.name)}</div>
        <div class="dc-ed-meta">
          <span class="dc-mono">${esc(info.acct)}</span>
          ${info.due ? `<span class="dc-badge dc-b-due">${esc(info.due)}</span>` : ''}
          ${info.status ? `<span class="dc-badge ${info.status === 'Active' ? 'dc-b-ok' : 'dc-b-muted'}">${esc(info.status)}</span>` : ''}
        </div>
      </div>
      <div class="dc-ed-head-acts">
        <select class="dc-sel dc-ed-yr" data-dc-bind="editorYear" aria-label="Editor year">
          ${yrs.map(y => `<option value="${esc(y)}"${y === yr ? ' selected' : ''}>${esc(y)}</option>`).join('')}
        </select>
        ${removableIds.length ? `<button type="button" class="ghost sm danger dc-clear-yr" data-dc-act="del-member-year" data-acct="${esc(acct)}" data-year="${esc(yr)}" title="Delete all ${esc(yr)} entries"><i data-lucide="trash-2"></i><span>Clear ${esc(yr)}</span></button>` : ''}
      </div>
    </div>

    <div class="dc-ed-card">
      <div class="dc-ed-card-top">
        <div>
          <h4>12-Month Disconnection Grid (${esc(yr)})</h4>
          <p>Toggle months to add or remove billing suppression. Paid months are locked.</p>
        </div>
      </div>
      <div class="dc-mgrid">
        ${MONTHS.map((mo, idx) => {
          const isPaid = dcIsPaid(acct, yr, mo);
          const isPicked = DC.draft.has(mo);
          const isPend = pendMonths.has(mo);
          const noUid = missingUidMonths.has(mo);
          const disabled = isPaid || isPend || (noUid && isPicked);
          const cls = isPaid ? 'is-paid' : isPend ? 'is-pend' : isPicked ? 'is-picked' : '';
          const sub = isPaid ? 'Paid' : isPend ? 'Syncing' : isPicked ? 'DC' : 'Open';
          const title = isPaid ? 'Paid month (locked)' : isPend ? 'Syncing to sheet…' : noUid ? 'Missing UID — refresh to edit' : `Toggle ${mo} ${yr}`;
          return `
            <button type="button" class="dc-mpick ${cls}" data-dc-act="toggle-month" data-month="${esc(mo)}"${disabled ? ' disabled' : ''} title="${esc(title)}" aria-pressed="${isPicked}">
              <span>${DC_MS[idx]}</span>
              <small>${sub}</small>
            </button>
          `;
        }).join('')}
      </div>
      <div class="dc-legend">
        <span><i class="dc-dot dc-dot-red" aria-hidden="true"></i>Disconnected</span>
        <span><i class="dc-dot dc-dot-green" aria-hidden="true"></i>Paid (Locked)</span>
        <span><i class="dc-dot dc-dot-open" aria-hidden="true"></i>Available</span>
      </div>
      <div class="dc-diff-bar${hasDiff ? ' has-diff' : ''}">
        <div class="dc-diff-txt">
          ${hasDiff
            ? `Pending changes: <b class="dc-diff-add">+${added.length} added</b> · <b class="dc-diff-rem">-${removed.length} removed</b>`
            : 'No unsaved changes'}
        </div>
        ${!isSheet ? `
          <div class="dc-diff-acts">
            ${hasDiff ? '<button type="button" class="ghost sm" data-dc-act="reset-draft">Reset</button>' : ''}
            <button type="button" class="solid sm" data-dc-act="save-draft"${hasDiff ? '' : ' disabled'}><i data-lucide="save"></i><span>Save Changes</span></button>
          </div>
        ` : ''}
      </div>
    </div>

    <div class="dc-ed-entries">
      <div class="dc-ed-subhdr">Recorded Entries (${memberYearRows.length})</div>
      ${memberYearRows.length ? `
        <div class="dc-mini-tbl-wrap">
          <table class="dc-mini-tbl">
            <thead>
              <tr>
                <th>UID</th>
                <th>Month</th>
                <th>Source</th>
                <th>Recorded</th>
                <th class="r">Action</th>
              </tr>
            </thead>
            <tbody>
              ${memberYearRows.map(r => {
                const pend = dcIsPend(r);
                const src = dcSourceOf(r);
                const canMutate = !pend && !!r.uid;
                return `
                  <tr class="${pend ? 'pend' : ''}">
                    <td class="dc-mono dc-mute">${pend ? 'Syncing…' : esc(r.uid || '—')}</td>
                    <td><b>${esc(r.m)}</b></td>
                    <td>
                      <span class="dc-badge ${src === 'auto-rollover' ? 'dc-b-auto' : 'dc-b-manual'}">
                        <i data-lucide="${src === 'auto-rollover' ? 'repeat' : 'user-pen'}" aria-hidden="true"></i>
                        ${src === 'auto-rollover' ? 'Auto-Rollover' : 'Manual'}
                      </span>
                    </td>
                    <td class="dc-mono dc-mute">${esc(dcFormatTs(r.t))}</td>
                    <td class="r">
                      <div class="dc-row-acts">
                        <button type="button" class="ghost sm dc-ic-btn" data-dc-act="edit-entry" data-uid="${esc(r.uid || '')}"${canMutate ? '' : ' disabled'} aria-label="Edit ${esc(r.m)} ${esc(r.y)}" title="${canMutate ? 'Edit Month/Year' : 'Unavailable while syncing'}"><i data-lucide="pencil"></i></button>
                        <button type="button" class="ghost sm danger dc-ic-btn" data-dc-act="del-entry" data-uid="${esc(r.uid || '')}"${canMutate ? '' : ' disabled'} aria-label="Delete ${esc(r.m)} ${esc(r.y)}" title="${canMutate ? 'Delete entry' : 'Unavailable while syncing'}"><i data-lucide="trash-2"></i></button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      ` : `<div class="dc-empty-sm">No recorded entries for ${esc(yr)}. Toggle months above and save.</div>`}
    </div>
  `;
}

/* ---------- Main Renderer ---------- */
function renderDc() {
  const root = $('#dcRoot');
  const sec = $('#dc');
  if (!root || !sec) return;

  if (sec.classList.contains('loading')) {
    root.innerHTML = `
      <div class="pagehead"><div><h1>Disconnected Members</h1><p>Monthly billing-suppression ledger (Disconnected Data).</p></div></div>
      <div class="sk-stat-group">
        <div class="sk-shimmer sk-stat"></div><div class="sk-shimmer sk-stat"></div>
        <div class="sk-shimmer sk-stat"></div><div class="sk-shimmer sk-stat"></div>
      </div>
      <div class="sk-box">
        <div class="sk-row"><div class="sk-shimmer sk-pill" style="width:24%"></div><div class="sk-shimmer sk-pill" style="width:18%"></div><div class="sk-shimmer sk-pill" style="width:32%"></div><div class="sk-shimmer sk-pill" style="width:16%"></div></div>
        <div class="sk-row"><div class="sk-shimmer sk-pill" style="width:22%"></div><div class="sk-shimmer sk-pill" style="width:16%"></div><div class="sk-shimmer sk-pill" style="width:28%"></div><div class="sk-shimmer sk-pill" style="width:18%"></div></div>
        <div class="sk-row"><div class="sk-shimmer sk-pill" style="width:26%"></div><div class="sk-shimmer sk-pill" style="width:15%"></div><div class="sk-shimmer sk-pill" style="width:30%"></div><div class="sk-shimmer sk-pill" style="width:15%"></div></div>
      </div>
    `;
    return;
  }

  const rows = dcGetFilteredRows();
  const groups = dcGroupByMember(rows);
  const k = dcGetKpis();
  const yrs = dcYearsList();
  const fcnt = dcActiveFilterCount();

  // Auto-select first visible member on desktop if current selection isn't set or not in list
  if (groups.length && (!DC.selAcct || !groups.some(g => g.acct === DC.selAcct))) {
    DC.selAcct = groups[0].acct;
    DC.editorYear = DC.year || String(new Date().getFullYear());
    DC.draftKey = '';
  }

  // Clean up selected UIDs that no longer exist
  const validUids = new Set(rows.filter(r => r.uid && !dcIsPend(r)).map(r => r.uid));
  DC.selUids = new Set([...DC.selUids].filter(u => validUids.has(u)));

  const kpiHtml = `
    <div class="dc-kpis" role="group" aria-label="Disconnected summary">
      <button type="button" class="dc-kpi dc-kpi-red${!DC.source ? ' on' : ''}" data-dc-act="kpi-source" data-val="">
        <small>Entries${DC.year ? ' (' + esc(DC.year) + ')' : ''}</small>
        <b class="dc-tab">${k.total.toLocaleString('en-PH')}</b>
      </button>
      <button type="button" class="dc-kpi${DC.view === 'member' && !DC.source ? ' on-sub' : ''}" data-dc-act="set-view" data-val="member">
        <small>Members</small>
        <b class="dc-tab">${k.members.toLocaleString('en-PH')}</b>
      </button>
      <button type="button" class="dc-kpi dc-kpi-blue${DC.source === 'manual' ? ' on' : ''}" data-dc-act="kpi-source" data-val="manual">
        <small>Manual</small>
        <b class="dc-tab">${k.manual.toLocaleString('en-PH')}</b>
      </button>
      <button type="button" class="dc-kpi dc-kpi-amber${DC.source === 'auto-rollover' ? ' on' : ''}" data-dc-act="kpi-source" data-val="auto-rollover">
        <small>Auto-Rollover</small>
        <b class="dc-tab">${k.auto.toLocaleString('en-PH')}</b>
      </button>
    </div>
  `;

  const filterBarHtml = `
    <div class="dc-toolbar${DC.mobileFiltersOpen ? ' filters-open' : ''}">
      <div class="dc-tb-top">
        <div class="seg dc-view-seg" role="group" aria-label="View mode">
          <button type="button" class="${DC.view === 'member' ? 'on' : ''}" data-dc-act="set-view" data-val="member"><i data-lucide="users" aria-hidden="true"></i><span>By Member</span></button>
          <button type="button" class="${DC.view === 'entries' ? 'on' : ''}" data-dc-act="set-view" data-val="entries"><i data-lucide="list" aria-hidden="true"></i><span>All Entries</span></button>
        </div>
        <div class="dc-search-row">
          <div class="dc-search-wrap">
            <i data-lucide="search" aria-hidden="true"></i>
            <input id="dcq" type="search" class="dc-search" value="${esc(DC.q)}" placeholder="Search member name, account #, or UID" aria-label="Search disconnected records" />
          </div>
          <button type="button" class="ghost sm dc-mob-ftoggle${fcnt ? ' has-active' : ''}" data-dc-act="toggle-mfilters" aria-expanded="${DC.mobileFiltersOpen}">
            <i data-lucide="sliders-horizontal" aria-hidden="true"></i><span>Filters</span>${fcnt ? `<em class="ft-cnt">${fcnt}</em>` : ''}
          </button>
          ${DC.view === 'entries' ? `<button type="button" class="ghost sm dc-mob-selbtn${DC.mobileSelectMode ? ' on' : ''}" data-dc-act="toggle-mselect">${DC.mobileSelectMode ? 'Done' : 'Select'}</button>` : ''}
        </div>
      </div>
      <div class="dc-tb-filters">
        <label class="dc-fld"><span>Year</span>
          <select class="dc-sel" data-dc-bind="year" aria-label="Year">
            <option value=""${!DC.year ? ' selected' : ''}>All Years</option>
            ${yrs.map(y => `<option value="${esc(y)}"${DC.year === y ? ' selected' : ''}>${esc(y)}</option>`).join('')}
          </select>
        </label>
        <label class="dc-fld"><span>Month</span>
          <select class="dc-sel" data-dc-bind="month" aria-label="Month">
            <option value=""${!DC.month ? ' selected' : ''}>All Months</option>
            ${MONTHS.map(m => `<option value="${esc(m)}"${DC.month === m ? ' selected' : ''}>${esc(m)}</option>`).join('')}
          </select>
        </label>
        <label class="dc-fld"><span>Due Cycle</span>
          <select class="dc-sel" data-dc-bind="due" aria-label="Due Cycle">
            <option value=""${!DC.due ? ' selected' : ''}>All Cycles</option>
            <option value="AKINSE"${DC.due === 'AKINSE' ? ' selected' : ''}>AKINSE</option>
            <option value="ATRENTA"${DC.due === 'ATRENTA' ? ' selected' : ''}>ATRENTA</option>
          </select>
        </label>
        <label class="dc-fld"><span>Source</span>
          <select class="dc-sel" data-dc-bind="source" aria-label="Source">
            <option value=""${!DC.source ? ' selected' : ''}>All Sources</option>
            <option value="manual"${DC.source === 'manual' ? ' selected' : ''}>Manual</option>
            <option value="auto-rollover"${DC.source === 'auto-rollover' ? ' selected' : ''}>Auto-Rollover</option>
          </select>
        </label>
        <div class="dc-tb-acts">
          <button type="button" class="ghost sm" data-dc-act="clear-filters">Clear</button>
          <button type="button" class="ghost sm" data-dc-act="refresh"><i data-lucide="refresh-cw" aria-hidden="true"></i><span>Refresh</span></button>
        </div>
      </div>
    </div>
  `;

  const bulkBarHtml = (DC.view === 'entries' && DC.selUids.size > 0) ? `
    <div class="selbar dc-selbar">
      <b>${DC.selUids.size} entr${DC.selUids.size === 1 ? 'y' : 'ies'} selected</b>
      <span class="grow"></span>
      <button type="button" class="ghost sm" data-dc-act="clear-sel">Clear selection</button>
      <button type="button" class="solid sm" data-dc-act="bulk-delete"><i data-lucide="trash-2" aria-hidden="true"></i><span>Delete Selected (${DC.selUids.size})</span></button>
    </div>
  ` : '';

  let bodyHtml = '';
  if (DC.view === 'member') {
    const activeYr = DC.editorYear || DC.year || String(new Date().getFullYear());
    const memberListHtml = groups.length ? groups.map(g => {
      const isSel = g.acct === DC.selAcct;
      return `
        <button type="button" class="dc-mitem${isSel ? ' on' : ''}" data-dc-act="select-member" data-acct="${esc(g.acct)}" aria-current="${isSel ? 'true' : 'false'}">
          <div class="dc-mitem-top">
            <div class="dc-mitem-name">${esc(g.name)}</div>
            <span class="dc-mitem-cnt dc-tab">${g.rows.length} mo</span>
            <i data-lucide="chevron-right" class="dc-mitem-chev" aria-hidden="true"></i>
          </div>
          <div class="dc-mitem-sub">
            <span class="dc-mono">${esc(g.acct)}</span>
            ${g.due ? `<span class="dc-badge dc-b-due">${esc(g.due)}</span>` : ''}
            ${g.status ? `<span class="dc-badge ${g.status === 'Active' ? 'dc-b-ok' : 'dc-b-muted'}">${esc(g.status)}</span>` : ''}
          </div>
          <div class="dc-chips">
            ${g.rows.map(r => {
              const pend = dcIsPend(r);
              const auto = r._src === 'auto-rollover';
              return `<span class="dc-chip${auto ? ' is-auto' : ''}${pend ? ' is-pend' : ''}" title="${esc(r.m + ' ' + r.y + ' · ' + (r.user || 'manual'))}">${esc(dcShortMon(r.m))}${!DC.year ? ' ' + esc(r.y.slice(-2)) : ''}</span>`;
            }).join('')}
          </div>
        </button>
      `;
    }).join('') : `
      <div class="dc-empty">
        <i data-lucide="inbox" aria-hidden="true"></i>
        <p>No disconnected members match your filters.</p>
        <button type="button" class="ghost sm" data-dc-act="clear-filters">Clear filters</button>
      </div>
    `;

    const rightPaneHtml = DC.selAcct
      ? dcRenderEditorHtml(DC.selAcct, activeYr, false)
      : `<div class="dc-empty"><i data-lucide="mouse-pointer-click" aria-hidden="true"></i><p>Select a member on the left to manage their disconnected months.</p></div>`;

    // Mobile Bottom Sheet (for Option B mobile)
    const sheetOrig = DC.selAcct
      ? new Set((MD.discRows || []).filter(r => String(r.a) === String(DC.selAcct) && String(r.y) === String(activeYr)).map(r => r.m))
      : new Set();
    if (DC.selAcct) dcSyncDraft(DC.selAcct, activeYr);
    const sheetAdded = [...DC.draft].filter(m => !sheetOrig.has(m)).length;
    const sheetRemoved = [...sheetOrig].filter(m => !DC.draft.has(m)).length;
    const sheetHasDiff = sheetAdded > 0 || sheetRemoved > 0;

    const sheetHtml = `
      <div class="dc-sheet-scrim${DC.mobileSheetOpen ? ' open' : ''}" data-dc-act="close-sheet" aria-hidden="${!DC.mobileSheetOpen}"></div>
      <div class="dc-sheet${DC.mobileSheetOpen ? ' open' : ''}" role="dialog" aria-modal="true" aria-label="Edit member disconnected months">
        <div class="dc-sheet-handle" aria-hidden="true"></div>
        <div class="dc-sheet-bar">
          <b>Manage Disconnected Months</b>
          <button type="button" class="xbtn" data-dc-act="close-sheet" aria-label="Close drawer">&times;</button>
        </div>
        <div class="dc-sheet-body">
          ${DC.selAcct ? dcRenderEditorHtml(DC.selAcct, activeYr, true) : ''}
        </div>
        <div class="dc-sheet-foot">
          <button type="button" class="ghost" data-dc-act="close-sheet">Close</button>
          <button type="button" class="solid" data-dc-act="save-draft"${sheetHasDiff ? '' : ' disabled'}><i data-lucide="save" aria-hidden="true"></i><span>Save Changes</span></button>
        </div>
      </div>
    `;

    bodyHtml = `
      <div class="dc-split">
        <div class="dc-pane dc-list-pane">
          <div class="dc-pane-hdr">
            <span>Members (${groups.length})</span>
            <small>${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}</small>
          </div>
          <div class="dc-list-scroll">${memberListHtml}</div>
        </div>
        <div class="dc-pane dc-detail-pane">
          <div class="dc-detail-scroll">${rightPaneHtml}</div>
        </div>
      </div>
      ${sheetHtml}
    `;
  } else {
    const selectableRows = rows.filter(r => r.uid && !dcIsPend(r));
    const allChecked = selectableRows.length > 0 && selectableRows.every(r => DC.selUids.has(r.uid));
    const arrow = kName => DC.sortKey === kName ? ` class="s${DC.sortDir < 0 ? ' d' : ''}"` : '';

    bodyHtml = `
      <div class="wrap dc-tbl-wrap">
        <table id="dcTable" class="dc-table">
          <thead>
            <tr>
              <th class="dc-th-cb"><input type="checkbox" class="dc-cb" data-dc-act="toggle-all"${allChecked ? ' checked' : ''}${selectableRows.length ? '' : ' disabled'} aria-label="Select all entries" /></th>
              <th data-dc-sort="uid"${arrow('uid')}>UID</th>
              <th data-dc-sort="member"${arrow('member')}>Member</th>
              <th data-dc-sort="account"${arrow('account')}>Account #</th>
              <th data-dc-sort="period"${arrow('period')}>Period</th>
              <th data-dc-sort="source"${arrow('source')}>Source</th>
              <th data-dc-sort="recent"${arrow('recent')}>Recorded</th>
              <th class="dc-th-act">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rows.length ? rows.map(r => {
              const pend = dcIsPend(r);
              const canMutate = !pend && !!r.uid;
              const checked = canMutate && DC.selUids.has(r.uid);
              return `
                <tr class="${checked ? 'sel-on' : ''}${pend ? ' pend' : ''}">
                  <td data-col="Select" class="dc-td-cb${DC.mobileSelectMode ? ' mob-show' : ''}">
                    <input type="checkbox" class="dc-cb" data-dc-act="toggle-one" data-uid="${esc(r.uid || '')}"${checked ? ' checked' : ''}${canMutate ? '' : ' disabled'} aria-label="Select ${esc(r._name)} ${esc(r.m)} ${esc(r.y)}" />
                  </td>
                  <td data-col="UID" class="dc-mono dc-mute">${pend ? '<span class="dc-badge dc-b-muted">Syncing…</span>' : esc(r.uid || '—')}</td>
                  <td data-col="Member" class="l">
                    <div class="dc-td-name">${esc(r._name)}</div>
                    ${r._due ? `<span class="dc-badge dc-b-due dc-mob-due">${esc(r._due)}</span>` : ''}
                  </td>
                  <td data-col="Account #" class="dc-mono"><b>${esc(r.a)}</b></td>
                  <td data-col="Period">
                    <span class="dc-chip${r._src === 'auto-rollover' ? ' is-auto' : ''}${pend ? ' is-pend' : ''}">${esc(r.m)} ${esc(r.y)}</span>
                  </td>
                  <td data-col="Source">
                    <span class="dc-badge ${r._src === 'auto-rollover' ? 'dc-b-auto' : 'dc-b-manual'}">
                      <i data-lucide="${r._src === 'auto-rollover' ? 'repeat' : 'user-pen'}" aria-hidden="true"></i>
                      ${r._src === 'auto-rollover' ? 'Auto-Rollover' : 'Manual'}
                    </span>
                  </td>
                  <td data-col="Recorded" class="dc-mono dc-mute">${esc(dcFormatTs(r.t))}</td>
                  <td data-col="Actions" class="dc-td-act">
                    <div class="dc-row-acts">
                      <button type="button" class="ghost sm" data-dc-act="edit-entry" data-uid="${esc(r.uid || '')}"${canMutate ? '' : ' disabled'}><i data-lucide="pencil" aria-hidden="true"></i><span>Edit</span></button>
                      <button type="button" class="ghost sm danger" data-dc-act="del-entry" data-uid="${esc(r.uid || '')}"${canMutate ? '' : ' disabled'}><i data-lucide="trash-2" aria-hidden="true"></i><span>Delete</span></button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('') : `<tr class="empty-row"><td colspan="8">No disconnected entries match your search or filters.</td></tr>`}
          </tbody>
        </table>
      </div>
    `;
  }

  root.innerHTML = `
    <div class="pagehead dc-head">
      <div>
        <h1>Disconnected Members</h1>
        <p>Monthly billing-suppression ledger (Disconnected Data). Separate from Overdue &amp; Modem Claims.</p>
      </div>
      <div class="pa dc-head-acts">
        ${kpiHtml}
        <button type="button" class="solid pill" data-dc-act="open-add"><i data-lucide="plus" aria-hidden="true"></i><span>Add Disconnected</span></button>
      </div>
    </div>
    ${DC.err ? `<p class="warn">${esc(DC.err)}</p>` : ''}
    ${filterBarHtml}
    ${bulkBarHtml}
    ${bodyHtml}
  `;

  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    try { window.lucide.createIcons(); } catch (e) {}
  }
}

/* ---------- Dialogs: Single Entry Edit (#dcedit) & Delete Confirm (#dcconfirm) ---------- */
function dcOpenEditEntry(uid) {
  const row = (MD.discRows || []).find(r => r.uid === uid);
  const dlg = $('#dcedit');
  if (!row || !dlg) return;
  const info = dcMemberInfo(row.a, row.name);
  const yrs = dcYearsList();
  if (!yrs.includes(row.y)) yrs.unshift(row.y);

  dlg.innerHTML = `
    <div class="mh">
      <div class="m-hero">
        <div class="m-tile t-red"><i data-lucide="calendar-cog" aria-hidden="true"></i></div>
        <div class="m-id">
          <h2>Edit Disconnected Entry</h2>
          <div class="m-sub"><span class="m-acct">${esc(info.acct)}</span><span>·</span><span>${esc(info.name)}</span><span>·</span><span class="dc-mono">${esc(row.uid)}</span></div>
        </div>
        <button type="button" class="xbtn" data-dc-close="dcedit" aria-label="Close">&times;</button>
      </div>
    </div>
    <div class="dbody">
      <div class="grp">
        <h3><span class="hic"><i data-lucide="calendar" aria-hidden="true"></i></span>Billing Period</h3>
        <div class="form">
          <label>Month <span class="req">*</span>
            <select id="dcEditMonth">
              ${MONTHS.map(m => `<option value="${esc(m)}"${m === row.m ? ' selected' : ''}>${esc(m)}</option>`).join('')}
            </select>
          </label>
          <label>Year <span class="req">*</span>
            <select id="dcEditYear">
              ${yrs.map(y => `<option value="${esc(y)}"${y === row.y ? ' selected' : ''}>${esc(y)}</option>`).join('')}
            </select>
          </label>
          <p id="dcEditErr" class="ferr wide" role="alert"></p>
        </div>
      </div>
    </div>
    <div class="mf">
      <span class="grow"></span>
      <button type="button" class="ghost" data-dc-close="dcedit">Cancel</button>
      <button type="button" class="solid" id="dcEditSave">Save Changes</button>
    </div>
  `;

  dlg.querySelector('[data-dc-close="dcedit"]').onclick = () => dlg.close();
  dlg.querySelector('.mf .ghost').onclick = () => dlg.close();
  dlg.querySelector('#dcEditSave').onclick = () => {
    const newMonth = $('#dcEditMonth').value;
    const newYear = $('#dcEditYear').value;
    const errEl = $('#dcEditErr');
    if (newMonth === row.m && newYear === row.y) { dlg.close(); return; }
    if (dcIsPaid(row.a, newYear, newMonth)) {
      errEl.textContent = `${info.name} already has a payment for ${newMonth} ${newYear}.`;
      return;
    }
    const dup = (MD.discRows || []).some(x => x.uid !== row.uid && String(x.a) === String(row.a) && String(x.y) === String(newYear) && x.m === newMonth);
    if (dup) {
      errEl.textContent = `A Disconnected entry already exists for ${newMonth} ${newYear}.`;
      return;
    }
    Q.enqueue({
      kind: 'updateDisconnected',
      action: 'updateDisconnected',
      payload: { uid: row.uid, month: newMonth, year: newYear },
      ctx: { name: info.name, account: row.a },
      key: 'dd-upd:' + row.uid,
      label: `Update disconnected: ${info.name} → ${newMonth} ${newYear}`
    });
    dlg.close();
  };

  if (window.lucide) try { window.lucide.createIcons(); } catch (e) {}
  if (!dlg.open) dlg.showModal();
}

function dcOpenConfirmDelete(uids, label) {
  const dlg = $('#dcconfirm');
  if (!dlg || !uids || !uids.length) return;
  dlg.innerHTML = `
    <div class="mh">
      <div class="m-hero">
        <div class="m-tile t-red"><i data-lucide="trash-2" aria-hidden="true"></i></div>
        <div class="m-id">
          <h2>Delete Disconnected Entr${uids.length === 1 ? 'y' : 'ies'}</h2>
          <div class="m-sub">Removes billing suppression from Disconnected Data</div>
        </div>
        <button type="button" class="xbtn" data-dc-close="dcconfirm" aria-label="Close">&times;</button>
      </div>
    </div>
    <div class="dbody">
      <p class="cbody-txt">Are you sure you want to permanently delete <b>${esc(label)}</b>?</p>
      <p class="note">This will queue a deletion to Google Sheets and sync to Supabase. The affected month(s) will resume normal billing status in Monthly Dashboard.</p>
    </div>
    <div class="mf">
      <span class="grow"></span>
      <button type="button" class="ghost" data-dc-close="dcconfirm">Cancel</button>
      <button type="button" class="solid" id="dcDelGo">Delete (${uids.length})</button>
    </div>
  `;

  dlg.querySelector('[data-dc-close="dcconfirm"]').onclick = () => dlg.close();
  dlg.querySelector('.mf .ghost').onclick = () => dlg.close();
  dlg.querySelector('#dcDelGo').onclick = () => {
    Q.enqueue({
      kind: 'deleteDisconnected',
      action: 'deleteDisconnected',
      payload: { uids },
      ctx: { count: uids.length },
      key: 'dd-del:' + uids.join(','),
      label: `Delete ${uids.length} disconnected entr${uids.length === 1 ? 'y' : 'ies'}`
    });
    uids.forEach(u => DC.selUids.delete(u));
    dlg.close();
  };

  if (window.lucide) try { window.lucide.createIcons(); } catch (e) {}
  if (!dlg.open) dlg.showModal();
}

function dcSaveDraft() {
  const acct = DC.selAcct;
  const yr = DC.editorYear || DC.year || String(new Date().getFullYear());
  if (!acct) return;
  const info = dcMemberInfo(acct);
  const existing = (MD.discRows || []).filter(r => String(r.a) === String(acct) && String(r.y) === String(yr));
  const origMonths = new Set(existing.map(r => r.m));

  const addMonths = [...DC.draft].filter(m => !origMonths.has(m) && !dcIsPaid(acct, yr, m));
  const removeUids = existing
    .filter(r => !DC.draft.has(r.m) && r.uid && !dcIsPend(r))
    .map(r => r.uid);

  if (!addMonths.length && !removeUids.length) return;

  Q.enqueue({
    kind: 'syncMemberDisconnected',
    action: 'syncMemberDisconnected',
    payload: { account: acct, year: yr, addMonths, removeUids, user: 'manual' },
    ctx: { name: info.name },
    key: `dd-sync:${acct}:${yr}`,
    label: `Sync disconnected: ${info.name} (${yr}) +${addMonths.length}/-${removeUids.length}`
  });

  DC.draftKey = '';
  DC.mobileSheetOpen = false;
  renderDc();
}

/* ---------- Delegated Events on #dcRoot ---------- */
document.addEventListener('click', e => {
  const root = $('#dcRoot');
  if (!root || !root.contains(e.target)) return;

  const sortTh = e.target.closest('[data-dc-sort]');
  if (sortTh) {
    const k = sortTh.dataset.dcSort;
    if (DC.sortKey === k) DC.sortDir = -DC.sortDir;
    else { DC.sortKey = k; DC.sortDir = k === 'recent' ? -1 : 1; }
    renderDc();
    return;
  }

  const btn = e.target.closest('[data-dc-act]');
  if (!btn || btn.disabled) return;
  const act = btn.dataset.dcAct;

  if (act === 'open-add') {
    if (typeof mdAddOpen === 'function') mdAddOpen();
  } else if (act === 'set-view') {
    DC.view = btn.dataset.val;
    DC.selUids.clear();
    DC.mobileSelectMode = false;
    renderDc();
  } else if (act === 'kpi-source') {
    DC.source = btn.dataset.val;
    renderDc();
  } else if (act === 'toggle-mfilters') {
    DC.mobileFiltersOpen = !DC.mobileFiltersOpen;
    renderDc();
  } else if (act === 'toggle-mselect') {
    DC.mobileSelectMode = !DC.mobileSelectMode;
    if (!DC.mobileSelectMode) DC.selUids.clear();
    renderDc();
  } else if (act === 'clear-filters') {
    DC.q = '';
    DC.year = String(new Date().getFullYear());
    DC.month = '';
    DC.due = '';
    DC.source = '';
    DC.editorYear = DC.year;
    DC.draftKey = '';
    DC.selUids.clear();
    renderDc();
  } else if (act === 'refresh') {
    loadDc(false, { forcePayments: false });
  } else if (act === 'select-member') {
    DC.selAcct = btn.dataset.acct;
    DC.editorYear = DC.year || String(new Date().getFullYear());
    DC.draftKey = '';
    if (typeof isMobile === 'function' && isMobile()) DC.mobileSheetOpen = true;
    renderDc();
  } else if (act === 'close-sheet') {
    DC.mobileSheetOpen = false;
    renderDc();
  } else if (act === 'toggle-month') {
    const mo = btn.dataset.month;
    const yr = DC.editorYear || DC.year || String(new Date().getFullYear());
    dcSyncDraft(DC.selAcct, yr);
    if (DC.draft.has(mo)) DC.draft.delete(mo);
    else DC.draft.add(mo);
    renderDc();
  } else if (act === 'reset-draft') {
    DC.draftKey = '';
    renderDc();
  } else if (act === 'save-draft') {
    dcSaveDraft();
  } else if (act === 'edit-entry') {
    dcOpenEditEntry(btn.dataset.uid);
  } else if (act === 'del-entry') {
    const uid = btn.dataset.uid;
    const row = (MD.discRows || []).find(r => r.uid === uid);
    if (!row) return;
    const info = dcMemberInfo(row.a, row.name);
    dcOpenConfirmDelete([uid], `${info.name} — ${row.m} ${row.y} (${uid})`);
  } else if (act === 'del-member-year') {
    const acct = btn.dataset.acct, yr = btn.dataset.year;
    const uids = (MD.discRows || [])
      .filter(r => String(r.a) === String(acct) && String(r.y) === String(yr) && r.uid && !dcIsPend(r))
      .map(r => r.uid);
    if (!uids.length) return;
    const info = dcMemberInfo(acct);
    dcOpenConfirmDelete(uids, `all ${uids.length} disconnected month(s) for ${info.name} in ${yr}`);
  } else if (act === 'toggle-one') {
    const uid = btn.dataset.uid;
    if (!uid) return;
    if (DC.selUids.has(uid)) DC.selUids.delete(uid); else DC.selUids.add(uid);
    renderDc();
  } else if (act === 'toggle-all') {
    const selectable = dcGetFilteredRows().filter(r => r.uid && !dcIsPend(r));
    const allSel = selectable.length > 0 && selectable.every(r => DC.selUids.has(r.uid));
    if (allSel) selectable.forEach(r => DC.selUids.delete(r.uid));
    else selectable.forEach(r => DC.selUids.add(r.uid));
    renderDc();
  } else if (act === 'clear-sel') {
    DC.selUids.clear();
    renderDc();
  } else if (act === 'bulk-delete') {
    const uids = [...DC.selUids];
    if (!uids.length) return;
    dcOpenConfirmDelete(uids, `${uids.length} selected disconnected entr${uids.length === 1 ? 'y' : 'ies'}`);
  }
});

document.addEventListener('input', e => {
  if (e.target && e.target.id === 'dcq') {
    const pos = e.target.selectionStart;
    DC.q = e.target.value;
    renderDc();
    const inp = $('#dcq');
    if (inp) {
      inp.focus();
      try { inp.setSelectionRange(pos, pos); } catch (_) {}
    }
  }
});

document.addEventListener('change', e => {
  const b = e.target && e.target.dataset && e.target.dataset.dcBind;
  if (!b) return;
  const v = e.target.value;
  if (b === 'year') {
    DC.year = v;
    if (v) DC.editorYear = v;
    DC.draftKey = '';
    renderDc();
  } else if (b === 'month') {
    DC.month = v;
    renderDc();
  } else if (b === 'due') {
    DC.due = v;
    renderDc();
  } else if (b === 'source') {
    DC.source = v;
    renderDc();
  } else if (b === 'editorYear') {
    DC.editorYear = v;
    DC.draftKey = '';
    renderDc();
  }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && DC.mobileSheetOpen) {
    DC.mobileSheetOpen = false;
    renderDc();
  }
});

document.addEventListener('disc-changed', () => {
  if (!DC.started && !(typeof currentPage !== 'undefined' && currentPage === 'dc')) return;
  DC.started = true;
  DC.draftKey = '';
  renderDc();
});
document.addEventListener('data-synced', () => {
  if (!DC.started && !(typeof currentPage !== 'undefined' && currentPage === 'dc')) return;
  DC.started = true;
  DC.draftKey = '';
  renderDc();
});
document.addEventListener('db-changed', () => { if (DC.started) renderDc(); });
document.addEventListener('pay-changed', () => { if (DC.started) renderDc(); });
