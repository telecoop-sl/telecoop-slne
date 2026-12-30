/* Background sync queue & unified sequential full-sync orchestrator.
   Writes queue in Q.items (priority over background reads); reads & full-sync run strictly one tab at a time
   from Database -> Overdue -> Payments (GCASH, POS1, POS2) -> Monthly -> Collection via API's sequential gate. */
const Q = {
  items: [], dirty: { pay: false, ov: false, md: false, ap: false }, running: false, waiters: [], doneAt: 0,
  load() {
    try { this.items = JSON.parse(localStorage.getItem('syncq') || '[]'); } catch (e) { this.items = []; }
    this.items.forEach(i => { if (i.status === 'pending' || i.status === 'syncing') { i.status = 'interrupted'; i.error = 'The page was closed before this finished. It may or may not have been saved \u2014 check, then Retry or Cancel.'; } });
    this.save();
  },
  save() { localStorage.setItem('syncq', JSON.stringify(this.items.filter(i => i.status !== 'done'))); },
  active() { return this.items.filter(i => i.status === 'pending' || i.status === 'syncing').length; },
  attention() { return this.items.filter(i => ['failed', 'interrupted', 'blocked'].includes(i.status)); },
  enqueue(it) {
    it.id = 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); it.status = 'pending'; it.t = Date.now(); it.error = '';
    it.deps = this.items.filter(j => j.key && j.key === it.key).map(j => j.id).concat(it.after ? [it.after] : []); // same record: keep the order
    this.items.push(it); this.apply(it); this.save(); this.render(); this.pump(); return it;
  },
  apply(it) { const f = APPLY[it.kind]; if (f) { try { f(it); } catch (e) { /* display only; the next reload shows the truth */ } } },
  fix(id, patch) { const it = this.items.find(i => i.id === id); if (!it) return null; Object.assign(it, patch); return this.retry(id); },
  retry(id) { const it = this.items.find(i => i.id === id); if (!it) return null; it.status = 'pending'; it.error = ''; this.apply(it); this.save(); this.render(); this.pump(); return it; },
  cancel(id) {
    const gone = new Set([id]); let grew = true;
    while (grew) { grew = false; this.items.forEach(i => { if (!gone.has(i.id) && i.deps.some(d => gone.has(d))) { gone.add(i.id); grew = true; } }); } // steps that depend on it go too
    this.items = this.items.filter(i => !gone.has(i.id)); this.dirty = { pay: true, ov: true, md: true, ap: true }; this.save(); this.render(); if (!this.active()) this.reconcile();
  },
  state(it) { // 'run' | 'wait' | 'bad'
    let s = 'run';
    it.deps.forEach(d => { const j = this.items.find(x => x.id === d); if (!j || j.status === 'done') return; if (['pending', 'syncing'].includes(j.status)) { if (s === 'run') s = 'wait'; } else s = 'bad'; });
    return s;
  },
  notifyAlreadyRecorded(title, body) {
    const dlg = $('#oconfirm');
    if (!dlg) return;
    const show = () => {
      if (dlg.hasAttribute('open')) return;
      dlg.classList.remove('wide-confirm');
      dlg.innerHTML = `<div class="mh"><div class="m-hero"><span class="m-tile t-green" aria-hidden="true"><i data-lucide="check-circle"></i></span><div class="m-id"><h2>${esc(title)}</h2><div class="m-sub">Sync queue notification</div></div><button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button></div></div>
        <div class="dbody"><p class="warn ok">${body}</p></div>
        <div class="mf"><span class="grow"></span><button type="button" class="solid" id="cOk">OK</button></div>`;
      dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
      const ok = dlg.querySelector('#cOk');
      if (ok) ok.onclick = () => dlg.close();
      if (window.lucide) lucide.createIcons();
      dlg.showModal();
    };
    if (dlg.hasAttribute('open')) setTimeout(show, 250);
    else show();
  },
  async pump() {
    if (this.running) return; this.running = true;
    for (;;) {
      this.items.forEach(i => { if (i.status === 'blocked' && this.state(i) === 'run') { i.status = 'pending'; i.error = ''; } });
      const it = this.items.find(i => i.status === 'pending' && this.state(i) !== 'wait'); if (!it) break;
      if (this.state(it) === 'bad') { it.status = 'blocked'; it.error = 'Waiting for an earlier step that needs attention.'; this.save(); this.render(); continue; }
      it.status = 'syncing'; this.render();
      try {
        const res = await API.post(it.action, it.payload);
        it.status = 'done';
        if (it.kind === 'approvePayment') {
          this.dirty.pay = true; this.dirty.ap = true;
          if (it.payload && it.payload.overdueId) this.dirty.ov = true;
        } else if (it.kind === 'rejectPayment') {
          this.dirty.ap = true;
        }
        if (it.kind === 'paidOverdue' && res && res.mikrotik_enabled === false && Array.isArray(res.remaining_unpaid_months) && res.remaining_unpaid_months.length) {
          this.notifyAlreadyRecorded(
            'Marked as Paid — PPPoE Held',
            `<b>${esc(it.label)}</b> was marked as Paid, but PPPoE remains disabled in MikroTik because unpaid disconnected month(s) still exist: <b>${esc(res.remaining_unpaid_months.join(', '))}</b>.`
          );
        }
      }
      catch (e) {
        const msg = e && e.message ? e.message : String(e || '');
        const isDupApprove = it.kind === 'approvePayment' && /reference number already exists|already approved/i.test(msg);
        const isDupRef = it.kind === 'addPayment' && /reference number already exists/i.test(msg);
        const isAlreadyDone = /already paid|already disabled|already recorded/i.test(msg);
        if (isDupApprove) {
          it.status = 'done';
          this.dirty.pay = true; this.dirty.ap = true;
        } else if (isDupRef) {
          it.status = 'done';
          this.dirty = { pay: true, ov: true, md: true, ap: true };
          const hasChainedPaid = this.items.some(x => x.kind === 'paidOverdue' && Array.isArray(x.deps) && x.deps.includes(it.id));
          const ref = (it.payload && it.payload.values && it.payload.values['Reference Number']) || '';
          this.notifyAlreadyRecorded(
            'Already Recorded',
            `<b>${esc(it.label)}</b>${ref ? ` (Ref ${esc(ref)})` : ''} is already recorded in the sheet.` +
            (hasChainedPaid ? ' Proceeding to mark the overdue record as Paid and updating the website\u2026' : ' Updating the website with the latest records\u2026')
          );
        } else if (isAlreadyDone) {
          it.status = 'done';
          if (it.key) this.items.forEach(x => { if (x !== it && x.key === it.key && x.kind === it.kind && ['pending', 'blocked', 'failed'].includes(x.status)) x.status = 'done'; });
          this.dirty = { pay: true, ov: true, md: true, ap: true };
          this.notifyAlreadyRecorded(
            'Already Recorded',
            `<b>${esc(it.label)}</b> is already recorded (${esc(msg)}). Updating the website with the latest data\u2026`
          );
        } else {
          it.status = 'failed';
          it.error = msg === 'cancelled' ? 'Not sent (the edit PIN was not entered).' : msg;
          this.dirty = { pay: true, ov: true, md: true, ap: true };
        }
      }
      this.save(); this.render();
    }
    this.running = false;
    if (!this.active()) {
      if (this.items.some(i => i.status === 'done')) this.doneAt = Date.now();
      this.items = this.items.filter(i => i.status !== 'done'); this.save(); this.render();
      await this.reconcile(); this.waiters.splice(0).forEach(f => f());
    }
  },
  idle() { return new Promise(res => this.active() ? this.waiters.push(res) : res()); },
  // when everything has been written (or failed): sequentially reload touched tabs so every view reflects the sheet
  async reconcile() {
    const d = this.dirty; this.dirty = { pay: false, ov: false, md: false, ap: false };
    try {
      if (d.ov && O.started) await loadOv(true);
      if (d.pay) {
        if (P.data.GCASH) await fetchTab('GCASH');
        if (P.data.POS2) await fetchTab('POS2');
        if (P.started) { fillPF(); renderPay(); }
      }
      if (d.ap && typeof loadApprovals === 'function') {
        await loadApprovals(true, true);
      }
    } catch (e) { /* Refresh or auto-sync will try again */ }
    if (d.md && (MD.started || (typeof DC !== 'undefined' && DC.started))) {
      try {
        if (MD.started) await loadMd(true, { skipPrereqs: true });
        else if (typeof loadDisconnectedRows === 'function') await loadDisconnectedRows(true, { skipPrereqs: true });
      } catch (e) { /* Refresh will try again */ }
    }
    if (d.ov && O.openId && $('#odetail').hasAttribute('open')) { const r = O.data.find(x => (x.id || x.ID) === O.openId); r ? openOv(r, O.openTab) : $('#odetail').close(); }
    if (d.ov) {
      const ovFail = this.items.find(i => i.key && (i.key.startsWith('ov:') || i.key.startsWith('ov-add:')) && i.status === 'failed');
      if (ovFail && $('#oMeta')) $('#oMeta').innerHTML = `<span class="err">Sync failed: ${esc(ovFail.error)} (open Sync top-right to Retry or Cancel)</span>`;
    }
    if (d.pay) document.dispatchEvent(new Event('pay-changed'));
    if (d.ov) document.dispatchEvent(new Event('ov-changed'));
    if (typeof CACHE !== 'undefined' && (d.pay || d.ov || d.md)) CACHE.save();
  },
  render() { // Topbar read-only Sync Status (#syncStatus) + Independent Sidebar Sync button (#sync)
    const btn = $('#sync'), stat = $('#syncStatus');
    const a = this.active(), bad = this.attention().length;
    const ic = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 0 0-14-5.3L4 9M4 4v5h5M4 12a8 8 0 0 0 14 5.3L20 15M20 20v-5h-5"/></svg>';
    const syncBusy = typeof SYNC !== 'undefined' && SYNC.running;
    const syncErr = typeof SYNC !== 'undefined' ? SYNC.errors.length : 0;
    const state = (bad || (syncErr && !syncBusy)) ? 'bad' : (a || syncBusy) ? 'busy' : 'ok';
    const idle = pageSync();

    if (stat) {
      if (!stat.querySelector('.sync-ic-slot')) {
        stat.innerHTML = `<span class="sync-ic-slot" aria-hidden="true"><span class="s-dot sync-ic-idle"></span><img src="assets/telecoop-mark-animated.svg" alt="" class="sync-ic-busy"></span><span class="s-txt"><span class="s-main"></span><span class="s-sub" hidden></span></span>`;
      }
      stat.className = 'sync-status ' + state;
      const mainEl = stat.querySelector('.s-main');
      const subEl = stat.querySelector('.s-sub');
      const setStat = (main, sub, tip) => {
        if (mainEl) mainEl.textContent = main;
        if (subEl) { subEl.textContent = sub || ''; subEl.hidden = !sub; }
        stat.title = tip || (sub ? `${main} \u00B7 ${sub}` : main);
      };
      if (bad) {
        setStat(`${bad} need attention`, a ? `Syncing ${a} item${a > 1 ? 's' : ''}` : 'Open Sync in sidebar', 'Open Sync in the sidebar to review failed items');
      } else if (a) {
        setStat('Syncing\u2026', `${a} queued change${a > 1 ? 's' : ''}`, 'Saving queued changes');
      } else if (syncBusy) {
        setStat(`Syncing ${SYNC.step}/${SYNC.total}\u2026`, SYNC.label, 'Syncing all tabs sequentially');
      } else if (syncErr) {
        setStat('Sync partial', `${syncErr} error${syncErr > 1 ? 's' : ''}`, SYNC.errors.map(e => `${e.step}: ${e.message}`).join(' | '));
      } else {
        const srcLabel = (typeof API !== 'undefined' && API.lastSource === 'sheets-fallback')
          ? 'Source: Google Sheets (Supabase fallback)'
          : (typeof API !== 'undefined' && API.lastSource === 'supabase')
            ? 'Source: Supabase'
            : 'Source: Google Sheets';
        const baseTip = idle.sub ? `${idle.title}: ${idle.sub}` : idle.title;
        setStat(idle.title, idle.sub, `${baseTip} \u00B7 ${srcLabel}`);
      }
    }

    if (typeof API !== 'undefined' && API.updateLoading) API.updateLoading();
    if (btn) {
      if (!btn.querySelector('.sync-ic-slot')) {
        btn.innerHTML = `<span class="sync-ic-slot" aria-hidden="true"><span class="sync-ic-idle">${ic}</span><img src="assets/telecoop-mark-animated.svg" alt="" class="sync-ic-busy"></span><span class="sb-sync-lbl"></span><b class="sb-sync-cnt" hidden></b>`;
      }
      btn.className = 'sb-act sb-sync' + (state === 'bad' ? ' bad' : state === 'busy' ? ' busy' : '');
      const lblEl = btn.querySelector('.sb-sync-lbl');
      const cntEl = btn.querySelector('.sb-sync-cnt');
      const setBtn = (label, count, tip) => {
        if (lblEl) lblEl.textContent = label;
        if (cntEl) { cntEl.textContent = count ? String(count) : ''; cntEl.hidden = !count; }
        btn.title = tip;
      };
      if (bad) {
        setBtn('Sync', bad, `Open Sync queue (${bad} need attention)`);
      } else if (a || syncBusy) {
        setBtn('Syncing\u2026', 0, 'Sync in progress');
      } else if (syncErr) {
        setBtn('Resync', syncErr, 'Retry syncing all tabs');
      } else {
        setBtn('Sync', 0, this.items.length ? 'Open the Sync queue panel' : 'Click to sync all tabs');
      }
    }
    if ($('#syncdlg').hasAttribute('open')) this.panel();
  },
  panel() {
    const dlg = $('#syncdlg'), bad = this.attention().length, lab = { pending: 'Waiting', syncing: 'Syncing\u2026', failed: 'Failed', interrupted: 'Interrupted', blocked: 'On hold' };
    dlg.innerHTML = `<div class="mh"><div class="m-hero"><span class="m-tile t-red" aria-hidden="true"><i data-lucide="refresh-cw"></i></span><div class="m-id"><h2>Sync Queue</h2><div class="m-sub">${this.active()} syncing \u00B7 ${bad} need attention</div></div><button type="button" class="xbtn" data-x aria-label="Close">\u00D7</button></div></div>
      <div class="dbody">${this.items.length ? [...this.items].reverse().map(i => `<div class="qi ${i.status}"><div><b>${esc(i.label)}</b><small>${new Date(i.t).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })} \u00B7 ${lab[i.status]}</small>${i.error ? `<p class="qe">${esc(i.error)}</p>` : ''}</div>
        <div class="qa">${['failed', 'interrupted'].includes(i.status) ? `<button type="button" class="ghost" data-a="retry" data-id="${i.id}">Retry</button>` : ''}${i.kind === 'addPayment' && ['failed', 'interrupted'].includes(i.status) ? `<button type="button" class="ghost" data-a="edit" data-id="${i.id}">Edit</button>` : ''}${['failed', 'interrupted', 'blocked'].includes(i.status) ? `<button type="button" class="ghost danger" data-a="cancel" data-id="${i.id}">Cancel</button>` : ''}</div></div>`).join('') : '<section class="grp"><div class="mbody"><p class="hint">Nothing is waiting. All changes are saved.</p></div></section>'}</div>
      <div class="mf"><button type="button" class="ghost danger" id="qClearAll"${bad ? '' : ' disabled'}>Clear all failed</button><span class="grow"></span><button type="button" class="ghost" id="qAll"${bad ? '' : ' disabled'}>Retry all failed</button></div>`;
    dlg.querySelectorAll('[data-x]').forEach(b => b.onclick = () => dlg.close());
    if (window.lucide) lucide.createIcons();
  },
};

