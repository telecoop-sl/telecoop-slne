/* ============================================================================
   TELECOOP SLNE — Shared Supabase Google OAuth & Admin Allowlist Guard
   Mirrors telecoop-ar-app/src/lib/supabase.ts & AuthContext.tsx, restricted
   to active Admin accounts (role === 'admin' && is_active === true).
   ========================================================================== */
(function (global) {
  'use strict';

  var SUPABASE_URL = (global.CONFIG && global.CONFIG.SUPABASE_URL || '').trim();
  var SUPABASE_ANON_KEY = (global.CONFIG && global.CONFIG.SUPABASE_ANON_KEY || '').trim();

  var isConfigured = Boolean(
    SUPABASE_URL &&
    SUPABASE_ANON_KEY &&
    SUPABASE_URL.indexOf('PASTE') !== 0 &&
    SUPABASE_ANON_KEY.indexOf('PASTE') !== 0
  );

  var client = null;
  function getClient() {
    if (client) return client;
    if (!isConfigured || !global.supabase || typeof global.supabase.createClient !== 'function') {
      return null;
    }
    client = global.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
        storageKey: 'tc-web-auth'
      }
    });
    return client;
  }

  function getPageUrl(filename) {
    var u = new URL(filename, global.location.href);
    u.search = '';
    u.hash = '';
    return u.href;
  }

  function sanitizeAuthMessage(raw, code) {
    if (code === 'not_admin') {
      return 'This Management Website is restricted to TELECOOP administrators only. Collectors should use the Field Receipt App.';
    }
    if (code === 'not_configured') {
      return 'Google Sign-In is not configured yet. Please check SUPABASE_URL and SUPABASE_ANON_KEY in config.js.';
    }
    var lower = String(raw || '').toLowerCase();
    if (lower.indexOf('not authorized') !== -1 || lower.indexOf('not found') !== -1 || lower.indexOf('denied') !== -1) {
      return 'Your Google account is not on the approved admin list. Please contact your TELECOOP administrator for access.';
    }
    if (lower.indexOf('deactivated') !== -1 || lower.indexOf('inactive') !== -1) {
      return 'Your admin account is currently inactive. Please contact your TELECOOP administrator.';
    }
    if (lower.indexOf('cancel') !== -1 || lower.indexOf('access_denied') !== -1) {
      return 'Google sign-in was cancelled. Please try again.';
    }
    return 'Sign-in could not be completed. Please try again or contact your TELECOOP administrator.';
  }

  function clearLocalSession() {
    try {
      sessionStorage.removeItem('tc_user');
      sessionStorage.removeItem('tc_token');
    } catch (e) {}
  }

  function saveUserSession(profile, session) {
    try {
      sessionStorage.setItem('tc_user', JSON.stringify({
        id: profile.id,
        username: profile.email,
        email: profile.email,
        name: profile.full_name || profile.email,
        role: profile.role || 'admin'
      }));
      if (session && session.access_token) {
        sessionStorage.setItem('tc_token', session.access_token);
      }
    } catch (e) {}
  }

  function hasOAuthCallbackParams() {
    var search = new URLSearchParams(global.location.search || '');
    var hash = String(global.location.hash || '');
    return Boolean(
      search.has('code') ||
      search.has('error') ||
      search.has('error_description') ||
      hash.indexOf('access_token=') !== -1 ||
      hash.indexOf('error=') !== -1
    );
  }

  function getOAuthUrlError() {
    var search = new URLSearchParams(global.location.search || '');
    var hashParams = new URLSearchParams(String(global.location.hash || '').replace(/^#/, ''));
    return (
      search.get('error_description') ||
      search.get('error') ||
      hashParams.get('error_description') ||
      hashParams.get('error') ||
      ''
    );
  }

  async function signInWithGoogle() {
    var sb = getClient();
    if (!sb) {
      return { error: new Error(sanitizeAuthMessage('', 'not_configured')) };
    }
    var redirectTo = getPageUrl('login.html');
    var res = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirectTo,
        queryParams: {
          prompt: 'select_account'
        }
      }
    });
    return { error: res.error || null };
  }

  async function verifyAdminAccess() {
    var sb = getClient();
    if (!sb) {
      clearLocalSession();
      return { ok: false, code: 'not_configured', message: sanitizeAuthMessage('', 'not_configured') };
    }

    // Handle explicit OAuth error query params (e.g. user cancelled Google consent)
    var oauthErr = getOAuthUrlError();
    if (oauthErr) {
      clearLocalSession();
      return { ok: false, code: 'oauth_error', message: sanitizeAuthMessage(oauthErr) };
    }

    var sessionRes = await sb.auth.getSession();
    var session = sessionRes && sessionRes.data && sessionRes.data.session;
    var user = session && session.user;
    if (!user) {
      clearLocalSession();
      return { ok: false, code: 'no_session', message: '' };
    }

    var rpcRes = await sb.rpc('link_authorized_user');
    if (rpcRes.error || !rpcRes.data) {
      var errMsg = (rpcRes.error && rpcRes.error.message) || ('Email ' + (user.email || 'unknown') + ' is not authorized');
      clearLocalSession();
      try { await sb.auth.signOut(); } catch (e) {}
      return { ok: false, code: 'unauthorized', message: sanitizeAuthMessage(errMsg) };
    }

    var profile = rpcRes.data;
    if (profile.is_active !== true) {
      clearLocalSession();
      try { await sb.auth.signOut(); } catch (e) {}
      return { ok: false, code: 'inactive', message: sanitizeAuthMessage('deactivated') };
    }

    if (String(profile.role || '').toLowerCase() !== 'admin') {
      clearLocalSession();
      try { await sb.auth.signOut(); } catch (e) {}
      return { ok: false, code: 'not_admin', message: sanitizeAuthMessage('', 'not_admin') };
    }

    saveUserSession(profile, session);
    return { ok: true, profile: profile, session: session };
  }

  async function getAccessToken() {
    var sb = getClient();
    if (!sb) return '';
    try {
      var res = await sb.auth.getSession();
      return (res && res.data && res.data.session && res.data.session.access_token) || '';
    } catch (e) {
      return '';
    }
  }

  async function signOut() {
    clearLocalSession();
    if (typeof global.CACHE !== 'undefined' && typeof global.CACHE.clear === 'function') {
      try { await global.CACHE.clear(); } catch (e) {}
    }
    var sb = getClient();
    if (sb) {
      try { await sb.auth.signOut(); } catch (e) {}
    }
    global.location.replace(getPageUrl('login.html'));
  }

  function onAuthStateChange(callback) {
    var sb = getClient();
    if (!sb) return { unsubscribe: function () {} };
    var res = sb.auth.onAuthStateChange(callback);
    return (res && res.data && res.data.subscription) || { unsubscribe: function () {} };
  }

  global.TCAuth = {
    isConfigured: isConfigured,
    getClient: getClient,
    getPageUrl: getPageUrl,
    sanitizeAuthMessage: sanitizeAuthMessage,
    hasOAuthCallbackParams: hasOAuthCallbackParams,
    signInWithGoogle: signInWithGoogle,
    verifyAdminAccess: verifyAdminAccess,
    getAccessToken: getAccessToken,
    signOut: signOut,
    onAuthStateChange: onAuthStateChange
  };
})(window);
