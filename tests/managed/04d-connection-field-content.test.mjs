// Spec 08 "Validation": the content rules of the connection fields added in 5.1.0, for a global
// {integration}_{key} preference and for a field of _special_prompts_connection alike (both go
// through connectionFieldProblem()):
//  - top_p: '' or a number from 0 to 1; top_k: '' or a non-negative integer;
//  - the fixed selects (chatgpt verbosity, text_format, truncation, service_tier): one of their
//    options; ollama_think, whose options depend on the model: '', 'false', 'true' or any
//    lowercase word;
//  - text_format_schema and ollama extra_options: '' or a JSON object, like extra_body;
//  - openai_comp extra_headers: '' or a JSON object whose every entry would be sent (spec 04
//    "Extra headers"): an HTTP token name the browser lets an add-on set, a string value with no
//    line break; the warning names the header, never its value;
//  - openai_comp reasoning_effort: one of the options of its select ('', none, low, medium, high);
//  - ollama keep_alive: '', a whole number of seconds or a Go duration;
//  - chatgpt max_output_tokens: 0 (not set) or at least 16.
//  - open_responses (#1059): reasoning_effort and reasoning_summary one of the spec's values
//    ('', none/low/medium/high/xhigh; '', auto/concise/detailed); max_output_tokens 0 or at least
//    16; top_p 0 to 1; host a usable URL; extra_body a JSON object; extra_headers the rules
//    above; instructions any text; store a boolean.
// And the one documented exception to "never coerced": a boolean ollama_think (its format
// before 5.1.0) is read as 'true' / 'false', with a warning.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { startBackground } from '../helpers/load.mjs';
import { restart } from '../helpers/restart.mjs';

const ACCEPTED = {
    chatgpt_top_p: '0.9',
    google_gemini_top_p: '',
    anthropic_top_k: '40',
    chatgpt_verbosity: 'low',
    chatgpt_text_format: 'json_schema',
    chatgpt_truncation: 'auto',
    chatgpt_service_tier: 'flex',
    chatgpt_text_format_schema: '{"type": "object"}',
    chatgpt_max_output_tokens: 16,
    ollama_extra_options: '{"top_k": 20}',
    ollama_keep_alive: '1h30m',
    openai_comp_extra_headers: '{"x-opencode-session": "s1", "api-key": "k"}',
    openai_comp_reasoning_effort: 'none',
    open_responses_host: 'https://api.perplexity.ai',
    open_responses_reasoning_effort: 'xhigh',
    open_responses_reasoning_summary: 'concise',
    open_responses_max_output_tokens: 16,
    open_responses_top_p: '0.5',
    open_responses_extra_body: '{"tools": [{"type": "web_search"}]}',
    open_responses_extra_headers: '{"X-OpenRouter-Title": "ThunderAI"}',
    open_responses_instructions: 'Reply in Italian.',
    open_responses_store: true,
};
const REJECTED = {
    anthropic_top_p: '1.5',
    google_gemini_top_k: '-3',
    chatgpt_verbosity: 'loud',
    chatgpt_truncation: 'sometimes',
    chatgpt_service_tier: 'turbo',
    chatgpt_text_format_schema: '{not json',
    chatgpt_max_output_tokens: 8,
    ollama_extra_options: '[1, 2]',
    ollama_keep_alive: 'forever',
    ollama_think: 'High',
    // Outside the select of the panel: a policy sends it through the extra body data.
    openai_comp_reasoning_effort: 'max',
    // Outside the spec's enumerations: a provider value goes through the extra body data.
    open_responses_reasoning_effort: 'max',
    open_responses_reasoning_summary: 'brief',
    open_responses_max_output_tokens: 8,
    open_responses_top_p: '1.5',
    open_responses_host: 'ftp://llm.example.org',
    open_responses_extra_body: '{not json',
    open_responses_extra_headers: '{"Cookie": "a=b"}',
    open_responses_store: 'true',
};
// Each one fails a different rule of the extra headers.
const REJECTED_HEADERS = [
    ['[1, 2]', /must be a JSON object/],
    ['{"x bad": "v"}', /must not hold "x bad", which is not a valid header name/],
    ['{"Cookie": "a=b"}', /must not hold "Cookie", a header the browser does not let an add-on set/],
    ['{"x-n": 1}', /must give the header "x-n" a string value/],
    ['{"x-v": "SECRET\\r\\nInjected: 1"}', /must give the header "x-v" a value with no line break/],
];

let ctx;

before(async () => {
    ctx = await startBackground({ policy: { ...ACCEPTED, ollama_think: true } });
});

