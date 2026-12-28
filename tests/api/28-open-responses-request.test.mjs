// Spec 04 "Open Responses (open_responses_api)", "Extra body data", "Extra headers" and
// "Automatic Retry Handling" (js/api/open_responses.js):
//  - POST <host>[/v1]/responses (open_responses_use_v1 keeps the v1 path segment), the API key
//    as `Authorization: Bearer` only when one is set (local servers need none);
//  - only spec fields: model, input (the conversation, input_text for the user's turns and
//    output_text for the model's), stream, and when configured instructions, temperature,
//    top_p, max_output_tokens (16 or more) and reasoning {effort, summary}. Never the OpenAI-only
//    fields of the OpenAI Responses integration (include, text, truncation, service_tier...);
//  - stateless by default: store: false, no previous_response_id, whatever the extra body says; with
//    the store option on, store: true and the previous_response_id given;
//  - the extra body is spread at the top level FIRST: every managed field wins over it, except
//    `reasoning`, which an extra entry replaces (a provider's own value, Perplexity's "max");
//  - the extra headers go with the models and the responses requests, under Content-Type and
//    Authorization;
//  - a chat request waits 300 s for the headers;
//  - GET <host>[/v1]/models: the OpenAI list shape or a bare array.
// Request format: https://www.openresponses.org/reference (CreateResponseBody).

import assert from 'node:assert/strict';
import {
    areaFile,
    fakeTime
} from './harness.mjs';
import { NET } from './fetch-model.mjs';
import { flush } from './worker-realm.mjs';
import { jsonResponse } from './wire.mjs';

const { k, net } = areaFile('28-open-responses-request');
const { OpenResponses } = await import('../../js/api/open_responses.js');

const HOST = 'https://api.perplexity.ai';
const KEY = 'pplx-FAKE-OPEN-RESPONSES-0000';
const MESSAGES = [{ role: 'user', content: 'Hi' }];
const INPUT = [{ role: 'user', content: [{ type: 'input_text', text: 'Hi' }] }];

async function send(cfg, messages = MESSAGES, previous_response_id = null) {
    net.expect(u => u.method === 'POST' && u.url.endsWith('/responses'), () => jsonResponse({ output: [] }));
    await new OpenResponses({ host: HOST, model: 'openai/gpt-5.5', apiKey: KEY, stream: true, ...cfg })
        .fetchResponse(messages, previous_response_id, { maxRetries: 0 });
    return net.calls.at(-1).json();
}

k.test('url-v1', 'use_v1: <host>/v1/responses', async () => {
    await send({ use_v1: true });
    assert.equal(net.calls[0].url, HOST + '/v1/responses');
});

k.test('url-no-v1', 'use_v1 off: <host>/responses; a trailing slash of the host is dropped', async () => {
    await send({ use_v1: false, host: HOST + '/' });
    assert.equal(net.calls[0].url, HOST + '/responses');
});

k.test('bearer', 'a key is sent as Authorization: Bearer, never in the URL', async () => {
    await send({});
    assert.equal(net.calls[0].headers.authorization, 'Bearer ' + KEY);
    assert.equal(net.calls[0].url.includes(KEY), false);
});

k.test('no-key', 'no key, no Authorization header (local servers)', async () => {
    await send({ apiKey: '' });
    assert.equal('authorization' in net.calls[0].headers, false);
});

k.test('base-body', 'nothing configured: model, input and stream only, with an explicit store: false', async () => {
    assert.deepEqual(await send({}), { model: 'openai/gpt-5.5', input: INPUT, stream: true, store: false });
});

k.test('input-roles', 'the history: the user turns as input_text, the model turns as output_text', async () => {
    const b = await send({}, [
        { role: 'user', content: 'Q1' },
        { role: 'assistant', content: 'A1' },
        { role: 'user', content: 'Q2' },
    ]);
    assert.deepEqual(b.input, [
        { role: 'user', content: [{ type: 'input_text', text: 'Q1' }] },
        { role: 'assistant', content: [{ type: 'output_text', text: 'A1' }] },
        { role: 'user', content: [{ type: 'input_text', text: 'Q2' }] },
    ]);
});

