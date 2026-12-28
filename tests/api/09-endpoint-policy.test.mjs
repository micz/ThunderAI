// Spec 04 "Custom endpoint policy", the pure rules of js/mzta-endpoint-policy.js [#1000, #1062]:
//  - only http: and https: URLs; anything else (ws:, ftp:...), an empty value or garbage cannot be used;
//  - no user name or password in the URL (URL.username / URL.password non-empty);
//  - http: only to a loopback host: localhost (any case, trailing dot), 127.0.0.0/8, [::1].
//    0.0.0.0, the private LAN ranges and *.local are not loopback, and nothing can approve them;
//  - upgradeInsecureEndpoint(): a remote http: address becomes https:, only the scheme changes;
//  - maskUrlCredentials(): the user name and password never reach a log line.
// Worker-safe: no browser here.

import assert from 'node:assert/strict';
import { areaFile } from './harness.mjs';
import { assertNoBrowser } from './worker-realm.mjs';

assertNoBrowser();
const { k } = areaFile('09-endpoint-policy');
const {
    ENDPOINT_PROBLEM,
    parseEndpoint,
    isLoopbackHost,
    isInsecureRemoteEndpoint,
    upgradeInsecureEndpoint,
    checkEndpoint,
    maskUrlCredentials,
    endpointProblemText,
} = await import('../../js/mzta-endpoint-policy.js');

const ALLOWED = ['http://localhost:11434', 'http://LOCALHOST.:11434', 'http://127.0.0.1',
    'http://127.0.0.1:1234', 'http://127.5.6.7', 'http://[::1]:8080', 'https://api.example.com/v1',
    'https://192.168.1.10:11434'];
const INSECURE = ['http://192.168.1.10:11434', 'http://0.0.0.0', 'http://myserver.local',
    'http://10.0.0.5:1234', 'http://localhost.example.com', 'http://128.0.0.1'];
const CREDENTIALS = ['https://user:pass@host/', 'https://user@host/', 'http://:pass@localhost/'];
const BAD_SCHEME = ['ftp://host', 'ws://192.168.1.10:11434', 'wss://api.example.com', 'ws://localhost:11434',
    'file:///x', 'javascript:alert(1)', 'localhost:11434'];
const INVALID = ['', '   ', 'not a url', 'http//missing-colon', '://x', null, undefined];

k.test('allowed', 'loopback over http and any https URL are usable', () => {
    for (const url of ALLOWED) {
        assert.equal(parseEndpoint(url).ok, true, url);
        assert.equal(isInsecureRemoteEndpoint(url), false, url);
        assert.equal(checkEndpoint(url).ok, true, url);
    }
});

k.test('insecure', 'http to any other host (LAN, *.local, 0.0.0.0) is refused', () => {
    for (const url of INSECURE) {
        assert.equal(parseEndpoint(url).ok, true, url);
        assert.equal(isInsecureRemoteEndpoint(url), true, url);
        const check = checkEndpoint(url);
        assert.equal(check.ok, false, url);
        assert.equal(check.problem, ENDPOINT_PROBLEM.INSECURE, url);
        assert.equal(check.origin, new URL(url).origin, url);
    }
});

k.test('no-approval', 'nothing can approve a remote http origin: a second argument is ignored', () => {
    for (const url of INSECURE) {
        assert.equal(checkEndpoint(url, [new URL(url).origin]).problem, ENDPOINT_PROBLEM.INSECURE, url);
    }
});

k.test('credentials', 'a user name or a password in the URL is refused, loopback or not', () => {
    for (const url of CREDENTIALS) {
        assert.deepEqual(parseEndpoint(url), { ok: false, problem: ENDPOINT_PROBLEM.CREDENTIALS }, url);
        assert.equal(checkEndpoint(url).problem, ENDPOINT_PROBLEM.CREDENTIALS, url);
        assert.equal(isInsecureRemoteEndpoint(url), false, url + ': refused, not upgraded');
        assert.equal(upgradeInsecureEndpoint(url), url, url + ': never rewritten');
    }
});

k.test('bad-scheme', 'a scheme other than http: and https: (ws:, wss:, ftp:...) is refused, never upgraded', () => {
    for (const url of BAD_SCHEME) {
        assert.deepEqual(parseEndpoint(url), { ok: false, problem: ENDPOINT_PROBLEM.SCHEME }, url);
        assert.equal(checkEndpoint(url).problem, ENDPOINT_PROBLEM.SCHEME, url);
        assert.equal(isInsecureRemoteEndpoint(url), false, url);
        assert.equal(upgradeInsecureEndpoint(url), url, url);
    }
});

k.test('invalid', 'an empty value or a string that is not a URL is refused', () => {
    for (const value of INVALID) {
        assert.deepEqual(parseEndpoint(value), { ok: false, problem: ENDPOINT_PROBLEM.INVALID }, String(value));
        assert.equal(checkEndpoint(value).ok, false, String(value));
        assert.equal(upgradeInsecureEndpoint(value), value, String(value));
    }
});

k.test('upgrade', 'upgradeInsecureEndpoint() turns a remote http address into https, changing only the scheme', () => {
    assert.equal(upgradeInsecureEndpoint('http://192.168.1.10:11434'), 'https://192.168.1.10:11434');
    assert.equal(upgradeInsecureEndpoint('  HTTP://MyServer.local:8080/v1/  '), 'https://MyServer.local:8080/v1/',
        'trimmed, the rest kept as typed');
    assert.equal(upgradeInsecureEndpoint('http://0.0.0.0'), 'https://0.0.0.0');
    for (const url of INSECURE) {
        const upgraded = upgradeInsecureEndpoint(url);
        assert.equal(checkEndpoint(upgraded).ok, true, upgraded);
        assert.equal(upgradeInsecureEndpoint(upgraded), upgraded, 'idempotent: ' + upgraded);
    }
    for (const url of ALLOWED) assert.equal(upgradeInsecureEndpoint(url), url, url + ': left alone');
});

k.test('loopback-hosts', 'isLoopbackHost() on URL.hostname values and bare names', () => {
    for (const h of ['localhost', 'LOCALHOST', 'localhost.', '127.0.0.1', '127.255.255.254', '[::1]', '::1']) {
        assert.equal(isLoopbackHost(h), true, h);
    }
    for (const h of ['0.0.0.0', '192.168.1.10', '10.0.0.1', '172.16.0.1', 'myserver.local', 'sub.localhost',
        'localhost.example.com', '127.0.0.256', '127.0.0', '[::]', '::ffff:127.0.0.1', '', null]) {
        assert.equal(isLoopbackHost(h), false, String(h));
    }
});

k.test('mask', 'maskUrlCredentials() hides the user name and password, and nothing else', () => {
    assert.equal(maskUrlCredentials('https://user:s3cret@host/v1'), 'https://****@host/v1');
    assert.equal(maskUrlCredentials('"http://:s3cret@localhost/"'), '"http://****@localhost/"');
    assert.equal(maskUrlCredentials('http://localhost:11434'), 'http://localhost:11434');
    assert.equal(maskUrlCredentials('a https://u@h/ and http://x:y@z/'), 'a https://****@h/ and http://****@z/');
});

k.test('problem-text', 'every problem has its own English text for the classes', () => {
    const texts = Object.values(ENDPOINT_PROBLEM).map(endpointProblemText);
    assert.equal(new Set(texts).size, texts.length);
    for (const t of texts) assert.ok(t.length > 0, t);
});

k.coverage();