/* IndexedDB instant workspace cache (zero GAS changes — hydrates all tabs in <0.5s on reload) */
const CACHE = {
  DB: 'telecoop_cache_v2',
  STORE: 'snapshots',
  KEY: 'workspace',
  open() {
    return new Promise((res, rej) => {
      if (typeof indexedDB === 'undefined') return rej(new Error('no indexedDB'));
      const req = indexedDB.open(this.DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(this.STORE)) db.createObjectStore(this.STORE);
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error || new Error('idb open failed'));
    });
  },
  async save() {
    try {
      if (!S.all.length) return;
      const clean = arr => Array.isArray(arr) ? arr.filter(x => x && !x._pend) : null;
      const snap = {
        savedAt: Date.now(),
        db: { rows: S.all, updated: S.updated ? S.updated.getTime() : Date.now() },
        ov: { data: clean(O.data) || [], upd: O.upd ? O.upd.getTime() : 0 },
        pay: {
          GCASH: clean(P.data.GCASH),
          POS1: clean(P.data.POS1),
          POS2: clean(P.data.POS2),
          upd: P.upd ? P.upd.getTime() : 0
        },
        md: {
          discRows: clean(MD.discRows) || [],
          upd: MD.upd ? MD.upd.getTime() : 0
        }
      };
      const db = await this.open();
      await new Promise((res, rej) => {
        const tx = db.transaction(this.STORE, 'readwrite');
        tx.objectStore(this.STORE).put(snap, this.KEY);
        tx.oncomplete = () => { db.close(); res(); };
        tx.onerror = () => { db.close(); rej(tx.error); };
      });
    } catch (e) { /* private mode or quota — fail silently */ }
  },
  async restore() {
    try {
      const db = await this.open();
      const snap = await new Promise((res, rej) => {
        const tx = db.transaction(this.STORE, 'readonly');
        const req = tx.objectStore(this.STORE).get(this.KEY);
        req.onsuccess = () => { db.close(); res(req.result || null); };
        req.onerror = () => { db.close(); rej(req.error); };
      });
      if (!snap || !snap.db || !Array.isArray(snap.db.rows) || !snap.db.rows.length) return false;
      S.all = snap.db.rows;
      S.updated = snap.db.updated ? new Date(snap.db.updated) : new Date(snap.savedAt || Date.now());
      fillFilters(); render();
      if (snap.ov && Array.isArray(snap.ov.data) && snap.ov.data.length) {
        O.data = snap.ov.data;
        O.upd = snap.ov.upd ? new Date(snap.ov.upd) : S.updated;
        O.started = true;
        renderOv();
        $('#od').classList.remove('loading');
      }
      if (snap.pay) {
        let hasPay = false;
        for (const t of ['GCASH', 'POS1', 'POS2']) {
          if (Array.isArray(snap.pay[t])) { P.data[t] = snap.pay[t]; hasPay = true; }
        }
        if (hasPay) {
          P.upd = snap.pay.upd ? new Date(snap.pay.upd) : S.updated;
          P.started = true;
          fillPF(); renderPay();
          $('#pay').classList.remove('loading');
        }
      }
      if (snap.md && Array.isArray(snap.md.discRows)) {
        MD.discRows = snap.md.discRows.map(x => ({
          a: x.a || '', m: x.m || '', y: String(x.y || ''), t: x.t || '',
          uid: x.uid || '', name: x.name || '', user: x.user || ''
        }));
        MD.disc = new Set(MD.discRows.map(x => `${x.a}|${x.y}|${x.m}`));
        MD.upd = snap.md.upd ? new Date(snap.md.upd) : S.updated;
        MD.started = true;
        mdIndex(); renderMd();
        $('#mdView').classList.remove('loading');
        document.dispatchEvent(new Event('disc-changed'));
      }
      if (typeof syncColFromPos1 === 'function') syncColFromPos1();
      if (typeof Q !== 'undefined') Q.render();
      return true;
    } catch (e) {
      return false;
    }
  },
  async clear() {
    try {
      const db = await this.open();
      await new Promise((res, rej) => {
        const tx = db.transaction(this.STORE, 'readwrite');
        tx.objectStore(this.STORE).delete(this.KEY);
        tx.oncomplete = () => { db.close(); res(); };
        tx.onerror = () => { db.close(); rej(tx.error); };
      });
    } catch (e) {}
  }
};

