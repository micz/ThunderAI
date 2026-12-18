// The chat window of an Open Responses connection [#1059], on a local server not encrypted that the
// user allowed, with instructions, the store option and extra headers set.
//
// Spec 01 "Web Workers (`js/workers/`)" (the worker of the connection type), "Component structure"
// (the init message carries every open_responses_* preference and the approved origins of a custom
// endpoint, the header names the API and is tinted with the connection type, the chat name of the
// connection names the AI, the startup notice lists the settings in use) and spec 04 "Open
// Responses (open_responses_api)" (the open_responses_api_request_failed string for the worker's
// errors).

import {
    test,
    after,
} from 'node:test';
import assert from 'node:assert/strict';
import { assertHarnessClean, msg } from '../../helpers/core/dom-harness.mjs';
import { webchatTests } from '../../helpers/known-issues/webchat.mjs';
import {
    openWebchat,
    turns,
} from '../../webchat/webchat-page.mjs';

const HOST = 'http://gpu-box.example:11434';
const { ctx, worker } = await openWebchat({
    llm: 'open_responses_api',
    call_id: 'c24',
    prompt_id: 'prompt_or',
    prompt_name: 'Open Responses',
    local: {
        open_responses_host: HOST,
        open_responses_model: 'qwen3:8b',
        open_responses_chat_name: 'My Ollama',
        open_responses_instructions: 'Reply in Italian.',
        open_responses_store: true,
        open_responses_extra_headers: JSON.stringify({ 'x-session': 'abc' }),
        _approved_insecure_origins: [HOST],
        chat_show_usage_data: false,
    },
});
after(() => ctx.close());
const k = webchatTests('24');

const S_COMP = 'spec 01 "Component structure"';
const S_WORKERS = 'spec 01 "Web Workers (`js/workers/`)"';
const S_OR = 'spec 04 "Open Responses (open_responses_api)"';

const init = () => worker.posted.find(m => m.type === 'init');
const notice = () => turns(ctx)[0].querySelector('.message.info');

k.test('worker-file', S_WORKERS, 'the window runs model-worker-open_responses.js, as a module', () => {
    assert.match(worker.url, /\/js\/workers\/model-worker-open_responses\.js$/);
    assert.deepEqual(worker.options, { type: 'module' });
    assert.deepEqual(worker.unexpected, []);
});

k.test('init-prefs', S_COMP, 'the init message carries the open_responses_* preferences and the approved origin of the host', () => {
    const m = init();
    assert.equal(m.open_responses_host, HOST);
    assert.equal(m.open_responses_model, 'qwen3:8b');
    assert.equal(m.open_responses_instructions, 'Reply in Italian.');
    assert.equal(m.open_responses_store, true);
    assert.equal(m.open_responses_use_v1, true, 'a default');
    assert.deepEqual(m.approved_insecure_origins, [HOST]);
});

k.test('init-strings', S_OR, 'the worker gets open_responses_api_request_failed for its error texts', () => {
    assert.equal(init().i18nStrings.open_responses_api_request_failed, msg('open_responses_api_request_failed'));
});

k.test('api-chip', S_COMP, 'the API chip names the Open Responses API and is tinted with the connection type', () => {
    assert.equal(ctx.$('#appHeaderApiName').textContent, 'Open Responses API');
    assert.ok(ctx.$('#appHeaderApi').classList.contains('tint_open_responses_api'));
});

k.test('notice-settings', S_COMP, 'the startup notice lists the instructions, the store option and the extra headers in use', () => {
    const text = notice().textContent;
    assert.ok(text.includes(msg('prefs_OptionText_open_responses_instructions')), text);
    assert.ok(text.includes('Reply in Italian.'), text);
    assert.ok(text.includes(msg('prefs_OptionText_open_responses_store')), text);
    assert.ok(text.includes('x-session: abc'), text);
});

k.test('ready', S_COMP, 'the window announces itself with the Open Responses ready command', () => {
    const ready = ctx.ctl.sent.filter(m => m && typeof m.command === 'string' && m.command.endsWith('_ready_c24'));
    assert.deepEqual(ready, [{ command: 'open_responses_api_ready_c24', window_id: 1 }]);
});

k.coverage();

test('the page ran on modelled APIs only', () => assertHarnessClean(ctx));
