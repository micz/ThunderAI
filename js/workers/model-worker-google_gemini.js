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

import {
    GoogleGemini,
    extractUsage
} from '../api/google_gemini.js';
import {
    createIdleTimer,
    idleTimeoutMessage,
    idleTimeoutReason,
    isUserStopReason,
    resolveIdleTimeoutMs,
    userStopReason
} from '../api/api-idle-timer.js';
import { readResponseBody } from '../api/api-retry.js';
import { isUsageDataEmpty } from '../api/mzta-api-usage.js';
import { taLogger } from '../mzta-logger.js';
import {
    initUsageEmitter,
    nextUsageMessageId,
    postUsageData
} from './usage-emitter.js';

let google_gemini = null;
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
let usageData = null;

// The id the window binds this response's usage badge to. Assigned when the
// request goes out, so the 'usage' message and the answer it belongs to agree.
let usageMessageId = null;

// The usage captured for the last completed request. Accumulated here and nowhere
// else: it is deliberately NOT posted anywhere yet, NOT appended to the response
// text, and NOT pushed into conversationHistory -- the text the callers receive
// must stay byte-identical to what it was before this layer existed.
export function getUsageData() {
    return usageData;
}

// Only the provider, the model and the token counts. Never the request URL or the
// headers: some OpenAI-compatible endpoints carry the API key in the
// query string, and a header map carries it outright.
function logUsageData(usage) {
    if (!taLog || !taLog.do_debug || usage === null) return;
    taLog.log("usage data captured: " + JSON.stringify(usage));
}

// A turn that fails once the question was sent (an HTTP or network error, a cut
// connection in the middle of the stream): the partial answer is dropped and the
// unanswered question leaves the history, as after an abort, so the next turn does
// not send it twice.
function abandonTurn() {
    conversationHistory.pop();
    assistantResponseAccumulator = '';
    thinkingAccumulator = '';
}

// The text of an error thrown while reading the stream.
function streamErrorText(error) {
    if (error instanceof TypeError && String(error.message).includes('Error in input stream')) {
        return i18nStrings['error_connection_interrupted'] + ": " + error.message;
    }
    return i18nStrings["google_gemini_api_request_failed"] + ": " + (error && error.message ? error.message : String(error));
}

// A turn stopped by the user once streaming, between two chunks (the stopStreaming
// flag) or during a pending read (userStopReason()): the partial answer stays in the
// history and the turn ends with tokensDone, as a completed one.
function stopTurn() {
    stopStreaming = false;
    taLog.log("AI full reasoning [STOPPED]: " + thinkingAccumulator);
    taLog.log("AI full response [STOPPED]: " + assistantResponseAccumulator);
    conversationHistory.push({ role: 'model', parts: [{"text": assistantResponseAccumulator}] });
    assistantResponseAccumulator = '';
    // Separate from tokensDone and free of any response text: see usage-emitter.js.
    postUsageData(usageData, usageMessageId);
    postMessage({ type: 'tokensDone', payload: { thinking: thinkingAccumulator } });
    thinkingAccumulator = '';
}

// The text of a stream cut by the idle timeout.
function idleTimeoutText() {
    return i18nStrings["google_gemini_api_request_failed"] + ": " + idleTimeoutMessage(i18nStrings, idleTimeoutMs);
}

