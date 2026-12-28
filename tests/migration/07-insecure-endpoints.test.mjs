// migrateInsecureEndpoints() (js/mzta-prefs-migration.js), from spec 04 "Custom endpoint policy"
// [#1062]: nothing leaves the machine unencrypted any more, so every saved plain http:// address
// of another machine becomes https:// (only the scheme changes), in the global ollama_host /
// openai_comp_host / open_responses_host and in the prompt payloads (_custom_prompt, _special_prompts,
// _default_prompts_properties); a loopback http:// address, an https:// one and any other value
// are kept. The list of approved unencrypted servers of older versions (_approved_insecure_origins)
// is removed. No one-shot flag: it runs at every start, reads named keys only, and a start with
// nothing to change writes nothing.

import assert from 'node:assert/strict';
import { caseTests } from '../helpers/known-issues/migration.mjs';
import { startup } from './context.mjs';
import { writesOf } from './expect.mjs';

const k = caseTests('07-insecure-endpoints');
const run = 'migrateInsecureEndpoints';

const PROFILE = {
    ollama_host: 'http://192.168.1.10:11434',
    openai_comp_host: 'http://localhost:1234/v1',
    open_responses_host: 'http://responses.example.test:8000',
    ollama_model: 'llama3',
    _approved_insecure_origins: ['http://192.168.1.10:11434'],
    _custom_prompt: [
        { id: 'lan', text: 'x', api_type: 'openai_comp_api', openai_comp_host: 'http://gpu.local:8080/v1/' },
        { id: 'local', text: 'y', api_type: 'ollama_api', ollama_host: 'http://127.0.0.1:11434' },
        { id: 'plain', text: 'z' },
    ],
    _special_prompts: [
        { id: 'prompt_summarize', ollama_host: 'HTTP://10.0.0.5:11434', openai_comp_host: 'https://api.example.test' },
        { id: 'prompt_translate', open_responses_host: 'http://lmstudio.lan:1234' },
    ],
    _default_prompts_properties: {
        prompt_translate: { position_compose: 1, ollama_host: 'http://0.0.0.0:11434' },
        prompt_reply: { position_compose: 2 },
    },
};

const starts = {
    upgrade: startup({ run, local: PROFILE }),
    again: (async () => {
        const first = await startup({ run, local: PROFILE });
        return startup({ run, local: first.local });
    })(),
    clean: startup({ run, local: { ollama_host: 'http://localhost:11434', openai_comp_host: 'https://x.test',
        _custom_prompt: [{ id: 'a', ollama_host: 'http://[::1]:8080' }] } }),
    empty: startup({ run, local: {} }),
    odd: startup({ run, local: { ollama_host: 42, openai_comp_host: 'ws://192.168.1.10', _custom_prompt: 'not an array',
        _special_prompts: [null, 'x'], _default_prompts_properties: ['not', 'an', 'object'] } }),
    failing: startup({ run, local: PROFILE, faults: [{ area: 'local', op: 'set', nth: 1 }] }),
};
for (const p of Object.values(starts)) p.catch(() => {});

k.test('global-upgraded', 'a global remote http:// host becomes https://; a loopback one is kept', async () => {
    const r = await starts.upgrade;
    assert.equal(r.error, null);
    assert.equal(r.local.ollama_host, 'https://192.168.1.10:11434');
    assert.equal(r.local.openai_comp_host, 'http://localhost:1234/v1');
    assert.equal(r.local.open_responses_host, 'https://responses.example.test:8000');
    assert.equal(r.local.ollama_model, 'llama3', 'nothing else touched');
});

k.test('prompts-upgraded', 'the hosts of the custom prompts, the special prompts and the default prompt properties are upgraded, the rest kept', async () => {
    const r = await starts.upgrade;
    assert.deepEqual(r.local._custom_prompt, [
        { id: 'lan', text: 'x', api_type: 'openai_comp_api', openai_comp_host: 'https://gpu.local:8080/v1/' },
        { id: 'local', text: 'y', api_type: 'ollama_api', ollama_host: 'http://127.0.0.1:11434' },
        { id: 'plain', text: 'z' },
    ]);
    assert.deepEqual(r.local._special_prompts, [
        { id: 'prompt_summarize', ollama_host: 'https://10.0.0.5:11434', openai_comp_host: 'https://api.example.test' },
        { id: 'prompt_translate', open_responses_host: 'https://lmstudio.lan:1234' },
    ]);
    assert.deepEqual(r.local._default_prompts_properties, {
        prompt_translate: { position_compose: 1, ollama_host: 'https://0.0.0.0:11434' },
        prompt_reply: { position_compose: 2 },
    });
});

k.test('approvals-removed', 'the approved unencrypted servers of older versions are removed', async () => {
    const r = await starts.upgrade;
    assert.equal('_approved_insecure_origins' in r.local, false);
});

k.test('idempotent', 'a second start writes nothing', async () => {
    const r = await starts.again;
    assert.equal(r.local.ollama_host, 'https://192.168.1.10:11434');
    assert.deepEqual(writesOf(r.calls), []);
});

k.test('nothing-to-do', 'a profile with no remote http:// host, or an empty one, is not written', async () => {
    for (const name of ['clean', 'empty']) {
        const r = await starts[name];
        assert.equal(r.error, null, name);
        assert.deepEqual(writesOf(r.calls), [], name);
    }
    assert.equal((await starts.clean).local.ollama_host, 'http://localhost:11434');
});

k.test('no-enumeration', 'storage.local is read by named keys only, never enumerated', async () => {
    const r = await starts.upgrade;
    const gets = r.calls.filter(c => c.area === 'local' && c.op === 'get');
    assert.equal(gets.length, 1);
    assert.notEqual(gets[0].keys, null);
});

k.test('odd-values', 'values of an unexpected shape are left alone, with no error', async () => {
    const r = await starts.odd;
    assert.equal(r.error, null);
    assert.deepEqual(writesOf(r.calls), []);
    assert.equal(r.local.openai_comp_host, 'ws://192.168.1.10', 'another scheme is never rewritten');
});

k.test('never-fatal', 'a failing write is caught: the start goes on, and nothing is lost', async () => {
    const r = await starts.failing;
    assert.equal(r.error, null);
    assert.equal(r.local.ollama_host, 'http://192.168.1.10:11434', 'upgraded at the next start');
});

k.coverage();
