/* ============================================================================
   TELECOOP SLNE — Theme Controller (Ported from telecoop-ar-app ThemeContext)
   - Default: Light Mode (persists user choice in localStorage: 'telecoop-theme')
   - Circular View-Transition reveal from clicked toggle button coordinates
   - Switches static + animated loading SVG wordmarks cleanly for dark/light
   ============================================================================ */
(function () {
  var STORAGE_KEY = 'telecoop-theme';
  var DEFAULT_THEME = 'light';

  var LOGO_STATIC_LIGHT = 'assets/telecoop-wordmark.svg';
  var LOGO_STATIC_DARK = 'assets/telecoop-wordmark-dark.svg';
  var LOGO_ANIM_LIGHT = 'assets/telecoop-wordmark-loading.svg';
  var LOGO_ANIM_DARK = 'assets/telecoop-wordmark-loading-dark.svg';

  function readSavedTheme() {
    try {
      var saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === 'dark' || saved === 'light') return saved;
    } catch (e) {}
    return DEFAULT_THEME;
  }

  function saveTheme(theme) {
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch (e) {}
  }

  function swapLogos(isDark) {
    var staticSrc = isDark ? LOGO_STATIC_DARK : LOGO_STATIC_LIGHT;
    var animSrc = isDark ? LOGO_ANIM_DARK : LOGO_ANIM_LIGHT;

    document.querySelectorAll('img.tc-logo-static').forEach(function (img) {
      if (img.getAttribute('src') !== staticSrc) img.setAttribute('src', staticSrc);
    });
    document.querySelectorAll('img.tc-logo-anim, img.tc-auth-loader-logo').forEach(function (img) {
      if (img.getAttribute('src') !== animSrc) img.setAttribute('src', animSrc);
    });
  }

  function updateToggleUI(isDark) {
    var btns = document.querySelectorAll('#themeToggle, [data-theme-toggle]');
    btns.forEach(function (btn) {
      btn.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
      btn.setAttribute('title', isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode');
      btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');

      var ic = btn.querySelector('.theme-ic');
      if (ic) {
        ic.innerHTML = isDark
          ? '<i data-lucide="sun"></i>'
          : '<i data-lucide="moon"></i>';
      }
      var lbl = btn.querySelector('.theme-lbl');
      if (lbl) {
        lbl.textContent = isDark ? 'Light mode' : 'Dark mode';
      }
    });

    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      try {
        window.lucide.createIcons();
      } catch (e) {}
    }
  }

  function applyThemeToDom(theme) {
    var isDark = theme === 'dark';
    var root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.classList.toggle('dark', isDark);

    var metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#0B0E14' : '#F7F8FA');
    }

    swapLogos(isDark);
    updateToggleUI(isDark);
  }

  var currentTheme = readSavedTheme();

  function setTheme(nextTheme, evt) {
    if (nextTheme !== 'dark' && nextTheme !== 'light') return;
    currentTheme = nextTheme;
    saveTheme(nextTheme);

    // Origin coordinates from the clicked toggle button
    var x = 44;
    var y = window.innerHeight - 110;
    if (evt && evt.currentTarget && typeof evt.currentTarget.getBoundingClientRect === 'function') {
      var rect = evt.currentTarget.getBoundingClientRect();
      x = rect.left + rect.width / 2;
      y = rect.top + rect.height / 2;
    }

    var endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    var prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (typeof document.startViewTransition !== 'function' || prefersReduced) {
      applyThemeToDom(nextTheme);
      return;
    }

    try {
      var transition = document.startViewTransition(function () {
        applyThemeToDom(nextTheme);
      });

      transition.ready
        .then(function () {
          document.documentElement.animate(
            {
              clipPath: [
                'circle(0px at ' + x + 'px ' + y + 'px)',
                'circle(' + Math.ceil(endRadius) + 'px at ' + x + 'px ' + y + 'px)'
              ]
            },
            {
              duration: 520,
              easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
              pseudoElement: '::view-transition-new(root)'
            }
          );
        })
        .catch(function () {});
    } catch (e) {
      applyThemeToDom(nextTheme);
    }
  }

  function toggleTheme(evt) {
    setTheme(currentTheme === 'dark' ? 'light' : 'dark', evt);
  }

  function preloadDarkLogos() {
    [LOGO_STATIC_DARK, LOGO_ANIM_DARK].forEach(function (src) {
      var img = new Image();
      img.src = src;
    });
  }

  function bindToggles() {
    currentTheme = readSavedTheme();
    applyThemeToDom(currentTheme);
    preloadDarkLogos();

    document.querySelectorAll('#themeToggle, [data-theme-toggle]').forEach(function (btn) {
      if (btn.dataset.themeBound === '1') return;
      btn.dataset.themeBound = '1';
      btn.addEventListener('click', function (e) {
        toggleTheme(e);
      });
    });
  }

  // Cross-tab sync (e.g., login.html <-> index.html)
  window.addEventListener('storage', function (e) {
    if (e.key === STORAGE_KEY && (e.newValue === 'dark' || e.newValue === 'light')) {
      currentTheme = e.newValue;
      applyThemeToDom(currentTheme);
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindToggles);
  } else {
    bindToggles();
  }

  window.TCTheme = {
    get: function () { return currentTheme; },
    isDark: function () { return currentTheme === 'dark'; },
    set: setTheme,
    toggle: toggleTheme,
    apply: function () { applyThemeToDom(currentTheme); }
  };
})();
