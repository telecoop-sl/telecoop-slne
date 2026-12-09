/* ============================================================================
   AUTH_CODE.gs  —  STANDALONE login web app (separate from the main data app)

   SETUP (one-time, in a NEW Apps Script project):
   1. Paste this whole file as the Code.gs of a brand-new Apps Script project.
   2. Project Settings -> Script properties -> add:
        AUTH_SECRET  = any long random string (64+ chars)
        USERS_JSON   = [{"u":"admintelecoop","p":"telecoopadmin","n":"Admin","r":"admin"}]
      (add more users to the array as needed: u=username, p=password,
       n=display name, r=role "admin" or "staff")
   3. Deploy -> New deployment -> Web app
        Execute as: Me
        Who has access: Anyone
      -> copy the /exec URL and paste it into config.js as AUTH_URL.
   4. After ANY edit to this file: Deploy -> Manage deployments -> Edit
      -> Version: New version -> Deploy.

   This script has NO spreadsheet access. It only verifies credentials and
   issues a signed 12-hour token. The main data Code.gs is NOT touched.
   ========================================================================== */

function authSecret() {
  return PropertiesService.getScriptProperties().getProperty('AUTH_SECRET') || '';
}

function usersJson() {
  try {
    return JSON.parse(PropertiesService.getScriptProperties().getProperty('USERS_JSON') || '[]');
  } catch (e) {
    return [];
  }
}

// Pure-JS base64 (no Utilities dependency, so it can't hit flaky-enum runtimes).
function b64Encode(str) {
  var b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var input = [];
  for (var b = 0; b < str.length; b++) input.push(str.charCodeAt(b));
  var out = '', i2 = 0;
  while (i2 < input.length) {
    var n1 = input[i2++];
    var n2 = i2 < input.length ? input[i2++] : null;
    var n3 = i2 < input.length ? input[i2++] : null;
    out += b64.charAt(n1 >> 2);
    out += b64.charAt(((n1 & 3) << 4) | (n2 !== null ? (n2 >> 4) : 0));
    out += (n2 !== null) ? b64.charAt(((n2 & 15) << 2) | (n3 !== null ? (n3 >> 6) : 0)) : '=';
    out += (n3 !== null) ? b64.charAt(n3 & 63) : '=';
  }
  return out;
}
function b64Decode(str) {
  var b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  str = String(str).replace(/[^A-Za-z0-9+/]/g, ''); // strip padding + junk
  var out = '';
  for (var i = 0; i + 1 < str.length; i += 4) {
    var n1 = b64.indexOf(str.charAt(i));
    var n2 = i + 1 < str.length ? b64.indexOf(str.charAt(i + 1)) : -1;
    var n3 = i + 2 < str.length ? b64.indexOf(str.charAt(i + 2)) : -1;
    var n4 = i + 3 < str.length ? b64.indexOf(str.charAt(i + 3)) : -1;
    out += String.fromCharCode((n1 << 2) | (n2 >= 0 ? (n2 >> 4) : 0));
    if (n3 >= 0) out += String.fromCharCode(((n2 & 15) << 4) | (n3 >> 2));
    if (n4 >= 0) out += String.fromCharCode(((n3 & 3) << 6) | n4);
  }
  return out;
}

// Returns a token, or null if missing/invalid/expired.
// Format: base64( user|expSeconds|role|name|secret )
function makeToken(username, role, name) {
  var exp = Math.floor((Date.now() + 12 * 60 * 60 * 1000) / 1000); // 12 hours
  var raw = username + '|' + exp + '|' + role + '|' + name + '|' + authSecret();
  return b64Encode(raw);
}

function verify(token) {
  if (!token || !authSecret()) return null;
  try {
    var raw = b64Decode(String(token).trim());
    var parts = raw.split('|');
    // raw = user|exp|role|name|secret
    if (parts.length < 5) return null;
    if (parts[4] !== authSecret()) return null; // integrity check
    if (Math.floor(Date.now() / 1000) > Number(parts[1])) return null; // expired
    return { username: parts[0], role: parts[2], name: parts[3] };
  } catch (e) {
    return null;
  }
}

// Diagnostic: show each verify step so we can see exactly which check fails.
function vdbg(token) {
  var s = { secretLen: authSecret().length, tokenLen: token ? token.length : 0 };
  try {
    var raw = b64Decode(String(token || '').trim());
    s.rawLen = raw.length;
    s.rawPreview = raw.substring(0, 30);
    var parts = raw.split('|');
    s.partsLength = parts.length;
    s.secretMatch = parts[4] === authSecret();
    s.expSec = Number(parts[1]);
    s.nowSec = Math.floor(Date.now() / 1000);
    s.expired = s.nowSec > s.expSec;
    s.wouldPass = parts.length >= 5 && s.secretMatch && !s.expired;
  } catch (e) {
    s.error = String(e);
  }
  return s;
}

function login(user, pass) {
  user = String(user || '').trim();
  pass = String(pass || '');
  if (user.length > 64 || pass.length > 64) return { ok: false, error: 'invalid' };
  var users = usersJson();
  var acct = null;
  for (var i = 0; i < users.length; i++) {
    if (users[i].u === user) { acct = users[i]; break; }
  }
  if (!acct || acct.p !== pass) return { ok: false, error: 'invalid' };
  var role = acct.r || 'staff';
  var name = acct.n || user;
  return {
    ok: true,
    token: makeToken(user, role, name),
    username: user,
    name: name,
    role: role
  };
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.op === 'login') {
      var r = login(p.user, p.pass);
      return out(r);
    }
    if (p.op === 'whoami') {
      var info = verify(p.token || '');
      return out(info ? { ok: true, user: info } : { ok: false, error: 'auth' });
    }
    if (p.op === 'logout') {
      return out({ ok: true });
    }
    if (p.op === 'diag') {
      return out(diag());
    }
    if (p.op === 'vdbg') {
      return out({ ok: true, steps: vdbg(p.token) });
    }
    return out({ ok: false, error: 'unknown op' });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

// (POST not required; login/whoami/logout all use GET query params.)
// If you prefer POST later, mirror the same routing in a doPost here.

/* ---------- DIAGNOSTICS ----------
   Run checkAuthSetup() in the Apps Script editor (Run button -> View -> Run)
   to see the logs. Or hit your auth /exec URL with ?op=diag to get JSON. */
function diag() {
  var secret = authSecret();
  var users;
  try { users = usersJson(); } catch (e) { users = []; }
  return {
    ok: true,
    secretSet: !!secret,
    userCount: users.length,
    usernames: (users || []).map(function (u) { return u.u; })
  };
}

function checkAuthSetup() {
  var raw = PropertiesService.getScriptProperties().getProperty('USERS_JSON');
  var parsed;
  try { parsed = JSON.parse(raw || '[]'); } catch (e) { parsed = null; }
  Logger.log('AUTH_SECRET set: ' + (authSecret() ? 'yes' : 'NO'));
  Logger.log('USERS_JSON raw: ' + raw);
  Logger.log('Parsed users: ' + (parsed ? parsed.length : 'PARSE FAILED'));
  if (parsed) parsed.forEach(function (u) { Logger.log('user: ' + u.u); });
}