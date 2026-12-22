// Spec 04, the Open Responses model worker (js/workers/model-worker-open_responses.js), one instance
// for the file, open_responses_store at its default (off), debug and the usage display on:
//  - "Web Worker Pattern": init maps the open_responses_* fields into the client, streaming on,
//    the request to <host>/v1/responses with the key as Bearer;
//  - "Open Responses": the standard events (response.output_text.delta -> newToken; the
//    reasoning deltas response.reasoning.delta / reasoning_summary_text.delta -> newThinkingToken;
//    as a fallback the summary, else the raw content, of a reasoning output_item.done, only while
//    nothing was streamed; encrypted_content never); any other event or item type ignored (the
//    spec's own, and a provider's: Perplexity's response.reasoning.search_* events and its
//    search_results items); the stream may end with or without [DONE];
//  - "Per-provider support" (open_responses): the usage on response.completed;
//    the last event may have no newline after it;
//  - stateless: every turn resends the whole history, model turns as output_text, with
//    store: false and never a previous_response_id;
//  - "Emitting to the chat window": usage immediately before tokensDone, one id per response.
// Inputs: fixtures/api/open_responses.json, each event sent with its `event:` line. Realm: no
// browser global.

import assert from 'node:assert/strict';
import {
    areaFile,
    consoleText
} from './harness.mjs';
import {
    assertNoBrowser,
    initMessage,
    loadWorker,
    shape,
    startTurn
} from './worker-realm.mjs';
import {
    apiFixture,
    cutAt,
    sse,
    splitInsideChar,
    streamResponse
} from './wire.mjs';

assertNoBrowser();
const { k, net, con } = areaFile('41-worker-open-responses-stream');
const w = await loadWorker('model-worker-open_responses');

const HOST = 'http://localhost:11434';
const URL_ = HOST + '/v1/responses';
const KEY = 'ollama-FAKE-OPEN-RESPONSES-0000';
const FX = apiFixture('open_responses.json');
const wire = events => events.map(e => sse(e, e.type)).join('');

await w.send({
    ...initMessage({
        open_responses_host: HOST,
        open_responses_api_key: KEY,
        open_responses_model: 'qwen3:8b',
        open_responses_use_v1: true,
        open_responses_instructions: 'Answer briefly.',
        open_responses_temperature: '',
        open_responses_top_p: '',
        open_responses_max_output_tokens: 0,
        open_responses_reasoning_effort: '',
        open_responses_reasoning_summary: '',
        open_responses_store: false,
        open_responses_extra_body: '',
        open_responses_extra_headers: '',
    }, { do_debug: true, chat_show_usage_data: true, i18nStrings: { open_responses_api_request_failed: 'Open Responses API request failed' } }),
});

const usageTokens = u => ({ input: u.input_tokens, output: u.output_tokens, total: u.total_tokens, cached: u.cached_input_tokens, reasoning: u.reasoning_tokens });
let turn2Request = null;

k.test('turn1-text', 'turn 1: the output_text deltas in order, usage from response.completed, tokensDone; the request', async () => {
    const text = wire(FX.text_stream.events);
    const third = Math.floor(text.length / 3);
    net.expect({ method: 'POST', url: URL_ }, () => streamResponse(cutAt(text, 100, third, 2 * third)));
    const t = startTurn(w, 'Reply to Anna');
    await t.done;
    const req = net.calls[0];
    assert.equal(req.headers.authorization, 'Bearer ' + KEY);
    const body = req.json();
    assert.deepEqual(body, {
        model: 'qwen3:8b',
        input: [{ role: 'user', content: [{ type: 'input_text', text: 'Reply to Anna' }] }],
        stream: true,
        instructions: 'Answer briefly.',
        store: false,
    });
    assert.deepEqual(shape(t.posted()), [
        ['newToken', 'Dear Anna, '],
        ['newToken', 'thank you for '],
        ['newToken', 'your message.'],
        ['usage', 'msg_1'],
        ['tokensDone', ''],
    ]);
    const usage = t.posted().find(m => m.type === 'usage').payload;
    assert.equal(usage.provider, 'open_responses');
    assert.deepEqual(usageTokens(usage), { input: 31, output: 9, total: 40, cached: 0, reasoning: 0 });
    assert.equal(consoleText(con).includes(KEY), false, 'the key never reaches the console');
});

k.test('turn2-raw-reasoning', 'turn 2: response.reasoning.delta is thinking; the reasoning item repeating it is not emitted again', async () => {
    net.expect({ method: 'POST', url: URL_ }, () => streamResponse([wire(FX.reasoning_stream.events)]));
    const t = startTurn(w, 'Be short');
    await t.done;
    turn2Request = net.calls[0].json();
    assert.deepEqual(shape(t.posted()), [
        ['newThinkingToken', 'The user wants '],
        ['newThinkingToken', 'a short reply.'],
        ['newToken', 'Noted, '],
        ['newToken', 'thanks.'],
        ['usage', 'msg_2'],
        ['tokensDone', 'The user wants a short reply.'],
    ]);
    // 40 in, 30 out of which 22 reasoning, 12 cached: as reported.
    assert.deepEqual(usageTokens(t.posted().find(m => m.type === 'usage').payload), { input: 40, output: 30, total: 70, cached: 12, reasoning: 22 });
});

k.test('turn2-stateless-history', 'turn 2 resends the whole history, the answer as output_text; store: false, no previous_response_id', () => {
    assert.ok(turn2Request, 'turn 2 ran');
    assert.deepEqual(turn2Request.input.map(m => [m.role, m.content.map(c => c.type).join(), m.content.map(c => c.text).join()]), [
        ['user', 'input_text', 'Reply to Anna'],
        ['assistant', 'output_text', 'Dear Anna, thank you for your message.'],
        ['user', 'input_text', 'Be short'],
    ]);
    assert.equal(turn2Request.store, false);
    assert.equal('previous_response_id' in turn2Request, false);
});

