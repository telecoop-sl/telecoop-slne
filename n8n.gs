/* ---------- N8N MIKROTIK INTEGRATION ---------- */
// Active webhook URL: Script Properties ('N8N_WEBHOOK_URL') overrides the default below.
const N8N_WEBHOOK_URL = 'https://n8n.telecoop.net/webhook/telecoop-overdue'; // Production URL
// Test URL (requires "Execute workflow" active in n8n): 'https://debian.tail6d058d.ts.net/webhook-test/telecoop-overdue'
const N8N_ALLOWED_ACTIONS = ['disable', 'enable', 'disconnect', 'recon', 'paid', 'ping'];

/**
 * Resolves and validates the configured n8n webhook URL.
 * @return {string}
 */
function getN8nWebhookUrl() {
  var propUrl = '';
  try {
    propUrl = PropertiesService.getScriptProperties().getProperty('N8N_WEBHOOK_URL') || '';
  } catch (err) {
    propUrl = '';
  }
  var url = String(propUrl || N8N_WEBHOOK_URL || '').trim();
  if (!url) {
    throw new Error('[CONFIG_ERROR] N8N_WEBHOOK_URL is not configured in Script Properties or n8n.gs.');
  }
  if (!/^https?:\/\/.+/i.test(url)) {
    throw new Error('[CONFIG_ERROR] N8N_WEBHOOK_URL must start with http:// or https:// (got: ' + url + ').');
  }
  return url;
}

/**
 * Validates action name and ensures every account has a non-empty PPPoE username.
 * @param {string} action
 * @param {Array<Object>} accounts
 * @return {Array<Object>}
 */
function validateN8nAccounts(action, accounts) {
  var act = String(action || '').trim().toLowerCase();
  if (N8N_ALLOWED_ACTIONS.indexOf(act) < 0) {
    throw new Error('[CONFIG_ERROR] Unsupported n8n action "' + act + '". Allowed: ' + N8N_ALLOWED_ACTIONS.join(', '));
  }
  if (!Array.isArray(accounts) || !accounts.length) {
    throw new Error('[DATA_ERROR] No accounts provided for MikroTik action "' + act + '".');
  }
  return accounts.map(function (item, idx) {
    var o = item || {};
    var pppoe = String(o.pppoe || '').trim();
    var account = String(o.account || '').trim();
    var name = String(o.name || '').trim();
    if (!pppoe) {
      throw new Error('[DATA_ERROR] Missing PPPoE Name for ' + (account ? 'Account #' + account : 'item #' + (idx + 1)) + (name ? ' (' + name + ')' : '') + '. Check "Account Name" in Overdues or "PPPoE Name" in Database.');
    }
    return { account: account, name: name, pppoe: pppoe };
  });
}

/**
 * Extracts host/path summary from URL without leaking query secrets.
 * @param {string} url
 * @return {string}
 */
function n8nUrlLabel(url) {
  var m = String(url).match(/^https?:\/\/([^\/]+)(\/[^?]*)?/i);
  return m ? m[1] + (m[2] || '') : String(url);
}

/**
 * Builds a clear diagnostic error message from n8n HTTP status and JSON body.
 * @param {number} code
 * @param {string} rawBody
 * @param {string} url
 * @return {string}
 */
