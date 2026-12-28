// Spec 04, the Open Responses model worker on its failure paths, one instance for the file, usage
// display OFF:
//  - "Workers and UI": Stop before the answer (also during the body read of a retried 429: no
//    newRetryAttempt) -> requestAborted, the message removed from the history; Stop once
//    streaming -> the pending read ends and the turn closes with tokensDone;
//  - "Error contract between js/api/* and workers": an HTTP error with its status, statusText and
//    the message of the spec's error body; a 429 still failing after the retries: rateLimited; a
//    network failure: the exception text; the body of an HTTP error read within 5 s and while
//    Stop can abort it;
//  - "Failures in the middle of the stream" (Open Responses): response.failed (the error on
//    response.error as in the spec, or on the event as Perplexity's Agent API sends it),
//    response.incomplete (with its reason) and the error event each end the turn with one error,
//    no tokensDone, not rateLimited; a connection cut while reading too, a stream that just
//    ends before response.completed, and a refusal (its text);
//  - a failed turn leaves neither its question nor its partial answer in the history.
// Inputs: fixtures/api/open_responses.json. Realm: no browser global.

import assert from 'node:assert/strict';
import {
    areaFile,
    drive,
    fakeTime
} from './harness.mjs';
import {
    NET,
    redirectedTo
} from './fetch-model.mjs';
import {
    IDLE,
    idleStopCase,
    idleTimeoutCases
} from './idle-cases.mjs';
import {
    assertNoBrowser,
    flush,
    initMessage,
    loadWorker,
    shape,
    startTurn,
    until
} from './worker-realm.mjs';
import {
    apiFixture,
    jsonResponse,
    manualStream,
    sse,
    streamResponse
} from './wire.mjs';

assertNoBrowser();
const { k, net } = areaFile('42-worker-open-responses-errors');
const w = await loadWorker('model-worker-open_responses');

const HOST = 'https://openrouter.ai/api';
const URL_ = HOST + '/v1/responses';
const FX = apiFixture('open_responses.json');
const FAILED = 'Open Responses API request failed';
const INTERRUPTED = 'The connection to the server was unexpectedly interrupted';
const wire = events => events.map(e => sse(e, e.type)).join('');

await w.send({
    ...initMessage({ open_responses_host: HOST, open_responses_api_key: 'sk-or-FAKE-0000', open_responses_model: 'openai/gpt-5.5', open_responses_store: false },
        { chat_show_usage_data: false, i18nStrings: { open_responses_api_request_failed: FAILED, error_connection_interrupted: INTERRUPTED, error_stream_idle_timeout: IDLE } }),
});

const errorOf = t => t.posted().filter(m => m.type === 'error');

k.test('abort-before-response', 'Stop before any answer: requestAborted, no error', async () => {
    net.expect(URL_, NET.hang);
    const t = startTurn(w, 'LOST QUESTION');
    await until(() => net.calls.length === 1, 'the request');
    await w.send({ type: 'stop' });
    await t.done;
    assert.ok(t.posted().some(m => m.type === 'requestAborted'));
    assert.deepEqual(errorOf(t), []);
});

k.test('abort-during-body-read', 'Stop while the body of a retried 429 is read: requestAborted, no newRetryAttempt, no error', async (t) => {
    fakeTime(t);   // no timer ever fires: the turn must end on the Stop alone
    const s = manualStream({ status: 429, contentType: 'application/json' });
    s.push('{"error": {"message": "never fini');
    net.expect(URL_, () => s.response);
    const turn = startTurn(w, 'LOST DURING THE BODY READ');
    await until(() => net.calls.length === 1, 'the request');
    await flush();
    await w.send({ type: 'stop' });
    await turn.done;
    const types = turn.posted().map(m => m.type);
    assert.ok(types.includes('requestAborted'));
    assert.equal(types.includes('newRetryAttempt'), false, 'no retry announced after Stop');
    assert.deepEqual(errorOf(turn), []);
    assert.equal(net.calls.length, 1, 'no further attempt');
    assert.equal(s.cancelled, true, 'the body was cancelled');
});

k.test('after-abort', 'the next turn does not resend the aborted messages; with the option off no usage is posted', async () => {
    net.expect(URL_, () => streamResponse([wire(FX.text_stream.events)]));
    const t = startTurn(w, 'Second question');
    await t.done;
    const sent = JSON.stringify(net.calls[0].json().input);
    assert.ok(sent.includes('Second question'));
    assert.equal(sent.includes('LOST QUESTION'), false);
    assert.equal(sent.includes('LOST DURING THE BODY READ'), false);
    assert.equal(t.posted().some(m => m.type === 'usage'), false);
    assert.equal(shape(t.posted()).at(-1)[0], 'tokensDone');
});

