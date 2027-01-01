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

import {
    getMailHeader,
    sanitizeMailHeaders,
    joinAddressList,
    truncateText,
    getSparksCapabilities,
    getMailLinks,
    mailLinksFromDescriptions
 } from './mzta-utils.js';

/*  ================= PLACEHOLDERS PROPERTIES ========================================

    ================ BASE PROPERTIES

    id: unique identifier, used to identify the placeholder
    name: name of the placeholder, used for display purposes
    default_value: default value of the placeholder, used when the placeholder is not replaced (only for default placeholders)

    type attribute:
    0: always show (when composing a part of the text must be selected if need_selected = 1)
    1: show when reading an email
    2: show when composing a mail (a part of the text must be selected if need_selected = 1)

    is_default attribute:
    0: Custom placeholder
    1: Default placeholder (not editable, cannot be deleted)

    is_dynamic attribute:
    0: it's a fixed placeholder
    1: it's a dynamic placehoder (it means that it will have a : and then a value, like {%my_placeholder:test_value%})

    param_optional attribute (dynamic placeholders only, absent means "0"):
    1: the parameter may be left out ({%mail_text_body%} and {%mail_text_body:2000%} are both valid),
       so the autocomplete completes to the plain token instead of '{%id:%}'

    empty_is_value attribute (absent means "0"):
    1: an empty value supplied for the token is used as it is ('' means "nothing here"), never
       treated as unresolved, so replacePlaceholders() does not fall back to default_value or the
       literal token. A token with no value supplied at all still does.

    ================ USER PROPERTIES
    enabled attribute:
    0: Disabled
    1: Enabled

    text: text of the placeholder (only for custom placeholders)

*/

import {
    transformTagsLabels,
    getTagsList,
    getCurrentIdentity,
    normalizePlainTextPart
} from './mzta-utils.js';
import { mztaPrefs } from './mzta-prefs.js';
import {
    createExtPlaceholderResolver,
    findExtIntegration
} from './mzta-ext-integrations.js';
// For the pages' autocomplete, which import the placeholders from here.
export { withoutDisabledExtPlaceholders } from './mzta-ext-integrations.js';

