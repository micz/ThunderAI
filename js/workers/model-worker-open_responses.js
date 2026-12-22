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
 *
 *
 *  This file contains a modified version of the code from the project at https://github.com/boxabirds/chatgpt-frontend-nobuild
 *  The original code has been released under the Apache License, Version 2.0.
 */

// The Open Responses model worker [#1059]. Same message protocol and turn lifecycle as the
// OpenAI Responses worker; the stream is read with the shared core (js/api/responses-core.js).
// The spec lets providers add item types and events of their own (Perplexity's
// search_results items, its response.reasoning.search_* events): anything not handled below
// is ignored, never an error.

import {
    OpenResponses,
    extractUsage
} from '../api/open_responses.js';
import {
    extractErrorMessage,
    findErrorMessage
} from '../api/openai_comp.js';
import {
    errorEventText,
    incompleteReason,
    parseSSEDataLines,
    reasoningContentText,
    reasoningSummaryText,
    responseFailedText
} from '../api/responses-core.js';
import {
    createIdleTimer,
    idleTimeoutMessage,
    idleTimeoutReason,
    isUserStopReason,
    resolveIdleTimeoutMs,
    userStopReason
} from '../api/api-idle-timer.js';
import { readResponseBody } from '../api/api-retry.js';
import { taLogger } from '../mzta-logger.js';
import {
    initUsageEmitter,
    nextUsageMessageId,
    postUsageData
} from './usage-emitter.js';

const PREF_PREFIX = 'open_responses_';
const I18N_FAILED = 'open_responses_api_request_failed';

let client = null;
let stopStreaming = false;
let i18nStrings = null;
let do_debug = false;
let taLog = null;
// Set only while waiting for the response headers (including the retry
// backoff): Stop aborts the request then, and the turn ends as requestAborted.
let requestAbort = null;
// The turn's controller while its stream is read: Stop aborts it with
// userStopReason(), which ends a pending reader.read() at once, a stall
// included, and the turn ends as a Stop (stopTurn()).
let streamAbort = null;
// ms without any data before a stream is given up (api_stream_idle_timeout, 0 = never).
let idleTimeoutMs = 0;

let conversationHistory = [];
let assistantResponseAccumulator = '';
let thinkingAccumulator = '';
// Used only with the store option on: the id of the last completed response.
let previous_response_id = null;
// previous_response_id as it was before the current turn: a failed turn must not
// leave the next one chained to a response that failed.
let previous_response_id_before_turn = null;
let usageData = null;

// The id the window binds this response's usage badge to. Assigned when the
// request goes out, so the 'usage' message and the answer it belongs to agree.
let usageMessageId = null;

export function getUsageData() {
    return usageData;
}

// Only the provider, the model and the token counts. Never the request URL or the
// headers: a custom endpoint may carry the API key in the query string, and a header
// map carries it outright.
function logUsageData(usage) {
    if (!taLog || !taLog.do_debug || usage === null) return;
    taLog.log("usage data captured: " + JSON.stringify(usage));
}

// The reasoning deltas: the summary (reasoning_summary_text), the raw reasoning of the
// spec (response.reasoning.delta), and OpenAI's name for it (reasoning_text), which the
// OpenAI-derived servers send.
const REASONING_DELTA_EVENTS = [
    'response.reasoning_summary_text.delta',
    'response.reasoning.delta',
    'response.reasoning_text.delta',
];

// A turn that fails once the question was sent: the partial answer is dropped and the
// unanswered question leaves the history, as after an abort, so the next turn does not
// send it twice; the chain goes back to the last response that completed.
function abandonTurn() {
    conversationHistory.pop();
    previous_response_id = previous_response_id_before_turn;
    assistantResponseAccumulator = '';
    thinkingAccumulator = '';
}

function failedText(detail) {
    return i18nStrings[I18N_FAILED] + ": " + detail;
}

