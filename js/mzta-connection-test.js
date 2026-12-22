/*
 *  ThunderAI [https://micz.it/thunderbird-addon-thunderai/]
 *  Copyright (C) 2024 - 2026  Mic (m@micz.it)

 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU General Public License as published by
 *  the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.

 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU General Public License for more details.

 *  You should have received a copy of the GNU General Public License
 *  along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

// Lightweight, non-persistent connectivity check for the Connection Settings panel.
// It reuses each provider class' existing fetchModels() method (the same call the
// per-provider "Fetch models" buttons use) so URL/header/auth logic is never duplicated.
// It reads the CURRENT form field values (saved or not) and does not save anything.

import { OpenAI } from './api/openai_responses.js';
import { GoogleGemini } from './api/google_gemini.js';
import { Anthropic } from './api/anthropic.js';
import { Ollama } from './api/ollama.js';
import { OpenAIComp } from './api/openai_comp.js';
import { OpenResponses } from './api/open_responses.js';
import { prepareOriginURL } from './mzta-utils.js';
import { MANAGED_SECRET_MARKER } from './mzta-managed.js';
import { resolveEndpointAccess } from './mzta-endpoint-access.js';
import {
    isLoopbackHost,
    parseEndpoint
} from './mzta-endpoint-policy.js';
import {
    redirectTarget,
    saveEndpointRedirect
} from './mzta-endpoint-redirects.js';

const CONN_TEST_TIMEOUT_MS = 10000;

// The limit of a test that is a real generation (Open Responses): a local server may have
// to load the model before it answers.
const CONN_TEST_GENERATION_TIMEOUT_MS = 60000;

function _val(id) {
  const el = document.getElementById(id);
  return el ? el.value : '';
}

// Provider registry: for each testable connection_type, how to build the client from the
// current form fields (each callback gets the field-id prefix: '' on the options page and
// in the wizard, e.g. 'summarize_' on the feature pages), its display-name i18n key, the id
// of its API key field without the prefix (if any), the id of its host field for a custom
// endpoint (checked by js/mzta-endpoint-access.js), and how to obtain the needed host
// permission. chatgpt_web is intentionally absent (no testable endpoint).
const TESTABLE = {
  chatgpt_api: {
    nameKey: 'prefs_Connection_type_ChatGPT_API',
    keyId: 'chatgpt_api_key',
    makeClient: (p) => new OpenAI({ apiKey: _val(p + 'chatgpt_api_key') }),
    requestPermission: async () =>
      messenger.permissions.request({ origins: ['https://*.openai.com/*'] }),
  },
  google_gemini_api: {
    nameKey: 'prefs_Connection_type_Google_Gemini_API',
    keyId: 'google_gemini_api_key',
    makeClient: (p) => new GoogleGemini({ apiKey: _val(p + 'google_gemini_api_key') }),
    requestPermission: async () =>
      messenger.permissions.request({ origins: ['https://generativelanguage.googleapis.com/*'] }),
  },
  anthropic_api: {
    nameKey: 'prefs_Connection_type_Anthropic_API',
    keyId: 'anthropic_api_key',
    makeClient: (p) => new Anthropic({
      apiKey: _val(p + 'anthropic_api_key'),
      version: _val(p + 'anthropic_version'),
    }),
    requestPermission: async () =>
      messenger.permissions.request({ origins: ['https://*.anthropic.com/*'] }),
  },
  ollama_api: {
    nameKey: 'prefs_Connection_type_Ollama_API',
    keyId: 'ollama_api_key',
    hostId: 'ollama_host',
    makeClient: (p) => new Ollama({
      host: _val(p + 'ollama_host'),
      api_key: _val(p + 'ollama_api_key'),
    }),
    // /api/version rather than the default fetchModels() (/api/tags): it answers
    // whatever is installed, so it separates "server unreachable / CORS not
    // configured" from "reachable but no models pulled", which /api/tags conflates.
    testMethod: 'fetchVersion',
    requestPermission: async (p) => _requestHostPermission(_val(p + 'ollama_host')),
  },
  openai_comp_api: {
    nameKey: 'prefs_Connection_type_OpenAI_Comp_API',
    keyId: 'openai_comp_api_key',
    hostId: 'openai_comp_host',
    makeClient: (p) => {
      const use_v1_el = document.getElementById(p + 'openai_comp_use_v1');
      return new OpenAIComp({
        host: _val(p + 'openai_comp_host'),
        apiKey: _val(p + 'openai_comp_api_key'),
        use_v1: use_v1_el ? use_v1_el.checked : true,
        extra_headers: _val(p + 'openai_comp_extra_headers'),
      });
    },
    requestPermission: async (p) => _requestHostPermission(_val(p + 'openai_comp_host')),
  },
  open_responses_api: {
    nameKey: 'prefs_Connection_type_Open_Responses_API',
    keyId: 'open_responses_api_key',
    hostId: 'open_responses_host',
    // The test is a real request to /responses (testResponse()), never /models alone: a
    // server whose /models answers while /responses does not must not read "Connected".
    // That request needs a model.
    modelId: 'open_responses_model',
    missingModelKey: 'open_responses_empty_model',
    makeClient: (p) => {
      const use_v1_el = document.getElementById(p + 'open_responses_use_v1');
      return new OpenResponses({
        host: _val(p + 'open_responses_host'),
        apiKey: _val(p + 'open_responses_api_key'),
        model: _val(p + 'open_responses_model'),
        use_v1: use_v1_el ? use_v1_el.checked : true,
        extra_headers: _val(p + 'open_responses_extra_headers'),
      });
    },
    testMethod: 'testResponse',
    timeoutMs: CONN_TEST_GENERATION_TIMEOUT_MS,
    requestPermission: async (p) => _requestHostPermission(_val(p + 'open_responses_host')),
  },
};

// Mirrors the CORS "give permission" buttons: localhost hosts need <all_urls>,
// remote hosts need the specific origin.
async function _requestHostPermission(host) {
  const h = (host || '').trim();
  if (h === '') return false;
  if (h.includes('localhost') || h.includes('127.0.0.1')) {
    return messenger.permissions.request({ origins: ['<all_urls>'] });
  }
  return messenger.permissions.request({ origins: [prepareOriginURL(h)] });
}

// Returns the registry entry for a connection type, or null if it has no testable endpoint.
export function getTestableConnection(connType) {
  return TESTABLE[connType] || null;
}

// True if the given connection type exposes a testable endpoint (everything but chatgpt_web).
export function isTestableConnection(connType) {
  return !!TESTABLE[connType];
}

// The "unreachable" message. For an https: server on another machine it adds how to
// reach a server that does not speak TLS [#1062]: a remote http:// address is upgraded
// to https:// where it is typed, so a plain-http server fails here.
function _networkError(host) {
  const message = browser.i18n.getMessage('connTest_error_network');
  const parsed = parseEndpoint(host);
  if (!parsed.ok || parsed.url.protocol !== 'https:' || isLoopbackHost(parsed.url.hostname)) return message;
  return message + ' ' + browser.i18n.getMessage('endpoint_tls_hint');
}

// Interpret a fetchModels() result / thrown error into a user-facing message key.
function _mapError(data, host = '') {
  // A redirect that could not be followed, or that ended in an error: say so, and what
  // to enter instead.
  if (data && data.is_redirect) {
    return browser.i18n.getMessage('api_error_redirect');
  }
  // Network / CORS / thrown exception (no HTTP response reached us).
  if (data && data.is_exception) {
    return _networkError(host);
  }
  // HTTP error: data.error holds the raw response body (often JSON with .error.message;
  // Ollama's is {"error": "<message>"}), data.status / data.statusText the response's.
  let detail = '';
  try {
    const parsed = JSON.parse(data.error);
    if (typeof parsed?.error?.message === 'string') detail = parsed.error.message;
    else if (typeof parsed?.error === 'string') detail = parsed.error;
  } catch (e) {
    detail = typeof data.error === 'string' ? data.error : '';
  }
  // A rejected key: a 401, or a message about the key itself (Gemini answers a wrong key
  // with a 400). Never a 403: that is a valid key without access to the resource (Claude's
  // "Your API key does not have permission..."), and its own message says so better than
  // "check your API key".
  const lower = detail.toLowerCase();
  const aboutKey = lower.includes('api key') || lower.includes('api-key') ||
      lower.includes('unauthorized') || lower.includes('authentication');
  if (data.status === 401 || (data.status !== 403 && aboutKey)) {
    return browser.i18n.getMessage('connTest_error_auth');
  }
  if (detail.trim()) return detail;
  // The server answered, with nothing to say: its status, never "unreachable".
  if (data.status) return ('HTTP ' + data.status + ' ' + (data.statusText || '')).trim();
  return _networkError(host);
}

// Runs the connectivity check for the current form values of `connType`, read from the
// fields whose ids start with `idPrefix`.
// Returns { status: 'ok', apiName, redirectTo } or { status: 'error', message };
// redirectTo is the address a custom endpoint redirected to ('' when it did not).
// showConnTestResult() shows it on a strip.
// Non-destructive: reads form fields only, saves nothing.
export async function runConnectionTest(connType, idPrefix = '') {
  const entry = getTestableConnection(connType);
  if (!entry) {
    return { status: 'error', message: browser.i18n.getMessage('connTest_error_network') };
  }

  const apiName = browser.i18n.getMessage(entry.nameKey) || connType;

  // A key supplied by the organization's policy never reaches this page: the field holds a
  // placeholder, which must not be sent to the provider as if it were the key.
  if (entry.keyId && _val(idPrefix + entry.keyId) === MANAGED_SECRET_MARKER) {
    return { status: 'error', message: browser.i18n.getMessage('connTest_managed_api_key') };
  }

  // A test that needs a model (a real chat request) ends here without one, before anything
  // is asked or sent. Synchronous, like the endpoint check below.
  if (entry.modelId && _val(idPrefix + entry.modelId).trim() === '') {
    return { status: 'error', message: browser.i18n.getMessage(entry.missingModelKey) };
  }

  // A custom endpoint that cannot be used (not a URL, credentials in it, plain http:// to
  // another machine) ends here, before anything is asked or sent [#1000, #1062].
  // Synchronous on purpose: permissions.request() is only allowed from a user input
  // handler, so it must stay the first await after the click. An empty host is left to the
  // permission step, which reports it as before.
  const host = entry.hostId ? _val(idPrefix + entry.hostId) : '';
  if (host.trim() !== '') {
    const access = resolveEndpointAccess(host);
    if (!access.ok) return { status: 'error', message: access.message };
  }

  // Ensure we have the host permission the request needs (mirrors the fetch-models buttons).
  const granted = await entry.requestPermission(idPrefix);
  if (!granted) {
    return { status: 'error', message: browser.i18n.getMessage('Optional_Permission_Denied_Model_Fetching') };
  }

  const client = entry.makeClient(idPrefix);

  const timeoutMs = entry.timeoutMs || CONN_TEST_TIMEOUT_MS;
  const timeout = new Promise((resolve) =>
    setTimeout(() => resolve({ __timeout: true }), timeoutMs));

  // Most providers probe with fetchModels(); an entry may name a cheaper or more
  // precise endpoint instead (Ollama uses fetchVersion()). Every such method shares
  // the same {ok, error, is_exception} result contract.
  const probe = entry.testMethod || 'fetchModels';

  let data;
  try {
    // The probe resolves with {ok, error, is_exception}; the catch is a safety net for an unexpected throw.
    // No automatic retry: the test must report the current state of the
    // connection right away, well within timeoutMs. fetchVersion()
    // ignores the argument.
    data = await Promise.race([client[probe]({ maxRetries: 0, timeoutMs }), timeout]);
  } catch (error) {
    return { status: 'error', message: _networkError(host) };
  }

  // A custom endpoint reports whether it redirected [#1000]: saved for the note under its
  // host field, which the panel shows from the storage.
  if (entry.hostId) await saveEndpointRedirect(client.host, client.redirect_info);

  if (data && data.__timeout) {
    return { status: 'error', message: browser.i18n.getMessage('connTest_error_timeout') };
  }

  if (data && data.ok) {
    // Reached through a redirect [#1000]: the test is a GET (a POST only for Open
    // Responses), and a GET cannot tell whether the chat (a POST) survives it: the strip
    // says so.
    const info = entry.hostId ? client.redirect_info : null;
    const redirectTo = info?.redirected === true ? redirectTarget(client.host, info.url, info.from) : '';
    return { status: 'ok', apiName, redirectTo };
  }

  return { status: 'error', message: _mapError(data || {}, host) };
}

// Show the result of runConnectionTest() on a strip: green when the server answered,
// amber when it answered through a redirect, red otherwise.
export function showConnTestResult(result, strip = document.getElementById('mzta_conn_test')) {
  if (result.status !== 'ok') {
    setConnTestState('error', result.message, strip);
  } else if (result.redirectTo) {
    setConnTestState('warning', browser.i18n.getMessage('connTest_ok_redirect', [result.apiName, result.redirectTo]), strip);
  } else {
    setConnTestState('ok', result.apiName, strip);
  }
}

// Update a connection test strip (.conn_test_strip): visual state, status text and
// action link. `strip` defaults to the single #mzta_conn_test of the options page, the
// setup wizard and the feature pages; Custom Prompts passes the strip of one form.
// state: 'idle' | 'loading' | 'ok' | 'warning' | 'error'. message: ok→api name,
// warning→the whole text, error→detail.
export function setConnTestState(state, message, strip = document.getElementById('mzta_conn_test')) {
  const textEl = strip?.querySelector('.conn_test_text');
  const linkEl = strip?.querySelector('.conn_test_link');
  if (!strip || !textEl || !linkEl) return;
  strip.setAttribute('data-state', state);
  switch (state) {
    case 'loading':
      textEl.textContent = browser.i18n.getMessage('connTest_testing');
      linkEl.style.display = 'none';
      break;
    case 'ok':
      textEl.textContent = browser.i18n.getMessage('connTest_ok', [message || '']);
      linkEl.textContent = browser.i18n.getMessage('connTest_link_retest');
      linkEl.style.display = '';
      break;
    case 'warning':
      textEl.textContent = message || '';
      linkEl.textContent = browser.i18n.getMessage('connTest_link_retest');
      linkEl.style.display = '';
      break;
    case 'error':
      textEl.textContent = browser.i18n.getMessage('connTest_error', [message || '']);
      linkEl.textContent = browser.i18n.getMessage('connTest_link_retry');
      linkEl.style.display = '';
      break;
    case 'idle':
    default:
      textEl.textContent = browser.i18n.getMessage('connTest_idle');
      linkEl.textContent = browser.i18n.getMessage('connTest_link_test');
      linkEl.style.display = '';
      break;
  }
}
