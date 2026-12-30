const READY = !(typeof CONFIG === 'undefined' || CONFIG.API_URL.startsWith('PASTE'));
let AUTH_OK = false;

(async function bootWithAuth() {
  if (!READY) {
    if (typeof BOOT !== 'undefined') BOOT.hide(true);
    $('#meta').innerHTML = '<span class="err">Setup needed:</span> config.js is missing or still has the placeholder. Paste your Apps Script /exec URL into config.js.';
    return;
  }
  if (typeof TCAuth === 'undefined') {
    location.replace('login.html');
    return;
  }
  const authRes = await TCAuth.verifyAdminAccess();
  if (!authRes.ok) {
    const loginUrl = TCAuth.getPageUrl('login.html');
    const target = authRes.code && authRes.code !== 'no_session'
      ? `${loginUrl}?err=${encodeURIComponent(authRes.code)}`
      : loginUrl;
    location.replace(target);
    return;
  }
  AUTH_OK = true;
  TCAuth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      location.replace(TCAuth.getPageUrl('login.html'));
    }
  });
  if (typeof SYNC !== 'undefined') { SYNC.boot(); SYNC.startAuto(); }
  else { if (typeof BOOT !== 'undefined') BOOT.hide(true); loadDB(); }
})();

/* ---- App shell: sidebar navigation (uses the existing sections and views), top header, drawer and collapse ---- */
const PAGES = {
  db: { sec: 'db', group: 'Member Management', title: 'Database' },
  od: { sec: 'od', group: 'Member Management', title: 'Overdue Accounts' },
  dc: { sec: 'dc', group: 'Member Management', title: 'Disconnected' },
  pay: { sec: 'pay', group: 'Financial Management', title: 'Payments', view: 'pay', desc: 'POS1, POS2 and GCASH payment records.' },
  ap: { sec: 'ap', group: 'Financial Management', title: 'Payment Approvals' },
  md: { sec: 'pay', group: 'Financial Management', title: 'Monthly Dashboard', view: 'md', desc: 'Payment status of every Active member, month by month.' },
  col: { sec: 'col', group: 'Financial Management', title: 'Collection' },
};
const shell = $('#shell'), menuBtn = $('#menuBtn'), sideBtn = $('#sideBtn'), navInd = $('#navIndicator');
const isMobile = () => window.matchMedia ? matchMedia('(max-width: 767px)').matches : innerWidth < 768;
let currentPage = 'db';

function positionNavIndicator(animate) {
  if (!navInd) return;
  const on = document.querySelector('.sb-nav .nav-item.on');
  if (!on || !on.offsetHeight) { navInd.style.opacity = '0'; return; }
  if (!animate) navInd.style.transition = 'none';
  navInd.style.opacity = '1';
  navInd.style.height = on.offsetHeight + 'px';
  navInd.style.transform = `translateY(${on.offsetTop}px)`;
  if (!animate) { navInd.offsetHeight; navInd.style.transition = ''; }
}