function formatN8nError(code, rawBody, url) {
  var bodyStr = String(rawBody || '').trim();
  var parsed = null;
  try {
    if (bodyStr) parsed = JSON.parse(bodyStr);
  } catch (_) {
    parsed = null;
  }

  // Per-account failure breakdown from n8n workflow
  if (parsed && Array.isArray(parsed.failed) && parsed.failed.length) {
    var details = parsed.failed.slice(0, 5).map(function (f) {
      var tag = f.stage ? '[' + f.stage + '] ' : '';
      var who = f.pppoe ? f.pppoe + ': ' : '';
      var msg = f.error || f.message || 'failed';
      return tag + who + msg;
    }).join('; ');
    var extra = parsed.failed.length > 5 ? ' (+' + (parsed.failed.length - 5) + ' more)' : '';
    var prefix = parsed.count > 1 ? parsed.failed.length + ' of ' + parsed.count + ' account(s) failed — ' : '';
    return prefix + details + extra;
  }

  // Structured single error JSON from n8n workflow
  if (parsed && parsed.stage) {
    return '[' + parsed.stage + '] ' + (parsed.pppoe ? parsed.pppoe + ': ' : '') +
      (parsed.error || parsed.message || 'MikroTik operation failed') +
      (parsed.step ? ' (at ' + parsed.step + ')' : '');
  }

  // Specific n8n webhook registration errors (HTTP 404)
  if (code === 404 && /not registered/i.test(bodyStr)) {
    if (/\/webhook-test\//i.test(url)) {
      return '[N8N_TEST_NOT_LISTENING] n8n Test Webhook is not listening. Click "Execute workflow" in n8n or switch N8N_WEBHOOK_URL to Production.';
    }
    return '[N8N_WORKFLOW_INACTIVE] n8n Production Webhook is inactive. Turn ON the workflow toggle in n8n (top-right switch).';
  }

  if (code === 401 || code === 403) {
    return '[N8N_AUTH_ERROR] n8n webhook rejected access (HTTP ' + code + ').';
  }
  if (code === 408 || code === 504) {
    return '[N8N_TIMEOUT] Request timed out (HTTP ' + code + '). Check if n8n and MikroTik (10.100.0.1) are online.';
  }
  if (parsed && (parsed.message || parsed.error)) {
    return '[N8N_HTTP_' + code + '] ' + (parsed.message || parsed.error) + (parsed.hint ? ' (' + parsed.hint + ')' : '');
  }

  var snippet = bodyStr ? bodyStr.slice(0, 200) : 'Empty response';
  return '[N8N_HTTP_' + code + '] ' + snippet;
}

/**
 * Dispatches single or bulk Overdue action to n8n in one HTTP request to update MikroTik.
 * Strict mode: throws a descriptive fallback error before any Sheet update occurs.
 *
 * @param {string} action - 'disable' | 'enable' | 'disconnect' | 'recon' | 'paid' | 'ping'
 * @param {Array<Object>} accounts - [{ account, name, pppoe }]
 * @return {Object} { ok: true, data: ... }
 */
function callN8n(action, accounts) {
  var url = getN8nWebhookUrl();
  var act = String(action || '').trim().toLowerCase();
  var cleanAccounts = validateN8nAccounts(act, accounts);

  var payload = {
    action: act,
    mode: cleanAccounts.length > 1 ? 'bulk' : 'single',
    count: cleanAccounts.length,
    timestamp: new Date().toISOString(),
    pppoe: cleanAccounts.map(function (a) { return a.pppoe; }),
    accounts: cleanAccounts
  };

  var options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  var response;
  try {
    response = UrlFetchApp.fetch(url, options);
  } catch (err) {
    var msg = String((err && err.message) || err);
    throw new Error('[N8N_UNREACHABLE] Cannot reach n8n (' + n8nUrlLabel(url) + '): ' + msg);
  }

  var code = response.getResponseCode();
  var rawBody = response.getContentText() || '';

  if (code < 200 || code >= 300) {
    var errText = formatN8nError(code, rawBody, url);
    if (typeof console !== 'undefined' && console.error) console.error('callN8n failed:', act, errText);
    throw new Error(errText);
  }

  // Even on HTTP 200, verify JSON body does not report ok: false or partial failures
  var parsed = null;
  if (rawBody.trim()) {
    try {
      parsed = JSON.parse(rawBody);
    } catch (parseErr) {
      throw new Error('[N8N_RESPONSE_INVALID] n8n returned non-JSON response on HTTP ' + code + ': ' + rawBody.slice(0, 160));
    }
    if (parsed && (parsed.ok === false || (Array.isArray(parsed.failed) && parsed.failed.length > 0))) {
      var bodyErr = formatN8nError(code, rawBody, url);
      if (typeof console !== 'undefined' && console.error) console.error('callN8n reported failure:', act, bodyErr);
      throw new Error(bodyErr);
    }
  }

  return { ok: true, data: parsed };
}

/**
 * Safe read-only diagnostic helper you can run directly in the Apps Script Editor
 * to verify Apps Script -> n8n -> MikroTik (10.100.0.1) GET /rest/ppp/secret connectivity.
 * Does NOT modify any PPPoE account or Sheet row.
 *
 * @param {string=} pppoeName Optional PPPoE name to look up on MikroTik.
 * @return {Object}
 */
function testN8nConnection(pppoeName) {
  var target = String(pppoeName || 'test-check').trim();
  var res = callN8n('ping', [{ account: 'DIAGNOSTIC', name: 'Connection Test', pppoe: target }]);
  if (typeof console !== 'undefined' && console.log) {
    console.log('testN8nConnection OK:', JSON.stringify(res));
  }
  return res;
}
