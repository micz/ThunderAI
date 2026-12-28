# Tests: the one-time storage migrations

Level-1 tests of the migrations that run at every background start, and above all of **the startup
sequence as a whole**. These migrations run once, on the real data of every user upgrading to 5.1.0.
A mistake cannot be corrected afterwards, because the data it damaged is gone. So the invariant
these tests hold above everything else is that **the user's settings survive**: every preference,
the connection settings, the custom menu order, `show_in` and the prompt payloads.

The contract is the spec, as everywhere in the suite:

- [`claude-spec/05-options.md`](../../claude-spec/05-options.md): "Overview" (the move to
  `storage.local`, local wins, the sync copy left in place, the `_prefs_migrated_from_sync` marker,
  `isSyncDrained()`), the `dynamic_menu_order_alphabet` and `calendar_no_selection` rows, and
  "Preference access";
- [`claude-spec/01-architecture.md`](../../claude-spec/01-architecture.md) "Storage", and "Per-Message
  Data Storage" for the move of the per-message data to its `storage.local` mirror and to IndexedDB
  (`migrateMessageDataToIndexedDB()`, gated on the add-on version it last ran for), and the rebuild
  of the database from the mirror after an eviction (`taStorage.reconcileIfNew()`, a step of the
  sequence);
- [`claude-spec/02-prompts.md`](../../claude-spec/02-prompts.md): "Alphabetic-to-Position Migration"
  and "Enabled-to-show_in Migration" (here only as steps of the sequence; see below);
- [`claude-spec/04-api-integrations.md`](../../claude-spec/04-api-integrations.md): the Ollama `think`
  paragraphs (`migrateOllamaThinkLevel()`), "Custom endpoint policy" (`migrateInsecureEndpoints()`), and "When a policy locks the override off" (the migration
  block runs before `loadManaged()`, so the background must not message itself);
- [`claude-spec/08-managed-configuration.md`](../../claude-spec/08-managed-configuration.md)
  "Interaction points": only its unmanaged statement about `migrateCalendarNoSelection()`.

The modules under test are `js/mzta-prefs-migration.js` (`migratePrefsToLocal()`, `isSyncDrained()`,
`migrateOllamaThinkLevel()`, `migrateInsecureEndpoints()`), the two #129 migrations of `js/mzta-utils.js`
(`migrateCustomPromptsStorage()`, `migrateDefaultPromptsPropStorage()`), and
`migrateCalendarNoSelection()`, `migrateEnabledToShowIn()`, `migrateCustomPromptIdCollisions()` and
`migrateMenuOrderAlphabetic()` of `js/mzta-prompts.js`, `migrateMessageDataToIndexedDB()` of
`js/mzta-storage-migration.js`, together with **their order and guards in `mzta-background.js`**. How to run
the suite, the two levels, the mock and the known-issue mechanism are in the general
[`tests/README.md`](../README.md). Paths below are relative to `tests/`.

Everything here runs with **no managed policy**.

## Running

```sh
node --test "tests/migration/*.test.mjs"     # this area only, from the repository root
```

Level 1 only (after `npm ci`, see [`../README.md`](../README.md)): no jsdom. The area imports only `helpers/core/` and its own
`helpers/known-issues/migration.mjs`, and has **no plugin**: storage is seeded through the core
mock's options. The run takes about 15 s, most of it spent in the interruption tests of
`12-sequence-partial`, which start about 70 fresh contexts.

## Layout

