# Placeholders System

## Overview

Placeholders are dynamic tokens embedded in prompt text that get replaced with real data at runtime (email content, headers, user input, etc.).

**Format:** `{%placeholder_id%}`

Example in a prompt: `"Summarize this email: {%mail_text_body_or_selected%}"`

## Placeholder Properties

| Property | Type | Description |
|----------|------|-------------|
| `id` | string | Unique identifier used in `{%id%}` tokens |
| `name` | string | Display name (i18n `__MSG_key__` or plain text) |
| `default_value` | string | Value used if placeholder cannot be resolved |
| `type` | number | `0` = always, `1` = reading only, `2` = composing only |
| `is_default` | string | `"1"` = built-in (not editable/deletable), `"0"` = custom |
| `is_dynamic` | string | `"0"` = fixed value, `"1"` = dynamic (takes a parameter after `:`) |
| `param_optional` | string | Dynamic placeholders only, absent = `"0"`. `"1"` = the parameter may be left out (`{%mail_text_body%}` and `{%mail_text_body:2000%}` are both valid), so the autocomplete offers the plain token instead of `{%id:%}` |
| `empty_is_value` | string | Absent = `"0"`. `"1"` = an empty value supplied for the token is used as it is (`''` means "nothing here"), never treated as unresolved: `replacePlaceholders()` does not fall back to `default_value` or the literal token. A token with no value supplied at all still follows the `||` chain. Set on `additional_text`, `qnote_text` and `qnote_datetime` |
| `enabled` | number | `0` = disabled, `1` = enabled |
| `text` | string | Content for custom placeholders only |

## Built-in Placeholders

Defined in `js/mzta-placeholders.js` as the `defaultPlaceholders` array — that
array is the source of truth for IDs. Listed here in source order. `Dyn` marks
placeholders with `is_dynamic: "1"` (take a parameter after `:`); `mail_text_body`,
`mail_text_body_or_selected` and `mail_links` also have `param_optional: "1"`, since their parameter
may be left out.

| ID | Description | Type | Dyn |
|----|-------------|------|-----|
| `mail_text_body` | Full plain text of the email; `{%mail_text_body:N%}` cuts it to N characters | 0 | ✓ |
| `mail_html_body` | Full HTML of the email | 0 | |
| `mail_typed_text` | Text typed so far in compose window (line structure preserved, see below) | 2 | |
| `mail_quoted_text` | Quoted text in the compose window (line structure preserved, see below) | 2 | |
| `mail_subject` | Email subject line | 0 | |
| `mail_folder_name` | Name of the folder containing the email | 1 | |
| `mail_folder_path` | Full path of the folder containing the email | 1 | |
| `mail_headers` | A specific email header by name (dynamic) | 1 | ✓ |
| `mail_full_headers` | All mail headers (key: value format, newline-separated) | 1 | |
| `selected_text` | Only the selected text | 0 | |
| `selected_html` | Only the selected HTML | 0 | |
| `additional_text` | User input field (dynamic, shows input in popup) | 0 | ✓ |
| `junk_score` | Junk score of the email | 1 | |
| `recipients` | Email recipients (To); while composing, the compose window's To field | 0 | |
| `cc_list` | Email CC recipients; while composing, the compose window's Cc field | 0 | |
| `author` | Email sender (reading only — empty while composing, see below) | 0 | |
| `mail_datetime` | Email date and time | 1 | |
| `current_datetime` | Current date and time | 0 | |
| `account_email_address` | Email address of the current account/identity | 0 | |
| `tags_current_email` | Tags currently on the email | 0 | |
| `calendar_categories` | Native Thunderbird calendar category names as a JSON array; `[]` when unavailable | 0 | |
| `tags_full_list` | All available tags in Thunderbird | 0 | |
| `thunderai_def_sign` | Default signature name (`default_sign_name` pref) | 0 | |
| `thunderai_def_lang` | Default response language (`default_chatgpt_lang` pref) | 0 | |
| `thunderai_translate_lang` | Target translation language (`translate_lang` pref, falling back on `default_chatgpt_lang`, the same rule the background uses to decide whether to translate) | 0 | |
| `thunderai_translate_exclude_lang` | Language to exclude from translation | 0 | |
| `empty` | Empty string: always resolves to nothing, whatever `placeholders_use_default_value` says (special-cased in `replacePlaceholders()`, never left as the literal token) | 0 | |
| `mail_attachments_info` | Information about the email's attachments | 1 | |
| `mail_text_body_or_selected` | Plain text body, or selected text if any; `{%mail_text_body_or_selected:N%}` cuts it to N characters | 0 | ✓ |
| `mail_html_body_or_selected` | HTML body, or selected HTML if any | 0 | |
| `mail_links` | Links of the email, or of the selection if any, as a JSON array of displayed text and real address; `{%mail_links:N%}` lists up to N of them instead of 30, and a last entry counts the others (see *Mail links*) | 0 | ✓ |
| `mail_plain_text_part` | The original `text/plain` MIME part, verbatim (no HTML conversion) | 1 | |
| `qnote_text` | Text of the QNote note attached to the email (see *The QNote placeholders*) | 1 | |
| `qnote_datetime` | Date and time of that note, formatted like `mail_datetime` | 1 | |

The newline contracts below are what the model receives: the API chat window posts the prompt to
its worker as it comes, line breaks as `\n` and no `<br>` added, both for the prompt the background
sends and for a message the user types (see [01-architecture.md](01-architecture.md) → *Streaming
data flow*, "The prompt is plain text").

### Optional length limit on the body placeholders

`mail_text_body` and `mail_text_body_or_selected` accept a character limit after the colon:

```
{%mail_text_body:2000%}
{%mail_text_body_or_selected:4000%}
```

The value is cut to N characters with `truncateText()` (`js/mzta-utils.js`), which prefers a word
boundary in the last 10% of the window and appends ` [...]` when it actually cut something. The plain
`{%mail_text_body%}` stays the whole body, and an invalid parameter (not a positive integer) falls
back to it — an unusable limit must never silently empty the prompt.

Why a placeholder parameter rather than a preference:

- the limit is per prompt, so tagging can run on 2 000 characters while a summary keeps 20 000;
- it works on every path that resolves placeholders (menu, popup, auto add-tags, summarize, translate)
  without any of them knowing about it;
- nothing is mutated: the cut happens at substitution time, so the shared `body_text` / `msg_text`
  of the other features processing the same message stays whole.

Both are therefore `is_dynamic: "1"`. Two tokens with different limits in one prompt resolve
independently: the value is stored under the full token key (`mail_text_body:2000`), the same way
`mail_headers:Subject` already works.

Unlike the other dynamic placeholders, the parameter is **optional**, and the plain form is the
common one. Both carry `param_optional: "1"`, which `mapPlaceholderToSuggestion()` reads to offer
the plain token (`{%mail_text_body%}`) in the autocomplete instead of `{%mail_text_body:%}`; a user
who wants a limit types the colon and the number by hand. Without the flag, making them dynamic
turned every completion of the body placeholders into a token with a dangling colon (the editor
suggests `{%id:%}` for every `is_dynamic: "1"` placeholder, see *Placeholder Autocomplete*).

### Newline contract of the compose placeholders

`mail_typed_text` and `mail_quoted_text` are the only placeholders whose value is extracted by
walking the compose window's DOM (`getOnlyTypedText` / `getOnlyQuotedText` in
`js/mzta-compose-script.js`, consumed at `js/mzta-menus.js` → `getMailBody()`). Both carry the
mail's real line structure: **one `\n` between lines, one blank line (`\n\n`) between paragraphs**,
identically in a plain text compose window, in HTML "Body Text" mode and in HTML "Paragraph" mode.

They are cleaned with `cleanupNewlinesKeepParagraphs()` rather than `cleanupNewlines()` — the
latter collapses `\n{2,}` to `\n` and would destroy the blank line. Do not switch them back, and
do not relax `cleanupNewlines()` itself: its other callers feed `{%selected_text%}`,
`{%mail_text_body%}` and the diff picker's original side, which depend on the stricter rule.