const defaultPlaceholders = [
    {
        // Dynamic form {%mail_text_body:2000%} cuts the body to 2000 characters;
        // the plain {%mail_text_body%} stays the full body.
        id: 'mail_text_body',
        name: "__MSG_placeholder_mail_text_body__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "1",
        param_optional: "1",
        enabled: 1,
    },
    {
        id: 'mail_html_body',
        name: "__MSG_placeholder_mail_html_body__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'mail_typed_text',
        name: "__MSG_placeholder_mail_typed_text__",
        default_value: "",
        type: 2,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'mail_quoted_text',
        name: "__MSG_placeholder_mail_quoted_text__",
        default_value: "",
        type: 2,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'mail_subject',
        name: "__MSG_placeholder_mail_subject__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'mail_folder_name',
        name: "__MSG_placeholder_folder_name__",
        default_value: "",
        type: 1,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'mail_folder_path',
        name: "__MSG_placeholder_folder_path__",
        default_value: "",
        type: 1,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'mail_headers',
        name: "__MSG_placeholder_mail_headers__",
        default_value: "",
        type: 1,
        is_default: "1",
        is_dynamic: "1",
        enabled: 1,
    },
    {
        id: 'mail_full_headers',
        name: "__MSG_placeholder_mail_full_headers__",
        default_value: "",
        type: 1,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'selected_text',
        name: "__MSG_placeholder_selected_text__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'selected_html',
        name: "__MSG_placeholder_selected_html__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        // An answer the user gave is used as it is, an empty one included: the user saw the
        // field and left it blank, which means "nothing here".
        id: 'additional_text',
        name: "__MSG_placeholder_additional_text__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "1",
        empty_is_value: "1",
        enabled: 1,
    },
    {
        id: 'junk_score',
        name: "__MSG_placeholder_junk_score__",
        default_value: "0",
        type: 1,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'recipients',
        name: "__MSG_placeholder_recipients__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'cc_list',
        name: "__MSG_placeholder_cc_list__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'author',
        name: "__MSG_placeholder_author__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'mail_datetime',
        name: "__MSG_placeholder_mail_datetime__",
        default_value: "",
        type: 1,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'current_datetime',
        name: "__MSG_placeholder_current_datetime__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'account_email_address',
        name: "__MSG_placeholder_account_email_address__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'tags_current_email',
        name: "__MSG_placeholder_tags_current_email__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'calendar_categories',
        name: "__MSG_placeholder_calendar_categories__",
        default_value: "[]",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'tags_full_list',
        name: "__MSG_placeholder_tags_full_list__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'thunderai_def_sign',
        name: "__MSG_placeholder_thunderai_def_sign__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'thunderai_def_lang',
        name: "__MSG_placeholder_thunderai_def_lang__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'thunderai_translate_lang',
        name: "__MSG_placeholder_thunderai_translate_lang__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'thunderai_translate_exclude_lang',
        name: "__MSG_placeholder_thunderai_translate_exclude_lang__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'empty',
        name: "__MSG_placeholder_empty__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        id: 'mail_attachments_info',
        name: "__MSG_placeholder_mail_attachments_info__",
        default_value: "",
        type: 1,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        // Same optional length limit as {%mail_text_body:N%}.
        id: 'mail_text_body_or_selected',
        name: "__MSG_placeholder_mail_text_body_or_selected__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "1",
        param_optional: "1",
        enabled: 1,
    },
    {
        id: 'mail_html_body_or_selected',
        name: "__MSG_placeholder_mail_html_body_or_selected__",
        default_value: "",
        type: 0,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        // The targets of the message's links, as JSON. {%mail_links:50%} lists up to 50 of them
        // instead of 30. They can carry personal tokens or meeting passwords, so no shipped
        // prompt uses this placeholder.
        id: 'mail_links',
        name: "__MSG_placeholder_mail_links__",
        default_value: "[]",
        type: 0,
        is_default: "1",
        is_dynamic: "1",
        param_optional: "1",
        enabled: 1,
    },
    {
        // The ORIGINAL text/plain MIME part, with no HTML conversion. Reading only
        // (type 1): a received MIME part has no meaning in a compose window.
        id: 'mail_plain_text_part',
        name: "__MSG_placeholder_mail_plain_text_part__",
        default_value: "",
        type: 1,
        is_default: "1",
        is_dynamic: "0",
        enabled: 1,
    },
    {
        // The QNote note of the message [#980] (js/mzta-qnote.js). Reading only: QNote keys its
        // notes by headerMessageId, which a message being composed does not have. '' is a value
        // here (no note, or QNote missing, or access not granted), hence empty_is_value.
        id: 'qnote_text',
        name: "__MSG_placeholder_qnote_text__",
        default_value: "",
        type: 1,
        is_default: "1",
        is_dynamic: "0",
        empty_is_value: "1",
        enabled: 1,
    },
    {
        id: 'qnote_datetime',
        name: "__MSG_placeholder_qnote_datetime__",
        default_value: "",
        type: 1,
        is_default: "1",
        is_dynamic: "0",
        empty_is_value: "1",
        enabled: 1,
    }
];


export async function getPlaceholders(onlyEnabled = false){
    const _defaultPlaceholders = await getDefaultPlaceholders();
    // console.log('>>>>>>>>>>>> getPlaceholders _defaultPlaceholders: ' + JSON.stringify(_defaultPlaceholders));
    const customPlaceholders = await getCustomPlaceholders();
    // console.log('>>>>>>>>>>>> getPlaceholders customPlaceholders: ' + JSON.stringify(customPlaceholders));
    let output = _defaultPlaceholders.concat(customPlaceholders);
    if(onlyEnabled){
        output = output.filter(obj => obj.enabled != 0);
    }else{  // order only if we are not filtering, the filtering is for the automplete and we are ordering there after i18n
        output.sort((a, b) => a.id.localeCompare(b.id));
    }
    // console.log('>>>>>>>>>>>> getPlaceholders output: ' + JSON.stringify(output));
    return output;
}

async function getDefaultPlaceholders() {
    let defaultPlaceholders_prop = JSON.parse(JSON.stringify(defaultPlaceholders));
    // console.log('>>>>>>>>>>>> getDefaultPlaceholders_withProps defaultPlaceholders: ' + JSON.stringify(defaultPlaceholders));
    // console.log('>>>>>>>>>>>> getDefaultPlaceholders_withProps defaultPlaceholders_prop: ' + JSON.stringify(defaultPlaceholders_prop));
    return defaultPlaceholders_prop;
}