/* Full-screen startup sync overlay (#bootScreen) — blocks dashboard until initial sync or instant cache restore completes */
const BOOT = {
  labels: [],
  states: [],
  hideTimer: null,
  el() { return document.getElementById('bootScreen'); },
  init(labels) {
    const el = this.el(); if (!el) return;
    if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
    this.labels = labels.slice();
    this.states = labels.map(() => 'pending');
    el.hidden = false;
    el.classList.remove('out', 'boot-has-err');
    const err = $('#bootErr'); if (err) err.hidden = true;
    const bar = $('#bootBar'); if (bar) bar.style.width = '0%';
    const pct = $('#bootPct'); if (pct) pct.textContent = '0%';
    const sub = $('#bootSub'); if (sub) sub.textContent = 'Syncing workspace data\u2026';
    this.render();
    if (typeof API !== 'undefined' && API.updateLoading) API.updateLoading();
  },
  step(idx, state, fullLabel) {
    if (!this.el() || idx < 0 || idx >= this.states.length) return;
    this.states[idx] = state;
    const finished = this.states.filter(s => s === 'done' || s === 'error').length;
    const p = Math.round((finished / this.states.length) * 100);
    const bar = $('#bootBar'); if (bar) bar.style.width = p + '%';
    const pct = $('#bootPct'); if (pct) pct.textContent = p + '%';
    const sub = $('#bootSub');
    if (sub && state === 'active') sub.textContent = `Syncing ${fullLabel || this.labels[idx]} (${idx + 1}/${this.states.length})\u2026`;
    this.render();
  },
  render() {
    const box = $('#bootSteps'); if (!box) return;
    box.innerHTML = this.labels.map((name, i) => {
      const st = this.states[i] || 'pending';
      const ic = st === 'active' ? '<span class="boot-sp"></span>'
        : st === 'done' ? '<span class="boot-ok">\u2713</span>'
        : st === 'error' ? '<span class="boot-bad">!</span>'
        : '<span class="boot-dot"></span>';
      return `<div class="boot-step ${st}">${ic}<span>${esc(name)}</span></div>`;
    }).join('');
  },
  finish(errors, msgText) {
    const el = this.el(); if (!el) return;
    const sub = $('#bootSub'), bar = $('#bootBar'), pct = $('#bootPct');
    if (bar) bar.style.width = '100%';
    if (pct) pct.textContent = '100%';
    if (errors && errors.length) {
      el.classList.add('boot-has-err');
      if (sub) sub.textContent = `Sync finished with ${errors.length} issue${errors.length > 1 ? 's' : ''}`;
      const msg = $('#bootErrMsg'), err = $('#bootErr');
      if (msg) msg.textContent = errors.map(e => `${e.step}: ${e.message}`).join(' \u00B7 ');
      if (err) err.hidden = false;
      if (typeof API !== 'undefined' && API.updateLoading) API.updateLoading();
      return;
    }
    if (sub) sub.textContent = msgText || 'Workspace ready \u2014 opening dashboard\u2026';
    this.hideTimer = setTimeout(() => this.hide(false), 320);
  },
  quickRestore() {
    const el = this.el(); if (!el) return;
    if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
    this.labels = ['Database', 'Overdue', 'GCASH', 'POS1', 'POS2', 'Monthly & Col.'];
    this.states = this.labels.map(() => 'done');
    el.hidden = false;
    el.classList.remove('out', 'boot-has-err');
    const err = $('#bootErr'); if (err) err.hidden = true;
    const bar = $('#bootBar'); if (bar) bar.style.width = '100%';
    const pct = $('#bootPct'); if (pct) pct.textContent = '100%';
    const sub = $('#bootSub'); if (sub) sub.textContent = 'Restoring workspace\u2026';
    this.render();
    if (typeof API !== 'undefined' && API.updateLoading) API.updateLoading();
    this.hideTimer = setTimeout(() => this.hide(false), 350);
  },
  hide(instant) {
    const el = this.el(); if (!el) return;
    if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
    if (instant) { el.classList.remove('out', 'boot-has-err'); el.hidden = true; if (typeof API !== 'undefined' && API.updateLoading) API.updateLoading(); return; }
    el.classList.add('out');
    if (typeof API !== 'undefined' && API.updateLoading) API.updateLoading();
    this.hideTimer = setTimeout(() => { el.hidden = true; el.classList.remove('out', 'boot-has-err'); if (typeof API !== 'undefined' && API.updateLoading) API.updateLoading(); }, 280);
  }
};
if ($('#bootRetry')) $('#bootRetry').onclick = () => SYNC.runAll({ startup: true });
if ($('#bootSkip')) $('#bootSkip').onclick = () => BOOT.hide(false);

