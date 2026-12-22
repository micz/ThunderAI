// Spec 04 "Shared Responses core" (js/api/responses-core.js), used by the OpenAI Responses and the
// Open Responses integrations, and the Open Responses connection test (testResponse() of
// js/api/open_responses.js):
//  - buildResponsesInput(): input_text for the user's (and system's) turns, output_text for the
//    model's;
//  - parseSSEDataLines(): only `data:` lines, [DONE] and non-JSON lines skipped;
//  - extractOutputText(): the output_text parts of the message items of a non-streamed body,
//    any other item (Perplexity's search_results) ignored;
//  - responseFailedText(): the spec's response.error first, Perplexity's top-level error too;
//    errorEventText(): the payload nested under `error`; incompleteReason();
//  - reasoningSummaryText() / reasoningContentText();
//  - the connection test is a real non-streamed POST to /responses with the model and a one-word
//    input (never /models alone): {ok: true} for a Responses body that did not fail (an
//    incomplete one included), an HTTP error with its raw body and status, a failed response as
//    an error whose body carries its error, anything that is not a response object as an
//    exception.
// Inputs: fixtures/api/open_responses.json.

import assert from 'node:assert/strict';
import { areaFile } from './harness.mjs';
import {
    NET,
    redirectedTo
} from './fetch-model.mjs';
import {
    apiFixture,
    jsonResponse,
    textResponse
} from './wire.mjs';

const { k, net } = areaFile('29-open-responses-core');
const core = await import('../../js/api/responses-core.js');
const { OpenResponses, extractUsage } = await import('../../js/api/open_responses.js');
const FX = apiFixture('open_responses.json');

const HOST = 'https://api.perplexity.ai';
const URL_ = HOST + '/v1/responses';
const silent = { do_debug: false, log() {}, warn() {}, error() {} };

k.test('input-roles', 'buildResponsesInput: the model turns as output_text, every other role as input_text', () => {
    assert.deepEqual(core.buildResponsesInput([
        { role: 'user', content: 'Q' },
        { role: 'assistant', content: 'A' },
        { role: 'developer', content: 'D' },
    ]), [
        { role: 'user', content: [{ type: 'input_text', text: 'Q' }] },
        { role: 'assistant', content: [{ type: 'output_text', text: 'A' }] },
        { role: 'developer', content: [{ type: 'input_text', text: 'D' }] },
    ]);
});

k.test('sse-lines', 'parseSSEDataLines: only the data lines, with or without a space after the colon; [DONE], event lines, comments and bad JSON skipped', () => {
    const warnings = [];
    const parsed = core.parseSSEDataLines([
        'event: response.output_text.delta',
        'data: {"type":"response.output_text.delta","delta":"Hi"}',
        ': keep-alive',
        '',
        'data: not json',
        'data: [DONE]',
        'data:{"type":"response.completed"}',
        'data:[DONE]',
    ], { ...silent, warn: (m) => warnings.push(m) });
    assert.deepEqual(parsed, [{ type: 'response.output_text.delta', delta: 'Hi' }, { type: 'response.completed' }]);
    assert.equal(warnings.length, 1);
});

k.test('output-text', 'extractOutputText: the output_text parts of the message items, the search_results item ignored', () => {
    assert.equal(core.extractOutputText(FX.response_body.body), 'Hello there.');
    assert.equal(core.extractOutputText({}), '');
    assert.equal(core.extractOutputText(null), '');
});

k.test('failed-text', 'responseFailedText: response.error (spec), else the event error (Perplexity), else empty', () => {
    assert.equal(core.responseFailedText(FX.failed_stream.events.at(-1)), 'The model failed to generate a response.');
    assert.equal(core.responseFailedText(FX.failed_stream_top_level_error.events.at(-1)), 'Upstream model unavailable.');
    assert.equal(core.responseFailedText({ type: 'response.failed', response: {} }), '');
    assert.equal(core.responseFailedText({ type: 'response.failed', response: { error: { code: 'x' } } }), '{"code":"x"}', 'no message: the error as JSON');
});

k.test('error-event-text', 'errorEventText: the message of the payload nested under error', () => {
    assert.equal(core.errorEventText(FX.error_event_stream.events[2]), 'Internal error while streaming.');
    assert.equal(core.errorEventText({ type: 'error', message: 'flat' }), 'flat');
    assert.equal(core.errorEventText({ type: 'error' }), '');
});

k.test('incomplete-reason', 'incompleteReason: response.incomplete_details.reason, or empty', () => {
    assert.equal(core.incompleteReason(FX.incomplete_stream.events.at(-1)), 'max_output_tokens');
    assert.equal(core.incompleteReason({ type: 'response.incomplete', response: { incomplete_details: null } }), '');
});