Full rationale in [01-architecture.md](01-architecture.md) → *The compose-extraction newline
contract*. [#829]

Both functions also normalize the **non-breaking space** — the `&nbsp;` entity *and* the literal
U+00A0 that `DOMParser` produces from it — to a plain space, before the whitespace rules run so the
result collapses like any other space. Never drop it instead: that welds words together. Full
rationale in [01-architecture.md](01-architecture.md) → *Non-breaking spaces, and the order of the
cleanup rules*.

### Newline contract of the body placeholders

`mail_text_body` and `mail_text_body_or_selected` carry the opposite contract to the compose ones:
**one `\n` per HTML block boundary, and never a blank line.**

**Two different extractions produce them**, and confusing the two is the classic mistake here:

| Path | Extraction |
|---|---|
| Interactive (menu / popup) — what a user prompt actually hits | `getTextOnly` → `mztaHtmlNodeToLines(getCleanBodyHtml())` (`js/mzta-compose-script.js`), then `normalizePlain()` in `js/mzta-menus.js` |
| Automatic (background) — auto add-tags, spam filter, on-receive | `htmlBodyToPlainText()` = `normalizePlain(htmlToLines(html))` (`js/mzta-utils.js`) |

Both share **one** projection, `js/lib/mzta-html-lines.js`: `<br>`/`<hr>` → `\n`, a paragraph (`<p>`)
→ `\n\n`, every other block element → a trailing `\n` (and a leading one when inline content precedes it,
so Gmail's `Hi Bob,<div>thanks</div>` is two lines), `<td>`/`<th>` → a space, while a newline in the
HTML *source* is whitespace, not a line (outside `<pre>` and inline `white-space: pre*`), injected into the DOM
**before** the text is read, because `textContent` alone drops every block boundary and `innerText`
is useless on the detached clone `getCleanBodyHtml()` returns. They had the same bug twice precisely
because each used to carry its own copy — do not re-fork it.

**Both also run `mztaStripHidden()` first**, the one hidden-element rule in
`js/lib/mzta-html-lines.js`: elements carrying an inline `display:none` / `visibility:hidden` (in any
spacing or case, `!important` included) or the `hidden` attribute are removed before the text is
read, so newsletter **preheaders** and tracking markup no longer reach `{%mail_text_body%}`. The
background path did this with a `[style*="display:none"]` selector, a literal substring match that
missed the spaced `display: none` nearly all mail emits; the interactive path did not do it at all.

Three things it deliberately does **not** do:

1. **It never touches the HTML placeholders.** `{%mail_html_body%}` and
   `{%mail_html_body_or_selected%}` keep their hidden markup on **both** paths — a hidden element is
   real markup an HTML consumer may want, unlike the `<style>`/`<script>` noise that is dropped in
   both worlds. Interactively this is why the strip sits in a `getTextBodyHtml()` wrapper used by the
   text cases only, and not inside `getCleanBodyHtml()` (which `getFullHtml` also reads); on the
   background path `getMailInlineTextParts()` builds `msg_text.html` separately and is untouched by
   construction. Selections are unaffected everywhere.
2. **It does not resolve CSS**, so an element hidden only by a `<style>` block or an external class
   **survives** — there is no layout and no computed style on the detached DOM these run against, and
   `<style>` is stripped before the text is read anyway.
3. **It is not applied on the insertion side** (`stripHtmlKeepLines()`), which writes the answer
   *out*: the strip is an opt-in call, not part of the shared projection.

Full rationale in [01-architecture.md](01-architecture.md) → *Hidden elements* and *The text/HTML
rule*.

Both then rely on `normalizePlain()` (default — the old `cleanupNewlines`), whose `\n{2,}` → `\n`
collapse keeps the output blank-line free and lets the projection be blunt without doubling anything:
the `\n\n` a `<p>` produced, nested blocks, and empty Outlook spacer paragraphs
(`<p class=MsoNormal><o:p>&nbsp;</o:p></p>`) all fold away rather than becoming blank lines. The
paragraph tier (`\n\n`) exists for the *insertion* side, which uses `normalizePlain(..., {
keepParagraphs })` to keep the blank line; on the body-extraction side the default collapse removes
it, so the contract is unchanged. Widening the collapse rule would change these placeholders, the diff
picker's original side and every existing comparison at once.

**The collapse invariant:** every projection consumer that feeds `{%mail_text_body%}` MUST route
through `normalizePlain()` default. The `<p>` → `\n\n` tier means a consumer that skips it would emit
doubled lines.

Full rationale in [01-architecture.md](01-architecture.md) → *Which path actually feeds
`{%mail_text_body%}`*.

### Selection twins (`selected_text` / `selected_html`)

`selected_text` and `selected_html` are derived from **one** normalization in `js/mzta-menus.js`
(`selectionTwin()`), not two independent calls, so the pair AGREES — the diff picker's original side
depends on it (see [07-diff-picker.md](07-diff-picker.md)). The shared `hasLineStructure()` decides:
a fragment carrying its own tags is trusted (its markup kept, the text twin read back out of the same
fragment with `htmlToLines()`); a structure-less plain-text selection has its text taken from the
`\n` and its html rebuilt with `linesToHtml(..., { mode: 'br' })`. A range cutting mid-`<b>` yields an
unbalanced fragment that `DOMParser` auto-closes, so no half-open tag leaks into either twin. The
autoselect fallback is preserved: with no selection and a prompt that uses `{%mail_typed_text%}`,
`selection_text` falls back to `only_typed_text` (paragraph-preserving) and its `only_typed_html`
twin. The autoselect itself happens in exactly the same case (no range, collapsed, or whitespace-only):
a real user selection is never replaced by the typed text's range [#978].

**This contract does not extend to `{%mail_plain_text_part%}`**, which is a third case with the
opposite whitespace rule — see the next section before assuming the three behave alike.

### `mail_text_body` vs `mail_plain_text_part`

Two placeholders, two different *sources*, and the difference is the point:

| | `mail_text_body` | `mail_plain_text_part` |
|---|---|---|
| Source | the `text/html` part, converted to text | the `text/plain` part, verbatim |
| Nature | a **reconstruction** | the sender's own bytes |
| Always available? | yes (synthesized if need be) | **no** — empty when the mail ships no `text/plain` part |
| Whitespace | one `\n` per block, never a blank line, space runs collapsed | blank lines, spaces and tabs **preserved** |
| Type | 0 (always) | 1 (reading only) |

`mail_text_body` loses alignment-dependent structure (invoice tables, order confirmations, ERP
notifications), carries HTML-only noise (preheaders, tracking pixels, "view in browser",
unsubscribe footers), and costs noticeably more tokens. When the sender ships a
`multipart/alternative` message the `text/plain` part is already clean, so
`mail_plain_text_part` exposes it directly.

**Whitespace is preserved on purpose.** The value goes through `normalizePlainTextPart()`
(`js/mzta-utils.js`), **not** `cleanupNewlines()`: only CRLF/CR → LF, a leading BOM, and trailing
whitespace (per line and at the end) are touched. The `\n{2,}` → `\n` and `[ \t]+` → `' '`
collapses that the other body placeholders rely on would destroy exactly the column alignment
this placeholder exists to deliver. The non-breaking space is also left alone here, unlike in
`cleanupNewlines()`: this text never met an HTML parser, so a U+00A0 is a character the sender
really put in the plain part, and in a padded column it is load-bearing.

**Two sources, because two different things produce `msg_text`.** This is the trap:

| Path | Producer | `.text` is |
|---|---|---|
| Automatic (spam filter, auto add-tags, summarize, translate) | `getMailInlineTextParts()` (`js/mzta-utils.js`) | already the concatenated **inline** `text/plain` parts |
| Interactive (reader, message list, popup, calendar event, task) | the local `getMailBody()` in `js/mzta-menus.js` | the content-script DOM scrape, i.e. HTML→text |

The two names no longer collide — the utils function used to be called `getMailBody` as well and was
imported here aliased as `getMailBodyFromParts` — but the distinction still matters: one reads the
message's parts, the other scrapes the rendered DOM.

So the automatic paths need nothing but the resolver arm, while `js/mzta-menus.js` has to fetch
the parts itself. It does **one** `browser.messages.listInlineTextParts()` call **guarded on the
token being present** (`hasPlaceholder(curr_prompt.text, 'mail_plain_text_part')`, the same idiom
that path already uses for `mail_typed_text`) and puts the result in a distinct
`msg_text.plain_part` field. That used to be a `getFull()` plus a MIME-tree walk; it is now a single
API call. Note
`type: 1` does *not* by itself keep this placeholder off the scraper paths — "reading" includes
the reader and the message list; it only excludes the compose window, where a received MIME part
has no meaning.

The resolver reads `msg_text?.plain_part ?? msg_text?.text` — `??`, not `||`, and the order
matters. `plain_part` is set to `''` explicitly whenever the interactive path finds no message or
the fetch throws, and nullish coalescing selects on *presence*, so that empty string wins over
`msg_text.text`. With `||` an empty plain part would fall through to the DOM scrape, which is the
one outcome this feature must never produce.

**No fallback to the HTML conversion, by design.** A user who picks this placeholder is asking
for the original part specifically; silently substituting the reconstruction would hide the
reason the output looks different. When the part is missing the value is the empty string.

**What an absent part actually looks like in the prompt.** `replacePlaceholders()` resolves with
a `||` chain, so an empty string is indistinguishable from "unresolved": with
`placeholders_use_default_value` on the token becomes `default_value` (`""`), and with it off the
literal text `{%mail_plain_text_part%}` survives into the prompt. Not fixed deliberately — that
chain is shared by the built-ins and widening it would change every one of them, a `junk_score`
of `0` included, at the same time. `{%empty%}` is an exception: `replacePlaceholders()` returns
`''` for it before the chain, so it is never the literal token. So are, when a value is supplied,
the placeholders with `empty_is_value: "1"` (`additional_text` and the two QNote placeholders),
whose `''` is a value (see *The QNote placeholders*).

**Known limitation — documented, not fixed.** The `text/plain` alternative is *not* reliable in
general: newsletters often ship a stub ("view this message in your browser"), a URL-only body, an
empty part, or a version out of sync with the HTML. That is precisely why this is an opt-in
placeholder rather than a change to `{%mail_text_body%}`. Reach for it on Outlook-style business
mail, ERP/automated notifications and token-sensitive setups — **not** on marketing mail. Also
note `getMailInlineTextParts()` **concatenates** every **inline** `text/plain` part it finds, so a
multipart message can still yield several bodies run together. What it no longer picks up is
attachments and forwarded `message/rfc822` parts: those are excluded by
`listInlineTextParts()` itself, which returns only what `listAttachments()` does not. Before this,
an attached `.txt` file landed verbatim in the value — see
[01-architecture.md](01-architecture.md) → *Where the body comes from*.

### The QNote placeholders

`qnote_text` and `qnote_datetime` [#980] carry the note the **QNote** add-on (`qnote@dqdp.net`)
attached to the message, read through QNote's read-only external API with
`browser.runtime.sendMessage(QNOTE_ID, ...)`. The client is `js/mzta-qnote.js`; the opt-in is the
`qnote_integration` preference and its row on the options page (see
[05-options.md](05-options.md#qnote-integration-row)).

**The API, as `js/mzta-qnote.js` uses it.** Three commands, each reply carrying `apiVersion`:

| Command | Prompts the user? | Reply | Time-out |
|---|---|---|---|
| `getStatus` | never | `{ access }`: `"unknown"`, `"pending"`, `"granted"` or `"denied"` | `QNOTE_TIMEOUT_MS` (3 s) |
| `requestAccess` | QNote's **modal** dialog, only while not decided yet | the same states (`"pending"` while a dialog is already open, or when it fails) | **none**: it resolves when the user answers |
| `getNotes` (at most 1000 `headerMessageIds`) | never | `{ notes: { [headerMessageId]: { text, ts } or null } }`, `ts` in ms; `{ error: "access-denied" }` unless granted | `QNOTE_TIMEOUT_MS` |

A failure is `{ apiVersion, error }` (`"access-denied"`, `"invalid-request"`, `"unknown-command"`);
a QNote that is missing, disabled or too old makes `sendMessage` reject. The three functions
(`getQNoteStatus()`, `requestQNoteAccess()`, `getQNoteNotes(ids)`) **never throw**: they resolve to
`{ ok: true, ... }` or `{ ok: false, reason }`, `reason` one of `QNOTE_REASONS`:

| `reason` | When |
|---|---|
| `not_reachable` | `sendMessage` rejected (not installed, disabled, no API listener) or the time-out expired |
| `unsupported` | no reply object, or `apiVersion` missing or below `QNOTE_API_VERSION` (1) |
| `access_not_granted` | `getNotes` answered `error: "access-denied"` |
| `error` | any other error reply, an unknown access state, a `notes` that is not an object |

`getQNoteNotes()` drops the ids that are not non-empty strings, sends each id once, chunks by
`QNOTE_MAX_IDS` (1000), and maps **every** requested id to `{ text, ts }` or `null`. Logging goes
through the `mzta-qnote` logger: `error` replies are warnings, the normal states of a setup (QNote
missing or old, access not granted) are debug lines only.

**Only the options page may call `requestAccess`**, and only from a user action (the toggle,
"Check access"). Its dialog is modal: from the background or an automatic path it would pop up at a
random moment. Resolving the placeholders calls `getNotes` alone, with no `getStatus` before it, and
`access_not_granted` simply means no note.

**Resolution** (`getPlaceholdersValues()`): `mzta-placeholders.js` names no integration. Its
`default` arm hands every id of an integration of the registry (`findExtIntegration()`, see
*The integration registry* below) to the resolver of the call, `createExtPlaceholderResolver()`,
so the note is read **once per call**, even with both tokens present, and only when one of them is
in the prompt (the demand-driven `extractPlaceholders()` loop, so a prompt without them never
reaches QNote). The QNote entry reads it with `getQNoteNoteFor(headerMessageId, prefetched)`, which
decides:

1. no `headerMessageId`: `null`. The id is `ext_integration_data.header_message_id`, else
   `curr_message.headerMessageId`. A compose window's ComposeDetails has none, so there is no compose
   support, on top of `type: 1` keeping them out of the compose autocomplete: QNote only keys notes
   on existing messages;
2. the id is in `prefetched` (`ext_integration_data.qnote.notes`): that entry, a `null` included, with no
   call;
3. `qnote_integration` off: `null`, with no call;
4. otherwise `getNotes([id])`: its note, or `null` on any failure.

`qnote_text` is the note's `text`; `qnote_datetime` is `new Date(ts).toString()`, the same format
`mail_datetime` gets from a `Date`. Both go through `failSafePlaceholders()`.

**`''` is a value here.** No note, integration off, QNote missing, access not granted, a time-out:
all resolve to `''`. Through the `||` chain that would become the literal `{%qnote_text%}` with
`placeholders_use_default_value` off, so `replacePlaceholders()` returns the supplied value as it is
for the placeholders with `empty_is_value: "1"` (`qnote_text`, `qnote_datetime`) **when the replacements hold the
key**, which `getPlaceholdersValues()` always does for a token in the prompt. A QNote token with no
value supplied at all still follows the chain.

**Who supplies the id.** Every path that resolves placeholders on a received or selected message
already passes a MessageHeader as `curr_message` (menus and popup, spam filter, add tags, the
summary's per-mail template), so they need nothing more. `buildTranslationPrompt()` passes no
`curr_message`, so it takes an `ext_integration_data` as its third argument and hands it on;
`_runTranslationJob()` (the job `_generateTranslationForMessage()` starts) passes
`{ header_message_id }`, with the batch of `processEmails()` when there is one.

**`ext_integration_data`, one argument for every external integration.** `getPlaceholdersValues()`,
`preparePrompt()` and `buildTranslationPrompt()` take the data of the add-on integrations in one
object rather than one parameter per integration and per value, so a new integration adds a key,
not a parameter to every signature on the path:

| Key | Meaning |
|---|---|
| `header_message_id` | generic: the message the integrations look up when there is no `curr_message` (default `curr_message.headerMessageId`) |
| `batch` | generic: `createExtBatch()` of the messages processed together, whose data each integration reads in one go the first time one of them needs it (see *Batches*) |
| `qnote` | `{ notes }`: QNote notes already read (`{ [headerMessageId]: note or null }`); wins over `batch` |

Missing or `{}` means nothing supplied: each integration reads what it needs itself.

**The integration registry** (`js/mzta-ext-integrations.js`). `EXT_INTEGRATIONS` lists every
integration: `key` (its key in `ext_integration_data`), `placeholders` (the ids it resolves),
`enabled()` (whether the user turned it on, `isQNoteEnabled()` for QNote: only then does the
autocomplete offer its placeholders, see *Placeholder Autocomplete*), `read(headerMessageId, data)` (the message's data, `data` being `ext_integration_data[key]`),
`value(placeholderId, read)` (a placeholder's value from what `read()` gave, `null` for `''`) and
`prefetch(headerMessageIds)` (its data for a batch, in the shape of `ext_integration_data[key]`, or
`null`). Next to it, `findExtIntegration(placeholderId)`, `withoutDisabledExtPlaceholders(placeholders)`
(the autocomplete's list), `createExtBatch(headerMessageIds)` (see
*Batches*) and `createExtPlaceholderResolver(headerMessageId, ext_integration_data)`: the resolver of
one `getPlaceholdersValues()` call, which reads each integration's data at most once, only when asked
(the data under its key, else the batch's when the message is in it, else its own read), and never
rejects (a rejected `read()` or a throwing `value()` is `null`, so `''`). The module is a **leaf**: it imports only the integrations'
own clients (`js/mzta-qnote.js`), never `js/mzta-placeholders.js`, which imports it. That keeps the
graph `mzta-utils-prompt.js` → `mzta-placeholders.js` → `mzta-ext-integrations.js` →
`mzta-qnote.js` free of cycles; a test checks the module's imports. A new integration adds its entry
there, its key to the table above, and its placeholders to `defaultPlaceholders` (still the source of
the ids, with `empty_is_value: "1"` when `''` is a value).

**Batches.** Messages processed together share one read per integration, through
`ext_integration_data.batch = createExtBatch(headerMessageIds)` (`js/mzta-ext-integrations.js`):

- `buildSummaryPrompt(messageDataArray, ext_integration_data)` builds one prompt from many messages
  and creates the batch of its messages, unless the caller hands one on;
- `processEmails()` creates the batch of its targets (every message of the run, after the gating)
  and hands it to every feature of every pipeline: the spam filter, add tags, the summary and the
  translation (`options.extIntegrationData` of `_generateSpamReportForMessage()`,
  `_generateSummaryForMessage()`, `_generateTranslationForMessage()`; `runAddTagsJob()` reads it
  directly). A job another caller started, which the run joins, keeps its own data.

The batch is **lazy**: the first time the resolver of a message of the batch needs an
integration's data that was not supplied under its key, `batch.dataFor(integration)` runs that
integration's `prefetch()` for **all** the batch's ids, once, and every other message (concurrent
pipelines wait for the same promise) reads from it. So an integration no prompt of the batch uses is
never asked (no prompt to scan beforehand: the add tags prompt can differ by account, custom
placeholders can hide a token), and when one is used the batch costs one call. A message outside the
batch reads its own data; a rejected `prefetch()` is `null`, and each message then reads its own.

For QNote the `prefetch()` is `prefetchQNoteNotes()`, which reads every note with **one** `getNotes`
(chunked by 1000) and maps **every** id to its note or `null`, `null` after a failure too: a hanging
QNote costs one time-out (`QNOTE_TIMEOUT_MS`, 3 s) per batch, not one per message and per feature,
and a missing one a single try. With the integration off every id is `null` and QNote is not asked,
so the preference is read once for the batch, not again by each message. The notes are read when the
first message needs them and reused for the whole run, however long it lasts: a note edited during
the run is seen by the next run.

### The address placeholders in the compose window

`recipients` and `cc_list` are `type: 0`, so they are offered while composing too. `curr_message` is
**not** the same object in the two contexts, and it is never a hybrid: `js/mzta-menus.js` assigns the
raw `browser.compose.getComposeDetails()` result in a compose tab, and a MessageHeader in the mail-tab
and message-display branches.

**Field names differ.** MessageHeader exposes `recipients` / `ccList`, ComposeDetails exposes `to` /
`cc`, so `getPlaceholdersValues()` reads `curr_message.recipients ?? curr_message.to` and
`curr_message.ccList ?? curr_message.cc`. Use `??`, not `||`: it selects on field *presence*, so the
common `ccList: []` (a read message with no Cc) does not make the reading path fall through to a
ComposeDetails field that does not exist on a MessageHeader.

**Entry types differ.** A MessageHeader's arrays hold plain address strings, but ComposeDetails
`to`/`cc` entries are either plain strings (`"Name <a@b.com>"`) **or** address book references shaped
`{id, type}` (contacts and mailing lists). `joinAddressList()` (`js/mzta-utils.js`) therefore keeps
only string entries before joining — a bare `.join(", ")` would put `[object Object]` into the prompt.
Address book references are **dropped, not resolved**: resolving them needs the optional
`addressBooks` permission, which the add-on does not request. A field holding nothing but references
resolves to an empty string.

`joinAddressList()` returns a non-array value untouched, so an absent field reaches
`sanitizeMailHeaders()` / `failSafePlaceholders()` unchanged.

**Known gap — `author`.** It is `type: 0` as well, but resolves only `curr_message.author`, so it is
empty in a compose tab (the ComposeDetails equivalent is `from`). Fixing it is not the same shape as
the two above: `from` is a *scalar* that can also be an `{id, type}` reference, so it needs a scalar
`typeof` guard rather than an array filter. It is also semantically debatable — while composing the
"author" is the user's own identity, which `account_email_address` already exposes via
`getCurrentIdentity()`.

**Not visible in the calendar-event flow.** `finalizePrompt_get_calendar_event()`
(`js/mzta-utils-prompt.js`) strips `{%cc_list%}` and `{%recipients%}` out of the prompt entirely for
that flow — every occurrence, the spaced form `{% id %}` included — so it is unaffected by any of the above by design. It (and `finalizePrompt_get_task()`)
also appends the reminder instruction and the user's reminder rules (#887, see
[02-prompts.md](02-prompts.md#calendar-event--task-reminder-887)) — **after** resolution, so
placeholders written in the reminder rules are not resolved.

### Value formats

What `getPlaceholdersValues()` puts in the prompt for the placeholders whose value is built rather
than copied from a single field. A value missing at the source is `""`, which then follows the `||`
chain of `replacePlaceholders()` (see *Placeholder Resolution Order*).

| Placeholder | Value |
|---|---|
| `mail_attachments_info` | one line per attachment of `browser.messages.listAttachments(curr_message.id)`: `"<name>" [<contentType>] (<size> KB)`, the size in KB rounded to the nearest integer; lines joined with `\n`. No attachment: `""` |
| `mail_headers:<name>` | the value of header `<name>` from `browser.messages.getFull()`, the name matched **case-insensitively**; a multi-valued header joined with `", "`. Header absent: `""` |
| `mail_full_headers` | every header as `<name>: <value>` (multi-valued joined with `", "`), one per line (`\n`), names as Thunderbird returns them |
| `mail_links` | `JSON.stringify()` of the entries described in *Mail links*; `[]` when there is none |
| `tags_full_list` | the names of every Thunderbird tag joined with `", "` — the first element of the `getTagsList()` pair, the caller's when it supplies one, otherwise read by `getPlaceholdersValues()` itself |
| `calendar_categories` | `JSON.stringify()` of the category names Sparks advertises: `msg_text.calendar_capabilities` when the calendar event action has already asked, else one `getSparksCapabilities()` per resolution; `[]` when Sparks is unavailable or its reply is invalid |
| `tags_current_email` | the **names** (not the keys) of the tags on the email, looked up by key in the second element of that pair, joined with `", "`. A key not in the list (a tag deleted from Thunderbird) is kept as its raw key (e.g. `$label5`), with a console warning — legible in the prompt, where a silent omission would hide the tag [#911]; an email with no tags, or a ComposeDetails (no `tags` field: the compose window), gives `""`. Never an error: a failure here would fail the whole prompt |
| `mail_datetime` | `curr_message.date` converted to a string (for a `Date`, its `toString()`) |
| `current_datetime` | `new Date().toString()` at resolution time |
| `junk_score` | `curr_message.junkScore`, as a number (a score of `0` follows the `||` chain like an empty value) |
| `mail_folder_name` / `mail_folder_path` | `curr_message.folder.name` / `.path` |

**HTML escaping of the address and header values.** `author`, `recipients`, `cc_list`,
`mail_headers:<name>` and `mail_full_headers` go through `sanitizeMailHeaders()`, which replaces `<`
with `&lt;` and `>` with `&gt;` — nothing else (`&` and quotes are left alone). So a sender
`Mic <m@example.com>` reaches the prompt as `Mic &lt;m@example.com&gt;`. No other placeholder is
escaped: body, selection, subject and HTML placeholders carry their value as it is.

## Dynamic Placeholders

Dynamic placeholders use a colon separator to pass a parameter:

```
{%additional_text:my_field_id%}   →  shows an input field labelled "my_field_id" in the popup
{%mail_headers:x-spam-score%}     →  fetches the X-Spam-Score header value
```

The `is_dynamic: "1"` property signals this behavior in the placeholder definition.

**Token syntax.** `{%id:value%}`. Spaces are allowed at the edges of the token and **around the
colon**: `{% id:value %}`, `{%id: value%}`, `{%id :value%}` and `{% id : value %}` are all the same
token. Every function that matches a token works on its canonical key, `normalizeTokenKey()` (inner
text trimmed, the spaces around the **first** colon removed): `findPlaceholder()` — and so the editor
—, `replacePlaceholders()` (for the token and for the keys of the values it is handed),
`hasPlaceholder()` and `getPlaceholdersAdditionalTextArray()`. The editor and the runtime therefore
always agree on whether a token resolves. A fixed placeholder still takes no parameter:
`{%mail_subject : x%}` matches nothing.

### `additional_text`: the user's input, filled late

`{%additional_text%}` and `{%additional_text:<label>%}` ask the user for text **after** the prompt is
prepared, in the chat window. They are the deferred half of `skip_additional_text: true`:

1. **`preparePrompt()`** gives each **bare** `{%additional_text%}` its own field, rewriting it to
   `{%additional_text:#1%}`, `{%additional_text:#2%}`, … in order of appearance, and leaves every
   `additional_text` token in place (`replacePlaceholders(..., skip_additional_text: true)`). A token
   with a label is not renumbered: two tokens with the **same** label are one field, and get the same
   text.
2. **The menus** (`js/mzta-menus.js`) build `custom_text_array` from the renumbered text with
   `getPlaceholdersAdditionalTextArray()`: one entry `{placeholder, info}` per **distinct** label, in
   order of first appearance — `placeholder` is the token as written, `info` the trimmed label (`"#1"`
   for a bare token). The same label spelled with different spaces around the colon is one field,
   and every spelling is filled: the late fill keys the answer by the token as written, and
   `replacePlaceholders()` normalizes both sides.
3. **The chat window** (`api_webchat/messageInput.js`), when the prompt has `need_custom_text: "1"`,
   asks one step per entry, showing the label as `[ID: <info>]` and a `n/total` counter when there is
   more than one. A prompt with `need_custom_text: "1"` and no `additional_text` token asks a single
   text, which is **appended** to the prompt after a space.
4. **The late fill** (`api_webchat/controller.js`) replaces each token with its text through
   `replacePlaceholders()`, keyed by the token's inner text (`additional_text:tone`). An answer the
   user **gave** is used as it is, an **empty** one included: it becomes `""`, never the literal
   token, whatever `placeholders_use_default_value` says (the user saw the field and left it blank: `additional_text` carries `empty_is_value: "1"`).
   Only a token with no answer at all follows the `||` chain of *Placeholder Resolution Order*.

   **The legacy string form.** Before 4.0.0 `api_send_custom_text` carried `custom_text` as a single
   string instead of the array; the controller still accepts it. With no `additional_text` token in the
   prompt the string is appended after a space, like a single answer. With tokens, the string becomes
   the answer to the bare `additional_text` key, and the `||` chain hands it to **every** token: a
   labelled `{%additional_text:<label>%}` has no answer of its own, so it falls back to the bare id's.
   The window itself always sends the array, so only an older producer reaches this path.

   **A token missing from the array** (an entry the producer left out; the menus build one per
   distinct label, so the normal flow never does) also has no answer of its own and follows the
   chain: the bare id's answer if there is one, else `default_value` with `placeholders_use_default_value`
   (`ph_def_val=1` in the window's url) on, else the literal token.

The tokens are shown only when `need_custom_text` is `"1"`: the Custom Prompts editor flags
`need_custom_text` when the text has an `additional_text` token but the flag is off (see
[05-options.md](05-options.md)).

## Placeholder Autocomplete

`textareaAutocomplete()` in `js/mzta-placeholders-autocomplete.js` provides the `{%…` autocomplete
dropdown, and is shared by **8 pages**: customprompts, customdataplaceholders, translate, summarize,
addtags, spamfilter, get-task, get-calendar-event. Suggestions are built from
`getPlaceholders(true)` passed through `withoutDisabledExtPlaceholders()` and mapped through
`mapPlaceholderToSuggestion()`.

**External integrations switched off are not suggested.** `withoutDisabledExtPlaceholders()`
(`js/mzta-ext-integrations.js`, re-exported by `js/mzta-placeholders.js`) drops the placeholders of
every registry integration whose `enabled()` is not `true` (a rejection counts as off): with
`qnote_integration` off, `{%qnote_text%}` and `{%qnote_datetime%}` are not offered. Read once when the
page loads, so turning the option on shows them from the next opening of the page. **Only the
suggestions**: the highlighting and the validation keep the full `activePlaceholders`, so a token of an
integration switched off typed by hand, or already in a prompt, is still valid (it resolves to `''`).

**Matching.** Case-insensitive **substring** match on the placeholder **id**, not a prefix match on
the whole token. Prefix matches are listed first, in `suggestions` order, followed by the substring
matches in the same order (no scoring, no sorting); zero matches closes the list. The `{%` sigil is
stripped from both the typed token and the command before comparing — it is present on both sides, so
comparing it as text would only ever match at offset 0 and defeat the search (`{%body` does not occur
inside `{%mail_text_body%}`, but `body` does). Each match carries the offset at which it was found,
shifted back into command coordinates, so `render()` can slice the command directly; a bare `{%` still
offers every type-eligible placeholder.

**Type filtering.** A placeholder is offered only if its `type` equals the prompt's selected type, or
its type is `0` ("always"). A placeholder with **no** type (missing, `null` or blank: a custom one
imported without the field) counts as `0`, the same normalisation as `findPlaceholder()` (see
*Invalid placeholder feedback*), so the autocomplete offers every token the editor accepts. The type is read **lazily on every keystroke**, so changing the selector
mid-edit takes effect immediately with no re-registration.

- The 6 single-textarea pages pass an explicit `type_value` (all currently `1`, "reading").
- The Custom Prompts page passes a **getter function** as `type_value`
  (`() => detailType.value`): its editor is a single detail pane, not a table row, so there is no
  `closest('tr')` to search. A function is called on every keystroke, keeping the lazy read.
- The table-based Data Placeholders page passes no type and instead
  resolves it from the row: `textarea.closest('tr')` → `.type_output`. This **must** use `closest()`,
  not a fixed `parentNode` chain — the editor markup nests the textarea inside a backdrop wrapper
  (see `claude-spec/05-options.md`), and a fixed chain silently breaks type filtering, throwing on
  every keystroke inside an `input` handler.

**Insertion.** Accepting a suggestion **replaces the whole typed token**: it selects
`[caret - token.length, caret]` and inserts the full command through `document.execCommand('insertText')`,
falling back to `setRangeText()` plus a synthetic `input` event. It cannot append just the missing suffix
(as it did while matching was prefix-only) because a substring match has no appendable suffix. A direct `textarea.value = …` assignment must not be
used: it discards the native undo stack and fires no `input` event, which leaves the edit-mode highlight
mirror painting stale text while the caret advances over glyphs that never get repainted. For the same
reason the list items handle **`mousedown` with `preventDefault()`**, not `click` — a click lets the
textarea lose focus and collapse its selection before the insertion runs. Completing a dynamic
placeholder leaves the caret after the colon, before the closing `%}` (`{%additional_text:|%}`), so the
value can be typed immediately. A dynamic placeholder whose parameter is optional
(`param_optional: "1"`: the two body placeholders, see *Optional length limit on the body
placeholders*) completes to the plain token instead, with the caret after it, like a fixed one.

**Positioning.** The dropdown is `position: fixed` and placed at the caret by JS. Fixed, not absolute:
on the two table pages an absolutely positioned list is clipped by the surrounding `<td>`. The caret
rect comes from the highlight mirror (`getCaretRect()` on the handle returned by
`attachEditorHighlight()`), which plants a zero-width anchor at `selectionStart` and measures it — no
caret-position library. The list flips above the caret when there is not enough room below and clamps
horizontally into the viewport. It **closes** on `scroll`/`resize` rather than repositioning, since a
fixed element's coordinates go stale as soon as any ancestor scrolls.

**All 11 textareas have a mirror.** Every page that offers the autocomplete also attaches
`attachEditorHighlight()`, so tokens are highlighted and the list is caret-anchored everywhere — the
Custom Prompts detail editor, the two textareas on the Custom Data Placeholders page (add-form + row
editor), and the eight single textareas on the six feature settings pages (summarize has three).
`caretRect()` still falls back to the bottom-left of the textarea when no mirror is present,
so a new page that forgets the attach degrades gracefully rather than breaking.

**Lifecycle.** `textareaAutocomplete()` is idempotent, guarded by `textarea._mztaAutocomplete`, and
returns a handle with `close()` and `destroy()`. There is **one** module-level outside-click controller
for the whole page, tracking open instances in a `Set`; the previous version registered a `document`
click listener *inside* the per-textarea function, so a page with N rows accumulated N listeners each
closing over a possibly-removed textarea. Dismissal tests the event against the instance's own textarea
and list — the old check was `e.target.closest('.editor')`, a class only the two table pages use, so on
the other six clicking inside the textarea dismissed the list.

**Item presentation.** Each `<li>` shows the token in monospace with the **matched run** in `<b>` — at
whatever offset it was found, not necessarily the leading prefix; the `{%` sigil always renders plain,
outside the bold run, since it is not what the user is matching on. `render()`'s length argument counts
the typed characters *after* `{%`, to agree with those offsets. Each item also carries a muted second
line with the placeholder description. `mapPlaceholderToSuggestion()` was extended
**additively** with `id` and `label`; `label` resolves `__MSG_key__` names via `browser.i18n.getMessage()`
(built-in placeholders store raw tokens, and `mzta-i18n.js` only localizes the DOM). An item with no
`label` renders the command alone, so any consumer building suggestion objects by hand still works.

**Accessibility.** `role="listbox"` on the `<ul>`, `role="option"` + `aria-selected` on items,
`aria-autocomplete`/`aria-expanded`/`aria-controls`/`aria-activedescendant` on the textarea. `Tab`
accepts the active item like `Enter` (rather than moving focus away mid-token), `Escape` closes, and
arrow keys wrap around with `scrollIntoView({ block: 'nearest' })`.

**Shared CSS — highlighting.** The mirror's *structure* lives in **one** file,
`pages/_lib/editor-highlight.css`, linked by all 8 pages. The three metrics that legitimately differ
between pages plus the colours are custom properties a page must define on `.editor-wrap`:
`--ed-padding`, `--ed-font`, `--ed-line-height`, `--ed-surface`, `--ed-surface-focus`, `--ed-border`,
`--ed-chip-bg/-fg`, `--ed-warn-bg/-fg/-border`, `--ed-err-bg/-fg/-border`. The design-system pages get them from
`#mzta_card .editor-wrap` in `mzta-design.css` (9px 11px / inherit / 1.6, matching that file's own
textarea rules); the two table pages set them locally (7px 10px / mono / 1.55).

**Specificity trap on the `#mzta_card` pages.** `mzta-design.css` styles fields with `#mzta_card textarea`
— **(1 id, 0 classes, 1 element)**, which beats `editor-wrap .editor` **(0, 2, 1)** no matter how late
the shared file loads, because a single id outranks any number of classes. The textarea therefore stayed
opaque with black text and hid the mirror completely: the visible text was the textarea's, not the
mirror's. The `background: transparent; color: transparent` pair is consequently **repeated** in
`mzta-design.css` under `#mzta_card .editor-wrap .editor`, and again for `:focus` (which has to come
*after* the design system's own `…textarea:focus` rule, being of equal specificity). Keep the two copies
in sync. The remaining metrics (`padding`, `font-size`, `line-height`, `box-sizing`, `border-width`) are
also won by the design system, which is harmless *only because* the `--ed-*` values were chosen to match
them exactly — change one side and the mirror drifts.

The chip colours there come from dedicated `--code` / `--codeBg` tokens, added to both theme blocks of
`mzta-design.css` with the same values as the two table pages' `--code` / `--code-bg`. Do **not** reach
for `--accentLight`: it is a 6%-alpha wash (`#2c5e9b0f`) intended for large hover surfaces, and a
token-sized chip painted with it is invisible (1.09 contrast against `--field`) — which is exactly how
the first attempt shipped no visible highlight on those six pages. The same caution applies to
`--warnBg`/`--warnBorder`, which are also low-alpha washes. Fallbacks in the shared
file are deliberately inert (`transparent`/`inherit`/`0`) so a page that forgets one renders *no*
highlight rather than a misaligned mirror. Only the two table pages add rules of their own, for the
`.editor-active` visibility gating.

**Shared CSS — dropdown.** All 8 pages link `pages/_lib/autocomplete.css`, which replaced 8 near-duplicate blocks.
Because the pages use two disjoint token systems, every token there uses a fallback chain
(`var(--field, var(--panel))`, `var(--fieldLine, var(--border2))`, `var(--muted, var(--dim))`,
`var(--accentLight, var(--rowhover))`); `--text` and `--accent` exist in both and need none.
`--font-mono` was added to `pages/_lib/mzta-design.css` so one name works everywhere. Do **not** link
`mzta-design.css` from the two table pages — its `:root` would fight their local one. The shared file
must be linked **after** the page's own stylesheet.

## Invalid placeholder feedback

The highlight mirror flags tokens that will not resolve. `makeTokenStateResolver()` in
`js/mzta-editor-highlight.js` builds the per-token callback; a page installs it with
`handle.setTokenStateResolver(...)`.

**Two tiers, not one.** Red means *nothing can make this token resolve*; amber means *the
placeholder is real, the context is wrong*. The two have different fixes — correct the typo
vs. change the prompt type or pick another placeholder — so they must not share a colour.

| State | Severity | Rendering |
|---|---|---|
| Valid placeholder (including dynamic `{%id:value%}`) | — | `.ph_chip_live` |
| Id does not exist at all | `error` (**red**) | `.ph_chip_invalid.ph_chip_error` + `title` |
| Unterminated `{%` with no closing `%}` | `error` (**red**) | `.ph_chip_invalid.ph_chip_error` + `title` |
| Id exists, but not available for the prompt's type at all | `warn` (**amber**) | `.ph_chip_invalid.ph_chip_warn` + `title` |
| Id exists, but resolves in only one of a type-`0` prompt's two contexts | `warn` (**amber**) | `.ph_chip_invalid.ph_chip_warn` + `title` |

`getTokenState` returns `{ invalid: true, severity, title }`. `.ph_chip_invalid` carries the
shared geometry **and the amber colours**, so a state with `invalid` but no `severity` renders
exactly as the single-tier version did; only `.ph_chip_error` overrides the three colour values.
`.ph_chip_warn` consequently has no CSS rule of its own — `chip()` adds it purely to make the
tier readable in the DOM.

**Telling the two apart costs a second call to the one predicate.** `findPlaceholder()` returns
`null` for both "unknown id" and "wrong type" and **is deliberately left that way**: widening its
return type would touch `extractPlaceholders()` (runtime) and `renderPreviewText()` (Custom Prompts page), whose
contract is documented in three places. So the resolver asks two questions instead —
`find(inner, list, null)` ("does this id exist at all", type-less, asked **first**) and, only if
that matched, `find(inner, list, type)` ("is it usable here"). The second `Array.find` is
therefore paid on valid tokens only, which is negligible beside the `replaceChildren()` the same
repaint already performs unconditionally. Asking the type-less question first is the whole
mechanism: reversing the order collapses the tiers back into one.

The first, second and fourth states are also rendered in **read mode** on the Manage Custom
Prompts page, in the same two tiers: `renderPreviewText()` tests the id with `findPlaceholder(..., null)`
and marks a missing one `.ph_chip_invalid_read.ph_chip_error_read` (+ `editor_placeholder_missing`), then
hands the type question to the **same** `classifyPlaceholderType()` the live resolver uses and applies
`.ph_chip_invalid_read` with whatever title it returns. Sharing that helper is what keeps the type-`0`
`partial_type` warning identical in both modes. Read mode's `type` comes from the item's
stored `type` value and may legitimately be `null`, and then the second call equals
the first, so nothing is flagged amber. The unterminated state cannot occur there: that function
matches only complete `PLACEHOLDER_RE` tokens, so an unterminated `{%` is simply left as plain text.

**One predicate, three call sites — four calls.** `placeholdersUtils.findPlaceholder(inner, activePHs, type = null)` is the
resolution rule, factored out of `extractPlaceholders()` and called by both, so the editor cannot disagree
with what the prompt will actually resolve at runtime. `renderPreviewText()` on the Manage Custom Prompts
page is the third caller, so the read-only list, the live editor and the runtime all share one definition
of a resolvable placeholder. It is **sync** and takes an already-fetched list,
because the backdrop runs on every keystroke and cannot `await`. The `type` argument is **optional**:
`extractPlaceholders()` omits it, preserving its previous behaviour exactly (it ignores type entirely),
while the editor and read mode supply the prompt's selected type so a reading-only placeholder in a
composing prompt is flagged — and each of those two calls it **twice**, type-less then type-filtered,
to separate the red tier from the amber one (see above). Verified equivalent to the old inline `find`
across the token forms the regex produces.

**`findPlaceholder()` is not the whole rule — the type half lives in `classifyPlaceholderType()`.**
`findPlaceholder()` accepts placeholders of **any** type in a type-`0` prompt, which is right for the
**runtime**: such a prompt runs in both contexts, so a type-1 placeholder in it really does resolve when
the prompt is launched while reading. But for an **editor** that still deserves a warning — the token
works in only one of the two contexts the prompt runs in and stays empty in the other. So the editor and
read mode both delegate the type decision to `classifyPlaceholderType(find, placeholders, inner, type)`
in `js/mzta-editor-highlight.js`, which handles the type-`0` case itself (comparing the *placeholder's*
own type) and delegates every other case to `findPlaceholder()`. It is a **highlighting** rule and
deliberately does not change `findPlaceholder()`, which the runtime shares — so no existing prompt
changes behaviour.

Highlight matrix (the id is assumed to exist; an unknown id is always red):

| Prompt type ↓ / placeholder → | type 0 (always) | type 1 (reading) | type 2 (composing) | no type |
|---|---|---|---|---|
| `0` always | normal | **amber** `partial_type` | **amber** `partial_type` | normal |
| `1` reading | normal | normal | **amber** `wrong_type` | normal |
| `2` composing | normal | **amber** `wrong_type` | normal | normal |

The two amber tooltips differ because the situations do: `wrong_type` means *never resolves here*,
`partial_type` means *resolves in one of this prompt's two contexts, empty in the other*.

`makeTokenStateResolver(find, placeholders, getType)` takes the predicate **injected**, not imported:
`mzta-editor-highlight.js` is loaded by every editor page, and importing `mzta-placeholders.js` there
would pull its whole dependency chain along.

**Tooltips in edit mode go on the textarea, not on the chip.** The chips carry a `title`, but they live
in the mirror, which is `pointer-events: none` — and must stay that way, since it sits under the textarea
and would otherwise swallow clicks, selection and the caret. The browser therefore never hovers a chip
and the native tooltip never fires. `attachEditorHighlight()` closes that gap with a `mousemove` handler
that finds the chip under the pointer and copies its `title` onto the **textarea**, removing it again on
`mouseleave`. The lookup is **geometric**, testing the chips' own client rects: `elementsFromPoint()`
does *not* work here, because it skips `pointer-events: none` subtrees entirely rather than seeing
through them, so it never returns a chip at all. Use `getClientRects()` (plural), not
`getBoundingClientRect()` — a chip wrapped across two lines has one rect per line fragment, and its
single bounding box would spuriously cover the whole gap between them. Both the rects and `clientX/Y`
are viewport coordinates, so the mirror's scroll offset needs no correction.
`render()` also drops it, because a repaint replaces the chips and the stored title may describe a token
that no longer exists; the next `mousemove` re-reads it. Read mode needs none of this — there the chips
are the hovered elements, which is why `.ph_chip_invalid_read` can simply set `cursor: help`.

**The token being typed is never flagged.** Typing `{%mail_su` would otherwise flash a warning on
every keystroke. The exemption covers only an **open** token (no closing `%}` yet) with the caret inside
it: a complete token is judged as soon as it is closed, so an unknown `{%no_such_ph%}` is red even with
the caret inside it. `chip()` reads `textarea.selectionStart/End` live rather than taking an offset argument,
because the ordinary repaint path (`refresh()`, on every `input`) passes none.

**Re-validation on type change.** Validity depends on the prompt type, and the mirror caches its render,
so `attachHighlightWithValidation()` on the Data Placeholders table page adds a `change` listener to the
row's `.type_output` (or `#selectTypeNew` in the add-form) that calls `refresh()`. There was no listener on
those selectors before — the autocomplete reads the type lazily per keystroke and never needed one.
The Custom Prompts page has a single detail editor, so it attaches the mirror once, installs the resolver
once with a getter on `#detail_type`, and refreshes on that select's `change`; neither pitfall below can
arise there. The six settings pages pass a constant type `1`, matching the `type_value` they give the
autocomplete.

Two details of the table-page function are load-bearing, and getting either wrong makes the **amber tier silently
unreachable** — every wrong-type token renders as a valid chip:

1. **The resolver is re-installed on every call**, not only when the handle is new. `attachEditorHighlight()`
   is idempotent and returns the handle from the previous entry into edit mode, and the resolver that handle
   carries closed over the `typeSelect` found *at that time*. If the select was not reachable then, the
   captured `getType` is `null` — and `makeTokenStateResolver` skips type filtering entirely when
   `getType()` yields `null`/`undefined`, permanently. Re-installing also repaints (`setTokenStateResolver()`
   calls `render()`), which is what picks up a type edited since the row was last open.
2. **The `change` listener must not close over the textarea.** `#selectTypeNew` is a single shared element
   and a row's `.type_output` outlives any one entry into edit mode, so a captured `textarea` can be the
   wrong one — or detached — by the time the event fires. The listener instead resolves the editors from
   the select itself: `sel.closest('tr')` as the scope (the add-form lives inside a `<tr>` of `#formNew`,
   so this isolates it from the list rows just as well) and `refresh()` on every attached mirror in it.

**A placeholder with no `type` counts as type `0`.** `findPlaceholder()` normalises a missing, null or
blank `type` on the *placeholder* to `'0'` ("always") rather than treating it as a mismatch: a value
that states no context requirement is usable in every context, so rejecting it in every prompt except
a type-0 one would be arbitrary.

This is **not** a workaround for the Data Placeholders page. Contrary to what this file claimed before,
custom data placeholders **do** carry a type: the page has an "add to menu" selector (`#selectTypeNew`
in the add-form, `.type_output` per row), `type` is in the List.js `valueNames`, and `saveAll()` passes
it straight through — `setCustomPlaceholders()` does not assign it precisely because it arrives from the
form already set, and has since the feature's first commit (`1b5dea92`). The normalisation guards the
paths that bypass that form instead: `prepareCustomDataPHsForImport()` copies whatever keys the imported
JSON happens to carry and never fills in `type`, and storage can be hand-edited.

**Validation list vs suggestion list.** The six settings pages filter `additional_text` out of their
*suggestions* but validate against the **unfiltered** list: it is a real placeholder they simply do not
offer, and flagging it would be wrong. The Data Placeholders page is the opposite — its built-ins-only
restriction is semantic, so the same filtered list drives both.

**Colours.** Two triples, one per tier: amber `--ed-warn-bg/-fg/-border` and red
`--ed-err-bg/-fg/-border`, fed from `--warn-*` / `--err-*` on the two table pages and `--warnChip*` /
`--errChip*` in `mzta-design.css`. All six chip tokens are opaque on purpose: `--warnBg`/`--warnBorder`
are 7%/28% alpha washes for large disclaimer panels and are invisible at chip size — the same trap as
`--accentLight`. Red gets its own triple rather than reusing `--del-*` (which means the *delete* action)
or `--jsonError` (a bare text colour with no background/border pair). The shared file's fallbacks stay
inert (`transparent`/`inherit`), so a page that defines `--ed-warn-*` but forgets `--ed-err-*` renders a
red chip **unstyled** rather than misaligned — add both or neither. Tooltips use
`editor_placeholder_missing` / `editor_placeholder_wrong_type` / `editor_placeholder_partial_type` /
`editor_placeholder_unterminated` (English only). The old conflated `editor_placeholder_unknown` key was **retired**, not narrowed: its 7
Weblate translations carried the "or not available for this prompt type" clause, which would have been
actively wrong on a chip that now means only "does not exist", and Weblate would never have flagged it
because the source string was unchanged.

Known quirks (documented, not currently fixed): a prompt of type `0` sees *only* type-0 placeholders
in the *autocomplete*, hiding type-1 and type-2 ones (the highlighter now warns rather than hides — see
the matrix above); and `getPlaceholders(true)` returns the list
unsorted, so the dropdown is in declaration order rather than alphabetical.

## Custom Placeholders

Users can define their own placeholders via `pages/customdataplaceholders/`. Custom placeholders:
- Have `is_default: "0"` and `is_dynamic: "0"` (a custom placeholder never takes a parameter)
- Have an `id` that always carries the **`thunderai_custom_` prefix** (`placeholdersUtils.customPrefix`),
  so the token is `{%thunderai_custom_<name>%}` and can never collide with a built-in id. The page
  shows and edits the id **without** it (the prefix is a fixed label before the field,
  `stripCustomDataPH_ID_Prefix()`); `setCustomPlaceholders()`, the one writer, adds it with
  `validateCustomDataPH_ID()`, only when it is missing (idempotent: an id already prefixed is kept as
  is), and forces `is_default` / `is_dynamic` to `"0"`. `prepareCustomDataPHsForImport()` gives an
  imported id the prefix **before** merging it with the stored ones, so a hand-written file with
  `"id": "sig"` updates `thunderai_custom_sig` instead of adding a duplicate; an entry with no usable
  id (missing, blank, not a string) is skipped. Only prefixed tokens are custom: they are what
  `hasCustomPlaceholder()` detects and `replaceCustomPlaceholders()` expands.
- Have a `text` property containing the replacement value
- Are stored in `browser.storage.local`
- Are merged with default placeholders at runtime before prompt processing
- Can be **disabled** (`enabled: 0`, the page's checkbox). A disabled custom placeholder is treated
  as if it did not exist: it is not offered by the autocomplete (`getPlaceholders(true)`), the editor
  flags its token as missing, and `replaceCustomPlaceholders()` does **not** expand it — the token is
  left in the prompt as written. Both use the same rule, `enabled != 0` (a missing `enabled` counts as
  enabled).

## Placeholder Resolution Order

1. Built-in placeholders are defined in `js/mzta-placeholders.js`
2. Custom placeholders are loaded from storage (expanded first, by `replaceCustomPlaceholders()`).
   Where depends on the path: a menu action expands them into the prompt it holds before any other
   check (so a built-in token inside a custom placeholder's text is seen by those checks too);
   `preparePrompt()` expands whatever is left for its other callers; `buildTranslationPrompt()`
   expands them itself. Any write of `_custom_placeholder` rebuilds the menus (`MENU_RELEVANT_KEYS`),
   so a changed text takes effect at once (see [02-prompts.md](02-prompts.md), *How the final
   prompt is built*)
3. At runtime the calling path gathers the email data and hands it to
   `getPlaceholdersValues()`, which is **demand-driven**: only tokens actually present in the
   prompt get resolved
4. `replacePlaceholders()` substitutes each `{%id%}` token, looking the id up in
   `defaultPlaceholders`
5. If a value cannot be resolved, `default_value` is used when the
   `placeholders_use_default_value` pref is on; otherwise the raw token is left in place

**Who supplies the values.** Coverage is uneven, and a placeholder is only as available as its
source field on the path in question:

| Path | Site | Supplies |
|---|---|---|
| Interactive menu (reader, message list, popup, calendar event, task) | `js/mzta-menus.js` → `preparePrompt` | everything — the only site passing selection/typed/quoted/tags |
| Spam filter | `mzta-background.js` → `preparePrompt` | `body_text`, `subject_text`, `msg_text` |
| Auto add-tags (batch loop) | `mzta-background.js` → `preparePrompt` | the same plus `tags_full_list` |
| Summarize, per-mail template | `js/mzta-utils-prompt.js` → `preparePrompt` | `body_text`, `subject_text`, `msg_text` |
| Summarize, header + separator prompts | `js/mzta-utils-prompt.js` → `preparePrompt` | only `curr_prompt`/`chatgpt_lang` — every mail placeholder resolves empty |
| Translation (popup and context menu included: `prompt_translate_this` never reaches `preparePrompt`) | `js/mzta-utils-prompt.js` → `getPlaceholdersValues` directly | `msg_text`, `mail_subject`, `ext_integration_data.header_message_id` (the QNote placeholders), and `body_text` read as in Summarize, only when `{%mail_text_body%}` or `{%mail_text_body_or_selected%}` is in the prompt (no selection: the latter is the body) |
| `additional_text` late fill | `api_webchat/controller.js` → `replacePlaceholders` | the deferred half of `skip_additional_text: true` |

**The tag lists are the exception: no path leaves them empty.** When the caller supplies no
`tags_full_list` pair, `getPlaceholdersValues()` reads it with `getTagsList()` — once per call, and
only when `{%tags_full_list%}` or `{%tags_current_email%}` is in the prompt (`messagesTagsList` is a
mandatory permission). A failed read leaves `{%tags_full_list%}` empty and `{%tags_current_email%}`
with the raw keys.

## Adding a New Built-in Placeholder

1. Add the object to the `defaultPlaceholders` array in `js/mzta-placeholders.js`
2. Add the `name` i18n key to `_locales/en/messages.json` as `placeholder_<id>` (or choose a descriptive key)
3. Add a `case` arm to `getPlaceholdersValues()` in `js/mzta-placeholders.js`

Three things bite when adding one:

- **The array entry is mandatory.** `replacePlaceholders()` looks the id up in
  `defaultPlaceholders` and returns the raw token when it is absent — so a value produced by
  `getPlaceholdersValues()` with no matching entry is silently dropped.
- **A value that is only in `getPlaceholdersValues()`' argument list is not enough.** The
  function has two call sites, but one of them is `preparePrompt()`, whose own six callers
  feed it with *uneven* coverage (see the table under *Placeholder Resolution Order*): only
  `js/mzta-menus.js` passes selection/typed/quoted/tags, and `buildTranslationPrompt()` —
  the direct call — passes only `msg_text`, `mail_subject` and, on demand, `body_text`. Check the
  paths your placeholder needs.
- **`type: 1` means "reading", not "background".** The reader and the message list are reading
  contexts served by the content-script scraper in `js/mzta-menus.js`, which has no access to the
  message's parts. A placeholder that needs part or header data must fetch it there itself —
  guarded on `hasPlaceholder()` so prompts that do not use it pay nothing. See
  *`mail_text_body` vs `mail_plain_text_part`*.

- **An empty string cannot be expressed.** `replacePlaceholders()`' `||` chain treats `''` as
  unresolved and falls through to `default_value` or the literal token. `{%empty%}` is
  special-cased to `''`, and `additional_text` and the QNote placeholders carry `empty_is_value: "1"`;
  a new placeholder that must be able to resolve to nothing needs the same flag.
- **Escape `\s` as `\\s` in the two template-string regexes.** `hasPlaceholder()` and
  `hasCustomPlaceholder()` build their pattern with `` new RegExp(`{%\\s*${placeholder}…`) ``. The
  doubled backslash is required: in a template string a single `\s` is eaten, leaving the pattern
  `{%s*<id>`, which matches `{%id%}` only by accident (`s*` = zero `s`) and misses the spaced form
  `{% id %}` entirely — while `extractPlaceholders()`/`replacePlaceholders()` use a correct
  `/{%\s*(.*?)\s*%}/` literal and *do* accept spaces. That mismatch let a guard substitute a token
  whose value was never gathered (fixed for all four call sites: the `mail_plain_text_part` fetch
  in `js/mzta-menus.js`, `mail_typed_text` ×2, and `additional_text`).

## Mail links

`{%mail_links%}` gives the targets of the message's links, which the text placeholders lose: a text
`https://www.paypal.com` pointing to another domain is one of the strongest phishing signals [#1072].

```json
[{"text":"https://www.paypal.com","url":"https://suspicious-domain.example/login"},
 {"text":"Unsubscribe","url":"https://tracking.example/u?id=123","hidden":true},
 {"omitted":12}]
```

**Privacy.** The full addresses are sent to the AI provider, and they often carry personal tokens,
tracking parameters or meeting passwords (Zoom's `pwd=`). So **no shipped prompt uses it**: only
users who add it to their own prompt send these addresses. It is not in `contentPlaceholders` of
`SPECIAL_PROMPT_TEXT_CONTRACT` either: a list of links is not the message.

**Source.** The full HTML body, whatever length limit the prompt puts on another placeholder, so a
link at the end of a long message is kept. With a selection, the links it touches: the menu action
asks the content script (`getSelectedLinks`, only when the token is in the prompt), because
`getSelectedHtml` clones a selection made inside a link's text without its `<a>`. A selection
touching no link gives `[]`, not the links of the body; a blank one (a space, an empty paragraph) is
no selection. As for the `_or_selected` placeholders, a compose prompt that holds
`{%mail_typed_text%}` and runs without a selection works on the typed text.
Clipboard text gives `[]` (`msg_text.from_clipboard`): the HTML in hand is the mail on screen. So
does a message with no HTML part, except in the message display, where Thunderbird itself turns the
addresses of a plain text mail into links, and for HTML source written in the text part, which
`getMailInlineTextParts()` does not escape.

**Entries.** `mztaFindLinks()` and `mztaDescribeLink()` (`js/lib/mzta-html-lines.js`) read the links
on both paths, `mailLinksFromDescriptions()` (`js/mzta-utils.js`) builds the entries:

- `<a href>` and `<area href>` with an HTTP/HTTPS target. `mailto:`, `#anchor` and empty targets are
  skipped, and so is a relative one, unless the mail has a `<base href>`: Thunderbird honors it, so the
  link does lead there, and the resolved address is listed. The `<base>` sits in the mail's `<head>`,
  which no HTML value keeps, so its address travels apart, in `msg_text.base_href`
  (`getMailInlineTextParts()` on the automatic paths, `getSelectedLinks` in a menu action).
- `url` is the address as the browser reads it (`URL.href`), never cut: a homograph domain shows as
  `xn--…`. Whatever `new URL()` makes an HTTP/HTTPS address of is kept, since the odd spellings are
  phishing signals too: credentials before the host (`https://paypal.com@evil.example/`), backslashes,
  whitespace, `https:/host`.
- `text` is what the reader sees: on one line, whitespace collapsed, the hidden parts of the label left
  out, cut to 100 characters with `truncateText()`. A link showing only an image takes the image's
  `alt`.
- `hidden: true` marks a link that is hidden, or inside a hidden element, by the rule of the text side
  (`mztaIsHiddenElement()`: the `hidden` attribute, inline `display:none` / `visibility:hidden`; no CSS
  class rule), or whose whole text is hidden, even next to an image with no `alt`. Its `text` is then
  the whole label. It is kept because hiding a link is a spam signal.
- Links inside ThunderAI's own panels are left out.
- A text/url pair is listed once, in document order, and marked hidden only if every copy of it is.
  Pairs are compared before the text is cut (on its first 10,000 characters), so a misleading second
  label of the same address is kept even when it starts like the first.
- **Limit.** The first 30 entries, or the first N of `{%mail_links:N%}`; an N that is not a positive
  integer falls back to 30. When more were found, `{"omitted": n}` is added as the last entry: a sender
  can put harmless links before the real one, and the model must know that the list is not whole. It
  counts the entries left out, after the duplicates are removed, and does not count in the limit.
  Entries are dropped whole, so the value is always valid JSON.

## Native calendar categories

`{%calendar_categories%}` is a type-0 built-in offered by autocomplete, used by the shipped calendar
event prompt. In a calendar event prompt its presence is also the switch that asks for categories
(`calendarCategoriesAsked()`). Its value is
`JSON.stringify()` of the category names Sparks advertises. The calendar event action asks Sparks
once per extraction and passes the answer in `msg_text.calendar_capabilities`; elsewhere the
placeholder calls `getSparksCapabilities()` itself, only when present. Multiple occurrences,
including spaced forms, share a single read per resolution. Unavailable or invalid capabilities
become `[]`, even when placeholder default substitution is off. The value is read at send time, not
stored in a prompt or preference, and no native category is created or renamed. See
[02-prompts.md](02-prompts.md#calendar-event-native-categories).
