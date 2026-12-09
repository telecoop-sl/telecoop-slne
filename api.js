const API = {
  _q: [],
  _busy: false,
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
    return this._run(async () => {
      const c = new AbortController(), t = setTimeout(() => c.abort(), 25000);
      let r;
      try { r = await fetch(`${CONFIG.API_URL}?action=${action}${extra}`, { signal: c.signal }); }
      catch (e) { throw new Error(e.name === 'AbortError' ? 'request timed out after 25 seconds' : 'cannot reach the Apps Script URL'); }
      finally { clearTimeout(t); }
      let j;
      try { j = await r.json(); } catch (e) { throw new Error('response is not JSON - set the web app access to "Anyone" and use the /exec URL'); }
      if (!j.ok) throw new Error(j.error);
      return j;
    }, !!opts.priority);
  },
  // Writes use POST with a plain-text body (no CORS preflight). If EDIT_PIN is set in Script properties, the PIN is asked once per session.
  post(action, data, quiet) {
    return this._run(async () => {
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
    }, true);
  },
  // Thin auth helper for login.html — calls the standalone auth web app (AUTH_URL).
  // No token, no auto-redirect side effects. Returns the raw JSON result.
  async auth(op, params) {
    const base = (typeof CONFIG !== 'undefined' && CONFIG.AUTH_URL) || '';
    if (!base || base.indexOf('PASTE') === 0) {
      throw new Error('AUTH_URL is not set - deploy AUTH_CODE.gs and paste its /exec URL into config.js');
    }
    const qs = Object.entries(params || {}).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    const r = await fetch(`${base}?op=${encodeURIComponent(op)}&${qs}`);
    let j;
    try { j = await r.json(); } catch (e) { throw new Error('auth response is not JSON - check AUTH_URL'); }
    return j;
  }
};
