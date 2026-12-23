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

export const special_prompts_with_integration = ['add_tags', 'spamfilter', 'summarize', 'get_calendar_event', 'get_task', 'translate'];

// The Ollama reasoning levels offered when the server does not report which ones the
// selected model accepts (buildOllamaThinkOptions() in pages/_lib/connection-ui.js), also
// named by the policy validation's warning (js/mzta-managed.js). Here, not in
// connection-ui.js, for the same reason as valid_connection_types below.
export const OLLAMA_THINK_LEVELS = ['low', 'medium', 'high', 'max'];

// Every valid value of connection_type / {prefix}_connection_type / prompt.api_type.
// Lives here rather than in pages/_lib/connection-ui.js because the background page also
// needs it (enterprise policy validation) and cannot import that module: it pulls in
// TomSelect and every API client. connection-ui.js builds its <option> catalogue from
// this list, so the two can never drift.
// An empty string is NOT in this list: it is the separate "not selected yet" / "inherit
// the global connection" state.
export const valid_connection_types = [
    'chatgpt_web',
    'chatgpt_api',
    'google_gemini_api',
    'anthropic_api',
    'ollama_api',
    'openai_comp_api',
    'open_responses_api'
];

export const integration_options_config = {
    chatgpt: {
        api_key: '',
        model: '',
        developer_messages: '',
        temperature: '',
        store: false,
        reasoning_summary: '',
        reasoning_effort: '',
        extra_body: '',
        max_output_tokens: 0,
        verbosity: '',
        text_format: '',
        text_format_schema_name: '',
        text_format_schema: '',
        // Kept as a string, not a number: an empty pref must stay distinguishable
        // from a legitimate 0, which is a valid value.
        top_p: '',
        truncation: '',
        prompt_cache_key: '',
        service_tier: '',
        safety_identifier: '',
        include_encrypted_reasoning: false
    },
    ollama: {
        host: '',
        api_key: '',
        model: '',
        num_ctx: 0,
        temperature: '',
        // A level, not a flag: '' (off), 'true' (plain boolean true, for models that
        // take no level), or 'low'|'medium'|'high'|'max'. Declared as a string on
        // purpose — the boolean branch in mzta-special-commands.js would otherwise
        // coerce a per-prompt level back to true/false.
        think: '',
        format_json: false,
        keep_alive: '',
        system_prompt: '',
        extra_options: ''
    },
    openai_comp: {
        host: '',
        model: '',
        api_key: '',
        use_v1: true,
        chat_name: 'OpenAI Comp',
        temperature: '',
        // '' (not sent), or 'none'|'low'|'medium'|'high', sent as reasoning_effort. An
        // extra_body entry for it wins [#1044].
        reasoning_effort: '',
        // Filter the fetched model list: no non-chat or deprecated model, "-latest"
        // aliases first. Only the "Update list" button reads it [#1044].
        chat_models_only: false,
        extra_body: '',
        // A JSON object of request headers, sent with every request of the connection.
        extra_headers: ''
    },
    // The Open Responses spec (POST {host}[/v1]/responses) [#1059]. Only spec fields are
    // sent; see js/api/open_responses.js.
    open_responses: {
        host: '',
        model: '',
        api_key: '',
        use_v1: true,
        chat_name: 'Open Responses',
        // Sent as the top-level `instructions` field (the system prompt) when not empty.
        instructions: '',
        // Kept as strings, not numbers: an empty pref must stay distinguishable
        // from a legitimate 0, which is a valid value for both.
        temperature: '',
        top_p: '',
        // 0 = not sent; otherwise at least 16, as for the OpenAI Responses integration.
        max_output_tokens: 0,
        // '' (not sent) or a value of the spec's enumeration, sent as reasoning.effort /
        // reasoning.summary. An extra_body `reasoning` entry wins.
        reasoning_effort: '',
        reasoning_summary: '',
        // Off: stateless, the whole history with every turn. On: store: true and the next
        // turn continues with previous_response_id.
        store: false,
        extra_body: '',
        // A JSON object of request headers, sent with every request of the connection.
        extra_headers: ''
    },
    google_gemini: {
        api_key: '',
        model: '',
        system_instruction: '',
        thinking_budget: '',
        temperature: '',
        max_output_tokens: 0,
        // Kept as strings, not numbers: an empty pref must stay distinguishable
        // from a legitimate 0, which is a valid value for both.
        top_p: '',
        top_k: '',
        extra_body: ''
    },
    anthropic: {
        api_key: '',
        model: '',
        version: '2023-06-01',
        max_tokens: 4096,
        system_prompt: '',
        temperature: '',
        // Kept as strings, not numbers: an empty pref must stay distinguishable
        // from a legitimate 0, which is a valid value for both.
        top_p: '',
        top_k: '',
        // One stop sequence per line. Empty lines are dropped at request-build
        // time, never at save time.
        stop_sequences: '',
        extended_thinking_budget: 0,
        effort: ''
    }
};

