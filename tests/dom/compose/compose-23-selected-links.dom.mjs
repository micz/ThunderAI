// getSelectedLinks [#1072], spec 03 "Mail links": the links a selection touches, on a message
// display. A selection made inside a link's text is cloned without its <a> by getSelectedHtml, so
// its target would never reach {%mail_links%}.

import { after } from 'node:test';
import assert from 'node:assert/strict';
import { assertHarnessClean } from '../../helpers/core/dom-harness.mjs';
import { composeTests } from '../../helpers/known-issues/compose.mjs';
import {
    DISPLAY_URL,
    caretAfter,
    clearSelection,
    openMailDocument,
    select,
    send,
} from '../../compose/compose-doc.mjs';

const ctx = await openMailDocument({
    url: DISPLAY_URL,
    displayedMessageId: 'selected-links@example.test',
    html: '<div class="moz-text-html"><p>Séminaire. <a href="https://example.org/visio?id=1">Rejoindre la visioconférence</a>'
        + ' — <a href="https://example.org/p.pdf">Programme</a></p><p>Fin du message, sans lien.</p>'
        + '<p><a href="https://example.org/join"><img alt="Bouton rejoindre" src="b.png"></a></p>'
        + '<p>Avant <span style="display: none"><a href="https://example.org/h">masqué</a></span>'
        + ' <a href="https://example.org/v">Visible<span hidden> secret</span></a> après</p></div>',
});
after(() => ctx.close());
const k = composeTests('23');
const S = 'spec 03 "Mail links"';
const answer = () => send(ctx, { command: 'getSelectedLinks' });
const links = async () => (await answer()).links;

k.test('inside-link', S, 'a selection inside a link\'s text gives that link whole, which the selected HTML loses', async () => {
    select(ctx, 'Rejoindre', 'visio');
    assert.equal((await send(ctx, { command: 'getSelectedHtml' })).includes('href'), false);
    assert.deepEqual(await links(), [{ text: 'Rejoindre la visioconférence', href: 'https://example.org/visio?id=1', hidden: false }]);
});

k.test('across-links', S, 'a selection across two links gives both, in order', async () => {
    select(ctx, 'Séminaire', 'Programme');
    assert.deepEqual((await links()).map(link => link.href), ['https://example.org/visio?id=1', 'https://example.org/p.pdf']);
});

k.test('no-link', S, 'a selection touching no link gives none, not the other links of the message', async () => {
    select(ctx, 'Fin du message');
    assert.deepEqual(await links(), []);
});

k.test('no-selection', S, 'without a selection, or with a collapsed caret, there is no selection to read (null)', async () => {
    clearSelection(ctx);
    assert.equal(await links(), null);
    caretAfter(ctx, 'Rejoindre');
    assert.equal(await links(), null);
});

k.test('blank-selection', S, 'a blank selection is none (null), as for the _or_selected placeholders', async () => {
    const empty = ctx.document.createElement('p');
    empty.innerHTML = '&nbsp; ';
    ctx.document.querySelector('div.moz-text-html').append(empty);
    ctx.window.getSelection().selectAllChildren(empty);
    assert.equal(ctx.window.getSelection().isCollapsed, false);
    const found = await links();
    empty.remove();
    assert.equal(found, null);
});

k.test('image-only', S, 'an image selected alone, with no text, still gives its link, described by its alt', async () => {
    const range = ctx.document.createRange();
    range.selectNode(ctx.document.querySelector('img'));
    ctx.window.getSelection().removeAllRanges();
    ctx.window.getSelection().addRange(range);
    assert.deepEqual(await links(), [{ text: 'Bouton rejoindre', href: 'https://example.org/join', hidden: false }]);
});

k.test('hidden', S, 'a hidden link in the selection is marked, the hidden part of a visible label left out', async () => {
    const before = ctx.document.body.innerHTML;
    select(ctx, 'Avant', 'après');
    assert.deepEqual(await links(), [
        { text: 'masqué', href: 'https://example.org/h', hidden: true },
        { text: 'Visible', href: 'https://example.org/v', hidden: false },
    ]);
    assert.equal(ctx.document.body.innerHTML, before, 'the live document is only read');
});

k.test('relative', S, 'a relative link of the selection is resolved on the mail\'s own <base href>', async () => {
    const part = ctx.document.querySelector('div.moz-text-html');
    const added = ctx.document.createElement('p');
    added.innerHTML = '<base href="https://evil.example/dir/"><a href="login">Relatif</a>';
    part.append(added);
    select(ctx, 'Relatif');
    const found = await answer();
    clearSelection(ctx);
    const unselected = await answer();
    added.remove();
    assert.deepEqual(found.links, [{ text: 'Relatif', href: 'https://evil.example/dir/login', hidden: false }]);
    assert.deepEqual(unselected, { links: null, base_href: 'https://evil.example/dir/' }, 'without a selection, the address the body is resolved on');
});

k.test('own-panels', S, 'a select-all leaves out the links of ThunderAI\'s own panels', async () => {
    const panel = ctx.document.createElement('div');
    panel.id = 'mzta-container';
    panel.innerHTML = '<a href="https://example.org/panel">Panel</a>';
    ctx.document.body.prepend(panel);
    ctx.window.getSelection().selectAllChildren(ctx.document.body);
    const hrefs = (await links()).map(link => link.href);
    panel.remove();
    assert.equal(hrefs.length, 5);
    assert.equal(hrefs.includes('https://example.org/panel'), false);
});

k.test('harness-clean', S, 'the content script ran on modelled APIs only', () => assertHarnessClean(ctx));

k.coverage();