k.test('reasoning-texts', 'reasoningSummaryText / reasoningContentText: the parts joined, empty when absent', () => {
    const summaryItem = FX.reasoning_item_only.events[1].item;
    const contentItem = FX.reasoning_stream.events[5].item;
    assert.equal(core.reasoningSummaryText(summaryItem), 'Checked the request; answering briefly.');
    assert.equal(core.reasoningContentText(contentItem), 'The user wants a short reply.');
    assert.equal(core.reasoningSummaryText(contentItem), '');
    assert.equal(core.reasoningContentText(summaryItem), '');
});

k.test('usage-open-responses', 'extractUsage: the provider is open_responses, from an event or a body', () => {
    const fromEvent = extractUsage(FX.text_stream.events.at(-1));
    assert.equal(fromEvent.provider, 'open_responses');
    assert.equal(fromEvent.total_tokens, 40);
    assert.equal(extractUsage(FX.response_body.body).total_tokens, 8);
    assert.equal(extractUsage(FX.text_stream.events[0]), null, 'no usage before the end');
});

const client = (cfg = {}) => new OpenResponses({ host: HOST, apiKey: 'pplx-FAKE-0000', model: 'openai/gpt-5.5', ...cfg });

k.test('test-request', 'the connection test is a non-streamed POST to /responses: the model and a one-word input, nothing else', async () => {
    net.expect({ method: 'POST', url: URL_ }, () => jsonResponse(FX.response_body.body));
    const r = await client({ extra_body: '{"tools": [{"type": "web_search"}]}', instructions: 'x', store: true }).testResponse({ maxRetries: 0 });
    assert.equal(r.ok, true);
    assert.equal(r.text, 'Hello there.');
    const body = net.calls[0].json();
    assert.deepEqual(Object.keys(body).sort(), ['input', 'max_output_tokens', 'model', 'stream']);
    assert.equal(body.stream, false);
    assert.equal(body.model, 'openai/gpt-5.5');
    assert.equal(net.calls[0].headers.authorization, 'Bearer pplx-FAKE-0000');
});

k.test('test-incomplete-ok', 'an incomplete response (cut by max_output_tokens) still proves the endpoint works', async () => {
    net.expect(URL_, () => jsonResponse({ id: 'r', object: 'response', status: 'incomplete', output: [], incomplete_details: { reason: 'max_output_tokens' } }));
    assert.equal((await client().testResponse({ maxRetries: 0 })).ok, true);
});

k.test('test-http-error', 'an HTTP error: not ok, its raw body, status and statusText', async () => {
    net.expect(URL_, () => jsonResponse(FX.error_400_model.body, { status: 400, statusText: 'Bad Request' }));
    const r = await client().testResponse({ maxRetries: 0 });
    assert.equal(r.ok, false);
    assert.equal(r.status, 400);
    assert.equal(r.statusText, 'Bad Request');
    assert.equal(JSON.parse(r.error).error.message, "The model 'nope' does not exist.");
});

k.test('test-failed-body', 'a 200 with a failed response: not ok, its error in the body', async () => {
    net.expect(URL_, () => jsonResponse(FX.failed_body.body));
    const r = await client().testResponse({ maxRetries: 0 });
    assert.equal(r.ok, false);
    assert.equal(JSON.parse(r.error).error.message, 'The model could not be loaded.');
});

k.test('test-not-a-response', 'a 200 whose body is not a response object, or not JSON: an exception', async () => {
    net.expect(URL_, () => jsonResponse([1, 2]));
    const a = await client().testResponse({ maxRetries: 0 });
    assert.equal(a.ok, false);
    assert.equal(a.is_exception, true);
    net.expect(URL_, () => textResponse('<html>login</html>'));
    const b = await client().testResponse({ maxRetries: 0 });
    assert.equal(b.ok, false);
    assert.equal(b.is_exception, true);
});

k.test('test-network', 'a network failure: an exception (followed by the one redirect check)', async () => {
    net.expect(URL_, NET.networkError('NetworkError when attempting to fetch resource.'));
    net.expect({ method: 'GET', url: URL_ }, NET.networkError());
    const r = await client().testResponse({ maxRetries: 0 });
    assert.equal(r.ok, false);
    assert.equal(r.is_exception, true);
});

k.test('test-redirect', 'a redirected test records its outcome on the client (redirect_info)', async () => {
    net.expect(URL_, () => redirectedTo('https://api2.example.test/v1/responses', jsonResponse(FX.response_body.body)));
    const c = client();
    const r = await c.testResponse({ maxRetries: 0 });
    assert.equal(r.ok, true);
    assert.equal(c.redirect_info.redirected, true);
    assert.equal(c.redirect_info.url, 'https://api2.example.test/v1/responses');
});

k.test('test-endpoint-refused', 'an unencrypted remote host not approved: nothing sent, an exception with the endpoint problem', async () => {
    const r = await client({ host: 'http://llm.example.test:8000' }).testResponse({ maxRetries: 0 });
    assert.equal(r.ok, false);
    assert.equal(r.is_exception, true);
    assert.ok(r.endpoint_problem);
    assert.equal(net.calls.length, 0);
});

k.coverage();