test('valid values of the 5.1.0 connection fields are applied unchanged', () => {
    for (const [key, value] of Object.entries(ACCEPTED)) {
        assert.equal(ctx.mztaManaged.hasManagedValue(key), true, key + ' was refused');
        assert.deepEqual(ctx.mztaManaged.getManagedValue(key), value, key);
    }
});

test('a boolean ollama_think (the format before 5.1.0) is read as a level, with a warning', () => {
    assert.equal(ctx.mztaManaged.getManagedValue('ollama_think'), 'true');
    assert.equal(ctx.mztaManaged.isManagedLocked('ollama_think'), true);
    assert.ok(ctx.con.warnings().some(w =>
        /"ollama_think" is true, the format before 5\.1\.0: read as "true"/.test(w)));
});

test('ollama_think accepts a level only some model reports', async () => {
    const r = await restart({ policy: { ollama_think: 'xhigh' } }, 'managedKeys', ['ollama_think']);
    assert.deepEqual(r.result.ollama_think, { managed: true, value: 'xhigh', locked: true });
});

test('a value that fails their content rule is not applied, and is warned about', async () => {
    const keys = Object.keys(REJECTED);
    const r = await restart({ policy: REJECTED }, 'managedKeys', keys);
    for (const key of keys) {
        assert.equal(r.result[key].managed, false, key + ' was applied');
        assert.ok(r.warnings.some(w => w.includes('"' + key + '"') && w.includes('ignored')),
            'no warning for ' + key);
    }
});

test('openai_comp_extra_headers: every rule of the extra headers, warned about without the value', async () => {
    for (const [value, reason] of REJECTED_HEADERS) {
        const r = await restart({ policy: { openai_comp_extra_headers: value } }, 'managedKeys', ['openai_comp_extra_headers']);
        assert.equal(r.result.openai_comp_extra_headers.managed, false, value + ' was applied');
        assert.ok(r.warnings.some(w => w.includes('"openai_comp_extra_headers"') && reason.test(w)), 'no warning for ' + value);
        assert.equal(r.warnings.some(w => w.includes('SECRET')), false, 'a header value was logged');
    }
});

test('the same rules apply to a _special_prompts_connection field', async () => {
    const r = await restart({ policy: {
        _special_prompts_connection: {
            summarize: { api_type: 'ollama_api', ollama_host: 'https://ollama.example.org:11434',
                ollama_think: false, ollama_keep_alive: 'forever' },
            translate: { api_type: 'chatgpt_api', chatgpt_verbosity: 'high', chatgpt_top_p: '2' },
        },
    } }, 'specialPrompts');
    const byId = id => r.result.find(p => p.id === id);
    const sum = byId('prompt_summarize');
    assert.equal(sum.ollama_think, 'false');
    assert.notEqual(sum.ollama_keep_alive, 'forever', 'invalid keep_alive applied');
    assert.ok(r.warnings.some(w => /\["ollama_think"\] is false, the format before 5\.1\.0: read as "false"/.test(w)));
    assert.ok(r.warnings.some(w => /\["ollama_keep_alive"\] must be empty, a number of seconds or a duration/.test(w)));

    const tr = byId('prompt_translate_this');
    assert.equal(tr.chatgpt_verbosity, 'high');
    assert.notEqual(tr.chatgpt_top_p, '2', 'invalid top_p applied');
    assert.ok(r.warnings.some(w => /\["chatgpt_top_p"\] must be empty or a number from 0 to 1/.test(w)));
});

test('an open_responses _special_prompts_connection: valid fields applied, invalid ones warned about', async () => {
    const r = await restart({ policy: {
        _special_prompts_connection: {
            summarize: { api_type: 'open_responses_api', open_responses_host: 'https://api.perplexity.ai',
                open_responses_model: 'openai/gpt-5.5', open_responses_reasoning_effort: 'low',
                open_responses_reasoning_summary: 'everything', open_responses_extra_body: '[1]' },
        },
    } }, 'specialPrompts');
    const sum = r.result.find(p => p.id === 'prompt_summarize');
    assert.equal(sum.api_type, 'open_responses_api');
    assert.equal(sum.open_responses_host, 'https://api.perplexity.ai');
    assert.equal(sum.open_responses_model, 'openai/gpt-5.5');
    assert.equal(sum.open_responses_reasoning_effort, 'low');
    assert.notEqual(sum.open_responses_reasoning_summary, 'everything', 'invalid reasoning_summary applied');
    assert.notEqual(sum.open_responses_extra_body, '[1]', 'invalid extra_body applied');
    assert.ok(r.warnings.some(w => /\["open_responses_reasoning_summary"\] must be one of "", "auto", "concise", "detailed"/.test(w)));
    assert.ok(r.warnings.some(w => w.includes('["open_responses_extra_body"]')));
});
