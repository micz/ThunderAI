# Tests: API integrations (provider clients, retry, workers)

Level-1 tests of what ThunderAI sends to the AI providers and what it makes of their answers: request
construction, response and stream parsing, the error contract, automatic retry, token usage, and the
message protocol of the six model workers. The contract is
[`claude-spec/04-api-integrations.md`](../../claude-spec/04-api-integrations.md), as everywhere in the
suite: each test file names the spec 04 sections it covers in its opening comment.

The modules under test are everything in `js/api/` and `js/workers/`, the address rules of
`js/mzta-endpoint-policy.js`, the stored redirects of `js/mzta-endpoint-redirects.js`, plus the `mzta_specialCommand`
half of "Configuration Validation" (`js/mzta-special-commands.js`) and `supportsUsageData()` of
`js/mzta-utils.js`. How to run the suite, the two levels, the mock and the known-issue mechanism are in
the general [`tests/README.md`](../README.md). Paths below are relative to `tests/`.

Everything here runs with **no managed policy**. Policy-supplied keys, locked providers and the policy
branches of "Per-feature provider override" are spec 08b, covered by the managed area
([`managed/README.md`](../managed/README.md)).

## Running

```sh
node --test "tests/api/*.test.mjs"     # this area only, from the repository root
```

Level 1 only (after `npm ci`, see [`../README.md`](../README.md)): no jsdom, **no network and no real waiting**. The area has **no
plugin**: the fetch model and the worker realm live in the area (a plugin is loaded into every context,
the managed area's DOM pages included, and would change what they detect).

## Layout

```
tests/
├── helpers/known-issues/api.mjs   the known issues, their shape (validateKnown()), and caseTests()
├── fixtures/api/
│   ├── <provider>.json            documented provider inputs, one entry each with its `source`
│   └── captured/*.txt             real captures (Thunderbird debug console), trimmed to the worker lines
└── api/
    ├── harness.mjs                areaFile(): fetch model + caseTests + console capture; fakeTime(), drive()
    ├── fetch-model.mjs            the scripted global fetch (see below)
    ├── worker-realm.mjs           the Web Worker realm: loadWorker(), startTurn(), shape()
    ├── wire.mjs                   responses and streams (SSE, NDJSON, manual), fixture and capture readers
    ├── idle-cases.mjs             the stream idle timeout cases, declared by every -errors file
    └── NN-*.test.mjs              the tests (table below)
```

Helper modules have no `.test.mjs` suffix, so the level-1 glob never runs them.

| File | Spec 04 section(s) |
|---|---|
| `01-api-utils` | "Extra body data" (`parseExtraBody()`, worker-safe), "Extra headers" (`parseExtraHeaders()`, `extraHeaderProblem()`, `mergeHeaders()`, `isCredentialHeader()`) |
| `02-anthropic-capabilities` | "Anthropic / Claude": capability table, boundary-aware matching, fallback |
| `03-openai-capabilities` | "OpenAI API": capability table, prefix matching, permissive fallback |
| `04-openai-comp-configs` | "OpenAI-Compatible": the presets, no per-preset extra body |
| `05-usage-data` | "Token usage data", "Per-provider support" (every `extractUsage()`) |
| `06-usage-support-by-type` | "Per-provider support": `supportsUsageData(connection_type)` agrees with the modules |
| `07-retry-helpers` | "Automatic Retry Handling": constants, `parseRetryAfter()`, `classifyRateLimitBody()`; "Logging": `extractErrorMessage()` |
| `08-idle-timer` | "Stream idle timeout": `js/api/api-idle-timer.js` alone (`resolveIdleTimeoutMs()`, the timer, the idle and Stop abort reasons, the user text) |
| `09-endpoint-policy` | "Custom endpoint policy": the pure rules of `js/mzta-endpoint-policy.js` (schemes, `ws:` / `ftp:` refused, credentials, loopback, a remote `http:` refused with nothing able to approve it, `upgradeInsecureEndpoint()`, credential masking) |
| `10-fetch-with-retry` | "Automatic Retry Handling": `fetchWithRetry()` whole (the retried body read only with debug on, the 5 s limit of that read and of the 429 inspection, a user abort during a body read), "Logging" |
| `11-redirects` | "Redirects": redirects followed everywhere; with `onRedirect` (Ollama, OpenAI Comp) the outcome reported, a followed redirect ending in an error failed at once, the one 2 s redirect check after a network failure (not after a timeout or an abort); `fetchDirect()`; `redirect_info` and `is_redirect` on the two classes, none of it on OpenAI, Claude and Gemini |
| `12-endpoint-guard` | "Custom endpoint policy": the Ollama, OpenAI Comp and Open Responses classes refuse an unusable endpoint, a remote `http:` one included, before `fetch()`, whatever `approved_insecure_origins` an older caller passes (constructor or worker init); loopback `http:` and the upgraded `https:` server are used; "Redirects": the Ollama worker's redirect text and its `endpoint_redirect` message |
| `13-endpoint-redirects` | "Redirects": the stored redirects of `js/mzta-endpoint-redirects.js` (destination: another server's origin, or the new base on the same server whatever the endpoint; a GET never replacing a failure nor a POST success; write only on change, removal on a direct success or a field change, no credentials) |
| `14-openai-comp-content` | "OpenAI-Compatible" [#1044]: `normalizeChatContent()` (string, thinking-only, mixed, text-only, unknown chunk, `null`), `findErrorMessage()` / `extractErrorMessage()` (each error shape, the raw-body fallback), `isStreamErrorFrame()`, `filterChatModels()` |
| `15-open-responses-configs` | "Open Responses": the presets (custom, Perplexity, OpenRouter, Ollama, LM Studio) and their documented `/v1/responses` endpoints |
| `20-anthropic-request` | "Anthropic / Claude": request body construction |
| `21-anthropic-400-retry` | "Anthropic / Claude": one-shot retry on a 400 (its clone read within 5 s, a user abort during it), 400 error hints |
| `22-gemini-request` | "Google Gemini" (the key in `x-goog-api-key`, never in the URL), "Extra body data" (two-level merge), includeThoughts |
| `23-ollama-request` | "Ollama": think levels, keep_alive, options, Bearer on every endpoint; 300 s timeout |
| `24-openai-comp-request` | "OpenAI-Compatible", "Extra body data", "Extra headers" (models and chat requests), stream_options, `reasoning_effort` (the extra body wins); 300 s timeout |
| `25-openai-responses-request` | "OpenAI API": reasoning, text, sampling, limits, pass-through, extra-body gating |
| `26-client-error-contract` | "Error contract between js/api/* and workers" (the classes); fetchModels through the retry; "`fetchModels()` and `fetchVersion()`" (an HTTP error with its `status` / `statusText`; a `200` with no model list or no Ollama version is an exception; OpenAI Comp's empty list, Ollama's `/api/tags` object) |
| `27-config-validation` | "Configuration Validation" (with the custom endpoint check: a remote `http:` host a config error whatever an old approval list says, no question asked, no approval list in the init), "Web Worker Pattern" (module worker per provider) |
| `28-open-responses-request` | "Open Responses", "Extra body data", "Extra headers": only spec fields, instructions, sampling, max_output_tokens, reasoning (the extra body wins), stateless vs store, models list; 300 s timeout |
| `29-open-responses-core` | "Shared Responses core" (`js/api/responses-core.js`), and the Open Responses connection test (`testResponse()`: a non-streamed `POST /responses`) |
| `30`/`31-worker-anthropic-*` | "Web Worker Pattern", "Thinking output…", "Per-provider support", "Wiring in the workers", "Emitting to the chat window", "Workers and UI", "Error contract…" |
| `32`/`33-worker-gemini-*` | the same, Gemini (turn 1 replays the capture) |
| `34`/`35-worker-ollama-*` | the same, Ollama (system prompt once; turn 1 replays the capture) |
| `36`/`37-worker-openai-comp-*` | the same, OpenAI-compatible (reasoning field priority, no-usage servers, Mistral's chunked content and whole-message frames, the error message shapes, an error frame mid-stream) |
| `38`/`39-worker-openai-responses-*` | the same, OpenAI Responses (turn 1 replays the capture; reasoning item fallback; store off: the whole history) |
| `40-worker-openai-responses-store` | "OpenAI API", "Chaining turns (`chatgpt_store`)": store on, previous_response_id |
| `41`/`42-worker-open-responses-*` | the same, Open Responses (raw reasoning deltas, the reasoning item fallback, unknown and provider events and items ignored, Perplexity's search_results, `[DONE]` or not; `response.failed` in both shapes, `response.incomplete`, the `error` event, redirects, a refused endpoint) |
| `43-worker-open-responses-store` | "Open Responses": store on, previous_response_id of the last completed response, a failed turn not chained, a stopped turn unchaining |
| `99-harness-known-issues` | the known-issue shape |
| `99-harness-fetch-model` | the fetch model (including an abort after the `Response`) and the realm themselves |

Each worker has two files, because a worker module is a singleton: `-stream` runs the successful turns
with debug **on** and the usage display **on** (and checks the key never reaches the console); `-errors`
runs the failure paths with the usage display **off** (and checks nothing is emitted then). Every `-errors`
file also stops a turn while the body of a retried 429 is being read (`abort-during-body-read`): the
worker posts `requestAborted` and no `newRetryAttempt`, and the next turn (`after-abort`) does not resend
the message. It also reads an HTTP error whose body never arrives (`error-body-stalled`: the error
after 5 s, with the `statusText` as detail) and stops a turn during that read (`stop-during-error-body`:
`requestAborted`, no `error`).
Every `-errors` file also declares the stream idle timeout cases of `api/idle-cases.mjs` (spec 04 "Stream
idle timeout", the default 120 s on mock timers): `idle-timeout` (one `error` after 120 s of silence once
streaming, the request aborted with the `IdleTimeoutError` reason, no retry), `idle-keepalive` (the
provider's keep-alive, a ping event, an SSE comment or an empty line, keeps the stream open) and
`idle-cleared` (a completed turn leaves no timer behind). After `history-after-errors` (which wants no
partial answer of a failed turn), `idleStopCase()` adds `idle-stop-during-stall`: a Stop during the stall
ends the turn at once, with no timer and no further data (`tokensDone`, no `error`, the request aborted
with the `StopError` reason), keeps the partial answer in the history the next turn sends, leaves no timer
behind, and does not stop the next turn. `stop-mid-stream` checks the same while tokens arrive: the
turn closes without any chunk pushed after the Stop.

## The fetch model

`installFetchModel()` (`api/fetch-model.mjs`) replaces the global `fetch`, which `fetchWithRetry()`
and the direct probes call at call time. A test scripts the calls it expects, **in order**:

```js
const { k, net } = areaFile('20-anthropic-request');
k.test('case-id', 'what spec 04 says', async () => {
    net.expect({ method: 'POST', url: 'https://api.anthropic.com/v1/messages' },
               () => jsonResponse(body, { status: 400, statusText: 'Bad Request' }));
    net.expect(/:streamGenerateContent\?/, () => streamResponse(chunks));   // a RegExp, or a predicate
    net.expect(url, NET.networkError());   // a rejected fetch (Firefox's TypeError)
    net.expect(url, NET.hang);             // never answers; rejects with the reason once aborted
    ...
    net.calls[0].json();                   // the recorded request: url, method, headers (lower-cased), body, redirect, credentials, signal, t
});
```

A call is matched against the **head** of the script only and consumes it; the answer is a function
returning a fresh `Response` (bodies are single-use). **A call nothing was scripted for is recorded as a
violation, then rejected with an `UnscriptedFetchError` naming the URL.** Recording comes first because
the clients catch fetch failures, and `fetchWithRetry()` even retries them after a backoff. Every
`k.test()` runs inside `net.guard()`, which fails the test **at once** on a violation (it does not wait
for a retry) and, at the end, if a violation was swallowed or a scripted answer was never consumed. Like
the real fetch, an already aborted signal rejects with its reason, and **an abort after the `Response`
was returned errors its body** with the reason: a pending `text()` or `reader.read()` rejects, and the
scripted stream is cancelled (a body already read to the end is unaffected). The model hands the
scripted `Response` over with its body piped through a stream the signal can error, same status,
statusText and headers. So a test of an abort during a body read passes because of the abort, never
because of a timeout racing it.

Responses are built with Node's own `Response`, `Headers`, `ReadableStream` and `TextEncoder`
(`api/wire.mjs`): `jsonResponse()`, `textResponse()`, `streamResponse(chunks, {errorAfter})` (the
chunks exactly as they should arrive, `errorAfter` to cut the connection), `manualStream({status, statusText})`
(the test pushes chunks and decides when a `reader.read()` resolves: a user stop, a slow body, a body
that never ends), `sse()`,
`ndjson()`, `cutAt()`.

## Time

Retry backoff, `Retry-After` and per-attempt timeouts run on node:test's **mock timers**: `fakeTime(t)`
mocks `setTimeout` and `Date` for that test only (`t.mock`, restored when it ends) and pins
`Math.random` (the jitter). `drive(promise, timers)` lets the microtasks run, fires the next timer and
repeats until the promise settles. `setImmediate` stays real, so `drive()`, `until()` and `flush()` can
turn the event loop. Level 1 has no harness of its own counting pending timers (that is the DOM
harness's `settle()`), and node:test's own per-test timeout is unaffected by `t.mock.timers`. A test
that does not call `fakeTime()` never reaches a backoff: it scripts no retryable failure, or passes
`maxRetries: 0`. The abort tests of `10` (`abort-during-*`) put the test on mock timers but never fire one: they
turn the event loop, abort, and the request must settle on the abort alone. The 5 s body read limit
is reached only where a test fires it on purpose (`debug-on-body-timeout`, `429-body-timeout-*`).

## The worker realm

`api/worker-realm.mjs` runs ThunderAI's Web Workers (`js/workers/*`) **in-process**, in a realm shaped
like a module worker's (not to be confused with `helpers/core/worker.mjs`, which runs an extension
context in a Node worker *thread*):

- `self` is the global object; the workers assign `self.onmessage`, and `send(data)` calls it;
- `postMessage` is the **global** function the workers call, a spy that records every message
  (structured-cloned) in `posted`;
- `fetch` is the fetch model;
- **there is no `browser` and no `messenger` global**: a Web Worker has no WebExtension API, so any
  access fails the test with a ReferenceError. `loadWorker()` refuses to start if either exists, and
  each worker file ends with `assertNoBrowser()`. No worker file installs the core browser mock.

One file is one worker instance, its tests are the turns of one chat window, in order. `startTurn(w,
text)` posts a `chatMessage` without awaiting it (for a Stop mid-stream); `shape(messages)` reduces a
turn to `[type, the field that matters]` and leaves `messageSent` out (spec 04 does not fix its place).

## Fixtures

**Inputs come from the providers, expectations from the spec.**

- **Captured** (`fixtures/api/captured/*.txt`, read by `capturedLines()` / `capturedEntry()`): three
  real exchanges logged by ThunderAI 5.1.0 with debug on, 2026-10-06, trimmed to the model worker's own
  entries (a `#` header says what each is). Gemini: a 503 with its body, retried, then the SSE stream;
  Ollama: a thinking stream ending with a final chunk without `eval_duration` (a cloud model); OpenAI
  Responses: a stream without reasoning. They are preferred wherever they cover the case.
- **Documented** (`fixtures/api/<provider>.json`): every entry carries a `source`, the provider
  documentation page whose wire format it follows. Values (ids, texts, counts) are illustrative; no field
  a provider does not send was added. One entry is marked as taken from spec 04 itself rather than the
  provider's docs (Anthropic's `enforced_spend_limit_reached` body). Every API key is an obvious fake.
- **Expected values** are written by hand in the tests, from spec 04, and the comment next to a
  computed number shows the arithmetic. None was produced by running the code. Where spec 04 does not
  determine a value, it is not asserted, and it is listed below.

## Known issues: TODO tests

The general rule is in [`tests/README.md`](../README.md#known-issues-todo-tests). Every test of the area
is declared with `caseTests(file).test(caseId, name, fn)` (through `areaFile()` in most files), so a known
issue names exactly one test:

```js
KNOWN = { '<file stem>': { '<case id>': REASONS.<name> } }
// a reason:  spec 04 "<section>" [<provider>]: <what the spec says>; <what the code does>
```

`<provider>` is one of `anthropic`, `google_gemini`, `ollama`, `open_responses`, `openai_comp`, `openai_responses`, or
`shared` (code every provider runs). `validateKnown()` (run by `99-harness-known-issues`) refuses a file
that is not in `tests/api/`, a case id that is not a plain slug, a malformed reason, an unknown provider
and a reason not in `REASONS`; an unused reason fails too. Each file ends with `k.coverage()`.

Today: none. The three known issues of the first run were fixed in the code, and spec 04 was
aligned where it contradicted itself:

- `27-config-validation` `before-worker-created`: `mzta_specialCommand` now creates its Worker in
  `initWorker()`, after the validation (spec 04 "Worker Lifecycle & Timeout" said "in its
  constructor", against "Configuration Validation");
- `35-worker-ollama-errors` `http-404-string-error`: the Ollama worker reads the string `error` of
  Ollama's error body;
- `38-worker-openai-responses-stream` `turn2-history`: with `chatgpt_store` off the Responses worker
  sends the whole history (spec 04 "Chaining turns (`chatgpt_store`)", tested on both sides by `38`
  and `40`).

## What is not covered

- **ChatGPT Web** (`js/mzta-chatgpt.js` and its loader): a content script driving the provider's page.
- **The chat window** (`api_webchat/`): rendering of thinking (block, live indicator), the usage chip
  and popover, the retry countdown, font zoom, the context-window lookup. DOM, and not in this area.
- **The settings UI** of spec 04 (capability notes, the Ollama/Claude selects, `checkJsonField()`,
  `checkAnthropicThinkingBudget()`): `pages/_lib/connection-ui.js`, DOM.
- **"Optional Permissions"**: manifest and runtime permission requests.
- **The rest of `mzta_specialCommand`**: `sendPrompt()`, its timeout, `dispose()`, the copy of
  `rateLimited` / `retryAfterMs` onto the rejected error, thinking stripping. Covered by the background
  area (`background/10-special-command`, with a scripted Worker); here only "Configuration Validation"
  and the worker file and type.
- **Batch cancellation** (`js/mzta-batch-controller.js`, `processEmails()`): covered by the background
  area (`background/02-batch-controller`, `28-batch-stop`, `29-rate-limit`). Here only the worker side of
  a stop (`stop` before and during streaming).
- **The managed branches** (spec 08b): policy keys, locked providers, enforced per-feature connections.
- **`fetchModelInfo()` of Gemini and Claude**, and the shape of a successful `fetchModels()` result
  beyond its list: spec 04 says they go through `fetchWithRetry()` and that a success carries the list
  ("`fetchModels()` and `fetchVersion()`"), which `26` checks.
- **Anything requiring a live provider.** For the stream idle timeout and a Stop during a stall,
  the manual check in Thunderbird uses the stall server in
  [`../_stall_server/`](../_stall_server/README.md), a local OpenAI-compatible and Ollama server
  that stalls after a few tokens: the idle cases here prove the worker's logic, not that Firefox
  fails the pending read when the request is aborted after the headers.

## Under-specified

Spec 04 leaves these open, or the tests found them and spec 04 has no sentence to test them against. They
are not asserted (or only the part the spec fixes is), and they are input for spec 04:

1. **`messageSent`**: every worker posts it after `fetchResponse()` returns, before any token. Spec 04
   never names it, nor its place in the protocol.
2. **The provider and model values of a usage object**, and whether "`createUsageData()` defaults every
   absent key to `null`" includes `provider` (the code defaults it to `''`).
3. **`parseRetryAfter()` beyond the two valid forms**: the default cap of the function, decimals
   (`"1.5"` is accepted as 1500 ms, not in RFC 9110), and V8's lenient `Date.parse()`, which reads
   `"-5"` as a date in 2001, so such a header becomes a wait of 0.
4. **The cut of `extractErrorMessage()`**: "cut at 500 characters". The code appends `...`.
5. **The joint of `describeAnthropicError()`** (hint, space, detail) and the form of `errorDetail` in the
   worker's error text (the code puts `JSON.stringify(body)`).
6. *(resolved: spec 04 "Failures in the middle of the stream" now covers Claude's `event: error`, the Ollama
   error line, `response.failed` and a connection cut while reading, for every worker: one `error`, no
   `tokensDone`; the `-errors` files test them.)*
7. *(resolved: the Ollama error line now gives the server's message, spec 04 "Failures in the middle of
   the stream"; `35` tests it.)*
8. *(resolved: spec 04 "Workers and UI" now says a failed request removes the unanswered message and
   drops the partial answer, like an abort; `history-after-errors` in every `-errors` file, and `40`
   for the Responses chain.)*
9. *(resolved: spec 04 "Workers and UI" now says a Stop once streaming aborts the pending read with the
   `StopError` reason, so a chunk not yet read is never processed (#999); `stop-mid-stream` and
   `idle-stop-during-stall` in every `-errors` file.)*
10. *(resolved: spec 04 "Reading the stream" now requires `decode(chunk, { stream: true })`; `utf8-split`
    in every `-stream` file.)*
11. *(resolved: spec 04 "Worker Lifecycle & Timeout" now says what `initWorker()` sends; `27` tests it.)*
12. **Debug logging beyond URLs, headers and `config`**: with debug on the workers log every stream line
    and the full answer and reasoning. Spec 04 only forbids the URL, headers and `config`, which the
    tests check (no key, no Gemini URL in the console).
13. *(resolved: spec 04 "OpenAI API" now describes how the Responses worker chains turns, "Chaining
    turns (`chatgpt_store`)"; `38` and `40` test both cases.)*
14. **Configuration Validation**: the message of the thrown error.
