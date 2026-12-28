// Spec 08b "Validation" and spec 04 "Custom endpoint policy" [#1000, #1062], for the hosts a policy sets:
//  - a *_host with a user name or password in it is refused ("must not contain a user name or
//    password"), as a global preference and as a _special_prompts_connection field, and the
//    warning never repeats the credentials;
//  - a policy host gets no exemption from the encryption rule: plain http: to another machine is
//    upgraded to https: (only the scheme changes), as a global preference, as a
//    _special_prompts_connection field and as the host of an organization prompt, with a warning
//    for the administrator; plain http: to a loopback host is kept as it is;
//  - nothing approves an unencrypted origin: resolveEndpointAccess() refuses a remote http:
//    address whatever the policy says.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { startBackground } from '../helpers/load.mjs';
import { restart } from '../helpers/restart.mjs';

const SECRET = 's3cr3t';
let ctx;
let access;

before(async () => {
    ctx = await startBackground({ policy: {
        ollama_host: 'http://ollama.example.org:11434',
        open_responses_host: 'http://responses.example.org:8000',
        openai_comp_host: 'http://localhost:1234/v1',
        _special_prompts_connection: {
            summarize: { api_type: 'openai_comp_api', openai_comp_host: 'http://gateway.example.org:8080/v1' },
            translate: { api_type: 'open_responses_api', open_responses_host: 'http://lmstudio.example.org:1234' },
        },
        _org_id: 'acme',
        _org_prompts: [
            { id: 'lan', name: 'LAN', text: 'Do it', api_type: 'ollama_api', ollama_host: 'http://192.168.1.10:11434' },
        ],
    } });
    access = await import('../../js/mzta-endpoint-access.js');
});

const warned = re => ctx.con.warnings().some(w => re.test(w));

test('a policy host with credentials is refused, and the warning hides them', async () => {
    const r = await restart({ policy: {
        openai_comp_host: 'https://user:' + SECRET + '@gateway.example.org',
        _special_prompts_connection: {
            translate: { api_type: 'ollama_api', ollama_host: 'http://admin:' + SECRET + '@ollama.example.org' },
        },
    } }, 'managedKeys', ['openai_comp_host']);
    assert.equal(r.result.openai_comp_host.managed, false, 'applied');
    assert.ok(r.warnings.some(w => w.includes('"openai_comp_host" must not contain a user name or password')));
    assert.ok(r.warnings.some(w => /\["ollama_host"\] must not contain a user name or password/.test(w)));
    assert.equal(r.warnings.some(w => w.includes(SECRET)), false, 'the password reached the console');
});

test('a global policy http: host on another machine is upgraded to https:, with a warning', () => {
    assert.equal(ctx.mztaManaged.getManagedValue('ollama_host'), 'https://ollama.example.org:11434');
    assert.ok(warned(/"ollama_host" is .*plain http:\/\/ is allowed only for a server on this computer.*read as "https:\/\/ollama\.example\.org:11434"/));
    assert.equal(ctx.mztaManaged.getManagedValue('open_responses_host'), 'https://responses.example.org:8000');
    assert.ok(warned(/"open_responses_host" is .*read as "https:\/\/responses\.example\.org:8000"/));
});

test('a per-feature connection http: host on another machine is upgraded to https:, with a warning', () => {
    const summarize = ctx.mztaManaged.getSpecialPromptsConnection().summarize;
    assert.equal(summarize.fields.openai_comp_host.value, 'https://gateway.example.org:8080/v1');
    assert.ok(warned(/\["openai_comp_host"\] is .*read as "https:\/\/gateway\.example\.org:8080\/v1"/));
    const translate = ctx.mztaManaged.getSpecialPromptsConnection().translate;
    assert.equal(translate.fields.open_responses_host.value, 'https://lmstudio.example.org:1234');
    assert.ok(warned(/\["open_responses_host"\] is .*read as "https:\/\/lmstudio\.example\.org:1234"/));
});

test('an organization prompt http: host on another machine is upgraded to https:, with a warning', () => {
    const prompt = ctx.mztaManaged.getOrgPrompts().find(p => p.id === 'org_acme_lan');
    assert.ok(prompt, 'the prompt is kept');
    assert.equal(prompt.ollama_host, 'https://192.168.1.10:11434');
    assert.ok(warned(/organization prompt "lan" "ollama_host" is .*read as "https:\/\/192\.168\.1\.10:11434"/));
});

test('a policy http: host on a loopback address is kept as it is, with no warning', () => {
    assert.equal(ctx.mztaManaged.getManagedValue('openai_comp_host'), 'http://localhost:1234/v1');
    assert.equal(warned(/"openai_comp_host" is /), false);
});

test('the upgrade warning hides credentials, and a host with credentials is still refused after it', async () => {
    const r = await restart({ policy: {
        ollama_host: 'http://admin:' + SECRET + '@ollama.example.org',
    } }, 'managedKeys', ['ollama_host']);
    assert.equal(r.result.ollama_host.managed, false);
    assert.equal(r.warnings.some(w => w.includes(SECRET)), false, 'the password reached the console');
});

test('nothing approves a remote http: origin, not even the policy', () => {
    const r = access.resolveEndpointAccess('http://ollama.example.org:11434/');
    assert.equal(r.ok, false);
    assert.equal(r.message, browser.i18n.getMessage('endpoint_insecure_not_confirmed', ['http://ollama.example.org:11434']));
    assert.equal(access.resolveEndpointAccess('https://ollama.example.org:11434/').ok, true);
    assert.equal(access.resolveEndpointAccess('http://localhost:1234/v1').ok, true);
});
