// Spec 04 "Open Responses (open_responses_api)", chaining turns with the store option on
// (open_responses_store), one worker instance for the file:
//  - turn 1: store: true, the message, no previous_response_id yet;
//  - the next turn: only the new message, with the id of the last COMPLETED response as
//    previous_response_id;
//  - a turn that fails, or is cut before response.completed, is not chained: the next one refers to the last completed response;
//  - a turn stopped by the user never completed and cannot be continued: the chain is dropped,
//    and the next turn sends the whole history (the stopped answer included), with no
//    previous_response_id.
// Inputs: fixtures/api/open_responses.json. Realm: no browser global.

import assert from 'node:assert/strict';
import { areaFile } from './harness.mjs';
import {
    assertNoBrowser,
    initMessage,
    loadWorker,
    startTurn,
    until
} from './worker-realm.mjs';
import {
    apiFixture,
    manualStream,
    sse,
    streamResponse
} from './wire.mjs';

assertNoBrowser();
const { k, net } = areaFile('43-worker-open-responses-store');
const w = await loadWorker('model-worker-open_responses');

const HOST = 'https://api.perplexity.ai';
const URL_ = HOST + '/v1/responses';
const FX = apiFixture('open_responses.json');
const wire = events => events.map(e => sse(e, e.type)).join('');
const RESPONSE_ID = FX.text_stream.events[0].response.id;
const stream = () => streamResponse([wire(FX.text_stream.events)]);
const texts = body => body.input.map(m => m.content.map(c => c.text).join(''));

await w.send({
    ...initMessage({ open_responses_host: HOST, open_responses_api_key: 'pplx-FAKE-0000', open_responses_model: 'openai/gpt-5.5', open_responses_store: true },
        { chat_show_usage_data: false, i18nStrings: { open_responses_api_request_failed: 'Open Responses API request failed' } }),
});

k.test('turn1-no-previous', 'turn 1: the message, store: true, no previous_response_id yet', async () => {
    net.expect(URL_, stream);
    await startTurn(w, 'First question').done;
    const body = net.calls[0].json();
    assert.equal(body.store, true);
    assert.equal('previous_response_id' in body, false);
    assert.deepEqual(texts(body), ['First question']);
});

k.test('turn2-chained', 'turn 2: only the new message, with the id of the completed response', async () => {
    net.expect(URL_, stream);
    await startTurn(w, 'Second question').done;
    const body = net.calls[0].json();
    assert.equal(body.store, true);
    assert.equal(body.previous_response_id, RESPONSE_ID);
    assert.deepEqual(texts(body), ['Second question'], 'the earlier turns are on the server, not resent');
});

k.test('failed-turn-unchained', 'a turn that fails (response.failed) is not chained: the next one refers to the last completed response', async () => {
    net.expect(URL_, () => streamResponse([wire(FX.failed_stream.events)]));
    await startTurn(w, 'This one fails').done;
    net.expect(URL_, stream);
    await startTurn(w, 'And now?').done;
    const body = net.calls[1].json();
    assert.equal(body.previous_response_id, RESPONSE_ID);
    assert.notEqual(body.previous_response_id, FX.failed_stream.events[0].response.id);
    assert.deepEqual(texts(body), ['And now?']);
});

k.test('cut-turn-unchained', 'a turn cut before response.completed is not chained either', async () => {
    const [created, ...rest] = FX.text_stream.events.slice(0, 5);
    const cut = [{ ...created, response: { ...created.response, id: 'resp_cut' } }, ...rest];
    net.expect(URL_, () => streamResponse([wire(cut)]));
    await startTurn(w, 'This one is cut').done;
    net.expect(URL_, stream);
    await startTurn(w, 'Still there?').done;
    const body = net.calls[1].json();
    assert.equal(body.previous_response_id, RESPONSE_ID);
    assert.deepEqual(texts(body), ['Still there?']);
});

k.test('stopped-turn-unchains', 'after a Stop the chain is dropped: the next turn sends the whole history, no previous_response_id', async () => {
    const s = manualStream();
    net.expect(URL_, () => s.response);
    const t = startTurn(w, 'Stopped question');
    s.push(wire(FX.text_stream.events.slice(0, 5)));
    await until(() => t.posted().some(m => m.type === 'newToken'), 'the first token');
    await w.send({ type: 'stop' });
    await t.done;
    net.expect(URL_, stream);
    await startTurn(w, 'After the stop').done;
    const body = net.calls[1].json();
    assert.equal('previous_response_id' in body, false);
    assert.equal(body.store, true);
    const sent = texts(body);
    assert.equal(sent[0], 'First question');
    assert.ok(sent.includes('Stopped question'));
    assert.ok(sent.includes('Dear Anna, '), 'the stopped partial answer');
    assert.equal(sent.at(-1), 'After the stop');
});

k.test('no-browser', 'no browser global was needed', () => {
    assertNoBrowser();
});

k.coverage();
