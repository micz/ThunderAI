// {%mail_links%} on a message body [#1072], spec 03 "Mail links": the real getMailLinks() on real
// markup, then the placeholder's choice between the body and the selection.

import { after } from 'node:test';
import assert from 'node:assert/strict';
import { assertHarnessClean } from '../../helpers/core/dom-harness.mjs';
import { composeTests } from '../../helpers/known-issues/compose.mjs';
import { openBackgroundDocument } from '../../compose/compose-doc.mjs';

// Message 1 has a <base href>, message 2 has none.
const ctx = await openBackgroundDocument({
    modules: ['js/mzta-utils.js', 'js/mzta-placeholders.js'],
    apis(browser) {
        browser.messages.listInlineTextParts = async id => [{
            contentType: 'text/html',
            content: `<html><head>${id === 1 ? '<base href="https://evil.example/dir/">' : ''}</head><body><a href="login">Sign in</a></body></html>`,
        }];
    },
});
after(() => ctx.close());
const { getMailInlineTextParts, getMailLinks } = ctx.imports['js/mzta-utils.js'];
const { placeholdersUtils: ph } = ctx.imports['js/mzta-placeholders.js'];
const k = composeTests('22');
const S = 'spec 03 "Mail links"';
const URL_A = 'https://example.org/a';

k.test('target', S, 'the target behind a link\'s text, whitespace collapsed', () => {
    assert.deepEqual(getMailLinks('<p><a href="https://evil.example/login?a=1&amp;b=2">https://www.\n  paypal.com </a> <a href="#top">Top</a><a>None</a></p>'), [
        { text: 'https://www. paypal.com', url: 'https://evil.example/login?a=1&b=2' },
    ]);
});

k.test('base', S, 'a relative target is resolved on the mail\'s own <base href>, as a click does, and skipped without one', () => {
    const body = '<a href="login">Relative</a><a href="//other.example/x">No scheme</a><a href="#top">Top</a><a href="">Empty</a>';
    assert.deepEqual(getMailLinks(body), []);
    assert.deepEqual(getMailLinks('<head><base href="https://evil.example/dir/"></head>' + body), [
        { text: 'Relative', url: 'https://evil.example/dir/login' },
        { text: 'No scheme', url: 'https://other.example/x' },
    ]);
    assert.deepEqual(getMailLinks(body, 1, 'https://evil.example/dir/'), [{ text: 'Relative', url: 'https://evil.example/dir/login' }, { omitted: 1 }]);
    assert.deepEqual(getMailLinks(body, 30, 'imap://mail.example/INBOX?number=8'), [], 'the address of the displayed message is not a base');
});

k.test('base-of-received-mail', S, 'the <base href> of a received mail\'s head reaches the placeholder', async () => {
    const value = async id => (await ph.getPlaceholdersValues({ prompt_text: '{%mail_links%}', msg_text: await getMailInlineTextParts(id) })).mail_links;
    assert.equal(await value(1), '[{"text":"Sign in","url":"https://evil.example/dir/login"}]');
    assert.equal(await value(2), '[]');
});

k.test('odd-markup', S, 'the markup is parsed, not matched: unusual but valid spellings are links too', () => {
    assert.deepEqual(getMailLinks(`<A/HREF='${URL_A}'>One</A><a\nclass=x href=https://example.org/b>Two`).map(l => l.url), [URL_A, 'https://example.org/b']);
});

k.test('image', S, 'a link showing only an image takes its alt, an area of an image map its own', () => {
    assert.deepEqual(getMailLinks(`<a href="${URL_A}"><img src="s.gif" alt=""><img alt=" Join  the meeting " src="b.png"></a>
        <a href="https://example.org/b"><img src="c.png"></a><a href="https://example.org/c"><img alt="Logo" src="d.png">Home</a>
        <map><area href="https://example.org/d" alt="Pay now"></map>`), [
        { text: 'Join the meeting', url: URL_A },
        { text: '', url: 'https://example.org/b' },
        { text: 'Home', url: 'https://example.org/c' },
        { text: 'Pay now', url: 'https://example.org/d' },
    ]);
});

k.test('hidden', S, 'a hidden link is kept and marked, whether it or an ancestor is hidden', () => {
    const cases = {
        'its own attribute': `<a hidden href="${URL_A}">Text</a>`,
        'its own style': `<a style="color:red; display: none" href="${URL_A}">Text</a>`,
        'an ancestor\'s style': `<div style="VISIBILITY:hidden"><p><a href="${URL_A}">Text</a></p></div>`,
        'an ancestor\'s attribute': `<table hidden><tr><td><a href="${URL_A}">Text</a></td></tr></table>`,
        'its label hidden too': `<a hidden href="${URL_A}"><span hidden>Text</span></a>`,
        'only its whole text': `<a href="${URL_A}"> <span style="display:none">Te</span><b hidden>xt</b></a>`,
        'its whole text, next to an image with no alt': `<a href="${URL_A}"><img src="b.png"><span hidden>Text</span></a>`,
        'only its image': `<a href="${URL_A}"><img hidden alt="Text" src="b.png"></a>`,
    };
    for (const [name, html] of Object.entries(cases)) assert.deepEqual(getMailLinks(html), [{ text: 'Text', url: URL_A, hidden: true }], name);
    assert.deepEqual(getMailLinks(`<style>.x{display:none}</style><a class="x" href="${URL_A}">Text</a>`), [{ text: 'Text', url: URL_A }], 'a class rule is not resolved');
});