// Every string option must have an explicit privacy-boundary decision. The
// static coverage test rejects additions that are not classified here. This is
// metadata only: it changes no preference defaults, policy values or settings UI.
export const integration_content_fields = {
    chatgpt: {
        text: ['developer_messages', 'text_format_schema_name', 'prompt_cache_key', 'safety_identifier'],
        json: ['extra_body', 'text_format_schema'],
        nonContent: ['api_key', 'model', 'temperature', 'reasoning_summary', 'reasoning_effort',
            'verbosity', 'text_format', 'top_p', 'truncation', 'service_tier']
    },
    ollama: {
        text: ['system_prompt'],
        json: ['extra_options'],
        nonContent: ['host', 'api_key', 'model', 'temperature', 'think', 'keep_alive']
    },
    openai_comp: {
        text: [],
        json: ['extra_body'],
        // Request headers carry no mail content, and may carry a secret.
        nonContent: ['host', 'model', 'api_key', 'chat_name', 'temperature', 'reasoning_effort', 'extra_headers']
    },
    open_responses: {
        text: ['instructions'],
        json: ['extra_body'],
        // Request headers carry no mail content, and may carry a secret.
        nonContent: ['host', 'model', 'api_key', 'chat_name', 'temperature', 'top_p',
            'reasoning_effort', 'reasoning_summary', 'extra_headers']
    },
    google_gemini: {
        text: ['system_instruction'],
        json: ['extra_body'],
        nonContent: ['api_key', 'model', 'thinking_budget', 'temperature', 'top_p', 'top_k']
    },
    anthropic: {
        text: ['system_prompt', 'stop_sequences'],
        json: [],
        nonContent: ['api_key', 'model', 'version', 'temperature', 'top_p', 'top_k', 'effort']
    }
};

const integration_settings_template = {
    use_specific_integration: false,
    connection_type: 'chatgpt_api',
};

const global_integration_settings = { ...integration_settings_template };

for (const [integration, options] of Object.entries(integration_options_config)) {
    for (const [key, value] of Object.entries(options)) {
        global_integration_settings[`${integration}_${key}`] = value;
    }
}

let generated_prefs = {};

special_prompts_with_integration.forEach(prompt_prefix => {
    for (const [key, value] of Object.entries(integration_settings_template)) {
        generated_prefs[`${prompt_prefix}_${key}`] = value;
    }
});

export function getDynamicSettingsDefaults(keysFilter = []) {
    let defaults = {};
    special_prompts_with_integration.forEach(prefix => {
        const keys = keysFilter.length > 0 ? keysFilter : Object.keys(integration_settings_template);
        keys.forEach(key => {
             defaults[`${prefix}_${key}`] = prefs_default[`${prefix}_${key}`];
        });
    });
    return defaults;
}

export function getDynamicSettingValue(prefs, prefix, settingName) {
    return prefs[`${prefix}_${settingName}`];
}