k.test('turn3-item-fallback', 'turn 3: a summary delivered only in the reasoning item is emitted once; encrypted_content never', async () => {
    net.expect({ method: 'POST', url: URL_ }, () => streamResponse([wire(FX.reasoning_item_only.events)]));
    const t = startTurn(w, 'Finish');
    await t.done;
    assert.deepEqual(shape(t.posted()), [
        ['newThinkingToken', 'Checked the request; answering briefly.'],
        ['newToken', 'Done.'],
        ['usage', 'msg_3'],
        ['tokensDone', 'Checked the request; answering briefly.'],
    ]);
    assert.equal(JSON.stringify(t.posted()).includes('gAAAA'), false, 'the opaque reasoning never reaches the window');
});

k.test('turn4-raw-content-fallback', 'turn 4: a reasoning item with raw content only (no delta, no summary) gives its content once', async () => {
    const item = FX.reasoning_stream.events.find(e => e.type === 'response.output_item.done' && e.item.type === 'reasoning');
    const events = [FX.text_stream.events[0], item, ...FX.text_stream.events.slice(4)];
    net.expect({ method: 'POST', url: URL_ }, () => streamResponse([wire(events)]));
    const t = startTurn(w, 'Again');
    await t.done;
    const s = shape(t.posted());
    assert.deepEqual(s[0], ['newThinkingToken', 'The user wants a short reply.']);
    assert.equal(s.filter(([type]) => type === 'newThinkingToken').length, 1);
    assert.deepEqual(s.at(-1), ['tokensDone', 'The user wants a short reply.']);
});

k.test('perplexity-extensions-ignored', 'Perplexity: its own events and its search_results item are ignored; only the answer is emitted', async () => {
    net.expect({ method: 'POST', url: URL_ }, () => streamResponse([wire(FX.perplexity_stream.events)]));
    const t = startTurn(w, 'When is the next release?');
    await t.done;
    assert.deepEqual(shape(t.posted()), [
        ['newToken', 'The next release '],
        ['newToken', 'is due in July [1].'],
        ['usage', 'msg_5'],
        ['tokensDone', ''],
    ]);
    assert.deepEqual(usageTokens(t.posted().find(m => m.type === 'usage').payload), { input: 120, output: 15, total: 135, cached: 0, reasoning: 0 });
    assert.equal(t.posted().some(m => m.type === 'error'), false);
    assert.equal(JSON.stringify(t.posted()).includes('example.org'), false, 'the search results are not part of the answer');
});

k.test('unknown-events-ignored', 'events and items of an unknown type, or slug-prefixed, are ignored', async () => {
    const extra = [
        { type: 'acme:response.trace', sequence_number: 1, data: { x: 1 } },
        { type: 'response.output_item.done', sequence_number: 2, output_index: 0, item: { type: 'acme:web_search_call', id: 'ws_1', status: 'completed' } },
        { type: 'response.function_call_arguments.delta', sequence_number: 3, item_id: 'fc_1', delta: '{"a":' },
        { type: 'response.output_text.annotation.added', sequence_number: 4, annotation: { type: 'url_citation' } },
    ];
    const events = [FX.text_stream.events[0], ...extra, ...FX.text_stream.events.slice(4)];
    net.expect({ method: 'POST', url: URL_ }, () => streamResponse([wire(events)]));
    const t = startTurn(w, 'Unknown');
    await t.done;
    assert.deepEqual(shape(t.posted()).map(([type]) => type), ['newToken', 'newToken', 'newToken', 'usage', 'tokensDone']);
});

k.test('done-marker', 'a [DONE] after the terminal event, or a stream that just ends: the same complete turn', async () => {
    net.expect({ method: 'POST', url: URL_ }, () => streamResponse([wire(FX.text_stream.events) + 'data: [DONE]\n\n']));
    const t = startTurn(w, 'With DONE');
    await t.done;
    assert.deepEqual(shape(t.posted()).map(([type]) => type), ['newToken', 'newToken', 'newToken', 'usage', 'tokensDone']);
    assert.equal(t.posted().some(m => m.type === 'error'), false);
});

k.test('no-final-newline', 'response.completed with no newline after it is read: a complete turn, with its usage', async () => {
    net.expect({ method: 'POST', url: URL_ }, () => streamResponse([wire(FX.text_stream.events).trimEnd()]));
    const t = startTurn(w, 'No final newline');
    await t.done;
    assert.deepEqual(shape(t.posted()).map(([type]) => type), ['newToken', 'newToken', 'newToken', 'usage', 'tokensDone']);
});

k.test('utf8-split', 'a multi-byte character split across two chunks arrives whole ("Reading the stream")', async () => {
    const text = 'Formalità: 95%';
    const ev = { type: 'response.output_text.delta', sequence_number: 1, item_id: 'msg_utf8', output_index: 0, content_index: 0, delta: text };
    net.expect({ method: 'POST', url: URL_ }, () => streamResponse(splitInsideChar(sse(ev, ev.type) + wire(FX.text_stream.events.slice(-1)), 'à')));
    const t = startTurn(w, 'utf8');
    await t.done;
    assert.deepEqual(t.posted().filter(m => m.type === 'newToken').map(m => m.payload.token), [text]);
});

k.test('no-browser', 'no browser global was needed', () => {
    assertNoBrowser();
});

k.coverage();
