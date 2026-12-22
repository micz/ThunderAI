// Spec 04 "Configuration Validation" and "Web Worker Pattern", in mzta_specialCommand
// (js/mzta-special-commands.js):
//  - for special prompts, required fields are validated in initWorker() BEFORE the worker is
//    created; an empty required field throws an Error with isConfigError = true. Required:
//      chatgpt_api        chatgpt_api_key, chatgpt_model
//      google_gemini_api  google_gemini_api_key, google_gemini_model
//      ollama_api         ollama_host, ollama_model
//      openai_comp_api    openai_comp_host, openai_comp_model
//      open_responses_api open_responses_host, open_responses_model
//      anthropic_api      anthropic_api_key, anthropic_model, anthropic_version
//  - validation is skipped when use_specific_api is true (config.api_type non-empty: the
//    credentials come from the prompt config, not the global prefs);
//  - one module Web Worker per provider: js/workers/model-worker-<provider>.js, created in
//    initWorker() once the configuration has passed ("Worker Lifecycle & Timeout"), which also
//    sends it the i18nStrings its error texts are built from ("Strings", error_stream_idle_timeout
//    with the literal $SECONDS$ included) and api_stream_idle_timeout ("Stream idle timeout");
//  - "Custom endpoint policy": the host of a custom endpoint (global or the prompt's own) is
//    checked before the worker exists; refused (plain http to another machine included, which
//    nothing can approve), a config error with the localized message, and no question.
//
// Reached at level 1 without touching shipped code: a background context (the module reads the
// preferences through mztaPrefs, so the core browser mock is installed - this is not a worker
// file), and a fake global `Worker` that records its construction and the messages posted to it.
// The worker itself never runs here.

import assert from 'node:assert/strict';
import { startBackground } from '../helpers/core/load.mjs';
import { caseTests } from '../helpers/known-issues/api.mjs';

const created = [];
class FakeWorker {
    constructor(url, options) {
        this.url = String(url);
        this.options = options;
        this.posted = [];
        this.terminated = false;
        created.push(this);
    }
    postMessage(m) { this.posted.push(structuredClone(m)); }
    terminate() { this.terminated = true; }
}
globalThis.Worker = FakeWorker;

const ctx = await startBackground({ policy: null });
const { mzta_specialCommand } = await import('../../js/mzta-special-commands.js');
const { createAIProcessingClient } = await import('../../js/mzta-ai-processing-client.js');
// This area's contract is configuration validation, with processing inactive.
const processingClient = createAIProcessingClient(async operation => operation === 'createSession' ? { active: false } : {});
const k = caseTests('27-config-validation');

const REQUIRED = {
    chatgpt_api: ['chatgpt_api_key', 'chatgpt_model'],
    google_gemini_api: ['google_gemini_api_key', 'google_gemini_model'],
    ollama_api: ['ollama_host', 'ollama_model'],
    openai_comp_api: ['openai_comp_host', 'openai_comp_model'],
    open_responses_api: ['open_responses_host', 'open_responses_model'],
    anthropic_api: ['anthropic_api_key', 'anthropic_model', 'anthropic_version'],
};
const FILE = {
    chatgpt_api: 'model-worker-openai_responses.js',
    google_gemini_api: 'model-worker-google_gemini.js',
    ollama_api: 'model-worker-ollama.js',
    openai_comp_api: 'model-worker-openai_comp.js',
    open_responses_api: 'model-worker-open_responses.js',
    anthropic_api: 'model-worker-anthropic.js',
};
const VALUE = { chatgpt_api_key: 'sk-FAKE', google_gemini_api_key: 'FAKE-KEY', anthropic_api_key: 'sk-ant-FAKE',
    ollama_host: 'http://localhost:11434', openai_comp_host: 'https://api.example.test', open_responses_host: 'https://api.example.test',
    anthropic_version: '2023-06-01' };

/** Global prefs with every required field of every provider filled, then `override` on top. */
async function setPrefs(override = {}) {
    const all = {};
    for (const fields of Object.values(REQUIRED)) for (const f of fields) all[f] = VALUE[f] ?? 'some-model';
    await ctx.ctl.browser.storage.local.set({ ...all, ...override });
}

