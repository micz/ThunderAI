// The options page of a user on an Open Responses connection, no policy [#1059].
//
// Spec 04 "Open Responses (open_responses_api)" and spec 05 "Connection Settings Panel":
//  - the rows of the selected provider: host, key, models, and the advanced options; the two
//    reasoning selects offer the spec's values (ReasoningEffortEnum, ReasoningSummaryEnum);
//  - the "Available services" presets (Custom, Perplexity, OpenRouter, Ollama, LM Studio): a
//    confirmed preset sets the host, use_v1 and the chat name, empties the model list, and is
//    stored like a change of the user; typing in the host brings the selector back to Custom;
//  - "Update list" asks <host>/v1/models; a server without that list (it is not part of the spec)
//    reports the error and leaves the list as it is, the model can still be added by hand;
//  - the connection test is a request to <host>/v1/responses with the selected model, never
//    /models alone; with no model it sends nothing and says a model is needed;
//  - the usage-data row shows the Open Responses note.
// The network is scripted in this file (tests/ui/dom-helpers.mjs, scriptFetch()).

import { after } from 'node:test';
import assert from 'node:assert/strict';
import {
    openPage,
    assertHarnessClean,
    msg
} from '../../helpers/core/dom-harness.mjs';
import { uiTests } from '../../helpers/known-issues/ui.mjs';
import {
    json,
    scriptFetch,
    until,
    userSets,
    writtenSince,
} from '../../ui/dom-helpers.mjs';

const HOST = 'https://openrouter.ai/api';
const STORED = {
    connection_type: 'open_responses_api',
    open_responses_host: HOST,
    open_responses_model: 'openai/gpt-5.5',
    open_responses_api_key: 'sk-or-FAKE-key',
    open_responses_use_v1: true,
};

const ctx = await openPage('options', { local: STORED });
after(() => ctx.close());
const net = scriptFetch(ctx);
const k = uiTests('options', '15');
const $ = ctx.$;
const S_OR = 'spec 04 "Open Responses (open_responses_api)"';

const status = () => $('#open_responses_model_fetch_status');
const strip = () => $('#mzta_conn_test');
const shownRow = el => el.closest('tr').style.display !== 'none';

async function applyPreset(id) {
    const select = $('#open_responses_services_shortcut');
    select.value = id;
    await ctx.fire(select, 'change');
    await ctx.settle();
}

async function runTest() {
    await ctx.click($('#mzta_conn_test_link'));
    await until(ctx, () => strip().getAttribute('data-state') !== 'loading', 'the test to end');
}

k.test('rows-at-load', S_OR, 'the Open Responses rows are shown with the stored values; the reasoning selects offer the spec values', () => {
    for (const id of ['open_responses_host', 'open_responses_api_key', 'open_responses_model']) {
        assert.equal(shownRow($('#' + id)), true, id);
    }
    assert.equal(shownRow($('#openai_comp_host')), false, 'another provider\'s row is hidden');
    assert.equal($('#open_responses_host').value, HOST);
    assert.equal($('#open_responses_model').value, 'openai/gpt-5.5');
    assert.equal($('#open_responses_use_v1').checked, true);
    assert.equal($('#open_responses_store').checked, false, 'stateless by default');
    assert.deepEqual([...$('#open_responses_reasoning_effort').options].map(o => o.value), ['', 'none', 'low', 'medium', 'high', 'xhigh']);
    assert.deepEqual([...$('#open_responses_reasoning_summary').options].map(o => o.value), ['', 'auto', 'concise', 'detailed']);
    assert.equal($('#open_responses_reasoning_effort').value, '');
    assert.equal($('#open_responses_reasoning_summary').value, '');
});

k.test('usage-note', S_OR, 'the usage-data row shows the Open Responses note, not the OpenAI Comp one', () => {
    assert.notEqual($('#chat_show_usage_data_tr').style.display, 'none');
    assert.notEqual($('#chat_show_usage_data_open_responses_note').style.display, 'none');
    assert.equal($('#chat_show_usage_data_openai_comp_note').style.display, 'none');
});

k.test('presets-listed', S_OR, 'the available services: Custom, Perplexity, OpenRouter, Ollama, LM Studio', () => {
    assert.deepEqual([...$('#open_responses_services_shortcut').options].map(o => o.value),
        ['custom', 'perplexity', 'openrouter', 'ollama', 'lmstudio']);
});

