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

// The Open Responses integration [#1059]: the vendor-neutral spec derived from the OpenAI
// Responses API (https://www.openresponses.org), POST {host}[/v1]/responses, implemented by
// Perplexity, OpenRouter, Ollama, LM Studio, vLLM and others. The request and stream format
// is shared with the OpenAI Responses integration (js/api/responses-core.js); the transport
// (a user host, the endpoint policy, the redirects, the extra headers) follows the
// OpenAI-compatible one (js/api/openai_comp.js). Only spec fields are sent: none of the
// OpenAI-only parameters or capability gating of js/api/openai_responses.js.

import {
    mergeHeaders,
    parseExtraBody,
    parseExtraHeaders
} from './api-utils.js';
import {
    fetchWithRetry,
    isRedirectFailed
} from './api-retry.js';
import {
    buildResponsesInput,
    extractOutputText,
    extractResponsesUsage
} from './responses-core.js';
import {
    checkEndpoint,
    endpointProblemText
} from '../mzta-endpoint-policy.js';

// Local servers (Ollama, LM Studio, vLLM...) may load the model before they send the
// response headers, so a chat request gets a longer per-attempt timeout.
const OPEN_RESPONSES_CHAT_TIMEOUT_MS = 300000;

// The spec defines usage on every response; a server that leaves it out gives null.
export const supportsUsageData = true;

// Below this value max_output_tokens is treated as "not configured", as for the OpenAI
// Responses integration: the OpenAI-derived servers reject a smaller one.
export const OPEN_RESPONSES_MIN_MAX_OUTPUT_TOKENS = 16;

// The values the spec defines (ReasoningEffortEnum, ReasoningSummaryEnum). The settings
// offer these; an extra_body `reasoning` entry wins, so a provider's own value (Perplexity's
// "max") can still be sent.
export const OPEN_RESPONSES_REASONING_EFFORTS = ['none', 'low', 'medium', 'high', 'xhigh'];
export const OPEN_RESPONSES_REASONING_SUMMARIES = ['auto', 'concise', 'detailed'];

/**
 * Normalize the usage of an Open Responses answer (a streamed event or a plain body).
 * Never throws.
 *
 * @param {object} raw a stream event or a full response body
 * @returns {object|null} the normalized usage, or null when there is none
 */
export function extractUsage(raw) {
  return extractResponsesUsage(raw, 'open_responses', 'Open Responses');
}


export class OpenResponses {

  host = '';
  model = '';
  apiKey = '';
  use_v1 = true;
  stream = false;
  instructions = '';
  temperature = '';
  top_p = '';
  max_output_tokens = 0;
  reasoning_effort = '';
  reasoning_summary = '';
  store = false;
  extra_body = '';
  extra_headers = '';
  approved_insecure_origins = [];
  // The redirect outcome of the last request (see checkRedirected() in api-retry.js):
  // null when it says nothing, {redirected: false} for a success with no redirect, or
  // {redirected: true, url, failed}. The caller saves it (js/mzta-endpoint-redirects.js);
  // the worker forwards it with an 'endpoint_redirect' message.
  redirect_info = null;

  constructor({
    host = '',
    model = '',
    apiKey = '',
    use_v1 = true,
    stream = false,
    instructions = '',
    temperature = '',
    top_p = '',
    max_output_tokens = 0,
    reasoning_effort = '',
    reasoning_summary = '',
    store = false,
    extra_body = '',
    extra_headers = '',
    approved_insecure_origins = [],
  } = {}) {
    this.host = (host || '').trim().replace(/\/+$/, "");
    this.model = model;
    this.apiKey = apiKey;
    this.use_v1 = use_v1;
    this.stream = stream;
    this.instructions = typeof instructions === 'string' ? instructions : '';
    this.temperature = temperature;
    this.top_p = top_p;
    this.max_output_tokens = max_output_tokens;
    this.reasoning_effort = typeof reasoning_effort === 'string' ? reasoning_effort.trim() : '';
    this.reasoning_summary = typeof reasoning_summary === 'string' ? reasoning_summary.trim() : '';
    this.store = store === true;
    this.extra_body = extra_body;
    this.extra_headers = extra_headers;
    // The unencrypted origins the caller confirmed (js/mzta-endpoint-approvals.js):
    // the endpoint is checked against them before every request [#1000].
    this.approved_insecure_origins = Array.isArray(approved_insecure_origins) ? approved_insecure_origins : [];
  }

