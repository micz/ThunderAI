// {%mail_links%} [#1072]: the entries built from the links already read, the limit and the empty
// cases, from spec 03 "Mail links". No DOM here: reading the links of a body or of a selection is
// the compose area's (compose-22, compose-23), so these tests hand over the selection's links as the
// content script gives them ({text, href, hidden}).
import { before } from 'node:test';
import assert from 'node:assert/strict';
import { REPO, startBackground } from '../helpers/core/load.mjs';
import { caseTests } from '../helpers/known-issues/prompts.mjs';

const k = caseTests('26-mail-links');
let ph, suggestions, prompts;
before(async () => {
    await startBackground({ policy: null });
    ({ placeholdersUtils: ph, ...suggestions } = await import(new URL('js/mzta-placeholders.js', REPO).href));
    prompts = await import(new URL('js/mzta-prompts.js', REPO).href);
});

const link = (text, href, hidden = false) => ({ text, href, hidden });
const many = n => Array.from({ length: n }, (_, i) => link('Link ' + i, 'https://example.org/' + i));
const resolve = async (text, msg_text) => ph.replacePlaceholders({
    text,
    replacements: await ph.getPlaceholdersValues({ prompt_text: text, msg_text }),
    use_default_value: false
});
const listed = async (links, token = '{%mail_links%}') => JSON.parse(await resolve(token, { selection_links: links }));

k.test('registered', 'available in every context, the autocomplete offering the plain token', async () => {
    const entry = (await suggestions.getPlaceholders(true)).find(p => p.id === 'mail_links');
    assert.equal(entry.type, 0);
    assert.equal(entry.default_value, '[]');
    assert.equal(suggestions.mapPlaceholderToSuggestion(entry).command, '{%mail_links%}');
});

k.test('opt-in', 'privacy: no shipped prompt uses it, and it never counts as the message for a special prompt', async () => {
    const shipped = [...await prompts.getPrompts(), ...await prompts.getSpecialPrompts()];
    assert.ok(shipped.length > 10);
    for (const prompt of shipped) assert.equal(ph.hasPlaceholder(prompt.text, 'mail_links'), false, prompt.id);
    const problem = text => prompts.checkSpecialPromptText('prompt_spamfilter', 'JSON with spamValue and explanation. ' + text).placeholderProblem;
    assert.equal(problem('{%mail_text_body%} {%mail_links%}'), '');
    assert.match(problem('{%mail_links%}'), /will not be sent to the AI/);
});

k.test('format', 'a JSON array of {text, url}, hidden only on a hidden link, in order', async () => {
    assert.equal(await resolve('Links: {%mail_links%}.', { selection_links: [
        link('https://www.paypal.com', 'https://suspicious-domain.example/login'),
        link('Say "hi"', 'http://example.org/a?b=1&c=2#d', true),
    ] }), 'Links: [{"text":"https://www.paypal.com","url":"https://suspicious-domain.example/login"},'
        + '{"text":"Say \\"hi\\"","url":"http://example.org/a?b=1&c=2#d","hidden":true}].');
});

k.test('http-only', 'only HTTP/HTTPS targets: mailto:, #anchor, relative, empty and other schemes are skipped', async () => {
    const skipped = ['mailto:a@example.org', 'tel:+33', '#top', '', ' ', '/relative', 'page.html', '//example.org/x',
        'javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'https://', 'http://[bad'];
    assert.deepEqual(await listed(skipped.map(href => link('x', href))), []);
    assert.deepEqual(await listed([link('x', ' HTTPS://EXAMPLE.ORG:443/a ')]), [{ text: 'x', url: 'https://example.org/a' }]);
});

k.test('phishing-targets', 'the address as the browser reads it: credentials kept, a homograph domain as xn--', async () => {
    const urls = (await listed([
        link('PayPal', 'https://paypal.com@evil.example/login'),
        link('PayPal', 'https://p\u0430ypal.com/'),
        link('PayPal', 'https:\\\\evil.example\\login'),
    ])).map(entry => entry.url);
    assert.deepEqual(urls, ['https://paypal.com@evil.example/login', 'https://xn--pypal-4ve.com/', 'https://evil.example/login']);
});

k.test('duplicates', 'identical entries are listed once; another text, or the same link hidden, is another entry', async () => {
    const url = 'https://example.org/a';
    assert.deepEqual(await listed([link('A', url), link('A', url), link('B', url), link('A', url, true), link('A', 'https://example.org/b')]), [
        { text: 'A', url }, { text: 'B', url }, { text: 'A', url, hidden: true }, { text: 'A', url: 'https://example.org/b' },
    ]);
});

k.test('limit', 'the first 30 by default, the first N with {%mail_links:N%}: whole entries, always valid JSON', async () => {
    const urls = async token => (await listed(many(40), token)).map(entry => entry.url);
    const first = n => many(n).map(entry => entry.href);
    assert.deepEqual(await urls('{%mail_links%}'), first(30));
    assert.deepEqual(await urls('{%mail_links:2%}'), first(2));
    assert.deepEqual(await urls('{% mail_links : 35 %}'), first(35));
});

k.test('limit-counts-entries', 'skipped and repeated links do not use up the limit', async () => {
    const links = [link('m', 'mailto:a@example.org'), link('A', 'https://example.org/a'), link('A', 'https://example.org/a'), link('B', 'https://example.org/b')];
    assert.deepEqual((await listed(links, '{%mail_links:2%}')).map(entry => entry.text), ['A', 'B']);
});

k.test('limit-invalid', 'a parameter that is not a positive integer falls back to 30', async () => {
    for (const bad of ['0', '-5', 'abc', '']) assert.equal((await listed(many(40), `{%mail_links:${bad}%}`)).length, 30, bad);
});

k.test('two-limits', 'two tokens with different limits in one prompt resolve independently', async () => {
    const [one, three, all] = (await resolve('{%mail_links:1%}|{%mail_links:3%}|{%mail_links%}', { selection_links: many(40) })).split('|').map(s => JSON.parse(s).length);
    assert.deepEqual([one, three, all], [1, 3, 30]);
});

k.test('long-text', 'a text is cut to 100 characters, an address never', async () => {
    const url = 'https://example.org/' + 'u'.repeat(3000);
    assert.deepEqual(await listed([link('x'.repeat(5000), url)]), [{ text: 'x'.repeat(100) + ' [...]', url }]);
});

k.test('empty', 'no link gives [], not the literal token, with the default values off', async () => {
    assert.equal(await resolve('{%mail_links%} {%mail_links:5%}', { selection_links: [] }), '[] []');
});

k.test('clipboard', 'clipboard text gives [], never the links of the mail on screen', async () => {
    assert.equal(await resolve('{%mail_links%}', { from_clipboard: true, html: '<a href="https://example.org/">On screen</a>', selection_links: many(2) }), '[]');
});

k.coverage();