export async function getCustomPlaceholders() {
    let prefs = await browser.storage.local.get({_custom_placeholder: null});
    if(prefs._custom_placeholder === null){
        return [];
    } else {
        return prefs._custom_placeholder;
    }
}

export async function setCustomPlaceholders(placeholders) {
    placeholders.forEach(ph => {
        ph.id = placeholdersUtils.validateCustomDataPH_ID(ph.id);
        ph.is_default = "0";
        ph.is_dynamic = "0";
    });
    await browser.storage.local.set({_custom_placeholder: placeholders});
}

export function prepareCustomDataPHsForExport(placeholders){
    let output = [...placeholders];
    output.forEach(placeholder => {
        if(placeholder.is_default == 0){
            delete placeholder['idnum'];
        }
    });
    return output;
}

export async function prepareCustomDataPHsForImport(placeholders){
    // console.log(">>>>>>>>>>> prepareCustomDataPHsForImport prompts: " + JSON.stringify(prompts));
    const output = await getCustomPlaceholders();
    // console.log(">>>>>>>>>>> prepareCustomDataPHsForImport output: " + JSON.stringify(output));
    placeholders.forEach(imported => {
        // An entry with no usable id cannot be listed or saved.
        if(typeof imported?.id !== 'string' || imported.id.trim() === '') return;
        // Stored ids always carry the thunderai_custom_ prefix: give it to the imported id BEFORE
        // the match, or a file written by hand with "sig" would add a second thunderai_custom_sig
        // next to the existing one instead of updating it (setCustomPlaceholders() prefixes both).
        const placeholder = { ...imported, id: placeholdersUtils.validateCustomDataPH_ID(imported.id.trim()) };
        if(output.some(p => p.id == placeholder.id)){
            Object.keys(placeholder).forEach(key => {
               output.find(p => p.id == placeholder.id)[key] = placeholder[key];
            })
        }else{
            output.push(placeholder);
        }
    });
    output.sort((a, b) => a.id.localeCompare(b.id));
    // console.log(">>>>>>>>>>> prepareCustomDataPHsForImport final output: " + JSON.stringify(output));
    return output;
}

// Resolves a placeholder `name` for display. Built-in placeholders store a raw
// "__MSG_key__" token (they are localized at render time by mzta-i18n.js, which
// only walks the DOM); custom ones store a plain string. Falls back to the raw
// value if the key is missing, so an unlocalized name is still readable.
function resolvePlaceholderName(name) {
    if (!name) return '';
    const msg = String(name).match(/^__MSG_(.+)__$/);
    if (!msg) return name;
    return browser.i18n.getMessage(msg[1]) || name;
}

export function mapPlaceholderToSuggestion(p) {
    // console.log(">>>>>>>>>> mapPlaceholderToSuggestion p" + JSON.stringify(p));
    // `id` and `label` are additive: existing consumers read only command/type/
    // is_dynamic, and the autocomplete falls back to the command when there is
    // no label (customdataplaceholders builds its suggestions inline).
    // A dynamic placeholder completes to '{%id:%}' so the value can be typed
    // straight away, unless its parameter is optional (the body placeholders,
    // whose plain form is the common one): then the plain token is offered.
    const needsParam = p.is_dynamic == 1 && p.param_optional != 1;
    return {
        command: '{%' + p.id + (needsParam ? ':' : '') + '%}',
        type: p.type,
        is_dynamic: p.is_dynamic,
        id: p.id,
        label: resolvePlaceholderName(p.name),
    };
}