  _url = (path) => this.host + (this.use_v1 ? "/v1" : "") + path;

  // The error result of a request that must not be sent, or null. Same contract as a
  // network failure, so every caller already handles it.
  _endpointRefused = () => {
    const check = checkEndpoint(this.host, this.approved_insecure_origins);
    if (check.ok) return null;
    console.error("[ThunderAI] Open Responses API request not sent: " + endpointProblemText(check.problem));
    return { ok: false, is_exception: true, is_aborted: false, endpoint_problem: check.problem,
      error: "Open Responses API request not sent: " + endpointProblemText(check.problem) };
  }

  // Starts a request: forgets the previous redirect outcome and returns the onRedirect
  // callback that records the new one.
  _trackRedirect = () => {
    this.redirect_info = null;
    return (info) => { this.redirect_info = info; };
  }

  // The headers of a request: the user's extra headers, under the ones ThunderAI manages,
  // which always win. The API key is optional (local servers). Never log the result: it
  // may carry secrets.
  _headers = () => {
    const managed = { "Content-Type": "application/json" };
    if (this.apiKey !== '') managed["Authorization"] = "Bearer " + this.apiKey;
    return mergeHeaders(parseExtraHeaders(this.extra_headers), managed);
  }

  _exceptionResult = (error, retryConfig = {}) => {
    console.error("[ThunderAI] Open Responses API request failed: " + error);
    return {
      ok: false,
      is_exception: true,
      is_redirect: isRedirectFailed(error),
      is_aborted: retryConfig.signal?.aborted === true,
      error: "Open Responses API request failed: " + error,
    };
  }

  // {ok: false, error: <raw body>, status, statusText} for an HTTP error.
  _httpErrorResult = async (response) => {
    const errorDetail = await response.text();
    console.error("[ThunderAI] Open Responses API request failed: " + response.status + " " + response.statusText + ", Detail: " + errorDetail);
    return { ok: false, error: errorDetail, status: response.status, statusText: response.statusText };
  }

  /**
   * The request body of a turn. The user-supplied extra data is spread first on purpose:
   * every parameter ThunderAI manages must win over it, so a wrong entry cannot change
   * the model or break the streaming. `reasoning` is the one exception, set before it: an
   * extra body `reasoning` entry replaces the configured one, so a provider's own value
   * can still be sent.
   *
   * @param {Array<{role: string, content: string}>} messages the turns to send
   * @param {string|null} previous_response_id the response to continue, store mode only
   * @returns {object}
   */
  buildRequestBody = (messages, previous_response_id = null) => {
    const tempFloat = parseFloat(this.temperature);
    const topPFloat = parseFloat(this.top_p);
    const maxOutputTokensInt = parseInt(this.max_output_tokens);
    const reasoning_obj = {
      ...(this.reasoning_effort !== '' ? { 'effort': this.reasoning_effort } : {}),
      ...(this.reasoning_summary !== '' ? { 'summary': this.reasoning_summary } : {}),
    };

    const body = {
      ...(Object.keys(reasoning_obj).length > 0 ? { 'reasoning': reasoning_obj } : {}),
      ...parseExtraBody(this.extra_body),
      model: this.model,
      input: buildResponsesInput(messages),
      stream: this.stream,
      ...(this.instructions.trim() !== '' ? { 'instructions': this.instructions } : {}),
      ...(this.temperature !== '' && !Number.isNaN(tempFloat) ? { 'temperature': tempFloat } : {}),
      ...(this.top_p !== '' && !Number.isNaN(topPFloat) ? { 'top_p': topPFloat } : {}),
      ...(!Number.isNaN(maxOutputTokensInt) && maxOutputTokensInt >= OPEN_RESPONSES_MIN_MAX_OUTPUT_TOKENS ? { 'max_output_tokens': maxOutputTokensInt } : {}),
    };

    // Stateless by default: nothing is stored, the whole history goes with every turn and
    // neither store nor previous_response_id is sent (some servers, such as Ollama, support
    // only this). With the store option on, the response is stored and the next turn
    // continues it.
    if (this.store) {
      body.store = true;
      if (previous_response_id) body.previous_response_id = previous_response_id;
    } else {
      delete body.store;
      delete body.previous_response_id;
    }
    return body;
  }