k.test('update-list', S_OR, '"Update list" asks <host>/v1/models and adds the models', async () => {
    net.answer(HOST + '/v1/models', () => json({ data: [{ id: 'anthropic/claude-sonnet-5' }, { id: 'openai/gpt-5.5' }] }));
    const before = ctx.fetchCalls.length;
    await ctx.click($('#btnUpdateOpenResponsesModels'));
    await until(ctx, () => ctx.fetchCalls.length > before && !status().hidden, 'the model list');
    assert.equal(ctx.fetchCalls.at(-1).url, HOST + '/v1/models');
    const values = [...$('#open_responses_model').options].map(o => o.value);
    assert.ok(values.includes('anthropic/claude-sonnet-5'), values.join());
    assert.equal(values.filter(v => v === 'openai/gpt-5.5').length, 1, 'the stored model is not listed twice');
});

k.test('update-list-unsupported', S_OR, 'a server without /models: the error is shown, the list and the model are kept', async () => {
    net.answer(HOST + '/v1/models', () => json({ error: { message: 'Not Found' } }, { status: 404, statusText: 'Not Found' }));
    const before = ctx.fetchCalls.length;
    await ctx.click($('#btnUpdateOpenResponsesModels'));
    await until(ctx, () => ctx.fetchCalls.length > before && !status().hidden, 'the error');
    assert.ok(status().textContent.startsWith(msg('open_responses_Models_Error_fetching')), status().textContent);
    assert.equal($('#open_responses_model').value, 'openai/gpt-5.5');
});

k.test('test-responses', S_OR, 'the connection test is a request to /v1/responses with the selected model', async () => {
    net.answer(HOST + '/v1/responses', () => json({ id: 'r', object: 'response', status: 'completed', output: [] }));
    const from = ctx.fetchCalls.length;
    await runTest();
    assert.equal(strip().getAttribute('data-state'), 'ok');
    const calls = ctx.fetchCalls.slice(from);
    assert.deepEqual(calls.map(c => c.url), [HOST + '/v1/responses']);
    assert.equal(calls[0].init.method, 'POST');
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.model, 'openai/gpt-5.5');
    assert.equal(body.stream, false);
});

k.test('test-responses-fails', S_OR, 'a server whose /responses fails is not "Connected", whatever /models says', async () => {
    net.answer(HOST + '/v1/responses', () => json({ error: { message: 'chat_completions_not_available' } }, { status: 403, statusText: 'Forbidden' }));
    await runTest();
    assert.equal(strip().getAttribute('data-state'), 'error');
});

k.test('preset-perplexity', S_OR, 'Perplexity: host, use_v1 and chat name set, the model list emptied, all stored', async () => {
    const since = ctx.ctl.calls.length;
    await applyPreset('perplexity');
    assert.equal($('#open_responses_host').value, 'https://api.perplexity.ai');
    assert.equal($('#open_responses_use_v1').checked, true);
    assert.equal($('#open_responses_chat_name').value, 'Perplexity');
    assert.deepEqual([...$('#open_responses_model').options].map(o => o.value).filter(v => v !== ''), [], 'no model left');
    assert.equal($('#open_responses_model').value, '');
    const written = writtenSince(ctx, since);
    assert.equal(written.open_responses_host, 'https://api.perplexity.ai');
    assert.equal(written.open_responses_chat_name, 'Perplexity');
});

k.test('test-no-model', S_OR, 'with no model the test sends nothing and says a model is needed', async () => {
    const from = ctx.fetchCalls.length;
    await runTest();
    assert.equal(strip().getAttribute('data-state'), 'error');
    assert.equal($('#mzta_conn_test_text').textContent, msg('connTest_error', [msg('open_responses_empty_model')]));
    assert.equal(ctx.fetchCalls.length, from);
});

k.test('host-typed-custom', S_OR, 'typing in the host brings the services selector back to Custom', async () => {
    await userSets(ctx, $('#open_responses_host'), 'http://localhost:11434');
    assert.equal($('#open_responses_services_shortcut').value, 'custom');
});

k.test('harness-clean', S_OR, 'no uncaught error, no console error', () => {
    assertHarnessClean(ctx);
});

k.coverage();