export const placeholdersUtils = {

    customPrefix: 'thunderai_custom_',

    validateCustomDataPH_ID(placeholder_id){
        if (!placeholder_id.startsWith(this.customPrefix)) {
            return this.customPrefix + placeholder_id;
        }
        return placeholder_id;
    },

    stripCustomDataPH_ID_Prefix(placeholder_id){
        if (placeholder_id.startsWith(this.customPrefix)) {
            return placeholder_id.substring(this.customPrefix.length);
        }
        return placeholder_id;
    },

    /*
     *  Resolves the inner text of a {%...%} token against a placeholder list.
     *
     *  Sync, and takes an already-fetched list, because the prompt editor's
     *  highlight backdrop calls it on every keystroke and cannot await.
     *  Shared with extractPlaceholders() below so the editor and the runtime can
     *  never disagree on which tokens are valid.
     *
     *  inner      the text between {% and %}, e.g. "mail_headers:x-spam"
     *  activePHs  placeholder list, as returned by getPlaceholders(true)
     *  type       optional prompt type ('0'/'1'/'2'). When given, a placeholder
     *             only matches if its own type is that type or '0' ("always").
     *             A placeholder with no type at all counts as '0' -- see the
     *             comment on foundType below.
     *             Omitted by extractPlaceholders(), whose behaviour is therefore
     *             unchanged (it ignores type entirely).
     *
     *             A prompt of type '0' accepts placeholders of ANY type: it runs
     *             in both the reading and the composing context, so a type-1 or
     *             type-2 placeholder in it does resolve at runtime. The
     *             autocomplete's own filter is stricter and offers only type-0
     *             ones there (a known quirk, left as is) -- but replicating that
     *             strictness here would flag perfectly valid text as an error.
     */
    /*
     *  The canonical key of a token's inner text: trimmed, and with the spaces around the first
     *  colon removed, so {% id : value %}, {%id: value%} and {%id:value%} are the same token.
     *  Used by every function that matches a token (findPlaceholder, replacePlaceholders - for
     *  the token and for the keys of the values it is handed -, hasPlaceholder, the
     *  additional_text field list), so the editor and the runtime always agree.
     */
    normalizeTokenKey(inner) {
        return String(inner ?? '').trim().replace(/^([^:]*?)\s*:\s*/, '$1:');
    },

    findPlaceholder(inner, activePHs, type = null) {
        if (!inner || !Array.isArray(activePHs)) return null;
        const id = placeholdersUtils.normalizeTokenKey(inner);
        const found = activePHs.find(ph => ph.id === id
            || (ph.is_dynamic == 1 && id.startsWith(ph.id + ':')));
        if (!found) return null;
        // A placeholder with no type of its own is treated as type '0' ("always"),
        // not as a mismatch: a value that carries no context requirement is usable
        // in every context. Every built-in declares a type, and the Data
        // Placeholders page always stores the one the user picked, so this guards
        // the paths that bypass that form -- a JSON import whose entries omit the
        // field, or hand-edited storage. Rejecting those everywhere but in a
        // type-'0' prompt would be arbitrary, since nothing about them is
        // reading- or composing-specific.
        const foundType = (found.type === null || found.type === undefined
            || String(found.type).trim() === '') ? '0' : String(found.type);
        if (type !== null && String(type) !== '0'
            && !(foundType === String(type) || foundType === '0')) {
            return null;
        }
        return found;
    },

    async extractPlaceholders(text) {
        // Regular expression to match patterns like {%...%}
        const regex = /{%\s*(.*?)\s*%}/g;
        let matches = [];
        let match;

        let activePHs = await getPlaceholders(true);

        // Use exec to find all matches
        while ((match = regex.exec(text)) !== null) {
            // console.log(">>>>>>>>>> extractPlaceholders match: " + JSON.stringify(match));
          const foundPH = this.findPlaceholder(match[1], activePHs);
            if (foundPH) {
                if (foundPH.is_dynamic == 1 && match[1].includes(':')) {
                    const [id, custom_value] = match[1].split(':', 2);
                    const dynamicPH = { ...foundPH }; // Create a copy to avoid modifying the original
                    dynamicPH.id = id.trim();
                    dynamicPH.custom_value = custom_value.trim();
                    matches.push(dynamicPH);
                    // console.log(">>>>>>>>>> extractPlaceholders dynamicPH: " + JSON.stringify(dynamicPH));
                } else {
                    matches.push(foundPH);
                    // console.log(">>>>>>>>>> extractPlaceholders foundPH: " + JSON.stringify(foundPH));
                }
            }
        }
      
        return matches;
    },

    replacePlaceholders(args) {
        const {
            text = "",
            replacements = {},
            use_default_value = false,
            skip_additional_text = false
        } = args || {};
        // console.log(">>>>>>>>>> replacePlaceholders replacements: " + JSON.stringify(replacements));
        // The values keyed like the tokens: a caller may key one by the token as written
        // ("additional_text: tone", the chat window's late fill).
        const subs = {};
        for (const [key, value] of Object.entries(replacements || {})) {
            subs[placeholdersUtils.normalizeTokenKey(key)] = value;
        }
        // Regular expression to match patterns like {%...%}
        return text.replace(/{%\s*(.*?)\s*%}/g, function(match, p1) {
            // console.log(">>>>>>>>>> replacePlaceholders match: " + JSON.stringify(match));
            // console.log(">>>>>>>>>> replacePlaceholders p1: " + JSON.stringify(p1));
            // p1 contains the key inside {% %}
            const key = placeholdersUtils.normalizeTokenKey(p1);
            if (skip_additional_text && ((key === 'additional_text') || (key.startsWith('additional_text:')))) {
                return match;
            }
            const currPlaceholder = defaultPlaceholders.find(ph => (ph.id === key) || (ph.is_dynamic == 1 && key.startsWith(ph.id + ':')));
            // console.log(">>>>>>>>>> replacePlaceholders currPlaceholder: " + JSON.stringify(currPlaceholder));
            if (!currPlaceholder) {
                return match;
            }
            // {%empty%} exists to resolve to nothing, so it is never left as the literal token -
            // which the || chain below would do with an empty value and the default values off.
            if (currPlaceholder.id === 'empty') {
                return '';
            }
            // A placeholder whose '' means "nothing here" (empty_is_value: an additional_text field
            // left blank, no QNote note) uses the value supplied for its token as it is, an empty
            // one included: that is its value, not a failure to resolve it.
            if (currPlaceholder.empty_is_value == 1 && Object.prototype.hasOwnProperty.call(subs, key)) {
                return String(subs[key] ?? '');
            }
            // Replace if found, otherwise keep the original or substitute with default value
            return subs[key] || subs[currPlaceholder.id] || (use_default_value ? currPlaceholder.default_value : match);
        });
    },

    async replaceCustomPlaceholders(text) {
        // Only the enabled ones, by the same rule as getPlaceholders(true): a disabled custom
        // placeholder is left as it is, like one that does not exist (the editor flags it so).
        let customPlaceholders = (await getCustomPlaceholders()).filter(ph => ph.enabled != 0);
        // Regular expression to match patterns like {%thunderai_custom_...%}
        return text.replace(/{%\s*thunderai_custom_(.*?)\s*%}/g, function(match, p1) {
          // p1 contains the key inside {% %}
          const currPlaceholder = customPlaceholders.find(ph => ph.id === 'thunderai_custom_' + p1);
          if (!currPlaceholder) {
            return match;
          }
          return currPlaceholder.text;
        });
    },

    hasPlaceholder(text, placeholder = "") {
        let regex;
      
        // If a specific placeholder is provided, we search for it
        if (placeholder !== "") {
          // Dynamically build the regex for the specific placeholder
          // \\s, not \s: this is a template string, so a single backslash would be
          // eaten and the pattern would read {%s*<id> — matching {%id%} only by
          // accident (zero "s") and missing the spaced form {% id %} entirely,
          // which replacePlaceholders() does accept.
          // (\\s*:...)? and not (:...)?: spaces around the colon are the same token
          // (normalizeTokenKey()).
          regex = new RegExp(`{%\\s*${placeholder}(\\s*:.*?)?\\s*%}`);
        } else {
          // Otherwise, we search for any placeholder in the format {% ... %}
          regex = /{%\s*(.*?)\s*%}/;
        }
      
        // Check if the specific or any placeholder is present in the text
        return regex.test(text);
    },

    hasCustomPlaceholder(text, placeholder = "") {
        let regex;
      
        // If a specific placeholder is provided, we search for it
        if (placeholder !== "") {
          // Dynamically build the regex for the specific placeholder
          // \\s, not \s — same template-string escaping as in hasPlaceholder() above.
          regex = new RegExp(`{%\\s*${placeholder}\\s*%}`);
        } else {
          // Otherwise, we search for any placeholder in the format {%thunderai_custom_ ... %}
          regex = /{%\s*thunderai_custom_(.*?)\s*%}/;
        }
      
        // Check if the specific or any placeholder is present in the text
        return regex.test(text);
    },

    getPlaceholdersAdditionalTextArray(prompt_text){
        // A space before the colon is the same token (normalizeTokenKey()).
        const regex = /{%\s*additional_text(?:\s*:(.*?))?\s*%}/g;
        let matches = [];
        let match;
        let foundIds = new Set();
        while ((match = regex.exec(prompt_text)) !== null) {
            let info = match[1] ? match[1].trim() : "";
            if (!foundIds.has(info)) {
                foundIds.add(info);
                matches.push({
                    placeholder: match[0],
                    info: info
                });
            }
        }
        return matches;
    },

    async getPlaceholdersValues(args) {
        const {
            prompt_text = "",
            curr_message = {},
            mail_subject = "",
            body_text = "",
            msg_text = {},
            only_typed_text = "",
            only_quoted_text = "",
            selection_text = "",
            selection_html = "",
            tags_full_list = ["", []],
            // The data of the external add-on integrations, one object for all of them (its keys
            // in js/mzta-ext-integrations.js):
            //   header_message_id  the message they look up, when there is no curr_message (default:
            //                      curr_message.headerMessageId, which a ComposeDetails does not have)
            //   batch              createExtBatch() of the messages processed together: their data
            //                      read in one go, the first time one of them needs it
            //   qnote              { notes }: QNote notes already read
            //                      ({headerMessageId: note | null}, prefetchQNoteNotes())
            ext_integration_data = {}
        } = args || {};
        const ext_data = ext_integration_data || {};
        let currPHs = await placeholdersUtils.extractPlaceholders(prompt_text);
        // The placeholders of the external integrations (QNote), resolved through their registry:
        // each integration's data read at most once per call, and only when one of its
        // placeholders is in the prompt. Never throws: any failure is "no data".
        const extPlaceholder = createExtPlaceholderResolver(
            ext_data.header_message_id ?? curr_message?.headerMessageId, ext_data);
        // The [names, {key: tag}] pair of getTagsList(). When the caller does not supply it
        // (e.g. translation, compose) it is read here, once, and only when a tag placeholder is
        // actually in the prompt.
        let tagsPair = null;
        const tagsList = async () => {
            if (tagsPair) return tagsPair;
            const supplied = Array.isArray(tags_full_list) && tags_full_list[1]
                && typeof tags_full_list[1] === 'object' && !Array.isArray(tags_full_list[1]);
            if (supplied) {
                tagsPair = tags_full_list;
            } else {
                try {
                    tagsPair = await getTagsList();
                } catch (e) {
                    tagsPair = ['', {}];
                }
            }
            return tagsPair;
        };
        // console.log(">>>>>>>>>> currPHs: " + JSON.stringify(currPHs));
        // console.log(">>>>>>>>>> curr_message: " + JSON.stringify(curr_message));
        let finalSubs = {};
        for(let currPH of currPHs){
            // console.log(">>>>>>>>>> currPH: " + JSON.stringify(currPH));
            switch(currPH.id){
                case 'mail_text_body':
                    // {%mail_text_body:2000%} cuts the body to 2000 characters; the
                    // plain form keeps the whole body. The value is stored under the
                    // full token key so two different limits can coexist in one prompt.
                    if (currPH.custom_value !== undefined) {
                        const max_chars = parseInt(currPH.custom_value, 10);
                        if (max_chars > 0) {
                            finalSubs['mail_text_body:' + currPH.custom_value] = placeholdersUtils.failSafePlaceholders(truncateText(body_text, max_chars));
                            break;
                        }
                    }
                    finalSubs['mail_text_body'] = placeholdersUtils.failSafePlaceholders(body_text);
                    break;
                case 'mail_html_body':
                    finalSubs['mail_html_body'] = placeholdersUtils.failSafePlaceholders(msg_text?.html);
                    break;
                case 'mail_plain_text_part':
                    // The original text/plain part, NOT the HTML conversion that feeds
                    // body_text. There is deliberately NO fallback to body_text: a user
                    // picking this placeholder is asking for the original part
                    // specifically, and silently substituting the reconstruction would
                    // hide the reason the output looks different.
                    //
                    // plain_part is the explicit field the interactive path in
                    // js/mzta-menus.js fills (its own msg_text.text is the content-script
                    // scrape, not a mail part); .text is the getMailInlineTextParts()
                    // result on the automatic paths, where it already IS the inline
                    // text/plain part - attachments and forwarded parts excluded.
                    finalSubs['mail_plain_text_part'] = placeholdersUtils.failSafePlaceholders(normalizePlainTextPart(msg_text?.plain_part ?? msg_text?.text));
                    break;
                case 'mail_typed_text':
                    finalSubs['mail_typed_text'] = placeholdersUtils.failSafePlaceholders(only_typed_text);
                    break;
                case 'mail_quoted_text':
                    finalSubs['mail_quoted_text'] = placeholdersUtils.failSafePlaceholders(only_quoted_text);
                    break;
                case 'mail_subject':
                    finalSubs['mail_subject'] = placeholdersUtils.failSafePlaceholders(mail_subject);
                    break;
                case 'mail_folder_name':
                    finalSubs['mail_folder_name'] = placeholdersUtils.failSafePlaceholders(curr_message.folder?.name);
                    break;
                case 'mail_folder_path':
                    finalSubs['mail_folder_path'] = placeholdersUtils.failSafePlaceholders(curr_message.folder?.path);
                    break;
                case 'mail_headers':
                    finalSubs['mail_headers:' + currPH.custom_value] = placeholdersUtils.failSafePlaceholders(sanitizeMailHeaders(await getMailHeader(curr_message, currPH.custom_value)));
                    break;
                case 'mail_full_headers':
                    finalSubs['mail_full_headers'] = placeholdersUtils.failSafePlaceholders(sanitizeMailHeaders(await getMailHeader(curr_message)));
                    break;
                case 'selected_text':
                    finalSubs['selected_text'] = placeholdersUtils.failSafePlaceholders(selection_text);
                    break;
                case 'selected_html':
                    finalSubs['selected_html'] = placeholdersUtils.failSafePlaceholders(selection_html);
                    break;
                case 'mail_text_body_or_selected':
                    if (currPH.custom_value !== undefined) {
                        const max_chars = parseInt(currPH.custom_value, 10);
                        if (max_chars > 0) {
                            finalSubs['mail_text_body_or_selected:' + currPH.custom_value] = placeholdersUtils.failSafePlaceholders(truncateText(selection_text || body_text, max_chars));
                            break;
                        }
                    }
                    finalSubs['mail_text_body_or_selected'] = placeholdersUtils.failSafePlaceholders(selection_text || body_text);
                    break;
                case 'mail_html_body_or_selected':
                    finalSubs['mail_html_body_or_selected'] = placeholdersUtils.failSafePlaceholders(selection_html || msg_text?.html);
                    break;
                case 'mail_links': {
                    // From the full HTML, before any length limit of the other placeholders.
                    // selection_links: what the selection touches, read by js/mzta-menus.js (an
                    // array, [] included, when there is a selection; null when there is none or
                    // a blank one, whose selection_html can still hold a <br>). Clipboard text
                    // has no links, and the HTML in hand is the mail on screen, not its source.
                    const max_links = parseInt(currPH.custom_value, 10);
                    const has_limit = max_links > 0;
                    const limit = has_limit ? max_links : undefined;
                    const source_html = msg_text?.selection_links === null ? msg_text.html : (selection_html || msg_text?.html);
                    let links = [];
                    if (!msg_text?.from_clipboard) {
                        links = Array.isArray(msg_text?.selection_links)
                            ? mailLinksFromDescriptions(msg_text.selection_links, limit)
                            : getMailLinks(source_html, limit, msg_text?.base_href);
                    }
                    finalSubs['mail_links' + (has_limit ? ':' + currPH.custom_value : '')] = JSON.stringify(links);
                    break;
                }
                case 'author':
                    finalSubs['author'] = placeholdersUtils.failSafePlaceholders(sanitizeMailHeaders(curr_message.author));
                    break;
                case 'recipients':
                    // 'recipients' when reading a mail (MessageHeader), 'to' when composing (ComposeDetails)
                    finalSubs['recipients'] = placeholdersUtils.failSafePlaceholders(sanitizeMailHeaders(joinAddressList(curr_message.recipients ?? curr_message.to)));
                    break;
                case 'cc_list':
                    // 'ccList' when reading a mail (MessageHeader), 'cc' when composing (ComposeDetails)
                    finalSubs['cc_list'] = placeholdersUtils.failSafePlaceholders(sanitizeMailHeaders(joinAddressList(curr_message.ccList ?? curr_message.cc)));
                    break;
                case 'junk_score':
                    finalSubs['junk_score'] = placeholdersUtils.failSafePlaceholders(curr_message.junkScore);
                    break;
                case 'mail_datetime':
                    finalSubs['mail_datetime'] = placeholdersUtils.failSafePlaceholders(curr_message.date);
                    break;
                case 'current_datetime':
                    finalSubs['current_datetime'] = placeholdersUtils.failSafePlaceholders(new Date().toString());
                    break;
                case 'account_email_address':
                    let current_identity = await getCurrentIdentity(curr_message, true);
                    finalSubs['account_email_address'] = placeholdersUtils.failSafePlaceholders(current_identity.email);
                    break;
                case 'tags_current_email':
                    // A ComposeDetails has no tags: nothing to name, and no list to read.
                    let tags_current_email_array = Array.isArray(curr_message.tags) && curr_message.tags.length > 0
                        ? await transformTagsLabels(curr_message.tags, (await tagsList())[1])
                        : [];
                    finalSubs['tags_current_email'] = placeholdersUtils.failSafePlaceholders(tags_current_email_array.join(", "));
                    break;
                case 'calendar_categories':
                    // The calendar event action has already asked Sparks once for this extraction.
                    if (finalSubs['calendar_categories'] === undefined) {
                        const capabilities = msg_text?.calendar_capabilities ?? await getSparksCapabilities();
                        finalSubs['calendar_categories'] = JSON.stringify(capabilities.calendarCategories);
                    }
                    break;
                case 'tags_full_list':
                    finalSubs['tags_full_list'] = placeholdersUtils.failSafePlaceholders((await tagsList())[0]);
                    break;
                case 'thunderai_def_sign':
                    let prefs_def_sign = await mztaPrefs.getPrefs(['default_sign_name']);
                    finalSubs['thunderai_def_sign'] = placeholdersUtils.failSafePlaceholders(prefs_def_sign.default_sign_name);
                    break;
                case 'thunderai_def_lang':
                    let prefs_def_lang = await mztaPrefs.getPrefs(['default_chatgpt_lang']);
                    finalSubs['thunderai_def_lang'] = placeholdersUtils.failSafePlaceholders(prefs_def_lang.default_chatgpt_lang);
                    break;
                case 'thunderai_translate_lang':
                    // The target language falls back on default_chatgpt_lang, as the background
                    // does when it decides whether to translate at all: otherwise an empty
                    // translate_lang would send the literal token to the AI.
                    let prefs_translate_lang = await mztaPrefs.getPrefs(['translate_lang', 'default_chatgpt_lang']);
                    finalSubs['thunderai_translate_lang'] = placeholdersUtils.failSafePlaceholders(prefs_translate_lang.translate_lang || prefs_translate_lang.default_chatgpt_lang);
                    break;
                case 'thunderai_translate_exclude_lang':
                    let prefs_translate_exclude_lang = await mztaPrefs.getPrefs(['translate_exclude_lang']);
                    finalSubs['thunderai_translate_exclude_lang'] = placeholdersUtils.failSafePlaceholders(prefs_translate_exclude_lang.translate_exclude_lang);
                    break;
                case 'mail_attachments_info':
                    let attachments_info_string = "";
                    let attachments_info = await browser.messages.listAttachments(curr_message.id);
                    if(attachments_info && attachments_info.length > 0){
                        attachments_info_string = attachments_info.map(att => "\"" + att.name + "\" [" + att.contentType + "] (" + Math.round(att.size / 1024) + " KB)").join("\n");
                    }
                    attachments_info_string = attachments_info_string.trimEnd();
                    finalSubs['mail_attachments_info'] = placeholdersUtils.failSafePlaceholders(attachments_info_string);
                    // console.log(">>>>>>>>>> mail_attachments_info: " + finalSubs['mail_attachments_info']);
                    break;
                case 'empty':
                    finalSubs['empty'] = '';
                    break;
                default:
                    // The placeholders of an external integration (js/mzta-ext-integrations.js).
                    if (findExtIntegration(currPH.id)) {
                        finalSubs[currPH.id] = placeholdersUtils.failSafePlaceholders(await extPlaceholder(currPH.id));
                    }
                    // TODO Manage custom placeholders https://github.com/micz/ThunderAI/issues/156
                    break;
            }
        }
        // console.log(">>>>>>>>>> finalSubs: " + JSON.stringify(finalSubs));
        return finalSubs;
    },

    failSafePlaceholders(element){
        //console.log(">>>>>>>>>> failSafePlaceholders element: " + JSON.stringify(element));
        if(element === null || element === undefined){
            return '';
        }
        return element;
    },

}