  fetchModels = async (retryConfig = {}) => {
    try{
      const onRedirect = this._trackRedirect();
      const refused = this._endpointRefused();
      if (refused) return refused;

      const headers = this._headers();
      if(this.host.includes('openrouter.ai')) {
        headers['HTTP-Referer'] = 'https://micz.it/thunderbird-addon-thunderai/';
        headers['X-Title'] = 'ThunderAI';
      }

      // /models is not part of the Open Responses spec: most servers have it (OpenAI
      // shape { data: [...] }, or a bare array); when it fails the model is entered by hand.
      const response = await fetchWithRetry(this._url("/models"), {
          method: "GET",
          headers: headers,
      }, { label: 'Open Responses', ...retryConfig, onRedirect });

      if (!response.ok) return await this._httpErrorResult(response);

      const output_response = await response.json();
      let list = [];
      if (Array.isArray(output_response)) {
        list = output_response;
      } else if (Array.isArray(output_response?.data)) {
        list = output_response.data;
      }
      return { ok: true, response: list };
    }catch (error) {
      return this._exceptionResult(error, retryConfig);
    }
  }

  fetchResponse = async (messages, previous_response_id = null, retryConfig = {}) => {
    try{
      const onRedirect = this._trackRedirect();
      const refused = this._endpointRefused();
      if (refused) return refused;
      return await fetchWithRetry(this._url("/responses"), {
          method: "POST",
          headers: this._headers(),
          body: JSON.stringify(this.buildRequestBody(messages, previous_response_id)),
      }, { label: 'Open Responses', timeoutMs: OPEN_RESPONSES_CHAT_TIMEOUT_MS, ...retryConfig, onRedirect });
    }catch (error) {
      return this._exceptionResult(error, retryConfig);
    }
  }

  /**
   * The connection test: a minimal non-streamed request to /responses, so a server whose
   * /models answers but whose /responses does not is never reported as connected. Only the
   * model and a one-word input: no extra body, no options. Same result contract as
   * fetchModels(): {ok: true, text} when the server answered with a Responses body that did
   * not fail; an HTTP error with its raw body; a failed response as an error whose body is
   * {"error": <its error>}; anything else as an exception.
   */
  testResponse = async (retryConfig = {}) => {
    try{
      const onRedirect = this._trackRedirect();
      const refused = this._endpointRefused();
      if (refused) return refused;
      const response = await fetchWithRetry(this._url("/responses"), {
          method: "POST",
          headers: this._headers(),
          body: JSON.stringify({
            model: this.model,
            input: buildResponsesInput([{ role: 'user', content: 'Hi' }]),
            stream: false,
            max_output_tokens: OPEN_RESPONSES_MIN_MAX_OUTPUT_TOKENS,
          }),
      }, { label: 'Open Responses', ...retryConfig, onRedirect });

      if (!response.ok) return await this._httpErrorResult(response);

      const body = await response.json();
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        throw new Error("the answer is not a response object");
      }
      if (body.status === 'failed') {
        return { ok: false, error: JSON.stringify({ error: body.error ?? {} }), status: response.status, statusText: response.statusText };
      }
      // A response cut by max_output_tokens (status "incomplete") still proves the endpoint works.
      return { ok: true, text: extractOutputText(body), usage: extractUsage(body) };
    }catch (error) {
      return this._exceptionResult(error, retryConfig);
    }
  }

}