k.test('visible-image', S, 'a link showing an image with an alt is visible, whatever its hidden text', () => {
    assert.deepEqual(getMailLinks(`<a href="${URL_A}"><img alt="Pay" src="b.png"><span hidden>Text</span></a>`), [{ text: 'Pay', url: URL_A }]);
});

k.test('same-start', S, 'two labels of one address that start alike are both listed', () => {
    const label = end => `<a href="${URL_A}">${'word '.repeat(60)}<b>${end}</b></a>`;
    assert.equal(getMailLinks(label('one') + label('two') + label('one')).length, 2);
});

k.test('visible-label', S, 'the text of a visible link leaves out its hidden parts and any style source', () => {
    assert.deepEqual(getMailLinks(`<a href="${URL_A}"><style>.b{color:red}</style>pay<span style="display:none">XX</span>pal.com</a>`), [{ text: 'paypal.com', url: URL_A }]);
});

k.test('lines', S, 'the lines and cells of a label are separated by a space, its inline parts are not', () => {
    const text = label => getMailLinks(`<a href="${URL_A}">${label}</a>`)[0].text;
    assert.equal(text('<div>https://www.paypal.com</div><div>Secure login</div>'), 'https://www.paypal.com Secure login');
    assert.equal(text('Join<br>meeting'), 'Join meeting');
    assert.equal(text('<table><tr><td>One</td><td>Two</td></tr><tr><td>Three</td></tr></table>'), 'One Two Three');
    assert.equal(text('https://www.<b>pay</b><span>pal</span>.com'), 'https://www.paypal.com');
    assert.equal(text('<div> </div><p></p>'.repeat(300) + '<div>After empty blocks</div>'), 'After empty blocks');
    assert.equal(text(' '.repeat(25000) + 'After a long blank'), 'After a long blank');
    assert.equal(text('x '.repeat(400)), 'x '.repeat(50).trim() + ' [...]');
});

k.test('nested', S, 'nested links holding the rest of the message do not multiply the work', () => {
    // Counted, not timed: the nodes a label reads, on 100 links that all hold 5,000 empty blocks.
    const proto = ctx.window.Element.prototype, original = proto.matches;
    let calls = 0;
    proto.matches = function (...args) { calls++; return original.apply(this, args); };
    try {
        getMailLinks(`<a href="${URL_A}"><object>`.repeat(100) + '<p></p>'.repeat(5000));
    } finally {
        proto.matches = original;
    }
    assert.ok(calls > 0 && calls <= 100 * 2 * 2000 * 3, calls + ' calls');
});

k.test('end-of-long-message', S, 'a link at the end of a long message is kept, whatever the limit of the body placeholder', async () => {
    const html = '<p>' + 'word '.repeat(20000) + `</p><a href="${URL_A}">Last</a>`;
    const text = '{%mail_text_body:50%}|{%mail_links%}';
    const replacements = await ph.getPlaceholdersValues({ prompt_text: text, body_text: 'word '.repeat(20000), msg_text: { html } });
    const [body, links] = ph.replacePlaceholders({ text, replacements }).split('|');
    assert.ok(body.length < 70);
    assert.deepEqual(JSON.parse(links), [{ text: 'Last', url: URL_A }]);
});

k.test('limit', S, 'the limit reaches the body extraction', () => {
    const html = Array.from({ length: 40 }, (_, i) => `<a href="https://example.org/${i}">${i}</a>`).join('');
    assert.deepEqual(getMailLinks(html).at(-1), { omitted: 10 });
    assert.deepEqual(getMailLinks(html, 1), [{ text: '0', url: 'https://example.org/0' }, { omitted: 39 }]);
});

k.test('nothing', S, 'no HTML part, or no link, gives an empty list', () => {
    for (const html of ['', null, undefined, '<p>https://example.org/ as plain text</p>']) assert.deepEqual(getMailLinks(html), []);
});

k.test('source', S, 'the body without a selection, the links of the selection with one, [] when it touches none', async () => {
    const html = `<a href="${URL_A}">Body</a>`;
    const value = async args => JSON.parse((await ph.getPlaceholdersValues({ prompt_text: '{%mail_links%}', ...args })).mail_links).map(l => l.text);
    assert.deepEqual(await value({ msg_text: { html } }), ['Body']);
    assert.deepEqual(await value({ msg_text: { html, selection_links: null } }), ['Body']);
    assert.deepEqual(await value({ msg_text: { html, selection_links: null }, selection_html: '<br>' }), ['Body'], 'a blank selection is none, whatever markup it holds');
    assert.deepEqual(await value({ msg_text: { html, selection_links: [{ text: 'Selected', href: URL_A, hidden: false }] } }), ['Selected']);
    assert.deepEqual(await value({ msg_text: { html, selection_links: [] } }), []);
    assert.deepEqual(await value({ msg_text: { html }, selection_html: `<a href="${URL_A}">Fallback</a>` }), ['Fallback'], 'the request failed: the selected HTML is read');
});

k.test('harness-clean', S, 'the modules ran on modelled APIs only', () => assertHarnessClean(ctx));

k.coverage();