k.test('no-openai-only-fields', 'every option set: still only spec fields, none of the OpenAI-only ones', async () => {
    const b = await send({
        instructions: 'Be brief.', temperature: '0.2', top_p: '0.9', max_output_tokens: 500,
        reasoning_effort: 'high', reasoning_summary: 'auto',
    });
    assert.deepEqual(Object.keys(b).sort(), ['input', 'instructions', 'max_output_tokens', 'model', 'reasoning', 'store', 'stream', 'temperature', 'top_p']);
    for (const field of ['include', 'text', 'truncation', 'service_tier', 'prompt_cache_key', 'safety_identifier', 'previous_response_id']) {
        assert.equal(field in b, false, field);
    }
});

k.test('instructions', 'instructions sent as the top-level field when set; not when empty or blank', async () => {
    assert.equal((await send({ instructions: 'Reply in Italian.' })).instructions, 'Reply in Italian.');
    assert.equal('instructions' in await send({ instructions: '' }), false);
    assert.equal('instructions' in await send({ instructions: '   ' }), false);
});

k.test('temperature', 'temperature sent when set, 0 included; not when empty', async () => {
    assert.equal((await send({ temperature: '0.3' })).temperature, 0.3);
    assert.equal((await send({ temperature: '0' })).temperature, 0);
    assert.equal('temperature' in await send({ temperature: '' }), false);
});

k.test('top-p', 'top_p sent when set, 0 included; not when empty', async () => {
    assert.equal((await send({ top_p: '0.8' })).top_p, 0.8);
    assert.equal((await send({ top_p: '0' })).top_p, 0);
    assert.equal('top_p' in await send({ top_p: '' }), false);
});

k.test('max-output-tokens', 'max_output_tokens only from 16 up; 0 and lower values are not sent', async () => {
    assert.equal((await send({ max_output_tokens: 16 })).max_output_tokens, 16);
    assert.equal((await send({ max_output_tokens: 2048 })).max_output_tokens, 2048);
    assert.equal('max_output_tokens' in await send({ max_output_tokens: 15 }), false);
    assert.equal('max_output_tokens' in await send({ max_output_tokens: 0 }), false);
});

k.test('reasoning', 'reasoning.effort and reasoning.summary each sent when set; no reasoning object when neither is', async () => {
    assert.deepEqual((await send({ reasoning_effort: 'low' })).reasoning, { effort: 'low' });
    assert.deepEqual((await send({ reasoning_summary: 'concise' })).reasoning, { summary: 'concise' });
    assert.deepEqual((await send({ reasoning_effort: 'xhigh', reasoning_summary: 'detailed' })).reasoning, { effort: 'xhigh', summary: 'detailed' });
    assert.equal('reasoning' in await send({ reasoning_effort: '', reasoning_summary: '' }), false);
});

k.test('reasoning-extra-wins', 'an extra body reasoning replaces the configured one, so a provider value can be sent', async () => {
    assert.deepEqual((await send({ reasoning_effort: 'high', extra_body: '{"reasoning": {"effort": "max"}}' })).reasoning, { effort: 'max' });
});

k.test('extra-top-level', 'the extra body goes at the top level (Perplexity tools)', async () => {
    const b = await send({ extra_body: JSON.stringify({ tools: [{ type: 'web_search' }], effort: 'low' }) });
    assert.deepEqual(b.tools, [{ type: 'web_search' }]);
    assert.equal(b.effort, 'low');
});

k.test('extra-protected', 'model, input, stream, instructions, temperature, top_p and max_output_tokens win over the extra body', async () => {
    const b = await send({
        instructions: 'Mine.', temperature: '0.3', top_p: '0.5', max_output_tokens: 100,
        extra_body: JSON.stringify({ model: 'evil', input: 'x', stream: false, instructions: 'evil', temperature: 2, top_p: 1, max_output_tokens: 20 }),
    });
    assert.equal(b.model, 'openai/gpt-5.5');
    assert.deepEqual(b.input, INPUT);
    assert.equal(b.stream, true);
    assert.equal(b.instructions, 'Mine.');
    assert.equal(b.temperature, 0.3);
    assert.equal(b.top_p, 0.5);
    assert.equal(b.max_output_tokens, 100);
});