k.test('stop-mid-stream', 'Stop once streaming: the pending read ends at once, the stream is cancelled and the turn closes with tokensDone', async () => {
    const s = manualStream();
    net.expect(URL_, () => s.response);
    const t = startTurn(w, 'Long answer');
    s.push(wire(FX.text_stream.events.slice(0, 5)));
    await until(() => t.posted().some(m => m.type === 'newToken'), 'the first token');
    await w.send({ type: 'stop' });
    await t.done;
    assert.equal(s.cancelled, true);
    assert.equal(net.calls[0].signal.reason.name, 'StopError', 'the request was aborted with the Stop reason');
    const types = t.posted().map(m => m.type);
    assert.equal(types.filter(x => x === 'tokensDone').length, 1);
    assert.equal(types.at(-1), 'tokensDone');
    assert.equal(types.includes('error'), false);
});

k.test('http-400', 'a 400: status, statusText and the message of the spec error body in the error text', async () => {
    net.expect(URL_, () => jsonResponse(FX.error_400_model.body, { status: 400, statusText: 'Bad Request' }));
    const t = startTurn(w, 'q');
    await assert.rejects(t.done, e => e.message.endsWith(errorOf(t)[0].payload));
    const [err] = errorOf(t);
    assert.ok(err.payload.startsWith(FAILED + ": 400 Bad Request, Detail: The model 'nope' does not exist."), err.payload);
    assert.equal(err.rateLimited, false);
    assert.equal(err.retryAfterMs, null);
});

k.test('http-error-not-json', 'an HTTP error whose body is not JSON: the body itself is the detail', async () => {
    net.expect(URL_, () => new Response('upstream down', { status: 403, statusText: 'Forbidden' }));
    const t = startTurn(w, 'q');
    await assert.rejects(t.done);
    assert.equal(errorOf(t)[0].payload, FAILED + ': 403 Forbidden, Detail: upstream down');
});

k.test('rate-limit-429', 'a 429 still failing after the retries: rateLimited', async (t) => {
    const timers = fakeTime(t);
    for (let i = 0; i < 6; i++) net.expect(URL_, () => jsonResponse(FX.error_429.body, { status: 429, statusText: 'Too Many Requests' }));
    const turn = startTurn(w, 'q');
    await assert.rejects(drive(turn.done, timers));
    assert.equal(turn.posted().filter(m => m.type === 'newRetryAttempt').length, 5);
    const [err] = errorOf(turn);
    assert.ok(err.payload.startsWith(FAILED + ': 429 Too Many Requests, Detail: Rate limit exceeded.'), err.payload);
    assert.equal(err.rateLimited, true);
});

k.test('network', 'a network failure after the retries: the exception text as is, not rateLimited', async (t) => {
    const timers = fakeTime(t);
    // The first failure is followed by the redirect check (spec 04 "Redirects"): not one,
    // so the five retries follow.
    net.expect(URL_, NET.networkError('NetworkError when attempting to fetch resource.'));
    net.expect({ method: 'GET', url: URL_ }, NET.networkError());
    for (let i = 0; i < 5; i++) net.expect(URL_, NET.networkError('NetworkError when attempting to fetch resource.'));
    const turn = startTurn(w, 'q');
    await assert.rejects(drive(turn.done, timers));
    const [err] = errorOf(turn);
    assert.ok(err.payload.includes('NetworkError when attempting to fetch resource.'));
    assert.match(err.payload, /Open Responses/);
    assert.equal(err.payload.includes('undefined'), false);
    assert.equal(err.rateLimited, false);
    assert.equal(err.retryAfterMs, null);
});

k.test('redirect-failed', 'a followed redirect ending in a 405: endpoint_redirect posted with its final address, no HTTP error text', async () => {
    net.expect(URL_, () => redirectedTo('https://llm.example.test/v1/responses',
        jsonResponse({ error: { message: 'Method Not Allowed' } }, { status: 405, statusText: 'Method Not Allowed' })));
    const turn = startTurn(w, 'q');
    await assert.rejects(turn.done);
    assert.deepEqual(turn.posted().filter(m => m.type === 'endpoint_redirect').map(m => m.payload),
        [{ host: HOST, info: { redirected: true, url: 'https://llm.example.test/v1/responses', from: URL_, method: 'POST', failed: true } }]);
    const [err] = errorOf(turn);
    assert.equal(err.payload.includes('405'), false, err.payload);
    assert.equal(err.rateLimited, false);
});