function setActive(key, animate = true) {
  const pg = PAGES[key]; if (!pg) return;
  currentPage = key;
  document.querySelectorAll('.nav-item[data-go]').forEach(b => { const on = b.dataset.go === key; b.classList.toggle('on', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); });
  $('#crumbG').textContent = pg.group; $('#crumbP').textContent = pg.title; document.title = pg.title + ' \u00B7 TELECOOP SLNE';
  if (pg.sec === 'pay') { $('#payTitle').textContent = pg.title; $('#payDesc').textContent = pg.desc; $('#paPay').hidden = pg.view !== 'pay'; $('#paMd').hidden = pg.view !== 'md'; }
  requestAnimationFrame(() => positionNavIndicator(animate));
}
function closeDrawer() { shell.classList.remove('open'); $('#sbBack').hidden = true; if (isMobile()) { menuBtn.setAttribute('aria-expanded', 'false'); menuBtn.setAttribute('aria-label', 'Open menu'); } }
function go(key) {
  if (isMobile() && (key === 'md' || key === 'col')) key = 'pay';
  const pg = PAGES[key]; if (!pg) return;
  document.querySelectorAll('main > section').forEach(s => s.hidden = s.id !== pg.sec);
  const syncBusy = typeof SYNC !== 'undefined' && SYNC.running;
  if (pg.sec === 'pay') { // Payments / Monthly Dashboard share the section; the sidebar decides which view shows
    $('#payView').hidden = pg.view !== 'pay'; $('#mdView').hidden = pg.view !== 'md';
    if (pg.view === 'md' && !MD.started && READY) { if (syncBusy) $('#mdView').classList.add('loading'); else loadMd(); }
    if (pg.view === 'pay' && !P.started && READY) { if (syncBusy) $('#pay').classList.add('loading'); else loadPay(); }
  }
  if (key === 'col' && !C.started && READY) { if (syncBusy) $('#col').classList.add('loading'); else loadCol(); }
  if (key === 'od' && !O.started && READY) { if (syncBusy) $('#od').classList.add('loading'); else loadOv(); }
  if (key === 'dc' && typeof DC !== 'undefined' && READY) {
    const first = !DC.started;
    DC.started = true;
    if (typeof renderDc === 'function') renderDc();
    if (syncBusy) {
      if (!(MD.discRows && MD.discRows.length)) $('#dc').classList.add('loading');
    } else if (first || !(MD.discRows && MD.discRows.length)) {
      loadDc(!!(MD.discRows && MD.discRows.length));
    }
  }
  if (key === 'ap' && typeof AP !== 'undefined' && !AP.started && READY) { if (syncBusy) $('#ap').classList.add('loading'); else loadApprovals(); }
  setActive(key); closeDrawer(); scrollTo(0, 0);
  if (typeof Q !== 'undefined') Q.render();
}
document.querySelectorAll('.nav-item[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));

function setCollapsed(c) {
  shell.classList.toggle('collapsed', c);
  [menuBtn, sideBtn].forEach(b => { if (!b) return; b.setAttribute('aria-expanded', String(!c)); b.setAttribute('aria-label', c ? 'Expand menu' : 'Collapse menu'); });
  if (sideBtn) sideBtn.title = c ? 'Expand menu' : 'Collapse menu';
  requestAnimationFrame(() => positionNavIndicator(false));
}
setCollapsed(localStorage.getItem('sidebar') ? localStorage.getItem('sidebar') === 'collapsed' : innerWidth < 1200 && !isMobile()); // tablet starts collapsed
if (isMobile()) { menuBtn.setAttribute('aria-expanded', 'false'); menuBtn.setAttribute('aria-label', 'Open menu'); sideBtn.setAttribute('aria-expanded', 'false'); sideBtn.setAttribute('aria-label', 'Open menu'); }
function toggleSidebar() {
  if (isMobile()) {
    const open = shell.classList.toggle('open');
    $('#sbBack').hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    if (open) requestAnimationFrame(() => positionNavIndicator(false));
  } else {
    const c = !shell.classList.contains('collapsed');
    setCollapsed(c);
    localStorage.setItem('sidebar', c ? 'collapsed' : 'expanded');
  }
}
menuBtn.onclick = toggleSidebar;
sideBtn.onclick = () => { if (isMobile()) closeDrawer(); else toggleSidebar(); };
$('#sbBack').onclick = closeDrawer;
// Log out: clear Supabase session + local cache and return to the login page.
const signOutBtn = $('#signOut');
if (signOutBtn) signOutBtn.onclick = async function () {
  if (typeof TCAuth !== 'undefined') {
    await TCAuth.signOut();
  } else {
    sessionStorage.removeItem('tc_token');
    sessionStorage.removeItem('tc_user');
    if (typeof CACHE !== 'undefined') await CACHE.clear();
    location.replace('login.html');
  }
};
addEventListener('keydown', e => { if (e.key === 'Escape' && shell.classList.contains('open')) { closeDrawer(); menuBtn.focus(); } });
addEventListener('resize', () => {
  if (!isMobile()) closeDrawer();
  else if (currentPage === 'md' || currentPage === 'col') go('pay');
  requestAnimationFrame(() => positionNavIndicator(false));
});
if ($('#sidebar')) $('#sidebar').addEventListener('transitionend', e => { if (e.propertyName === 'width') positionNavIndicator(false); });
const topbarEl = $('.topbar');
if (topbarEl) {
  const syncTopbarScroll = () => topbarEl.classList.toggle('scrolled', scrollY > 8);
  addEventListener('scroll', syncTopbarScroll, { passive: true });
  syncTopbarScroll();
}
setActive('db', false);
if (window.lucide) lucide.createIcons();

/* ---- Global modal backdrop guard: 450ms open grace + drag protection + double-click outside to close ---- */
if (typeof HTMLDialogElement !== 'undefined' && HTMLDialogElement.prototype.showModal) {
  const origShowModal = HTMLDialogElement.prototype.showModal;
  HTMLDialogElement.prototype.showModal = function () {
    this._openedAt = Date.now();
    this._backdropArmedUntil = 0;
    this._downOnBackdrop = false;
    return origShowModal.apply(this, arguments);
  };
}
document.addEventListener('pointerdown', e => {
  if (e.target && e.target.tagName === 'DIALOG') e.target._downOnBackdrop = true;
}, true);
document.addEventListener('click', e => {
  const dlg = e.target;
  if (!dlg || dlg.tagName !== 'DIALOG' || !dlg.hasAttribute('open')) return;
  const now = Date.now();
  const downOk = !!dlg._downOnBackdrop;
  dlg._downOnBackdrop = false;
  if (!downOk || now - (dlg._openedAt || 0) < 450) {
    e.stopImmediatePropagation();
    e.preventDefault();
    return;
  }
  if (now > (dlg._backdropArmedUntil || 0)) {
    dlg._backdropArmedUntil = now + 1500;
    dlg.classList.remove('modal-nudge');
    void dlg.offsetWidth;
    dlg.classList.add('modal-nudge');
    e.stopImmediatePropagation();
    e.preventDefault();
    return;
  }
  dlg._backdropArmedUntil = 0;
}, true);