k.test('extra-unmanaged-honoured', 'an extra entry for a parameter ThunderAI leaves empty reaches the API', async () => {
    const b = await send({ extra_body: '{"temperature": 0.9, "max_output_tokens": 64}' });
    assert.equal(b.temperature, 0.9);
    assert.equal(b.max_output_tokens, 64);
});

k.test('extra-invalid', 'an invalid extra body is ignored', async () => {
    assert.deepEqual(await send({ extra_body: '{"a":' }), { model: 'openai/gpt-5.5', input: INPUT, stream: true, store: false });
});

k.test('stateless', 'store off: store: false (a missing one may mean true) and no previous_response_id, even when given or in the extra body', async () => {
    const b = await send({ store: false, extra_body: '{"store": true, "previous_response_id": "resp_x"}' }, MESSAGES, 'resp_prev');
    assert.equal(b.store, false);
    assert.equal('previous_response_id' in b, false);
});

k.test('store-on', 'store on: store: true, and the previous_response_id when one is given', async () => {
    const first = await send({ store: true });
    assert.equal(first.store, true);
    assert.equal('previous_response_id' in first, false);
    const next = await send({ store: true }, MESSAGES, 'resp_prev');
    assert.equal(next.store, true);
    assert.equal(next.previous_response_id, 'resp_prev');
});

async function sendModels(cfg, answer = { data: [] }) {
    net.expect(u => u.method === 'GET' && u.url.endsWith('/models'), () => jsonResponse(answer));
    const r = await new OpenResponses({ host: HOST, apiKey: KEY, ...cfg }).fetchModels({ maxRetries: 0 });
    return { r, headers: net.calls.at(-1).headers, url: net.calls.at(-1).url };
}

k.test('models', 'GET <host>/v1/models: the data list, or a bare array; anything else an empty list', async () => {
    const list = [{ id: 'openai/gpt-5.5', object: 'model' }];
    const a = await sendModels({}, { object: 'list', data: list });
    assert.equal(a.url, HOST + '/v1/models');
    assert.deepEqual(a.r, { ok: true, response: list });
    assert.deepEqual((await sendModels({}, list)).r.response, list);
    assert.deepEqual((await sendModels({}, { models: list })).r.response, []);
});

const EXTRA_HEADERS = JSON.stringify({ 'X-OpenRouter-Title': 'ThunderAI', 'api-key': 'gw-FAKE' });

k.test('headers', 'the extra headers go with the responses and the models requests', async () => {
    await send({ extra_headers: EXTRA_HEADERS });
    for (const h of [net.calls.at(-1).headers, (await sendModels({ extra_headers: EXTRA_HEADERS })).headers]) {
        assert.equal(h['x-openrouter-title'], 'ThunderAI');
        assert.equal(h['api-key'], 'gw-FAKE');
        assert.equal(h.authorization, 'Bearer ' + KEY);
        assert.equal(h['content-type'], 'application/json');
    }
});

k.test('headers-managed-win', 'Content-Type and Authorization win over the extra headers, whatever their case', async () => {
    await send({ extra_headers: JSON.stringify({ authorization: 'Bearer evil', 'CONTENT-TYPE': 'text/plain' }) });
    const h = net.calls.at(-1).headers;
    assert.equal(h.authorization, 'Bearer ' + KEY);
    assert.equal(h['content-type'], 'application/json');
});

k.test('chat-timeout-300s', 'a chat request waits 300 s for the headers, not the default 60 s', async (t) => {
    const timers = fakeTime(t);
    net.expect(HOST + '/v1/responses', NET.hang);
    const p = new OpenResponses({ host: HOST, model: 'm' }).fetchResponse(MESSAGES, null, { maxRetries: 0 });
    await flush();
    timers.tick(299999);
    assert.equal(net.calls[0].signal.aborted, false, 'still waiting just before 300 s');
    timers.tick(1);
    const r = await p;
    assert.equal(net.calls[0].signal.aborted, true);
    assert.equal(r.is_exception, true);
});

k.coverage();
