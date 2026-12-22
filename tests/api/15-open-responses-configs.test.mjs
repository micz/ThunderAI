// Spec 04 "Open Responses (open_responses_api)": the pre-configured services of
// js/api/open_responses_configs.js are custom, Perplexity, OpenRouter, Ollama and LM Studio,
// `custom` being the default/manual entry. Same shape and semantics as the OpenAI-compatible
// presets: id, name, chat_name, host, use_v1, and optionally `defaults` (open_responses option
// keys, never extra_body). Each host, with use_v1, gives the documented /v1/responses endpoint:
//  - Perplexity: POST https://api.perplexity.ai/v1/responses, an alias of /v1/agent
//    (https://docs.perplexity.ai/docs/agent-api/openai-compatibility);
//  - OpenRouter: https://openrouter.ai/api/v1/responses (https://openrouter.ai/docs);
//  - Ollama: http://localhost:11434/v1/responses, 0.13.3 and later
//    (https://docs.ollama.com/api/openai-compatibility);
//  - LM Studio: http://localhost:1234/v1/responses
//    (https://lmstudio.ai/docs/developer/openai-compat/responses).
//
// The module calls browser.i18n.getMessage() while building its module-level array, so this file
// installs the core browser mock BEFORE importing it.

import assert from 'node:assert/strict';
import { installBrowserMock } from '../helpers/core/browser-mock.mjs';
import { areaFile } from './harness.mjs';

installBrowserMock({ policy: null });
const { k } = areaFile('15-open-responses-configs');
const { openResponsesConfigs } = await import('../../js/api/open_responses_configs.js');

const endpoint = c => c.host + (c.use_v1 ? '/v1' : '') + '/responses';

k.test('ids', 'the presets are custom, Perplexity, OpenRouter, Ollama and LM Studio', () => {
    assert.deepEqual(openResponsesConfigs.map(c => c.id).sort(), ['custom', 'lmstudio', 'ollama', 'openrouter', 'perplexity']);
});

k.test('fields', 'each preset carries id, name, chat_name, host, use_v1 and optionally defaults', () => {
    for (const c of openResponsesConfigs) {
        assert.deepEqual(Object.keys(c).filter(key => key !== 'defaults').sort(), ['chat_name', 'host', 'id', 'name', 'use_v1'], c.id);
        assert.equal(typeof c.use_v1, 'boolean', c.id);
        assert.equal(typeof c.chat_name, 'string', c.id);
        assert.notEqual(c.chat_name, '', c.id);
    }
});

k.test('defaults-keys', 'a preset default names an open_responses option, with a value of its type; never extra_body', async () => {
    const { integration_options_config } = await import('../../options/mzta-options-default.js');
    const options = integration_options_config.open_responses;
    for (const c of openResponsesConfigs.filter(c => c.defaults !== undefined)) {
        for (const [key, value] of Object.entries(c.defaults)) {
            assert.ok(Object.hasOwn(options, key), c.id + ': ' + key + ' is not an open_responses option');
            assert.equal(typeof value, typeof options[key], c.id + '.' + key);
            assert.notEqual(key, 'extra_body', c.id);
        }
    }
});

k.test('endpoints', 'each service host gives its documented /v1/responses endpoint', () => {
    const byId = Object.fromEntries(openResponsesConfigs.map(c => [c.id, c]));
    assert.equal(endpoint(byId.perplexity), 'https://api.perplexity.ai/v1/responses');
    assert.equal(endpoint(byId.openrouter), 'https://openrouter.ai/api/v1/responses');
    assert.equal(endpoint(byId.ollama), 'http://localhost:11434/v1/responses');
    assert.equal(endpoint(byId.lmstudio), 'http://localhost:1234/v1/responses');
});

k.test('custom-manual', 'custom is the manual entry: no host, a localized name, use_v1 on', () => {
    const custom = openResponsesConfigs.find(c => c.id === 'custom');
    assert.equal(custom.host, '');
    assert.equal(custom.use_v1, true);
    assert.equal(custom.name, browser.i18n.getMessage('Custom'));
    assert.notEqual(custom.name, '');
});

k.coverage();