// The text of an error thrown while reading the stream.
function streamErrorText(error) {
    if (error instanceof TypeError && String(error.message).includes('Error in input stream')) {
        return i18nStrings['error_connection_interrupted'] + ": " + error.message;
    }
    return failedText(error && error.message ? error.message : String(error));
}

// A turn stopped by the user once streaming: the partial answer stays in the history and
// the turn ends with tokensDone, as a completed one.
// With the store option on, the stopped response never completed and cannot be continued:
// the chain is dropped, so the next turn sends the whole history, the stopped answer included.
function stopTurn() {
    stopStreaming = false;
    previous_response_id = null;
    taLog.log("AI full reasoning [STOPPED]: " + thinkingAccumulator);
    taLog.log("AI full response [STOPPED]: " + assistantResponseAccumulator);
    conversationHistory.push({ role: 'assistant', content: assistantResponseAccumulator });
    assistantResponseAccumulator = '';
    // Separate from tokensDone and free of any response text: see usage-emitter.js.
    postUsageData(usageData, usageMessageId);
    postMessage({ type: 'tokensDone', payload: { thinking: thinkingAccumulator } });
    thinkingAccumulator = '';
}

function idleTimeoutText() {
    return failedText(idleTimeoutMessage(i18nStrings, idleTimeoutMs));
}

// The error text of an HTTP error (or of a request that never got an answer).
function httpErrorText(response, errorBodyText) {
    if (response.is_exception === true) {
        // A redirect that could not be followed, or that ended in an error [#1000].
        if (response.is_redirect === true && i18nStrings?.api_error_redirect) {
            return i18nStrings.api_error_redirect;
        }
        // Network-level failure: error already carries the provider name.
        return response.error;
    }
    let errorJSON;
    try {
        errorJSON = JSON.parse(errorBodyText);
    } catch (e) {
        errorJSON = undefined;
    }
    let error_message = findErrorMessage(errorJSON);
    let errorDetail = '';
    if (error_message !== '') {
        errorDetail = JSON.stringify(errorJSON);
    } else {
        error_message = extractErrorMessage(errorBodyText) || response.statusText;
    }
    taLog.log("error_message: " + JSON.stringify(error_message));
    return failedText(response.status + " " + response.statusText + ", Detail: " + error_message + (errorDetail ? " " + errorDetail : ""));
}

