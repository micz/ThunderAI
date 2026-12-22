/*
 *  ThunderAI [https://micz.it/thunderbird-addon-thunderai/]
 *  Copyright (C) 2024 - 2026  Mic (m@micz.it)

 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU General Public License as published by
 *  the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.

 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU General Public License for more details.

 *  You should have received a copy of the GNU General Public License
 *  along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

/*
 *  One-time migration of the preferences from storage.sync to storage.local.
 *
 *  storage.sync has a narrow quota; the large prompt payloads were moved to storage.local
 *  for issue #129 and the preferences now follow them, so the add-on uses a single area.
 *  See js/mzta-prefs.js (PREFS_AREA) for the read/write side.
 *
 *  It lives in its own module, rather than inside mztaPrefs, so the accessor stays a pure
 *  accessor and this can simply be deleted in a future release.
 */

import { upgradeInsecureEndpoint } from './mzta-endpoint-policy.js';

/*
 *  Keys that are NOT preferences and that this migration must not touch, because
 *  js/mzta-utils.js owns their own sync -> local migration (issue #129) and runs right
 *  after this one in mzta-background.js.
 *
 *  Those migrations copy the payload and then remove it from storage.sync; when they find a
 *  copy already in storage.local they keep it (it is the user's current data) and only drain
 *  the stale sync copy. Copying the payloads here as well would only split that one job across
 *  two modules, so the copy and its removal stay in js/mzta-utils.js.
 *
 *  `_special_prompts` and `_custom_placeholder` were only ever written to storage.local, so
 *  they cannot appear in a sync read; they are listed for completeness and to document that
 *  omitting them is not an oversight.
 */
const NOT_PREFERENCES = [
    '_custom_prompt',
    '_default_prompts_properties',
    '_special_prompts',
    '_custom_placeholder',
];

// Completion marker, written to storage.local once storage.sync has nothing left that any
// migration needs. Without it every startup would read the WHOLE of both storage areas,
// forever, only to conclude there is nothing to do; with it the steady-state cost is a
// single-key read and the caller can skip the #129 migrations too (see allMigrationsDone()).
//
// It means "storage.sync is fully drained", not merely "the preferences were copied". It is
// therefore withheld while any NOT_PREFERENCES key is still in sync — those belong to the
// #129 migrations in js/mzta-utils.js, which run right after this one and remove them. The
// flag is then set on the following startup.
//
// It is not a preference: no UI, no prefs_default entry, leading underscore like the other
// internal keys. It is therefore never returned by getAllPrefs() and never reaches
// restoreOptions().
const MIGRATION_FLAG = '_prefs_migrated_from_sync';

/**
 * Copy every key stored in storage.sync into storage.local, without overwriting anything
 * already there. Safe to run at every startup.
 *
 * Two properties are deliberate:
 *
 * - **The sync copy is NOT removed.** A user who downgrades to an older version finds their
 *   settings intact. The cost is a few unused KB in sync; the cost of the alternative is a
 *   profile that looks factory-reset (no connection, setup wizard again). The #129 prompt
 *   payloads are the exception: their migrations drain sync (see NOT_PREFERENCES above).
 * - **Local wins on conflict.** A key already present in local is left untouched, so even if
 *   the flag below were lost the migration could re-run without reverting a value the user
 *   changed after migrating.
 *
 * Returns true when the preferences are known to be in storage.local (either already
 * migrated, or migrated successfully by this call), false when the copy failed. The caller
 * uses that to decide whether the flag-guarded migrations may run — see mzta-background.js.
 */