/* Sequential full-website data sync (Database -> Overdue -> Payments -> Monthly -> Collection) */
const SYNC = {
  running: false,
  step: 0,
  total: 6,
  label: '',
  errors: [],
  lastSync: null,
  timer: null,
  async retryOnce(fn) {
    try { return await fn(); }
    catch (e) {
      await new Promise(r => setTimeout(r, 800));
      return await fn();
    }
  },
  async runAll(opts = {}) {
    if (this.running) return false;
    if (typeof READY !== 'undefined' && !READY) return false;
    this.running = true;
    this.errors = [];
    const quiet = !!opts.quiet;
    let bootActive = !!opts.startup;
    const earlyAt = Number(opts.earlyUnlockAt) || 0;
    const steps = [
      ['Database', 'Database', () => loadDB(quiet || S.all.length > 0, true)],
      ['Overdue', 'Overdue', () => loadOv(quiet || O.data.length > 0, true)],
      ['Payments (GCASH)', 'GCASH', async () => { P.started = true; await fetchTab('GCASH'); }],
      ['Payments (POS1)', 'POS1', async () => { await fetchTab('POS1'); }],
      ['Payments (POS2)', 'POS2', async () => {
        await fetchTab('POS2');
        if (!P.yearInit && !P.hasSaved && rowsNow().length) {
          P.yearInit = true;
          if (!rowsNow().some(o => String(o.Year) === P.f.Year)) {
            const y = [...new Set(rowsNow().map(o => String(o.Year)))].sort().pop();
            if (y) P.f.Year = y;
          }
        }
        fillPF(); renderPay();
        $('#pay').classList.remove('loading');
        document.dispatchEvent(new Event('pay-changed'));
      }],
      ['Monthly & Collection', 'Monthly & Col.', async () => {
        await loadMd(quiet || MD.started, { skipPrereqs: true, throwErr: true });
        if (typeof syncColFromPos1 === 'function') syncColFromPos1();
      }]
    ];
    const useParallel = typeof CONFIG !== 'undefined' && CONFIG.READ_API_URL && !CONFIG.READ_API_URL.startsWith('PASTE');
    this.total = steps.length;
    if (bootActive) BOOT.init(steps.map(s => s[1]));
    if (useParallel) {
      const runOne = async (idx) => {
        const [label, , fn] = steps[idx];
        if (bootActive) BOOT.step(idx, 'active', label);
        try {
          await this.retryOnce(fn);
          if (bootActive) BOOT.step(idx, 'done', label);
        } catch (e) {
          this.errors.push({ step: label, message: (e && e.message) || String(e) });
          if (bootActive) BOOT.step(idx, 'error', label);
        }
        this.step++;
        Q.render();
      };
      this.step = 0;
      this.label = 'All tabs';
      Q.render();
      // Load Database, Overdue, GCASH, POS1, POS2 concurrently; finalize payment filters once all 3 payment tabs arrive
      const baseSteps = [
        ['Database', 'Database', () => loadDB(quiet || S.all.length > 0, true)],
        ['Overdue', 'Overdue', () => loadOv(quiet || O.data.length > 0, true)],
        ['Payments (GCASH)', 'GCASH', async () => { P.started = true; await fetchTab('GCASH'); }],
        ['Payments (POS1)', 'POS1', async () => { await fetchTab('POS1'); }],
        ['Payments (POS2)', 'POS2', async () => { await fetchTab('POS2'); }],
      ];
      await Promise.all(baseSteps.map(async (s, idx) => {
        const [label, , fn] = s;
        if (bootActive) BOOT.step(idx, 'active', label);
        try {
          await this.retryOnce(fn);
          if (bootActive) BOOT.step(idx, 'done', label);
        } catch (e) {
          this.errors.push({ step: label, message: (e && e.message) || String(e) });
          if (bootActive) BOOT.step(idx, 'error', label);
        }
        this.step++;
        Q.render();
      }));
      if (!P.yearInit && !P.hasSaved && rowsNow().length) {
        P.yearInit = true;
        if (!rowsNow().some(o => String(o.Year) === P.f.Year)) {
          const y = [...new Set(rowsNow().map(o => String(o.Year)))].sort().pop();
          if (y) P.f.Year = y;
        }
      }
      fillPF(); renderPay();
      $('#pay').classList.remove('loading');
      document.dispatchEvent(new Event('pay-changed'));
      await runOne(5);
    } else {
      for (let idx = 0; idx < steps.length; idx++) {
        const [label, shortLabel, fn] = steps[idx];
        this.step = idx + 1;
        this.label = label;
        if (bootActive) BOOT.step(idx, 'active', label);
        Q.render();
        try {
          await this.retryOnce(fn);
          if (bootActive) BOOT.step(idx, 'done', label);
        } catch (e) {
          this.errors.push({ step: label, message: (e && e.message) || String(e) });
          if (bootActive) BOOT.step(idx, 'error', label);
          if (label === 'Monthly & Collection' && typeof syncColFromPos1 === 'function') syncColFromPos1();
        }
        if (bootActive && earlyAt && idx + 1 === earlyAt && this.errors.length === 0) {
          bootActive = false;
          BOOT.finish([], 'Core tabs ready \u2014 syncing rest in background\u2026');
        }
      }
    }
    this.running = false;
    this.step = 0;
    this.label = '';
    this.lastSync = new Date();
    ['#db', '#od', '#dc', '#pay', '#mdView', '#col'].forEach(s => { const el = $(s); if (el) el.classList.remove('loading'); });
    if (typeof renderPay === 'function' && P.started) { fillPF(); renderPay(); }
    if (typeof renderDc === 'function' && typeof DC !== 'undefined' && (DC.started || (typeof currentPage !== 'undefined' && currentPage === 'dc'))) { DC.started = true; renderDc(); }
    if (typeof syncColFromPos1 === 'function') syncColFromPos1();
    document.dispatchEvent(new Event('data-synced'));
    Q.render();
    if (bootActive) BOOT.finish(this.errors);
    CACHE.save();
    if (typeof AP !== 'undefined' && typeof loadApprovals === 'function') {
      loadApprovals(true, true).catch(() => {});
    }
    return this.errors.length === 0;
  },
  async boot() {
    if (typeof READY !== 'undefined' && !READY) return;
    const hit = await CACHE.restore();
    if (hit) {
      BOOT.quickRestore();
      this.runAll({ quiet: true });
    } else {
      await this.runAll({ startup: true, earlyUnlockAt: 2 });
    }
  },
  startAuto(intervalMs = 150000) {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Q.active() || Q.attention().length || this.running) return;
      this.runAll({ quiet: true });
    }, intervalMs);
  }
};