self.onmessage = async function(event) {
    if (event.data.type === 'init') {
        let config = { stream: true };
        for (const key in event.data) {
            if (key.startsWith('google_gemini_')) {
                let newKey = key.replace('google_gemini_', '');
                if (newKey === 'api_key') newKey = 'apiKey';
                config[newKey] = event.data[key];
            }
        }
        google_gemini = new GoogleGemini(config);
        do_debug = event.data.do_debug;
        i18nStrings = event.data.i18nStrings;
        idleTimeoutMs = resolveIdleTimeoutMs(event.data.api_stream_idle_timeout);
        taLog = new taLogger('model-worker-google_gemini', do_debug);
        initUsageEmitter(event.data);
    } else if (event.data.type === 'chatMessage') {
        conversationHistory.push({ role: 'user', parts: [{"text": event.data.message}] });
        usageData = null;
        usageMessageId = nextUsageMessageId();

        requestAbort = new AbortController();
        // Kept past `requestAbort = null`: the idle timeout of the stream aborts it.
        const turnAbort = requestAbort;
        const response = await google_gemini.fetchResponse(conversationHistory, {
            signal: requestAbort.signal,
            logger: taLog,
            onRetry: (info) => postMessage({ type: 'newRetryAttempt', payload: info }),
        });
        postMessage({ type: 'messageSent' });

        // The body of an HTTP error is read while Stop can still abort it (an abort
        // errors the body), within the time limit of readResponseBody(): a body that
        // never arrives must not leave the turn hanging.
        let errorBodyText = '';
        if (!response.ok && response.is_exception !== true) {
            errorBodyText = await readResponseBody(response);
        }
        const aborted = response.is_aborted === true || requestAbort.signal.aborted;
        requestAbort = null;

        if (aborted) {
            // Stopped before any answer arrived, also while the body of an HTTP
            // error was read: drop the unanswered message, so the next turn does
            // not send it twice.
            stopStreaming = false;
            conversationHistory.pop();
            taLog.log("Request aborted by the user before the response arrived");
            postMessage({ type: 'requestAborted' });
            return;
        }

        if (!response.ok) {
            let error_message = '';
            let errorDetail = '';
            let error_text = '';
            if(response.is_exception === true){
                error_message = response.error;
                // Network-level failure: no status/statusText exist on the returned object,
                // and error_message already carries the provider name.
                error_text = error_message;
            }else{
                try{
                    const errorJSON = JSON.parse(errorBodyText);
                    errorDetail = JSON.stringify(errorJSON);
                    error_message = errorJSON.error.message;
                }catch(e){
                    error_message = response.statusText;
                }
                taLog.log("error_message: " + JSON.stringify(error_message));
                error_text = i18nStrings["google_gemini_api_request_failed"] + ": " + response.status + " " + response.statusText + ", Detail: " + error_message + (errorDetail ? " " + errorDetail : "");
            }
            // rateLimited: a 429 still failing after the retries (rate limit or used-up quota),
            // or a server asking to wait longer than fetchWithRetry() accepts (retryAfterMs,
            // shown to the user): processEmails() stops the whole batch. False on an is_exception.
            const retryAfterMs = Number.isFinite(response.retryAfterMs) ? response.retryAfterMs : null;
            abandonTurn();
            postMessage({ type: 'error', payload: error_text, rateLimited: response.status === 429 || retryAfterMs !== null, retryAfterMs: retryAfterMs });
            throw new Error("[ThunderAI] Google Gemini API request failed: " + error_text);
        }

        // The idle timeout of the stream (#999). Started only now: until the headers the
        // per-attempt timeout and the retries of fetchWithRetry() apply, and a stall from
        // here on is never retried. When it fires, the turn's controller is aborted with its
        // own reason, which errors the pending reader.read(); a Stop does the same with another
        // reason (streamAbort), so the catch below tells the three endings apart.
        const idle = createIdleTimer(idleTimeoutMs, () => turnAbort.abort(idleTimeoutReason(idleTimeoutMs)));
        idle.start();
        streamAbort = turnAbort;
        const reader = response.body.getReader();
        const decoder = new TextDecoder("utf-8");
        let buffer = '';

        try {
            while (true) {
                if (stopStreaming) {
                    reader.cancel();
                    stopTurn();
                    break;
                }
                const { done, value } = await reader.read();
                // Any bytes are activity, keep-alives (pings, comments, empty lines) included.
                idle.touch();
                if (done) {
                    taLog.log("AI full reasoning: " + thinkingAccumulator);
                    taLog.log("AI full response: " + assistantResponseAccumulator);
                    conversationHistory.push({ role: 'model', parts: [{"text": assistantResponseAccumulator}] });
                    assistantResponseAccumulator = '';
                    // Separate from tokensDone and free of any response text: see usage-emitter.js.
                    postUsageData(usageData, usageMessageId);
                    postMessage({ type: 'tokensDone', payload: { thinking: thinkingAccumulator } });
                    thinkingAccumulator = '';
                    break;
                }
                // lots of low-level Google Gemini response parsing stuff
                // stream: true keeps a multi-byte character split across two chunks
                // for the next call instead of replacing it with U+FFFD.
                const chunk = decoder.decode(value, { stream: true });
                buffer += chunk;
                // No per-chunk dump of `buffer`: taLog.log() only gates the console call,
                // so the whole unconsumed buffer would be re-concatenated on every SSE
                // chunk even with debug off. The per-line log below covers it, guarded.
                const lines = buffer.split("\n");
                buffer = lines.pop();
                let parsedLines = [];
                try{
                    parsedLines = lines
                        .map((line) => line.replace(/^data: ?/, "").trim()) // Remove the "data:" prefix, the space after it is optional
                        .filter((line) => line !== "" ) // Remove empty lines
                        // .map((line) => JSON.parse(line)); // Parse the JSON string
                        .map((line) => {
                             try {
                                // Guarded at the call site: taLog.log() gates only the console
                                // call, so an unguarded JSON.stringify() would run per SSE line
                                // even with debug off.
                                if (taLog.do_debug) taLog.log("line: " + JSON.stringify(line));
                                return JSON.parse(line);
                            } catch (e) {
                                taLog.warn("JSON parse warning, skipped line: " + line + " - " + e.message);
                                return null;
                            }
                        })
                        .filter((parsed) => parsed !== null);
                }catch(e){
                    taLog.error("Error parsing lines: " + e);
                }
    
                for (const parsedLine of parsedLines) {
                    // Read before the candidates guard below, not after: usageMetadata can
                    // ride on a chunk that carries no candidates at all, and that guard
                    // skips the whole chunk. The metadata is cumulative rather than
                    // per-chunk, so the last non-empty one simply replaces the previous.
                    const usage = extractUsage(parsedLine);
                    if (usage !== null && !isUsageDataEmpty(usage)) {
                        usageData = usage;
                        logUsageData(usageData);
                    }

                    const { candidates } = parsedLine;

                    if (!Array.isArray(candidates) || candidates.length === 0) {
                        taLog.warn('[ThunderAI] Gemini stream skipped: candidates is not a non-empty array');
                        continue;
                    }

                    const { content } = candidates[0];
                    if (!content || typeof content !== 'object') {
                        taLog.warn('[ThunderAI] Gemini stream skipped: missing candidate content');
                        continue;
                    }

                    const { parts } = content;
                    if (!Array.isArray(parts) || parts.length === 0) {
                        taLog.warn('[ThunderAI] Gemini stream skipped: parts is not a non-empty array. [finishReason: ' + candidates[0].finishReason + ']');
                        continue;
                    }

                    // Every part must be examined, not just parts[0]: when the model
                    // reasons, the reasoning arrives as additional parts flagged with
                    // thought: true, and a thought part can come first. Detection relies
                    // only on that flag, so a model that reasons without
                    // google_gemini_thinking_budget being set is handled too.
                    for (const part of parts) {
                        if (!part || typeof part.text !== 'string' || part.text === '') {
                            continue;
                        }
                        // Update the UI with the new thinking content
                        if (part.thought === true) {
                            thinkingAccumulator += part.text;
                            postMessage({ type: 'newThinkingToken', payload: { token: part.text } });
                            continue;
                        }
                        // Update the UI with the new content
                        assistantResponseAccumulator += part.text;
                        postMessage({ type: 'newToken', payload: { token: part.text } });
                    }
                }
            }
        } catch (error) {
            if (isUserStopReason(turnAbort.signal.reason)) {
                // Stop ended the pending read, a stall included: the turn ends as after
                // a Stop between two chunks, with no error.
                stopTurn();
            } else {
                // The connection broke while reading, or the idle timeout cut it: report it,
                // never end the turn silently.
                console.error('[ThunderAI] Google Gemini stream interrupted:', error);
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