// DEFAULTS MUST BE THE CONSERVATIVE CHOICE: feature off, nothing new sent anywhere.
// An organization whose enterprise policy sets "_lock_unlisted": true gets every preference
// its policy does not name locked at the value declared here - including every preference a
// later version adds, from the first start after the update, before the administrator has
// read the release notes. A default that turns something on, or sends data to a provider,
// turns it on for that whole fleet with no way for the user to opt out. If a new default
// cannot be conservative, say why in the review. See claude-spec/08-managed-configuration.md
// "Strict mode".
export const prefs_default = {
    ...global_integration_settings,
    do_debug: false,
    chatgpt_win_height: 800,
    chatgpt_win_width: 700,
    chatgpt_win_top: '',
    chatgpt_win_left: '',
    chatgpt_win_save_position: false,
    // Last view chosen on the Manage Custom Prompts page: 'split' (list + detail editor)
    // or 'table' (dense overview). UI state only, never read outside that page.
    custom_prompts_view: 'split',
    default_chatgpt_lang: '',
    default_sign_name: '',
    reply_type: 'reply_all',
    // Empty means "no AI connection selected yet": a new user is guided to the setup wizard
    // instead of having a provider forced on them.
    // Values: 'chatgpt_web', 'chatgpt_api', 'ollama_api', 'openai_comp_api', 'open_responses_api', 'google_gemini_api', 'anthropic_api'
    connection_type: '',
    chatgpt_web_model: '',
    chatgpt_web_tempchat: false,
    // Opt-in: verify the model on ChatGPT's newer model picker by opening its menu (see checkGPTModel())
    chatgpt_web_model_extended_check: false,
    chatgpt_web_project: '',
    chatgpt_web_custom_gpt: '',
    chatgpt_web_load_wait_time: 1000,
    special_command_timeout: 120000,   // ms before a hung special command (API worker) is aborted
    // ms without any data before an API stream is given up (#999); 0 = no idle timeout. No UI:
    // set it in storage or by policy. Read by the workers through resolveIdleTimeoutMs().
    api_stream_idle_timeout: 120000,
    batch_max_concurrency: 1,   // max messages processed at once by one processEmails() batch (auto add tags / spam filter / summarize / translate, on receive or from the context menu); each message runs its features in series
    dynamic_menu_force_enter: false,
    placeholders_use_default_value: false,
    hide_thinking: true,
    // Show the token counts the API reports under each answer in the chat, plus a
    // session total in the header. Off by default: it is extra chrome most users do
    // not want, and the web-only integrations cannot report it at all.
    chat_show_usage_data: true,
    api_webchat_font_scale: 1.0,   // font zoom factor for the API webchat (1.0 = 100%)
    // Default comparison unit of the proofreading change picker: 'words' or
    // 'sentences'. A prompt can override it; '' on a prompt means "inherit this".
    diff_granularity: 'words',
    // Mask personal data through the ThunderAI Privacy companion. The one activation
    // switch: the companion's settings page only mirrors it (claude-spec/09-ai-processing.md).
    ai_processing_enabled: false,
    // No UI, meant for a policy: when ThunderAI Privacy is installed without its model,
    // ask it to download the model (once per start of either add-on). Off by default:
    // the model is a large download from Hugging Face, made by every machine.
    ai_processing_model_autodownload: false,
    // Read the QNote note of a message for the {%qnote_text%} / {%qnote_datetime%} placeholders
    // (js/mzta-qnote.js, #980). Off by default: the note then reaches the AI provider.
    qnote_integration: false,
    max_prompt_length: 30000,   // max string length for prompt
    add_tags: false,
    add_tags_maxnum: 3,
    add_tags_max_messages: 0,   // max messages tagged at once from the context menu (0 = no limit); above this the user is warned and the operation is blocked. Automatic tagging is not capped
    add_tags_hide_exclusions: false,
    add_tags_exclusions_exact_match: false,
    // Tags never assigned (substring match unless add_tags_exclusions_exact_match). Array of
    // strings; the storage key predates its declaration here, so existing lists carry over.
    add_tags_exclusions: [],
    // Per-account Add Tags overrides: { <account id>: { <global key>: value, ..., prompt_text: text } }.
    // A key missing from an account's entry inherits the global value. See js/mzta-addtags-account-settings.js.
    add_tags_account_settings: {},
    add_tags_first_uppercase: true,
    add_tags_force_lang: true,
    add_tags_auto: false,
    add_tags_auto_force_existing: false,
    add_tags_auto_only_inbox: true,
    add_tags_auto_include_sent: false,  // Auto tagging normally skips the sent folder, this re-enables it
    add_tags_auto_uselist: false,
    add_tags_auto_uselist_list: '',
    add_tags_enabled_accounts: [],
    // Policy-only: profile-independent matchers ("user@x", "@x", "*@x", "local") that replace
    // add_tags_enabled_accounts while a policy supplies them. See resolveEnabledAccounts().
    add_tags_enabled_accounts_match: [],
    get_calendar_event: true,
    get_calendar_event_from_clipboard: false,  // Enable calendar event from clipboard menu item
    get_task: true,
    calendar_enforce_timezone: false,
    calendar_timezone: '',
    calendar_no_selection: false,   // If true do not ask for selection, but use the full prompt
    calendar_append_email_link: false,  // Append a mid: link to the source email to the event description (added by code, never sent to the AI)
    calendar_preferred_id: '',          // Id of the calendar for new events, '' = the calendar selected in Thunderbird. Sent to Sparks next to the AI's JSON, never inside it
    task_append_email_link: false,      // Same, for the task description
    calendar_reminder_enabled: false,   // Ask the AI for a reminder (reminderMinutes) and send "no reminder" when it returns none. If false, reminderMinutes is always dropped (Thunderbird default reminder)
    calendar_reminder_rules: '',        // Optional natural-language reminder rules appended to the prompt when calendar_reminder_enabled is true
    task_reminder_enabled: false,       // Same, for tasks
    task_reminder_rules: '',            // Same, for tasks
    spamfilter: false,
    spamfilter_threshold: 70,
    spamfilter_enabled_accounts: [],
    // Policy-only, same as add_tags_enabled_accounts_match above.
    spamfilter_enabled_accounts_match: [],
    spamfilter_skip_addresses: [],
    spamfilter_block_addresses: [],   // Senders always reported as spam (score 100) without asking the AI
    spamfilter_skip_addressbook: false,
    spamfilter_show_msg_panel: true,
    spamfilter_only_inbox: false,   // If true, auto spam filter runs only on inbox folders
    // Per-message data storage (js/mzta-storage.js), one set per type, set on the storage
    // management page (pages/storage/). Every result is saved; the cleanup removes:
    //   *_storage_max_entries / *_storage_max_age_days: the oldest records beyond this count /
    //     older than this age; 0 = no limit
    //   *_storage_error_max_age_days: the records holding an error older than this age; 0 = no limit
    spamfilter_storage_max_entries: 0,
    spamfilter_storage_max_age_days: 0,
    spamfilter_storage_error_max_age_days: 90,
    message_storage_cleanup_auto: true,   // the scheduled cleanup of the per-message data (every 24 hours)
    // Policy-only, no control in any page: the records a bulk removal of the per-message data
    // handles per lot (it releases the storage lock between two lots, so the writes of the
    // background are not held up for the whole operation). 1 to 10000.
    message_storage_batch_size: 100,
    summarize: false,
    summarize_auto: 1,                   // 0: disabled, 1: manual button, 2: automatic on message open, 3: generate on email receive
    summarize_display_mode: 'inline',    // 'inline' or 'webchat'
    summarize_max_messages: 20,          // max number of messages summarized at once (webchat mode); above this the user is warned and the operation is blocked
    summarize_max_display_length: 0,     // 0 = no limit, otherwise max chars shown inline
    summarize_strip_formatting: false,   // strip HTML/markdown formatting from AI summary
    summarize_force_lang: false,         // always write the summary in summarize_lang (or default_chatgpt_lang)
    summarize_lang: '',                  // summary language when summarize_force_lang is on, fallback on default_chatgpt_lang
    summarize_auto_senders: false,       // auto-summarize emails coming from the addresses in the list below
    summarize_auto_senders_list: [],     // sender addresses or domain patterns ("@domain.com", "*@domain.com")
    summarize_storage_max_entries: 0,    // see spamfilter_storage_max_entries
    summarize_storage_max_age_days: 0,
    summarize_storage_error_max_age_days: 90,
    translate: true,
    translate_auto: 0,                   // 0: disabled, 1: manual button, 2: automatic on message open, 3: generate on email receive
    translate_max_display_length: 0,     // 0 = no limit, otherwise max chars shown inline
    translate_lang: '',                  // target language, fallback on default_chatgpt_lang
    translate_exclude_lang: '',          // languages to do not translate
    translate_storage_max_entries: 0,    // see spamfilter_storage_max_entries
    translate_storage_max_age_days: 0,
    translate_storage_error_max_age_days: 90,
    ...generated_prefs
}