for (const [llm, fields] of Object.entries(REQUIRED)) {
    for (const field of fields) {
        k.test(`missing-${field.replace(/_/g, '-')}`, `${llm}: an empty ${field} throws isConfigError, and no init is posted`, async () => {
            await setPrefs({ [field]: '' });
            const cmd = new mzta_specialCommand({ llm, config: {}, processingClient });
            await assert.rejects(cmd.initWorker(), e => e instanceof Error && e.isConfigError === true);
            assert.equal(cmd.worker, null, 'no worker, so nothing was posted to one');
        });
    }

    k.test(`valid-${llm.replace(/_/g, '-')}`, `${llm}: with every required field set, the init message carries the prefixed fields`, async () => {
        await setPrefs();
        const cmd = new mzta_specialCommand({ llm, config: {}, processingClient });
        await cmd.initWorker();
        const init = cmd.worker.posted[0];
        assert.equal(init.type, 'init');
        for (const f of fields) assert.equal(init[f], VALUE[f] ?? 'some-model', f);
        assert.equal(init.api_stream_idle_timeout, 120000, 'the stream idle timeout, its default');
    });

    k.test(`strings-${llm.replace(/_/g, '-')}`, `${llm}: the init message carries the i18n strings the worker builds its errors from`, async () => {
        await setPrefs();
        const cmd = new mzta_specialCommand({ llm, config: {}, processingClient });
        await cmd.initWorker();
        const strings = cmd.worker.posted[0].i18nStrings;
        const integration = llm.replace('_api', '');
        const key = integration === 'openai_comp' ? 'OpenAIComp_api_request_failed' : integration + '_api_request_failed';
        assert.equal(typeof strings, 'object');
        assert.equal(strings[key], browser.i18n.getMessage(key));
        assert.notEqual(strings[key], '');
        assert.equal(strings.error_connection_interrupted, browser.i18n.getMessage('error_connection_interrupted'));
        assert.ok(typeof strings.error_stream_idle_timeout === 'string' && strings.error_stream_idle_timeout.includes('$SECONDS$'),
            'error_stream_idle_timeout with the literal $SECONDS$');
        if (integration === 'anthropic') {
            for (const hint of ['anthropic_err_hint_temperature', 'anthropic_err_hint_budget_tokens', 'anthropic_err_hint_thinking_type', 'anthropic_err_hint_effort']) {
                assert.ok(typeof strings[hint] === 'string' && strings[hint].includes('$MODEL$'), hint + ' with the literal $MODEL$');
            }
        }
    });

    k.test(`worker-${llm.replace(/_/g, '-')}`, `${llm}: one module worker, js/workers/${FILE[llm]}, created by initWorker()`, async () => {
        await setPrefs();
        const before = created.length;
        const cmd = new mzta_specialCommand({ llm, config: {}, processingClient });
        assert.equal(created.length, before, 'not in the constructor');
        await cmd.initWorker();
        assert.equal(created.length, before + 1);
        const w = created.at(-1);
        assert.equal(cmd.worker, w);
        assert.ok(w.url.endsWith('/js/workers/' + FILE[llm]), w.url);
        assert.equal(w.options?.type, 'module');
    });
}

k.test('before-worker-created', 'the configuration is validated before the worker is created', async () => {
    await setPrefs({ chatgpt_api_key: '' });
    const before = created.length;
    let err = null;
    try {
        const cmd = new mzta_specialCommand({ llm: 'chatgpt_api', config: {}, processingClient });
        await cmd.initWorker();
    } catch (e) {
        err = e;
    }
    assert.equal(err?.isConfigError, true, 'a config error');
    assert.equal(created.length, before, 'no Worker exists when the config error is thrown');
});

k.test('specific-api-skips', 'use_specific_api (config.api_type set): no validation of the global prefs', async () => {
    await setPrefs({ ollama_host: '', ollama_model: '' });
    const cmd = new mzta_specialCommand({
        processingClient,
        llm: 'ollama_api',
        config: { api_type: 'ollama_api', ollama_host: 'https://gpu-box:11434', ollama_model: 'qwen3:8b' },
    });
    await cmd.initWorker();
    const init = cmd.worker.posted[0];
    assert.equal(init.ollama_host, 'https://gpu-box:11434');
    assert.equal(init.ollama_model, 'qwen3:8b');
});

// ---- spec 04 "Custom endpoint policy" [#1000, #1062]: checked before the worker exists, never asked --

for (const [llm, field] of [['ollama_api', 'ollama_host'], ['openai_comp_api', 'openai_comp_host'], ['open_responses_api', 'open_responses_host']]) {
    const slug = llm.replace(/_/g, '-');
    k.test(`insecure-${slug}`, `${llm}: plain http to another machine is a config error, with no question and no worker, whatever an old approval list says`, async () => {
        await setPrefs({ [field]: 'http://192.168.1.10:11434' });
        await ctx.ctl.browser.storage.local.set({ _approved_insecure_origins: ['http://192.168.1.10:11434'] });
        const before = created.length;
        const cmd = new mzta_specialCommand({ llm, config: {}, processingClient });
        await assert.rejects(cmd.initWorker(), e => e.isConfigError === true
            && e.message === browser.i18n.getMessage('endpoint_insecure_not_confirmed', ['http://192.168.1.10:11434']));
        assert.equal(created.length, before);
        await ctx.ctl.browser.storage.local.remove('_approved_insecure_origins');
    });

    k.test(`allowed-${slug}`, `${llm}: loopback over http and a remote https server get a worker, with no approval list in the init`, async () => {
        for (const host of ['http://localhost:11434', 'https://192.168.1.10:11434/']) {
            await setPrefs({ [field]: host });
            const cmd = new mzta_specialCommand({ llm, config: {}, processingClient });
            await cmd.initWorker();
            assert.equal(cmd.worker.posted[0][field], host);
            assert.equal('approved_insecure_origins' in cmd.worker.posted[0], false);
        }
    });

    k.test(`credentials-${slug}`, `${llm}: a user name or password in the address is a config error`, async () => {
        await setPrefs({ [field]: 'https://user:s3cr3t@api.example.test' });
        const cmd = new mzta_specialCommand({ llm, config: {}, processingClient });
        await assert.rejects(cmd.initWorker(), e => e.isConfigError === true
            && e.message === browser.i18n.getMessage('endpoint_error_credentials'));
    });
}

k.test('insecure-specific-api', "the prompt's own host (use_specific_api) is checked too", async () => {
    await setPrefs();
    const cmd = new mzta_specialCommand({
        processingClient,
        llm: 'ollama_api',
        config: { api_type: 'ollama_api', ollama_host: 'http://gpu-box:11434', ollama_model: 'qwen3:8b' },
    });
    await assert.rejects(cmd.initWorker(), e => e.isConfigError === true);
});

k.test('strings-redirect', 'the init message carries the redirect text the workers report a redirect with', async () => {
    await setPrefs();
    const cmd = new mzta_specialCommand({ llm: 'chatgpt_api', config: {}, processingClient });
    await cmd.initWorker();
    assert.equal(cmd.worker.posted[0].i18nStrings.api_error_redirect, browser.i18n.getMessage('api_error_redirect'));
});

k.coverage();
