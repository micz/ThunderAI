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

k.test('malformed-targets', 'whatever new URL() makes an HTTP/HTTPS address of is kept: https:/host, backslashes, whitespace', async () => {
    const spellings = ['https:/evil.example/a', 'https:evil.example/a', 'https:///evil.example/a', 'https:\\\\evil.example\\a', '\thttps://ev\nil.example/a '];
    for (const href of spellings) assert.deepEqual(await listed([link('x', href)]), [{ text: 'x', url: 'https://evil.example/a' }], href);
});

k.test('duplicates', 'a text/url pair is listed once; another text or another address is another entry', async () => {
    const url = 'https://example.org/a';
    assert.deepEqual(await listed([link('A', url), link('A', url), link('B', url), link('A', 'https://example.org/b')]), [
        { text: 'A', url }, { text: 'B', url }, { text: 'A', url: 'https://example.org/b' },
    ]);
});

k.test('duplicates-hidden', 'a pair is hidden only if every copy of it is, whatever their order', async () => {
    const url = 'https://example.org/a';
    assert.deepEqual(await listed([link('A', url, true), link('A', url)]), [{ text: 'A', url }]);
    assert.deepEqual(await listed([link('A', url), link('A', url, true)]), [{ text: 'A', url }]);
    assert.deepEqual(await listed([link('A', url, true), link('A', url, true)]), [{ text: 'A', url, hidden: true }]);
});

k.test('duplicates-before-cut', 'pairs are compared before the text is cut: a second label that differs only later is kept', async () => {
    const url = 'https://example.org/a', start = 'x'.repeat(150);
    const entry = { text: 'x'.repeat(100) + ' [...]', url };
    assert.deepEqual(await listed([link(start + ' one', url), link(start + ' two', url), link(start + ' one', url)]), [entry, entry]);
});

// The list as it should be for many(40): the first n links, then the count of the others.
const cut = n => [...many(n).map(({ text, href }) => ({ text, url: href })), { omitted: 40 - n }];

k.test('limit', 'the first 30 by default, the first N with {%mail_links:N%}, then {"omitted": n} as the last entry, not counted in the limit', async () => {
    assert.deepEqual(await listed(many(40)), cut(30));
    assert.deepEqual(await listed(many(40), '{%mail_links:2%}'), cut(2));
    assert.deepEqual(await listed(many(40), '{% mail_links : 35 %}'), cut(35));
});

k.test('omitted-only-when-dropped', 'nothing is added when every link is listed', async () => {
    for (const [n, token] of [[30, '{%mail_links%}'], [40, '{%mail_links:40%}'], [3, '{%mail_links:50%}']]) {
        const list = await listed(many(n), token);
        assert.equal(list.length, n, token);
        assert.ok(list.every(entry => !('omitted' in entry)), token);
    }
});

k.test('limit-counts-entries', 'skipped and repeated links use up neither the limit nor the omitted count', async () => {
    const links = [link('m', 'mailto:a@example.org'), link('A', 'https://example.org/a'), link('A', 'https://example.org/a'), link('B', 'https://example.org/b')];
    assert.deepEqual((await listed(links, '{%mail_links:2%}')).map(entry => entry.text), ['A', 'B']);
    assert.deepEqual(await listed([...links, ...links], '{%mail_links:1%}'), [{ text: 'A', url: 'https://example.org/a' }, { omitted: 1 }]);
});

k.test('limit-invalid', 'a parameter that is not a positive integer falls back to 30', async () => {
    for (const bad of ['0', '-5', 'abc', '']) assert.deepEqual(await listed(many(40), `{%mail_links:${bad}%}`), cut(30), bad);
});

k.test('two-limits', 'two tokens with different limits in one prompt resolve independently', async () => {
    const lists = (await resolve('{%mail_links:1%}|{%mail_links:3%}|{%mail_links%}', { selection_links: many(40) })).split('|').map(s => JSON.parse(s));
    assert.deepEqual(lists, [cut(1), cut(3), cut(30)]);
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