self.onmessage = async function(event) {
    if (event.data.type === 'init') {
        let config = { stream: true };
        for (const key in event.data) {
            if (key.startsWith(PREF_PREFIX)) {
                let newKey = key.slice(PREF_PREFIX.length);
                if (newKey === 'api_key') newKey = 'apiKey';
                config[newKey] = event.data[key];
            }
        }
        client = new OpenResponses(config);
        do_debug = event.data.do_debug;
        i18nStrings = event.data.i18nStrings;
        idleTimeoutMs = resolveIdleTimeoutMs(event.data.api_stream_idle_timeout);
        taLog = new taLogger('model-worker-open_responses', do_debug);
        initUsageEmitter(event.data);
        previous_response_id = null;
    } else if (event.data.type === 'chatMessage') {
        conversationHistory.push({ role: 'user', content: event.data.message });
        previous_response_id_before_turn = previous_response_id;
        usageData = null;
        usageMessageId = nextUsageMessageId();

        // Stateless by default: the whole history goes with every request. Only with the
        // store option on, once a response completed, the new message alone continues it.
        let messagesToSend = conversationHistory;
        if (previous_response_id && client.store) {
            messagesToSend = [conversationHistory[conversationHistory.length - 1]];
            taLog.log("previous_response_id: " + previous_response_id);
        }

        requestAbort = new AbortController();
        // Kept past `requestAbort = null`: the idle timeout of the stream aborts it.
        const turnAbort = requestAbort;
        const response = await client.fetchResponse(messagesToSend, client.store ? previous_response_id : null, {
            signal: requestAbort.signal,
            logger: taLog,
            onRetry: (info) => postMessage({ type: 'newRetryAttempt', payload: info }),
        });
        // The redirect outcome, saved by whoever owns this worker (a worker has no
        // browser.storage) [#1000]. The host and the outcome only, never the API key.
        if (client.redirect_info !== null) {
            postMessage({ type: 'endpoint_redirect', payload: { host: client.host, info: client.redirect_info } });
        }
        postMessage({ type: 'messageSent' });

        // The body of an HTTP error is read while Stop can still abort it, within the time
        // limit of readResponseBody().
        let errorBodyText = '';
        if (!response.ok && response.is_exception !== true) {
            errorBodyText = await readResponseBody(response);
        }
        const aborted = response.is_aborted === true || requestAbort.signal.aborted;
        requestAbort = null;

        if (aborted) {
            stopStreaming = false;
            conversationHistory.pop();
            taLog.log("Request aborted by the user before the response arrived");
            postMessage({ type: 'requestAborted' });
            return;
        }

        if (!response.ok) {
            const error_text = httpErrorText(response, errorBodyText);
            // rateLimited: a 429 still failing after the retries, or a server asking to wait
            // longer than fetchWithRetry() accepts: processEmails() stops the whole batch.
            const retryAfterMs = Number.isFinite(response.retryAfterMs) ? response.retryAfterMs : null;
            abandonTurn();
            postMessage({ type: 'error', payload: error_text, rateLimited: response.status === 429 || retryAfterMs !== null, retryAfterMs: retryAfterMs });
            throw new Error("[ThunderAI] Open Responses API request failed: " + error_text);
        }

        // The idle timeout of the stream (#999), started once the headers arrived.
        const idle = createIdleTimer(idleTimeoutMs, () => turnAbort.abort(idleTimeoutReason(idleTimeoutMs)));
        idle.start();
        streamAbort = turnAbort;
        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buffer = '';
        let streamError = false;
        // The id of this turn's response, adopted as previous_response_id only when it
        // completes.
        let turnResponseId = null;

        // Ends the turn with an error from the stream itself (response.failed,
        // response.incomplete, an error event).
        const failTurn = (detail) => {
            reader.cancel();
            abandonTurn();
            postMessage({ type: 'error', payload: failedText(detail) });
            streamError = true;
        };

        // response.completed arrived: without it the answer may be cut.
        let completed = false;
        // The text of a refusal, sent by the model in place of an answer.
        let refusal = '';

        const handleEvents = (parsedLines) => {
            for (const parsedLine of parsedLines) {
                const type = parsedLine.type;
                if (type === 'response.created' && parsedLine.response && parsedLine.response.id) {
                    turnResponseId = parsedLine.response.id;
                } else if (type === 'response.output_text.delta' && typeof parsedLine.delta === 'string' && parsedLine.delta !== '') {
                    assistantResponseAccumulator += parsedLine.delta;
                    postMessage({ type: 'newToken', payload: { token: parsedLine.delta } });
                } else if (type === 'response.refusal.delta' && typeof parsedLine.delta === 'string') {
                    refusal += parsedLine.delta;
                } else if (type === 'response.refusal.done' && typeof parsedLine.refusal === 'string' && parsedLine.refusal !== '') {
                    // The whole text again: it replaces the deltas.
                    refusal = parsedLine.refusal;
                } else if (REASONING_DELTA_EVENTS.includes(type) && typeof parsedLine.delta === 'string' && parsedLine.delta !== '') {
                    thinkingAccumulator += parsedLine.delta;
                    postMessage({ type: 'newThinkingToken', payload: { token: parsedLine.delta } });
                } else if (type === 'response.output_item.done' && parsedLine.item && parsedLine.item.type === 'reasoning' && thinkingAccumulator === '') {
                    // A server that streams no reasoning delta: the whole reasoning at once,
                    // the summary first, else the raw content. Never emitted twice.
                    const text = reasoningSummaryText(parsedLine.item) || reasoningContentText(parsedLine.item);
                    if (text !== '') {
                        thinkingAccumulator += text;
                        postMessage({ type: 'newThinkingToken', payload: { token: text } });
                    }
                } else if (type === 'response.completed') {
                    completed = true;
                    if (parsedLine.response && parsedLine.response.id) turnResponseId = parsedLine.response.id;
                    const usage = extractUsage(parsedLine);
                    if (usage !== null) {
                        usageData = usage;
                        logUsageData(usageData);
                    }
                } else if (type === 'response.failed') {
                    const detail = responseFailedText(parsedLine) || 'response.failed';
                    taLog.error("response.failed: " + detail);
                    failTurn(detail);
                    break;
                } else if (type === 'response.incomplete') {
                    // The answer was cut (max_output_tokens, a content filter...): reported,
                    // with its reason, as a failed turn.
                    const reason = incompleteReason(parsedLine);
                    taLog.error("response.incomplete: " + reason);
                    failTurn('response.incomplete' + (reason !== '' ? ' (' + reason + ')' : ''));
                    break;
                } else if (type === 'error') {
                    const detail = errorEventText(parsedLine) || 'error';
                    taLog.error("error event: " + detail);
                    failTurn(detail);
                    break;
                }
                // Any other event or item type (the spec's own, a provider's) is ignored.
            }
        };

        try {
            while (true) {
                if (stopStreaming) {
                    reader.cancel();
                    stopTurn();
                    break;
                }
                const { done, value } = await reader.read();
                // Any bytes are activity, keep-alives included.
                idle.touch();
                if (done) {
                    // The last event may come with no newline after it.
                    handleEvents(parseSSEDataLines([buffer + decoder.decode()], taLog));
                    if (streamError) break;
                    // An error, never an answer: a special command would parse it as one.
                    if (refusal !== '') {
                        taLog.error("refusal: " + refusal);
                        failTurn(refusal);
                        break;
                    }
                    // A stream may end after its terminal event with or without [DONE], but
                    // one that ends before it was cut (by a proxy, a server that stopped).
                    if (!completed) {
                        console.error('[ThunderAI] Open Responses stream ended before response.completed');
                        abandonTurn();
                        postMessage({ type: 'error', payload: i18nStrings['error_connection_interrupted'] });
                        break;
                    }
                    if (turnResponseId !== null) previous_response_id = turnResponseId;
                    taLog.log("AI full reasoning: " + thinkingAccumulator);
                    taLog.log("AI full response: " + assistantResponseAccumulator);
                    conversationHistory.push({ role: 'assistant', content: assistantResponseAccumulator });
                    assistantResponseAccumulator = '';
                    postUsageData(usageData, usageMessageId);
                    postMessage({ type: 'tokensDone', payload: { thinking: thinkingAccumulator } });
                    thinkingAccumulator = '';
                    break;
                }
                // stream: true keeps a multi-byte character split across two chunks.
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split("\n");
                buffer = lines.pop();
                handleEvents(parseSSEDataLines(lines, taLog));
                if (streamError) break;
            }
        } catch (error) {
            if (isUserStopReason(turnAbort.signal.reason)) {
                stopTurn();
            } else {
                console.error('[ThunderAI] Open Responses stream interrupted:', error);
                abandonTurn();
                if (idle.fired) {
                    postMessage({ type: 'error', payload: idleTimeoutText() });
                } else {
                    postMessage({ type: 'error', payload: streamErrorText(error) });
                }
            }
        } finally {
            idle.stop();
            streamAbort = null;
        }
    } else if (event.data.type === 'stop') {
        stopStreaming = true;
        if (requestAbort) requestAbort.abort();
        if (streamAbort) streamAbort.abort(userStopReason());
    }
};