| File | Covers | Spec |
|---|---|---|
| `01-prefs-to-local` | `migratePrefsToLocal()` alone: an upgrade from 5.0.x, a fresh install, the steady state (one single-key read), a key in both areas, every value type, keys absent from `prefs_default`, the one-shot flags carried across, the payloads left to #129, the marker withheld and then set, settings changed while downgraded not carried back, a failing `sync.get()` / `local.set()` / `local.get()` | 05 "Overview", 01 "Storage", 05 `dynamic_menu_order_alphabet` row |
| `02-sync-drained` | `isSyncDrained()`, including a marker that is not `true` and one that cannot be read | 05 "Overview" |
| `03-ollama-think` | `migrateOllamaThinkLevel()`: boolean to level, level kept, unset kept, global only, its flag, idempotence | 04 (Ollama `think`) |
| `04-prompts-129` | the two #129 migrations: copy then remove, a local copy kept with the stale sync copy removed, nothing to do | 01 "Storage", 05 "Preference access" |
| `05-calendar-no-selection` | `migrateCalendarNoSelection()`: the stored `need_selected` (missing and out-of-domain values included) × the stored preference, with the behaviour read back through `getSpecialPrompts()`; its flag | 05 `calendar_no_selection` row, 08 "Interaction points" |
| `06-message-data` | `migrateMessageDataToIndexedDB()` alone: the field mapping, each record also under its mirror key (the very record IndexedDB holds), `createdAt` from the field's `ts`, the record's `ts`, the time of the migration, `size`, the metadata left empty, a malformed field dropped and logged, the flag set first, then the mirror keys, the legacy keys removed after the commit, the flag removed, the version stored last; the next start (same version) one targeted read, never enumerating `storage.local`, writing nothing; the same version after a downgrade not scanning, a flag left behind forcing a scan; IndexedDB unopenable or failing (keys and flag kept, the mirror key written first kept, the version not stored), the retry, Thunderbird closing at each of the five writes; after a downgrade and an update, the keys written again migrated without overwriting a newer record of the mirror; nothing to migrate, a stale flag | 01 "Per-Message Data Storage" |
| `07-insecure-endpoints` | `migrateInsecureEndpoints()` alone: a remote `http://` host upgraded to `https://` in the global preferences and in the three prompt payloads, loopback, `https://` and other schemes kept, `_approved_insecure_origins` removed; the next start writing nothing; one read of named keys; values of an unexpected shape left alone; a failing write caught | 04 "Custom endpoint policy" |
| `10-sequence-upgrade` | **the sequence** on a 5.0.x profile: the upgrade end to end (its `msg:` record moved to IndexedDB and to its mirror key, no key or flag left, the version stored), then a second and a third start (nothing written, `storage.local` never enumerated, `storage.sync` never touched, IndexedDB unchanged); a start after an eviction (the IndexedDB snapshot dropped, `storage.local` kept) rebuilding the database exactly as it was from the mirror, with one enumeration and no write, and the start after it quiet; and, statically, that nothing before the preference copy awaits or touches storage | all of the above, 01 "Storage", "Per-Message Data Storage" |
| `11-sequence-failure` | the sequence when storage fails: the copy failing (the guarded migrations skipped; the unguarded data migration still moves the `msg:` record), `storage.sync` unreadable at every call, every write after the copy failing. Each time the sequence completes (the add-on starts), nothing is lost, and the next starts end where clean starts end | 05 "Overview" / 02 (the one-shot flags), 01 "Per-Message Data Storage" |
| `12-sequence-partial` | the sequence from partial states: the oldest (pre-#129) profile over three starts, a payload in both areas, and **Thunderbird closing at each storage write of the first start in turn**, followed by normal starts | 05 "Overview", 01, 02 |
| `13-sequence-menu-order` | the alphabetic migration as a step of the sequence: every prompt reads back as before, positions aside, a field it lacked appearing only as `''`; no stored value changes | 02 "Alphabetic-to-Position Migration" step 3 |
| `14-sequence-prompt-ids` | the custom prompt id rename as a step of the sequence: a custom `prompt_summarize` stored as `summarize` with its fields, every other custom prompt kept, no two prompts with one id afterwards, the next start writing nothing | 02 "Prompt ids", 01 "Storage" |
| `20-captured` | the sequence on every real `storage.sync` dump of `fixtures/migration/captured/` | as `10` |
| `99-harness-known-issues` | the shape of `helpers/known-issues/migration.mjs` | harness |
| `99-harness-sequence` | the statement splitter, the cut, the injected faults and the fresh contexts | harness |

Helpers, named without the test suffix so the level-1 glob never runs them:

- `sequence.mjs`: cuts the sequence out of `mzta-background.js` (see below);
- `context.mjs`: `startup()`, one Thunderbird start in a fresh context;
- `expect.mjs`: what the spec says storage must hold afterwards (`expectedPrefs()`,
  `PAYLOAD_KEYS`, `MARKER`, the `enabled` → `show_in` rule, `withoutMessageData()`,
  `messageRecords()`), and the profile fixtures;
- `captures.mjs`: reads the captured dumps, checks that their secrets are fakes.

Fixtures (`fixtures/migration/`): `profile-5.0.json` (what 5.1.0 finds on a 5.0.x profile: the
preferences and one-shot flags in sync, the payloads with a custom menu order and custom `show_in` in
local, and one stored summary as a `msg:` record), `profile-pre-129.json` (everything in sync, `enabled` still on the prompts, no flag set), and
`captured/`.

## How the sequence is cut and run

The order of the migrations and the guards between them (`_prefs_migration_ok`, `isSyncDrained()`)
live at the **top level of `mzta-background.js`**, which cannot be imported. The tests never write
that order themselves, because they would then test the copy. Instead, `sequence.mjs`:

1. splits the top level of the file into statements, on the core tokenizer (`segments()` /
   `stripComments()` of `helpers/core/background-source.mjs`), so nothing inside a comment, a string
   or a regex literal counts. A statement ends at a top-level `;`, or, for a block statement
   (`if`, `function`, `try`…), at its closing brace when no `else` / `catch` / `finally` follows;
2. picks the statements that reference a name the file imports from a migration module (a path
   containing `migration`) or named `migrate<Something>`, then, to a fixed point, the statements
   that reference a name those declare (`const _prefs_migration_ok`), so a guarded call is picked
   wherever it is. It also picks the policy load, `mztaManaged.loadManaged()`: spec 08 places it
   after the migration block, and `migrateMenuOrderAlphabetic()`, which runs after it, reads prompt
   views that await it. With no policy it changes nothing;
3. compiles them **verbatim, in file order**, as the body of one async function whose free names
   are resolved from the file's own `import` statements and imported, in the worker, from the real
   modules.

Today the cut is ten statements: the migration block near the top (the copy, the
`isSyncDrained()`-guarded #129 pair, the three `_prefs_migration_ok`-guarded migrations, the
unguarded `migrateCustomPromptIdCollisions()`, `migrateInsecureEndpoints()` and
`migrateMessageDataToIndexedDB()`, which have no flag and run at every start), the policy load, and the guarded `migrateMenuOrderAlphabetic()` just
before the menus are loaded. Each
migration that can reject is awaited with a `.catch()` that logs (spec 05 "Overview"); the cut runs
that too, so a failure inside one shows as a completed sequence, as in Thunderbird. A migration added, moved or re-guarded in the
file is run as it then stands. `99-harness-sequence` pins the splitter on small cases and checks that
the cut of the real file calls each migration exactly once.

What runs **between** those statements in the real file is skipped: see "What is not covered".

## Contexts

Every start runs in its own **worker thread** (`context.mjs` on `helpers/core/worker.mjs`), which
gives it its own globals and its own module cache. That is needed, not a convenience: the modules
the sequence touches keep module-level state (`_orgPromptsCache` in `js/mzta-prompts.js`, the
`_loadPromise` / `_hydratePromise` of `js/mzta-managed.js`), so a second run of the cut block in the
same process would not be a restart. `js/mzta-prefs.js` and `js/mzta-prefs-migration.js` cache
nothing that matters here (the former only its logger's debug flag). Storage is handed to a start
and back explicitly, the way it survives a restart, and nothing is ever reset by hand.

IndexedDB (the per-message data) survives a restart the same way: a start returns its databases as
`r.idb` (the core's `dumpIndexedDB()`), and the next start takes them as `idb` (`seedIndexedDB()`).
A start given no `idb` while its `storage.local` holds mirror keys is a start after an eviction.
Each start gets its own `navigator.locks` (`installLocks(navigator, {replace: true})`): Node 24's is
shared by every worker of the process, so the starts of a file, run in parallel, would wait on each
other's `thunderai-storage-cleanup` lock (the rebuild takes it), and a worker whose only pending
work is a lock request exits with code 13.
`idbFault: 'open' | 'write'` makes `indexedDB.open()` or every `put()` fail for the whole run.

A start installs the core mock with the given `sync` / `local`, wraps `storage.local` /
`storage.sync` for the injected faults, loads the modules, runs the function or the sequence, takes
the storage snapshot, and only then performs the optional reads (through `mztaPrefs.getPrefs()` and
`getSpecialPrompts()`, after `loadManaged()`, as the background reads). The reads come after the
snapshot because `getSpecialPrompts()` may write back.

- `faults: [{area, op, nth, count}]`: the matching calls reject and have no effect.
- `crashAtWrite: n`: the nth storage write of the run and every later write reject with no effect.
  This models Thunderbird closing in the middle of a start: nothing after that point reaches
  storage. `12-sequence-partial` uses it at every write of a clean first start in turn.

The starts of a file are launched together when it loads and awaited by its tests, so they run in
parallel.

## Adding a captured dump

`20-captured` runs on every file of `fixtures/migration/captured/` whose name contains `.sync.`:

1. In Thunderbird, open the add-on's debugger console (`about:debugging` → ThunderAI → Inspect) and
   run `JSON.stringify(await browser.storage.sync.get(null), null, 2)`.
2. Paste the output into `fixtures/migration/captured/<name>.sync.txt`. Console noise after the
   object (`debugger eval code:6:11`) is tolerated: the object is read from the first `{` to the
   last `}`.
3. **Replace every API key with zeros** (any `*_api_key`, including inside prompt objects).
   `fake-secrets` fails on anything that is not empty, one character repeated, or starting with
   `fake` / `test`.
4. Optionally, add that profile's `storage.local` as `<name>.local.txt` (same command with
   `storage.local`, same scrubbing). Without one, the 5.0.x fixture's `storage.local` is used, so the
   payload checks still run.

Every preference must then read back, through the real `js/mzta-prefs.js`, with the value it had in
sync, except for the conversions the spec documents (`ollama_think` to level form, spec 04;
`calendar_no_selection` aligned to the stored calendar prompt, spec 05). Keys absent from
`prefs_default` are compared on the raw `storage.local`. Every prompt payload must be intact.

## Known issues: TODO tests

A test that fails against the shipped code is not changed to pass, and neither is the source. Its
reason goes in `helpers/known-issues/migration.mjs` and it runs as a `# TODO` until fixed, then fails
the run ("stale known issue") so the entry is removed. The shape of an entry (a file × a case id ×
a reason naming the spec section) is validated by `99-harness-known-issues`, the same rules as the
prompts area.

None today.

## What is not covered

- **What runs between the cut statements** in `mzta-background.js`: the listener registrations,
  `PREFS_INIT_KEYS`, `_reconcileFeatureFlags()` (which can switch a feature flag off at every start,
  after the migrations), `reload_pref_init()`, the startup warnings and the menu setup. They are not
  migrations; `_reconcileFeatureFlags()` is the one that can change a preference.
- **A managed policy.** Every start runs with none. The policy interactions of the migrations are
  spec 08 and belong to the managed area: spec 08 "Why the migration is not guarded" is
  `managed/14-migration-not-guarded`.
- The per-function behaviour of `migrateEnabledToShowIn()` and `migrateMenuOrderAlphabetic()`: the
  prompts area's (`prompts/13a`, `13b`, `14`). Here they are only steps of the sequence: whether
  they run, and that the user's prompts survive them.
- The real Thunderbird storage: quota errors, the real serialisation and concurrency. The core mock
  is atomic per `set()`, as Thunderbird's storage is believed to be. IndexedDB is fake-indexeddb, in
  memory: a full disk or an evicted database only as an injected failure.
- The organization prompts in `migrateMenuOrderAlphabetic()` (spec 08a, the managed area).

## Under-specified

Where the spec says nothing, the behaviour is listed here, not pinned by a test. None today.