/* what the screen shows straight away (the truth is reloaded once the queue is empty) */
const shown = id => { const e = document.getElementById(id); return !!e && !e.hidden; };
const pageSync = () => {
  if (shown('od')) return O.upd ? { title: 'Overdue Synced', sub: fmtUpd(O.upd) } : { title: 'Synced', sub: '' };
  if (shown('dc')) return MD.upd ? { title: 'Disconnected Synced', sub: fmtUpd(MD.upd) } : { title: 'Synced', sub: '' };
  if (shown('ap')) return (typeof AP !== 'undefined' && AP.upd) ? { title: 'Approvals Synced', sub: fmtUpd(AP.upd) } : { title: 'Synced', sub: '' };
  if (shown('col')) return C.upd ? { title: 'Collection Synced', sub: fmtUpd(C.upd) } : { title: 'Synced', sub: '' };
  if (shown('pay')) return shown('mdView')
    ? (MD.upd ? { title: 'Monthly Synced', sub: fmtUpd(MD.upd) } : { title: 'Synced', sub: '' })
    : (P.upd ? { title: 'Payments Synced', sub: fmtUpd(P.upd) } : { title: 'Synced', sub: '' });
  if (S.updated) return { title: 'Database Synced', sub: fmtUpd(S.updated) };
  return { title: 'Synced', sub: '' };
};
const ovRec = id => O.data.find(x => (x.id || x.ID) === id);
const ovShow = () => { Q.dirty.ov = true; renderOv(); document.dispatchEvent(new Event('ov-changed')); };
const todayMdy = () => { const d = new Date(); return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`; };
const nowManilaStr = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
const removeDiscOptimistic = (acct, year, month) => {
  if (typeof MD === 'undefined' || !acct || !year || !month) return;
  const k = `${acct}|${String(year)}|${month}`;
  if (MD.disc && MD.disc.has(k)) {
    MD.disc.delete(k);
    MD.discRows = (MD.discRows || []).filter(x => !(x.a === acct && String(x.y) === String(year) && x.m === month));
    Q.dirty.md = true;
    document.dispatchEvent(new Event('disc-changed'));
  }
};
const APPLY = {
  addPayment(it) {
    const { account, values: v } = it.payload, c = it.ctx, ref = v['Reference Number']; if (!P.data.GCASH || P.data.GCASH.some(x => x._pend && x['Reference Number'] === ref)) return;
    P.data.GCASH.push(fin({ Timestamp: '', 'Account Number': account, Fullname: c.name, 'Due Date': c.due, 'Membership Level': c.level, Month: v.Month, Year: v.Year, 'Mode of Payment': v['Mode of Payment'],
      'Reference Number': ref, Remarks: v.Remarks || '', 'Received Date': v['Received Date'], Amount: peso(+v.Amount), Server: c.server, 'Facebook Name': v['Facebook Name'], 'Customer Status': c.status, _pend: true }, 'GCASH', P.data.GCASH.length));
    Q.dirty.pay = true; renderPay(); document.dispatchEvent(new Event('pay-changed'));
  },
  updatePayment(it) {
    const p = it.payload, tab = p.tab || 'GCASH', r = (P.data[tab] || []).find(x => x['Account Number'] === p.account && x.Timestamp === p.stamp); if (!r) return;
    Object.entries(p.changes).forEach(([k, v]) => r[k] = k === 'Amount' ? peso(+v) : v); fin(r, tab, r._i); r._pend = true;
    Q.dirty.pay = true; renderPay(); document.dispatchEvent(new Event('pay-changed'));
  },
  addPos2Payment(it) {
    const { account, values: v } = it.payload, c = it.ctx; if (!P.data.POS2 || P.data.POS2.some(x => x._pend && x['Receipt No.'] === c.receipt && x['Account Number'] === account && x.Month === v.Month && x.Year === v.Year)) return;
    P.data.POS2.push(fin({ 'Receipt No.': c.receipt, Timestamp: '', 'Account Number': account, Fullname: c.name, 'Due Date': c.due, 'Membership Level': c.level, Month: v.Month, Year: v.Year, 'Mode of Payment': 'CASH',
      'Reference Number': '', Remarks: v.Remarks || '', 'Received Date': v['Received Date'], Amount: peso(+v.Amount), Server: c.server, 'Customer Status': c.status, _pend: true }, 'POS2', P.data.POS2.length));
    Q.dirty.pay = true; renderPay(); document.dispatchEvent(new Event('pay-changed'));
  },
  disableOverdue(it) { const r = ovRec(it.payload.id); if (r) { r.stage = 'DISABLED'; r.disabled_at = nowManilaStr(); } ovShow(); },
  enableOverdue(it) { const r = ovRec(it.payload.id); if (r) { r.stage = r.record_type === 'EXTENDED' ? 'EXTENDED' : 'OVERDUE'; r.disabled_at = ''; } ovShow(); },
  disconnectOverdue(it) { const r = ovRec(it.payload.id); if (r) { r.stage = 'DISCONNECTED'; r.disconnected_at = nowManilaStr(); r._tod = Date.now(); r.days_disconnected = 0; } ovShow(); },
  reconOverdue(it) {
    const r = ovRec(it.payload.id);
    if (r) {
      r.stage = r.record_type === 'EXTENDED' ? 'EXTENDED' : 'OVERDUE';
      r.disabled_at = ''; r.disconnected_at = ''; r._tod = 0; r.days_disconnected = null;
      removeDiscOptimistic(r.account_number, r.billing_year, r.billing_month);
    }
    Q.dirty.md = true; ovShow();
  },
  paidOverdue(it) {
    const p = it.payload, r = ovRec(p.id);
    if (r) {
      Object.assign(r, { stage: 'PAID', paid_at: nowManilaStr(), _gd: Date.now(), mop: p.mop, location: p.location || '', receiver: p.receiver || '', facebook_name: p.facebook || r.facebook_name || '', notes: 'PAID', days_disconnected: null });
      removeDiscOptimistic(r.account_number, r.billing_year, r.billing_month);
    }
    Q.dirty.md = true; ovShow();
  },
  updateExtension(it) {
    const p = it.payload, r = ovRec(p.id);
    if (r) {
      const isExt = String(p.record_type || '').toUpperCase() === 'EXTENDED';
      Object.assign(r, { record_type: isExt ? 'EXTENDED' : 'DISCONNECT', stage: isExt ? 'EXTENDED' : 'OVERDUE', extension_date: isExt ? (p.extension_date || '') : '', remarks: isExt ? (p.remarks || '') : '' });
    }
    ovShow();
  },
  modemOverdue(it) {
    const p = it.payload, r = ovRec(p.id);
    const acct = p.account_number || (r && r.account_number) || '';
    if (!acct) return;
    const st = String(p.result || '').toUpperCase().replace(/\s+/g, '_');
    O.data.filter(x => x.account_number === acct && x.stage === 'DISCONNECTED').forEach(x => Object.assign(x, {
      modem_status: st,
      modem_claimed_at: st === 'CLAIMED' ? nowManilaStr() : '',
      modem_reason: st === 'CLAIMED' ? '' : (p.reason || '')
    }));
    ovShow();
  },
  addDisconnected(it) {
    const p = it.payload, base = Date.now(), nm = (it.ctx && it.ctx.name) || '';
    (p.months || []).forEach((m, i) => {
      const k = `${p.account}|${p.year}|${m}`;
      if (!MD.disc.has(k)) {
        MD.disc.add(k);
        MD.discRows.push({ a: p.account, m, y: String(p.year), t: '(syncing)', uid: 'pend-' + base + '-' + i, name: nm, user: p.user || 'manual', _pend: true });
      }
    });
    Q.dirty.md = true; document.dispatchEvent(new Event('disc-changed'));
  },
  updateDisconnected(it) {
    const p = it.payload;
    const r = (MD.discRows || []).find(x => x.uid && x.uid === p.uid);
    if (r) { r.m = p.month; r.y = String(p.year); r._pend = true; }
    MD.disc = new Set((MD.discRows || []).map(x => `${x.a}|${x.y}|${x.m}`));
    Q.dirty.md = true; document.dispatchEvent(new Event('disc-changed'));
  },
  deleteDisconnected(it) {
    const p = it.payload;
    const drop = new Set(Array.isArray(p.uids) ? p.uids : (p.uid ? [p.uid] : []));
    if (drop.size) MD.discRows = (MD.discRows || []).filter(x => !drop.has(x.uid));
    MD.disc = new Set((MD.discRows || []).map(x => `${x.a}|${x.y}|${x.m}`));
    Q.dirty.md = true; document.dispatchEvent(new Event('disc-changed'));
  },
  syncMemberDisconnected(it) {
    const p = it.payload, base = Date.now(), nm = (it.ctx && it.ctx.name) || '';
    const drop = new Set(p.removeUids || []);
    if (drop.size) MD.discRows = (MD.discRows || []).filter(x => !drop.has(x.uid));
    MD.disc = new Set((MD.discRows || []).map(x => `${x.a}|${x.y}|${x.m}`));
    (p.addMonths || []).forEach((m, i) => {
      const k = `${p.account}|${p.year}|${m}`;
      if (!MD.disc.has(k)) {
        MD.disc.add(k);
        MD.discRows.push({ a: p.account, m, y: String(p.year), t: '(syncing)', uid: 'pend-' + base + '-' + i, name: nm, user: p.user || 'manual', _pend: true });
      }
    });
    Q.dirty.md = true; document.dispatchEvent(new Event('disc-changed'));
  },
  addOverdue(it) {
    const p = it.payload, c = it.ctx; if (O.data.some(x => x._tmp === it.id)) return;
    const isExt = String(p.record_type || p.status || '').toUpperCase() === 'EXTENDED';
    const nowStr = nowManilaStr();
    const o = {
      id: 'tmp-' + it.id, _tmp: it.id, account_number: p.account, member_name: c.name, pppoe_name: c.pppoe,
      due_cycle: c.due, billing_month: p.month, billing_year: Number(p.year) || p.year,
      record_type: isExt ? 'EXTENDED' : 'DISCONNECT', stage: isExt ? 'EXTENDED' : 'OVERDUE',
      extension_date: isExt ? (p.extension_date || p.date || '') : '', remarks: isExt ? (p.remarks || '') : '',
      created_at: nowStr, disabled_at: '', disconnected_at: '', paid_at: '',
      mop: '', location: '', receiver: '', facebook_name: '', notes: '', updated_at: nowStr,
      days_disconnected: null, modem_claim_id: '', modem_status: '', modem_eligible_at: '', modem_claimed_at: '', modem_reason: '',
      _tod: 0, _gd: 0, _i: O.data.length, _t: Date.now(), _pend: true
    };
    o._s = norm([o.member_name, o.account_number, o.pppoe_name].join(' '));
    O.data.push(o); ovShow();
  },
  approvePayment(it) {
    const p = it.payload, v = p.values || {}, c = it.ctx || {};
    if (typeof AP !== 'undefined' && Array.isArray(AP.rows)) {
      const r = AP.rows.find(x => (c.apId && x.id === c.apId) || (x.sourceTab === p.sourceTab && x.timestamp === p.timestamp && x.accountNumber === p.accountNumber));
      if (r) { r.status = 'Syncing'; r._pend = true; r.isClean = false; AP.sel.delete(r.id); }
      if (typeof updateApBadge === 'function') updateApBadge();
      if (AP.started && typeof renderApprovals === 'function') renderApprovals();
    }
    const ref = v['Reference Number'];
    if (P.data.GCASH && ref && !P.data.GCASH.some(x => x._pend && x['Reference Number'] === ref)) {
      P.data.GCASH.push(fin({ Timestamp: '', 'Account Number': p.account, Fullname: c.name || '', 'Due Date': c.due || '', 'Membership Level': c.level || '', Month: v.Month, Year: v.Year, 'Mode of Payment': v['Mode of Payment'],
        'Reference Number': ref, Remarks: v.Remarks || '', 'Received Date': v['Received Date'], Amount: peso(+v.Amount), Server: c.server || '', 'Facebook Name': v['Facebook Name'] || '', 'Customer Status': c.status || 'Active', _pend: true }, 'GCASH', P.data.GCASH.length));
      if (P.started) renderPay();
      document.dispatchEvent(new Event('pay-changed'));
    }
    if (p.overdueId) {
      const ov = ovRec(p.overdueId);
      if (ov) {
        Object.assign(ov, { stage: 'PAID', paid_at: nowManilaStr(), _gd: Date.now(), mop: 'GCASH', facebook_name: v['Facebook Name'] || ov.facebook_name || '', notes: 'PAID', days_disconnected: null });
        removeDiscOptimistic(ov.account_number, ov.billing_year, ov.billing_month);
        Q.dirty.md = true; ovShow();
      }
    }
    Q.dirty.ap = true; Q.dirty.pay = true;
  },
  rejectPayment(it) {
    const p = it.payload, c = it.ctx || {};
    if (typeof AP !== 'undefined' && Array.isArray(AP.rows)) {
      const r = AP.rows.find(x => (c.apId && x.id === c.apId) || (x.sourceTab === p.sourceTab && x.timestamp === p.timestamp && x.accountNumber === p.accountNumber));
      if (r) { r.status = 'Syncing'; r._pend = true; r.isClean = false; AP.sel.delete(r.id); }
      if (typeof updateApBadge === 'function') updateApBadge();
      if (AP.started && typeof renderApprovals === 'function') renderApprovals();
    }
    Q.dirty.ap = true;
  },
};

// If queues exist, clicking Sync opens the queue modal; if no queues, clicking Sync runs a sequential data sync without a popup.
$('#sync').onclick = () => {
  if (Q.items.length > 0) {
    Q.panel();
    if (!$('#syncdlg').hasAttribute('open')) $('#syncdlg').showModal();
  } else {
    SYNC.runAll({ manual: true });
  }
};
$('#syncdlg').onclick = e => {
  if (e.target === $('#syncdlg')) return $('#syncdlg').close();
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'qAll') { Q.attention().filter(i => i.status !== 'blocked').forEach(i => Q.retry(i.id)); return; }
  if (b.id === 'qClearAll') {
    Q.items = Q.items.filter(i => !['failed', 'interrupted', 'blocked'].includes(i.status));
    Q.dirty = { pay: true, ov: true, md: true, ap: true };
    Q.save(); Q.render();
    if (!Q.active()) Q.reconcile();
    return;
  }
  const it = Q.items.find(i => i.id === b.dataset.id); if (!it) return;
  if (b.dataset.a === 'retry') Q.retry(it.id);
  else if (b.dataset.a === 'cancel') Q.cancel(it.id);
  else if (b.dataset.a === 'edit') openAdd({ account: it.payload.account, month: it.payload.values.Month, year: it.payload.values.Year, prefill: it.payload.values, fixId: it.id, saveLabel: 'Save and retry' });
};
addEventListener('beforeunload', e => { if (Q.active()) { e.preventDefault(); e.returnValue = ''; } });
Q.load(); Q.render();
if (Q.active() === 0 && Q.attention().length) Q.dirty = { pay: false, ov: false, md: false, ap: false };