export async function migratePrefsToLocal() {
    let ok = true;
    try {
        // Fast path: once the copy has been done there is nothing to compare ever again,
        // so this is the only read the vast majority of startups perform.
        const flag = await browser.storage.local.get({ [MIGRATION_FLAG]: false });
        if (flag[MIGRATION_FLAG] === true) {
            return true;
        }

        // get(null) reads what is ACTUALLY stored, with no defaults substituted. Passing
        // prefs_default instead would write an explicit copy of every unset preference into
        // local, freezing today's defaults for that user: a later change to a default in
        // options/mzta-options-default.js would never reach them again.
        //
        // It also picks up the keys that are not in prefs_default, which is required rather
        // than incidental: the one-shot flags dynamic_menu_order_alphabet and
        // _migrated_enabled_to_showin (js/mzta-prompts.js) both default to "not yet run", so
        // a migration that left them behind in sync would make migrateMenuOrderAlphabetic()
        // run a second time and overwrite the user's custom menu ordering.
        const sync_prefs = await browser.storage.sync.get(null);
        if (Object.keys(sync_prefs).length === 0) {
            // Fresh install, or a profile already drained: nothing to copy, but the state is
            // final, so mark it and never look again.
            await browser.storage.local.set({ [MIGRATION_FLAG]: true });
            return true;
        }

        const local_prefs = await browser.storage.local.get(null);

        const to_copy = {};
        for (const [key, value] of Object.entries(sync_prefs)) {
            // Left to the #129 migrations that run right after this one — see NOT_PREFERENCES.
            if (NOT_PREFERENCES.includes(key)) continue;
            // `key in local_prefs`, not a truthiness test: a stored false / 0 / '' / null is
            // a real value the user configured and must count as "already present".
            if (key in local_prefs) continue;
            to_copy[key] = value;
        }

        // Withhold the marker while the #129 payloads are still in sync: the migrations that
        // drain them run right after this one, so the flag is set on the next startup.
        const sync_drained = !NOT_PREFERENCES.some(key => key in sync_prefs);

        if (Object.keys(to_copy).length === 0) {
            // Every preference is already in local.
            if (sync_drained) await browser.storage.local.set({ [MIGRATION_FLAG]: true });
            return true;
        }

        // One single set() for every key, INCLUDING the completion flag, so the copy either
        // lands whole or not at all. That atomicity is what protects the two one-shot
        // migration flags: were they written separately and the write failed in between, the
        // next startup would find dynamic_menu_order_alphabet at its "not yet run" default
        // and migrateMenuOrderAlphabetic() would overwrite the user's custom menu ordering.
        // For the same reason the flag must never be written by a second, later set().
        const copied = Object.keys(to_copy).length;
        if (sync_drained) to_copy[MIGRATION_FLAG] = true;
        await browser.storage.local.set(to_copy);
        console.info("[ThunderAI] Migrated " + copied +
            " preference(s) from storage.sync to storage.local.");
    } catch (e) {
        // A failed migration must not stop the add-on from starting: nothing has been
        // removed from storage.sync, so the next startup simply retries.
        ok = false;
        console.error("[ThunderAI] migratePrefsToLocal error: " + e);
    }
    return ok;
}

/**
 * True when storage.sync has been fully drained and no migration has anything left to do.
 *
 * Every migration is already guarded by its own flag, so this is purely an optimisation: it
 * lets the caller skip the two #129 migrations, which would otherwise each pay a
 * `storage.sync.get()` at every startup for the rest of the profile's life just to discover
 * there is nothing there.
 *
 * Deliberately NOT used to skip anything else. It says "sync is empty of things we migrate",
 * which is not the same as "every migration has run": migrateEnabledToShowIn() and
 * migrateMenuOrderAlphabetic() operate on storage.local data and own their own flags, so
 * they must still be called and allowed to decide for themselves.
 */
export async function isSyncDrained() {
    try {
        const flag = await browser.storage.local.get({ [MIGRATION_FLAG]: false });
        return flag[MIGRATION_FLAG] === true;
    } catch (e) {
        console.error("[ThunderAI] isSyncDrained error: " + e);
        return false;   // on doubt, let the migrations run their own checks
    }
}

// Same nature as MIGRATION_FLAG above: a one-shot marker, not a preference. No UI,
// no prefs_default entry, leading underscore, and it must live in the same area as
// PREFS_AREA in js/mzta-prefs.js.
const OLLAMA_THINK_FLAG = '_migrated_ollama_think_level';

/**
 * Convert the global `ollama_think` preference from the old boolean checkbox to the
 * current string format: `true` -> 'true', `false` -> 'false'.
 *
 * `false` becomes the explicit 'false', NOT '' ("use the model default"): the user
 * had unticked the box, which meant "do not think", and on a model whose /api/show
 * reports "thinking": {"default": true} only an explicit `think: false` still
 * delivers that -- omitting the field lets such a model reason anyway.
 *
 * Only the GLOBAL pref is rewritten. The per-prompt and per-feature copies are
 * deliberately left alone: normalizeThink() in js/api/ollama.js applies the same
 * mapping at construction time, which covers every one of those call sites without
 * walking (and risking) the three prompt stores. The global key is special only
 * because it is the one the options page loads into a <select>, where a stored
 * boolean would select no option and render the control blank.
 *
 * Idempotent by construction: after it runs the value is a string, and the two
 * branches below only ever match a real boolean.
 */