k.test('endpoint-refused', 'plain http to a remote host: nothing is sent, one error', async () => {
    const w2 = w;   // the same instance: re-initialised on a refused endpoint, then back
    await w2.send({ ...initMessage({ open_responses_host: 'http://llm.example.test:8000', open_responses_model: 'm' },
        { chat_show_usage_data: false, i18nStrings: { open_responses_api_request_failed: FAILED, error_connection_interrupted: INTERRUPTED, error_stream_idle_timeout: IDLE } }) });
    const turn = startTurn(w2, 'q');
    await assert.rejects(turn.done);
    assert.equal(net.calls.length, 0, 'no request');
    const [err] = errorOf(turn);
    assert.match(err.payload, /Open Responses API request not sent/);
    await w2.send({ ...initMessage({ open_responses_host: HOST, open_responses_api_key: 'sk-or-FAKE-0000', open_responses_model: 'openai/gpt-5.5', open_responses_store: false },
        { chat_show_usage_data: false, i18nStrings: { open_responses_api_request_failed: FAILED, error_connection_interrupted: INTERRUPTED, error_stream_idle_timeout: IDLE } }) });
});

k.test('response-failed', 'response.failed (spec: the error on response.error): one error with its message, no tokensDone', async () => {
    net.expect(URL_, () => streamResponse([wire(FX.failed_stream.events)]));
    const t = startTurn(w, 'q');
    await t.done;
    const errs = errorOf(t);
    assert.equal(errs.length, 1);
    assert.equal(errs[0].payload, FAILED + ': The model failed to generate a response.');
    assert.notEqual(errs[0].rateLimited, true);
    assert.equal(t.posted().some(m => m.type === 'tokensDone'), false);
});

k.test('response-failed-top-level', 'response.failed with the error on the event (Perplexity Agent API): its message is read too', async () => {
    net.expect(URL_, () => streamResponse([wire(FX.failed_stream_top_level_error.events)]));
    const t = startTurn(w, 'q');
    await t.done;
    const errs = errorOf(t);
    assert.equal(errs.length, 1);
    assert.equal(errs[0].payload, FAILED + ': Upstream model unavailable.');
    assert.equal(t.posted().some(m => m.type === 'tokensDone'), false);
});

k.test('response-incomplete', 'response.incomplete: one error naming the reason, no tokensDone', async () => {
    net.expect(URL_, () => streamResponse([wire(FX.incomplete_stream.events)]));
    const t = startTurn(w, 'q');
    await t.done;
    const errs = errorOf(t);
    assert.equal(errs.length, 1);
    assert.equal(errs[0].payload, FAILED + ': response.incomplete (max_output_tokens)');
    assert.notEqual(errs[0].rateLimited, true);
    assert.equal(t.posted().some(m => m.type === 'tokensDone'), false);
});

k.test('error-event', 'an error event (then response.failed): ONE error, with the message of the nested payload', async () => {
    net.expect(URL_, () => streamResponse([wire(FX.error_event_stream.events)]));
    const t = startTurn(w, 'q');
    await t.done;
    const errs = errorOf(t);
    assert.equal(errs.length, 1, 'the response.failed that follows is not reported again');
    assert.equal(errs[0].payload, FAILED + ': Internal error while streaming.');
    assert.equal(t.posted().some(m => m.type === 'tokensDone'), false);
});

k.test('stream-cut', 'a connection cut mid-stream: one error, connection interrupted, no tokensDone', async () => {
    net.expect(URL_, () => streamResponse([wire(FX.failed_stream.events.slice(0, 2))], { errorAfter: 1 }));
    const t = startTurn(w, 'q');
    await t.done;
    const errs = errorOf(t);
    assert.equal(errs.length, 1);
    assert.equal(errs[0].payload, INTERRUPTED + ': Error in input stream');
    assert.equal(t.posted().some(m => m.type === 'tokensDone'), false);
});

k.test('stream-ended-early', 'a stream that ends cleanly before response.completed: one error, connection interrupted, no tokensDone', async () => {
    net.expect(URL_, () => streamResponse([wire(FX.text_stream.events.slice(0, 5))]));
    const t = startTurn(w, 'q');
    await t.done;
    assert.deepEqual(errorOf(t).map(m => m.payload), [INTERRUPTED]);
    assert.equal(t.posted().some(m => m.type === 'tokensDone'), false);
});

k.test('failed-no-final-newline', 'response.failed as the last event, with no newline after it: its error is reported', async () => {
    net.expect(URL_, () => streamResponse([wire(FX.failed_stream.events).trimEnd()]));
    const t = startTurn(w, 'q');
    await t.done;
    assert.deepEqual(errorOf(t).map(m => m.payload), [FAILED + ': The model failed to generate a response.']);
});

