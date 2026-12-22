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

// The provider-neutral part of the Responses format, shared by the OpenAI Responses
// integration (js/api/openai_responses.js) and the Open Responses one
// (js/api/open_responses.js), and by their two workers: the input built from the
// conversation, the SSE line parsing, the usage, the reasoning texts and the error
// texts of the standard events. Nothing here sends a request, knows a provider or
// reads a preference. Worker-safe: no browser global, no DOM.

import { createUsageData } from './mzta-api-usage.js';

/**
 * The `input` of a Responses request, from the conversation ({role, content} with a
 * string content). The content part type depends on the role: an earlier answer
 * resent with the history is model output, and the OpenAI API rejects it with a 400
 * when it is typed as input_text.
 *
 * @param {Array<{role: string, content: string}>} messages
 * @returns {Array<object>}
 */
export function buildResponsesInput(messages) {
  return messages.map(msg => ({
    role: msg.role,
    content: [{ type: msg.role === 'assistant' ? "output_text" : "input_text", text: msg.content }]
  }));
}

/**
 * Normalize the usage of a Responses answer.
 *
 * Accepts either shape, so the streaming worker and a non-streamed caller can share
 * one extractor:
 *   - a streamed event, whose usage lives on event.response.usage and is only present
 *     on the terminal event;
 *   - a plain response body, whose usage is at the top level.
 *
 * Never throws: every access is guarded, because a partial or unexpected payload must
 * not break the stream it is being read from.
 *
 * @param {object} raw a stream event or a full response body
 * @param {string} provider the provider name the usage object carries
 * @param {string} label the integration name for the console warning
 * @returns {object|null} the normalized usage, or null when there is none
 */
export function extractResponsesUsage(raw, provider, label) {
  try{
    if(raw === null || typeof raw !== 'object') return null;

    // A streamed event carries the response (and therefore the usage) one level down.
    const response = (raw.response !== null && typeof raw.response === 'object') ? raw.response : raw;
    const usage = response.usage;
    if(usage === null || typeof usage !== 'object') return null;

    const input_details = (usage.input_tokens_details !== null && typeof usage.input_tokens_details === 'object')
      ? usage.input_tokens_details : {};
    const output_details = (usage.output_tokens_details !== null && typeof usage.output_tokens_details === 'object')
      ? usage.output_tokens_details : {};

    return createUsageData({
      provider: provider,
      model: response.model,
      input_tokens: usage.input_tokens,
      output_tokens: usage.output_tokens,
      total_tokens: usage.total_tokens,
      cached_input_tokens: input_details.cached_tokens,
      reasoning_tokens: output_details.reasoning_tokens,
    });
  }catch(error){
    console.warn("[ThunderAI] " + label + " usage data could not be read, ignoring it: " + error);
    return null;
  }
}

/**
 * The parsed events of complete SSE lines (the caller keeps the unterminated tail of
 * its buffer for the next chunk). Only `data:` lines count: `event:` lines, comments
 * and empty lines are skipped, and so is a literal `[DONE]`, which a server may send
 * after the terminal event or not at all. A line that is not JSON is skipped with a
 * warning, never fatal.
 *
 * @param {string[]} lines the complete lines of the stream
 * @param {object} logger a taLogger
 * @returns {object[]}
 */
export function parseSSEDataLines(lines, logger) {
  let parsedLines = [];
  try{
    parsedLines = lines
      .map((line) => line.trim())
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.replace(/^data:/, "").trim()) // Remove the "data:" prefix, the space after it is optional
      .filter((line) => line !== "" && line !== "[DONE]") // Remove empty lines and "[DONE]"
      .map((line) => {
           try {
              // Guarded at the call site: taLog.log() gates only the console call, so an
              // unguarded JSON.stringify() would run per SSE line even with debug off.
              if (logger.do_debug) logger.log("line: " + JSON.stringify(line));
              return JSON.parse(line);
          } catch (e) {
              logger.warn("JSON parse warning, skipped line: " + line + " - " + e.message);
              return null;
          }
      })
      .filter((parsed) => parsed !== null);
  }catch(e){
    logger.error("Error parsing lines: " + e);
  }
  return parsedLines;
}

/**
 * The concatenated summary text of a reasoning output item (item.summary[].text), or ''.
 *
 * @param {object} item a reasoning output item
 * @returns {string}
 */
export function reasoningSummaryText(item) {
  return (item && Array.isArray(item.summary))
    ? item.summary.map((part) => (part && typeof part.text === 'string') ? part.text : '').join('')
    : '';
}

/**
 * The concatenated raw reasoning text of a reasoning output item (item.content[].text,
 * the `reasoning_text` parts of the Open Responses spec), or ''.
 *
 * @param {object} item a reasoning output item
 * @returns {string}
 */
export function reasoningContentText(item) {
  return (item && Array.isArray(item.content))
    ? item.content.map((part) => (part && typeof part.text === 'string') ? part.text : '').join('')
    : '';
}

/**
 * The answer text of a non-streamed Responses body: every output_text part of every
 * assistant message item of `output`, in order. Items and parts of any other type
 * (reasoning, a provider's own items such as Perplexity's search_results) are ignored.
 *
 * @param {object} body a response body
 * @returns {string}
 */
export function extractOutputText(body) {
  if (body === null || typeof body !== 'object' || !Array.isArray(body.output)) return '';
  let text = '';
  for (const item of body.output) {
    if (!item || item.type !== 'message' || !Array.isArray(item.content)) continue;
    for (const part of item.content) {
      if (part && part.type === 'output_text' && typeof part.text === 'string') text += part.text;
    }
  }
  return text;
}

/**
 * The message of an error object ({message, code, type...}), or its JSON when it has no
 * message, or '' for no object.
 */
function errorObjectText(error) {
  if (error === null || error === undefined) return '';
  if (typeof error === 'string') return error;
  if (typeof error === 'object') {
    if (typeof error.message === 'string' && error.message !== '') return error.message;
    try { return JSON.stringify(error); } catch (e) { return String(error); }
  }
  return String(error);
}

/**
 * The error text of a `response.failed` event, or '' when it carries no error. The spec
 * puts the error on the response (event.response.error); Perplexity's Agent API puts
 * it on the event itself (event.error): both are read, the spec's first.
 *
 * @param {object} event a response.failed event
 * @returns {string}
 */
export function responseFailedText(event) {
  if (event === null || typeof event !== 'object') return '';
  const fromResponse = (event.response && typeof event.response === 'object') ? errorObjectText(event.response.error) : '';
  if (fromResponse !== '') return fromResponse;
  return errorObjectText(event.error);
}

/**
 * The error text of an `error` streaming event: its payload is nested under `error`
 * ({type, code, message, param}); a payload flattened on the event is read too.
 *
 * @param {object} event an error event
 * @returns {string}
 */
export function errorEventText(event) {
  if (event === null || typeof event !== 'object') return '';
  const nested = errorObjectText(event.error);
  if (nested !== '') return nested;
  if (typeof event.message === 'string' && event.message !== '') return event.message;
  return '';
}

/**
 * The reason of a `response.incomplete` event (event.response.incomplete_details.reason),
 * or ''.
 *
 * @param {object} event a response.incomplete event
 * @returns {string}
 */
export function incompleteReason(event) {
  const details = event?.response?.incomplete_details;
  return (details && typeof details.reason === 'string') ? details.reason : '';
}