export async function migrateOllamaThinkLevel() {
    try {
        const flag = await browser.storage.local.get({ [OLLAMA_THINK_FLAG]: false });
        if (flag[OLLAMA_THINK_FLAG] === true) {
            return;
        }

        // No default substituted: an unset pref must stay unset, so that a later
        // change to the default in options/mzta-options-default.js still reaches
        // this user. Only an explicitly stored boolean is rewritten.
        const stored = await browser.storage.local.get('ollama_think');
        if (typeof stored.ollama_think === 'boolean') {
            await browser.storage.local.set({ ollama_think: stored.ollama_think ? 'true' : 'false' });
        }

        await browser.storage.local.set({ [OLLAMA_THINK_FLAG]: true });
    } catch (e) {
        // Never fatal: the constructor normalization means a failed migration costs
        // a blank-looking select, not a broken request.
        console.error("[ThunderAI] migrateOllamaThinkLevel error: " + e);
    }
}

// The custom endpoint host fields, in the global preferences and in the prompt payloads
// (a prompt's own connection, a feature's connection in _special_prompts).
const ENDPOINT_HOST_FIELDS = ['ollama_host', 'openai_comp_host', 'open_responses_host'];

// The approvals of unencrypted servers kept by versions before #1062.
const LEGACY_INSECURE_ORIGINS_KEY = '_approved_insecure_origins';

// Upgrades the host fields of one stored object in place. True when one changed.
function upgradeHostFields(obj) {
    if (obj === null || typeof obj !== 'object') return false;
    let changed = false;
    for (const field of ENDPOINT_HOST_FIELDS) {
        const value = obj[field];
        if (typeof value !== 'string') continue;
        const upgraded = upgradeInsecureEndpoint(value);
        if (upgraded !== value) {
            obj[field] = upgraded;
            changed = true;
        }
    }
    return changed;
}

/**
 * No more unencrypted remote servers [#1062]: every saved plain http:// address of another
 * machine becomes https:// (only the scheme changes; loopback addresses stay as they are),
 * and the list of approved unencrypted servers is removed: nothing reads it any more.
 *
 * The addresses live in the global ollama_host / openai_comp_host / open_responses_host and in the three prompt
 * payloads: a custom prompt's own connection (_custom_prompt), a feature's connection
 * (_special_prompts) and, should one ever hold one, _default_prompts_properties. A stored
 * address the request path would refuse anyway (js/mzta-endpoint-policy.js) is upgraded
 * here so the user's setup keeps pointing at the same server.
 *
 * No one-shot flag: it runs at every start, so an address that comes back later (an import,
 * a profile restored from a backup) is upgraded too. One read of six named keys, never an
 * enumeration of storage.local, and a write only for a key that actually changed, so a
 * steady-state start writes nothing.
 */
export async function migrateInsecureEndpoints() {
    try {
        const stored = await browser.storage.local.get([
            ...ENDPOINT_HOST_FIELDS,
            '_custom_prompt',
            '_special_prompts',
            '_default_prompts_properties',
            LEGACY_INSECURE_ORIGINS_KEY,
        ]);
        const updates = {};
        for (const field of ENDPOINT_HOST_FIELDS) {
            if (typeof stored[field] !== 'string') continue;
            const upgraded = upgradeInsecureEndpoint(stored[field]);
            if (upgraded !== stored[field]) updates[field] = upgraded;
        }
        for (const key of ['_custom_prompt', '_special_prompts']) {
            if (!Array.isArray(stored[key])) continue;
            let changed = false;
            for (const prompt of stored[key]) {
                if (upgradeHostFields(prompt)) changed = true;
            }
            if (changed) updates[key] = stored[key];
        }
        const props = stored._default_prompts_properties;
        if (props !== null && typeof props === 'object' && !Array.isArray(props)) {
            let changed = false;
            for (const entry of Object.values(props)) {
                if (upgradeHostFields(entry)) changed = true;
            }
            if (changed) updates._default_prompts_properties = props;
        }
        if (Object.keys(updates).length > 0) {
            await browser.storage.local.set(updates);
            // Never the addresses: they may carry a user name and a password.
            console.log("[ThunderAI] Plain http:// addresses of other computers upgraded to https:// in: " +
                Object.keys(updates).join(', '));
        }
        if (Object.prototype.hasOwnProperty.call(stored, LEGACY_INSECURE_ORIGINS_KEY)) {
            await browser.storage.local.remove(LEGACY_INSECURE_ORIGINS_KEY);
        }
    } catch (e) {
        // Never fatal: the request path refuses a remote http:// address anyway, so a failed
        // run costs a refused request with its message, never an unencrypted one. It runs
        // again at the next start.
        console.error("[ThunderAI] migrateInsecureEndpoints error: " + e);
    }
}
