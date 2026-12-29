const API = {
  _q: [],
  _busy: false,
  _inflight: 0,
  lastSource: '',
  updateLoading() {
    if (typeof document === 'undefined' || !document.body) return;
    const boot = document.getElementById('bootScreen');
    const bootActive = !!(boot && !boot.hidden && !boot.classList.contains('out') && !boot.classList.contains('boot-has-err'));
    const syncActive = (typeof SYNC !== 'undefined' && !!SYNC.running) || (typeof Q !== 'undefined' && Q.active() > 0);
    document.body.classList.toggle('is-loading', this._inflight > 0 || syncActive || bootActive);
  },
  _track(promise) {
    this._inflight++;
    this.updateLoading();
    return promise.finally(() => {
      this._inflight = Math.max(0, this._inflight - 1);
      this.updateLoading();
    });
  },
  // Strict sequential gate: ensures only 1 HTTP call to Apps Script runs at a time (writes get priority).
  _run(fn, priority) {
    return new Promise((resolve, reject) => {
      const task = { fn, priority: !!priority, resolve, reject };
      if (task.priority) {
        const idx = this._q.findIndex(x => !x.priority);
        if (idx < 0) this._q.push(task); else this._q.splice(idx, 0, task);
      } else {
        this._q.push(task);
      }
      this._pump();
    });
  },
  async _pump() {
    if (this._busy) return;
    this._busy = true;
    while (this._q.length) {
      const task = this._q.shift();
      try { task.resolve(await task.fn()); }
      catch (e) { task.reject(e); }
    }
    this._busy = false;
  },
  get(action, extra = '', opts = {}) {
    const useSupabase = typeof CONFIG !== 'undefined' && CONFIG.READ_API_URL && !CONFIG.READ_API_URL.startsWith('PASTE') && action !== 'testN8n' && action !== 'approvals';
    const fetchFrom = async (base, isSupabase, timeoutMs) => {
      const c = new AbortController(), t = setTimeout(() => c.abort(), timeoutMs);
      const headers = {};
      if (isSupabase) {
        const tok = sessionStorage.getItem('tc_token');
        if (tok) headers['X-TC-Token'] = tok;
      }
      let r;
      try { r = await fetch(`${base}?action=${action}${extra}`, { signal: c.signal, headers }); }
      catch (e) { throw new Error(e.name === 'AbortError' ? `request timed out after ${Math.round(timeoutMs / 1000)} seconds` : (isSupabase ? 'cannot reach the Supabase read API' : 'cannot reach the Apps Script URL')); }
      finally { clearTimeout(t); }
      let j;
      try { j = await r.json(); } catch (e) { throw new Error(isSupabase ? 'invalid JSON from Supabase read API' : 'response is not JSON - set the web app access to "Anyone" and use the /exec URL'); }
      if (!j.ok) {
        const err = new Error(j.error);
        if (r.status === 401) err.noFallback = true;
        throw err;
      }
      return j;
    };
    const fetchGas = () => this._run(() => fetchFrom(CONFIG.API_URL, false, 25000), !!opts.priority);
    if (!useSupabase) {
      return this._track(fetchGas().then(j => { this.lastSource = 'sheets'; return j; }));
    }
    return this._track((async () => {
      try {
        const j = await fetchFrom(CONFIG.READ_API_URL, true, 10000);
        this.lastSource = 'supabase';
        return j;
      } catch (err) {
        if (err && err.noFallback) throw err;
        if (typeof console !== 'undefined' && console.warn) {
          console.warn(`[API] Supabase read (${action}) failed (${err.message}); falling back to Google Sheets.`);
        }
        const j = await fetchGas();
        this.lastSource = 'sheets-fallback';
        return j;
      }
    })());
  },
  // Writes use POST with a plain-text body (no CORS preflight). If EDIT_PIN is set in Script properties, the PIN is asked once per session.
  post(action, data, quiet) {
    return this._track(this._run(async () => {
      const send = async () => {
        const c = new AbortController(), t = setTimeout(() => c.abort(), 45000);
        let r;
        try { r = await fetch(CONFIG.API_URL, { method: 'POST', body: JSON.stringify({ ...data, action, pin: sessionStorage.getItem('pin') || '' }), signal: c.signal }); }
        catch (e) { throw new Error(e.name === 'AbortError' ? 'request timed out after 45 seconds' : 'cannot reach the Apps Script URL'); }
        finally { clearTimeout(t); }
        let j;
        try { j = await r.json(); } catch (e) { throw new Error('response is not JSON - check Apps Script deployment'); }
        return j;
      };
      let j = await send();
      if (!j.ok && j.error === 'pin') {
        if (quiet) throw new Error('pin');
        const p = prompt('Enter the edit PIN'); if (p === null) throw new Error('cancelled');
        sessionStorage.setItem('pin', p); j = await send();
      }
      if (!j.ok) throw new Error(j.error);
      return j;
    }, true));
  },
  // Thin auth helper for login.html — calls the standalone auth web app (AUTH_URL).
  // No token, no auto-redirect side effects. Returns the raw JSON result.
  auth(op, params) {
    return this._track((async () => {
      const base = (typeof CONFIG !== 'undefined' && CONFIG.AUTH_URL) || '';
      if (!base || base.indexOf('PASTE') === 0) {
        throw new Error('AUTH_URL is not set - deploy AUTH_CODE.gs and paste its /exec URL into config.js');
      }
      const qs = Object.entries(params || {}).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
      const r = await fetch(`${base}?op=${encodeURIComponent(op)}&${qs}`);
      let j;
      try { j = await r.json(); } catch (e) { throw new Error('auth response is not JSON - check AUTH_URL'); }
      return j;
    })());
  }
};