for (const [id, withDone] of [['refusal', true], ['refusal-deltas-only', false]]) {
    k.test(id, 'a refusal' + (withDone ? '' : ' with no response.refusal.done') + ': one error with its text, never an empty answer', async () => {
        const part = { item_id: 'msg_r', output_index: 0, content_index: 0 };
        const events = [
            FX.text_stream.events[0],
            { type: 'response.refusal.delta', ...part, delta: 'I cannot ' },
            { type: 'response.refusal.delta', ...part, delta: 'help with that.' },
            ...(withDone ? [{ type: 'response.refusal.done', ...part, refusal: 'I cannot help with that.' }] : []),
            FX.text_stream.events.at(-1),
        ];
        net.expect(URL_, () => streamResponse([wire(events)]));
        const t = startTurn(w, 'q');
        await t.done;
        assert.deepEqual(errorOf(t).map(m => m.payload), [FAILED + ': I cannot help with that.']);
        assert.equal(t.posted().some(m => m.type === 'tokensDone'), false);
    });
}

/** An HTTP error whose body has started but never ends (until cancelled or errored). */
function stalledError() {
    const s = manualStream({ status: 401, statusText: 'Unauthorized', contentType: 'application/json' });
    s.push('{"error": {"message": "never fini');
    return s;
}

k.test('error-body-stalled', 'an HTTP error whose body never arrives: after 5 s the error with its status, the body cancelled', async (t) => {
    const timers = fakeTime(t);
    const s = stalledError();
    net.expect(URL_, () => s.response);
    const t0 = Date.now();
    const turn = startTurn(w, 'q');
    await assert.rejects(drive(turn.done, timers));
    assert.equal(Date.now() - t0, 5000, 'the read gave up after 5 s');
    assert.equal(s.cancelled, true, 'the body was cancelled');
    const errs = errorOf(turn);
    assert.equal(errs.length, 1);
    assert.equal(errs[0].payload, FAILED + ': 401 Unauthorized, Detail: Unauthorized', 'the statusText stands in for the detail');
    assert.equal(turn.posted().some(m => m.type === 'requestAborted'), false);
});

k.test('stop-during-error-body', 'Stop while the body of an HTTP error is read: requestAborted, no error', async (t) => {
    fakeTime(t);
    const s = stalledError();
    net.expect(URL_, () => s.response);
    const turn = startTurn(w, 'q');
    await until(() => net.calls.length === 1, 'the request');
    await flush();
    await w.send({ type: 'stop' });
    await turn.done;
    assert.ok(turn.posted().some(m => m.type === 'requestAborted'));
    assert.deepEqual(errorOf(turn), []);
    assert.equal(s.cancelled, true, 'the body was cancelled');
});

// Spec 04 "Stream idle timeout": the default 120 s, keep-alives, no timer left behind (idle-cases.mjs).
idleTimeoutCases(k, {
    w, net, match: URL_, failed: FAILED,
    open: () => manualStream(),
    first: wire(FX.text_stream.events.slice(0, 5)),
    rest: wire(FX.text_stream.events.slice(5)),
    keepAlive: ': keep-alive\n\n',   // an SSE comment
});

k.test('history-after-errors', 'failed turns leave nothing in the history: no failed question, no partial answer', async () => {
    net.expect(URL_, () => streamResponse([wire(FX.text_stream.events)]));
    const t = startTurn(w, 'After the errors');
    await t.done;
    const input = net.calls[0].json().input;
    const texts = input.map(m => m.content.map(c => c.text).join(''));
    assert.equal(texts.at(-1), 'After the errors');
    assert.equal(input.filter((m, i) => m.role === 'user' && texts[i] === 'q').length, 0, 'no failed question resent');
    assert.equal(texts.includes('Partial'), false, 'no partial answer (response.failed, incomplete, error event, cut stream)');
    input.forEach((m, i) => assert.equal(m.role, i % 2 === 0 ? 'user' : 'assistant', 'roles alternate at ' + i));
});

// Spec 04 "Stream idle timeout": a Stop during the stall keeps its partial answer, as any Stop:
// declared after history-after-errors, which wants no partial answer (idle-cases.mjs).
idleStopCase(k, {
    w, net, match: URL_,
    open: () => manualStream(),
    first: wire(FX.text_stream.events.slice(0, 5)),
    rest: wire(FX.text_stream.events.slice(5)),
    history: call => call.json().input.map(m => [m.role, m.content.map(c => c.text).join('')]),
});

k.test('no-browser', 'no browser global was needed', () => {
    assertNoBrowser();
});

k.coverage();
