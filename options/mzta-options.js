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
  prefs_default,
  getDynamicSettingsDefaults,
  getDynamicSettingValue,
  special_prompts_with_integration
} from './mzta-options-default.js';
import { taLogger } from '../js/mzta-logger.js';
import {
  checkSparksPresence,
  openTab,
  toWindowCoordinate,
  isAPIKeyValue,
  getConnectionType,
  hasNoConnectionSelected,
  setTomSelectBorder,
  getMiczItUrl,
  getMessageStorageUsedSpace,
  supportsUsageData
} from '../js/mzta-utils.js';
import {
  taStorage,
  isMirrorKey
} from '../js/mzta-storage.js';
import {
  injectConnectionUI,
  updateAnthropicModelCapabilityUI,
  updateOllamaModelCapabilityUI,
  updateOpenAIModelCapabilityUI,
  varConnectionUI,
  showConnectionOptions,
  updateWarnings,
  hasEmptyValueOption,
  ensureRestorableOption,
  checkJsonFields,
  getConnectionTypeLabel
} from '../pages/_lib/connection-ui.js';
import {
  isTestableConnection,
  runConnectionTest,
  setConnTestState,
  showConnTestResult
} from '../js/mzta-connection-test.js';
import { mztaPrefs } from '../js/mzta-prefs.js';
import { pageProcessingClient } from '../js/mzta-ai-processing-client.js';
import {
  applyManagedUI,
  showManagedBanner,
  isLockedKey,
  setDisabledRespectingManaged,
  isSetupWizardDisabled,
  disableForManagedRestriction
} from '../pages/_lib/managed-ui.js';
import { isPermissionGatedPref } from '../js/mzta-feature-permissions.js';
import { maskUrlCredentials } from '../js/mzta-endpoint-policy.js';
import {
  bindPermissionToggle,
  showLockedPermissionWarning
} from '../pages/_lib/permission-toggle.js';
import {
  getUserApprovedInsecureOrigins,
  revokeInsecureOrigin
} from '../js/mzta-endpoint-approvals.js';
import {
  getQNoteStatus,
  requestQNoteAccess,
  QNOTE_REASONS
} from '../js/mzta-qnote.js';

let taLog = new taLogger("mzta-options",true);

function saveOptions(e) {
  e.preventDefault();
  let options = {};
  let element = e.target;
  // A feature gated by an optional permission is written by its own handler, and only once the
  // permission is granted (bindPermissionToggle() in pages/_lib/permission-toggle.js).
  if (isPermissionGatedPref(element.id)) return;

    switch (element.type) {
      case 'checkbox':
        options[element.id] = element.checked;
        taLog.log('Saving option: ' + element.id + ' = ' + element.checked);
        break;
      case 'number':
        options[element.id] = element.valueAsNumber;
        taLog.log('Saving option: ' + element.id + ' = ' + element.valueAsNumber);
        break;
      case 'text':
        options[element.id] = element.value.trim();
        // A host field may hold a user name and password: never logged (spec 04 "Custom endpoint policy").
        taLog.log('Saving option: ' + element.id + ' = ' +
            (element.id.endsWith('_host') ? maskUrlCredentials(element.value) : element.value));
        break;
      case 'password':
        options[element.id] = element.value.trim();
        taLog.log('Saving option: ' + element.id + ' = *********');
        break;
      case 'select-one':
        options[element.id] = element.value;
        taLog.log('Saving option: ' + element.id + ' = ' + element.value);
        break;
      case 'textarea':
        options[element.id] = element.value.trim();
        taLog.log('Saving option: ' + element.id + ' = ' + element.value.trim());
        break;
      default:
          console.error("[ThunderAI] Unhandled input type:", element.type);
    }

  // Guard the default: branch above, which leaves `options` empty — the previous
  // set(options) wrote nothing in that case, so nothing must be written here either.
  if (Object.prototype.hasOwnProperty.call(options, element.id)) {
    mztaPrefs.setPref(element.id, options[element.id]);
  }
}

async function restoreOptions() {
  function setCurrentChoice(result) {
    document.querySelectorAll(".option-input").forEach(element => {
      if(!element.id) return;
      taLog.log("Options restoring " + element.id + " = " + (isAPIKeyValue(element.id) ? "****************" : result[element.id]));
      switch (element.type) {
        case 'checkbox':
          element.checked = result[element.id] || false;
          break;
        case 'number':
          // The window position has no default: anything that is not a saved coordinate
          // (the '' default, the null of a cleared field) shows as an empty field, not 0.
          if(element.id == 'chatgpt_win_top' || element.id == 'chatgpt_win_left'){
            element.value = toWindowCoordinate(result[element.id]) ?? '';
            break;
          }
          let default_number_value = 0;
          if(element.id == 'chatgpt_win_height') default_number_value = prefs_default.chatgpt_win_height;
          if(element.id == 'chatgpt_win_width') default_number_value = prefs_default.chatgpt_win_width;
          if(element.id == 'special_command_timeout') default_number_value = prefs_default.special_command_timeout;
          if(element.id == 'api_stream_idle_timeout') default_number_value = prefs_default.api_stream_idle_timeout;
          if(element.id == 'batch_max_concurrency') default_number_value = prefs_default.batch_max_concurrency;
          element.value = result[element.id] ?? default_number_value;
          break;
        case 'text':
        case 'password':
          let default_text_value = '';
          if(element.id == 'default_chatgpt_lang') default_text_value = prefs_default.default_chatgpt_lang;
          element.value = result[element.id] || default_text_value;
          break;
        case 'select-one':
          let default_select_value = '';
          if(element.id == 'reply_type') default_select_value = 'reply_all';
          // Without a default this select would restore to '', which matches no
          // option, and the control would render blank.
          if(element.id == 'diff_granularity') default_select_value = prefs_default.diff_granularity;
          // No fallback for connection_type: an empty value means "no connection
          // selected yet" and must stay empty, so the placeholder option shows.
          ensureRestorableOption(element, result[element.id]);
          element.value = result[element.id] || default_select_value;
          // connection_type and the ChatGPT reasoning selects have a dedicated option
          // for the empty value, so let the assignment above select it; every other
          // select has no empty option and must show a blank control instead.
          if (element.value === '' && !hasEmptyValueOption(element.id)) {
            element.selectedIndex = -1;
          }
          if (element.tomselect) {
            element.tomselect.setValue(element.value, true);
            setTomSelectBorder(element.tomselect);
          }
          break;
        case 'textarea':
          element.value = result[element.id];
          break;
        default:
          console.error("[ThunderAI] Unhandled input type:", element.type);
      }
    });
  }

  let getting = await mztaPrefs.getAllPrefs();
  setCurrentChoice(getting);
}

// Per-provider base tint colours (same palette used in mzta-options.css and
// documented in the design). Used to colour the per-feature "specific API"
// indicator pill. A direct map is used (rather than reading a row's computed
// background) because the connection rows are now visually restyled and no
// longer carry a solid per-provider background.
const CONN_TINT_RGB = {
  chatgpt_web:       '180, 83, 14',
  chatgpt_api:       '10, 83, 214',
  google_gemini_api: '150, 120, 12',
  anthropic_api:     '168, 20, 80',
  ollama_api:        '31, 122, 46',
  openai_comp_api:   '122, 43, 191',
  open_responses_api: '13, 128, 128',
};

function getConnectionTypeColor(value) {
  const rgb = CONN_TINT_RGB[value];
  return rgb ? `rgb(${rgb})` : '';
}

function getContrastTextColor(bgColor) {
  const match = bgColor.match(/\d+/g);
  if (!match || match.length < 3) return '';
  const [r, g, b] = match.map(Number);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.5 ? '#222' : '#eee';
}

function updateSpecificApiIndicators(prefs_opt) {
  for (const prefix of special_prompts_with_integration) {
    const indicator = document.getElementById(`${prefix}_specific_api_indicator`);
    if (!indicator) continue;
    const useSpecific = getDynamicSettingValue(prefs_opt, prefix, 'use_specific_integration');
    const connType = getDynamicSettingValue(prefs_opt, prefix, 'connection_type');
    // The flag alone is not enough: "on" with an empty type is a legitimate in-progress
    // state, not a corrupt one. A mandatory integration forces the checkbox on while
    // _persistMandatoryIntegration() withholds the flag until a usable type is picked, and
    // unchecking the box clears the type without clearing the flag. Either way
    // getConnectionType() falls back to the global connection, so there is no per-feature
    // provider to announce and the pill stays hidden.
    if (useSpecific && !hasNoConnectionSelected(connType)) {
      const apiName = getConnectionTypeLabel(connType);
      const bgColor = getConnectionTypeColor(connType);
      indicator.textContent = browser.i18n.getMessage('prefs_specific_api_indicator', [apiName]);
      indicator.style.backgroundColor = bgColor;
      indicator.style.color = getContrastTextColor(bgColor);
      indicator.style.display = 'inline-block';
    } else {
      indicator.textContent = '';
      indicator.style.backgroundColor = '';
      indicator.style.color = '';
      indicator.style.display = 'none';
    }
  }
}

function disable_MaxPromptLength(){
  let maxPromptLength = document.getElementById('max_prompt_length');
  let conntype_select = document.getElementById("connection_type");
  // API-only setting: irrelevant for ChatGPT Web and until a connection is chosen.
  const irrelevant = (conntype_select.value === "chatgpt_web") || hasNoConnectionSelected(conntype_select.value);
  setDisabledRespectingManaged(maxPromptLength, irrelevant);
  let maxPromptLength_tr = document.getElementById('max_prompt_length_tr');
  // Follow relevance, not the input's disabled flag: a policy lock also disables the
  // field, and that must grey it out rather than hide the row it explains.
  maxPromptLength_tr.style.display = irrelevant ? 'none' : '';
}

// Show the "Show usage data in chat" row only when at least one integration that
// could actually report those counts is configured: the global connection, or any
// per-feature specific integration. A web-only setup (ChatGPT Web and nothing else)
// never sees the row, because no web interface exposes token counts.
//
// The per-feature integrations are included even though they drive the automatic
// features, which have no chat UI: a feature integration is still a "currently
// configured integration", and hiding the row while one is set would be arbitrary.
// prefs_opt is the same snapshot the feature rows read; the live select value wins
// over its stored connection_type, since this runs in reaction to that select.
function disable_ChatShowUsageData(prefs_opt){
  let row = document.getElementById('chat_show_usage_data_tr');
  if(!row) return;
  let conntype_select = document.getElementById('connection_type');
  const global_type = conntype_select ? conntype_select.value : '';

  // Every connection type in play: the global one plus each feature that opted out
  // of it. getConnectionType() falls back to the global type on its own, so a feature
  // without a specific integration simply repeats it -- harmless for an "any of" test.
  const tempPrefs = { ...prefs_opt, connection_type: global_type };
  const types = [global_type];
  for(const prefix of special_prompts_with_integration){
    types.push(getConnectionType(tempPrefs, null, prefix));
  }

  const visible = types.some(t => supportsUsageData(t));
  row.style.display = visible ? '' : 'none';

  // The note about server-dependent availability belongs to the OpenAI Compatible and
  // Open Responses endpoints alone, so it follows the types actually in use rather than
  // the row.
  let note = document.getElementById('chat_show_usage_data_openai_comp_note');
  if(note) note.style.display = types.includes('openai_comp_api') ? '' : 'none';
  let note_or = document.getElementById('chat_show_usage_data_open_responses_note');
  if(note_or) note_or.style.display = types.includes('open_responses_api') ? '' : 'none';
}

// Show the "Manage settings" link for a feature only when its flag is enabled;
// hide it entirely otherwise (previously it was only disabled/greyed out).
function setFeatureManageVisibility(btn, visible){
  if(!btn) return;
  btn.style.display = visible ? '' : 'none';
  btn.disabled = visible ? '' : 'disabled';
}

// Why an API-driven feature can't be used with the current connection:
//   no_connection -> nothing selected yet (the setup wizard banner covers it)
//   chatgpt_web   -> ChatGPT Web has no API
// Both disable the feature, but only chatgpt_web shows the "switch to an API
// integration" hint (warn_API_needed) — that text is about ChatGPT Web and would
// be misleading when no provider has been chosen at all.
function getFeatureConnState(prefs_opt, prefix){
  let conntype_select = document.getElementById("connection_type");
  // The live select value must win: it is the not-yet-persisted choice this call is
  // reacting to, while prefs_opt is the storage snapshot. Keep it last in the spread.
  const tempPrefs = {
      ...prefs_opt,
      connection_type: conntype_select.value
  };
  let effective = getConnectionType(tempPrefs, null, prefix);
  let no_connection = hasNoConnectionSelected(effective);
  return {
    no_connection: no_connection,
    // ChatGPT Web is deliberately NOT disabling: the per-feature API is configured from
    // the feature's own settings page, which is only reachable once the feature is on, so
    // forcing it off here would make that page unreachable and the setup impossible. The
    // amber "API needed" badge already states the requirement, and the real gate lives
    // downstream (menus and body buttons both judge the *effective* connection).
    disabled: no_connection,
    show_api_warning: (effective === "chatgpt_web")
  };
}

// The amber "you need an API integration" hint next to a feature row. Explicit
// 'inline-block' because .warn_API_needed is display:none in the stylesheet (no flash
// before this runs), so '' would leave the span hidden.
// Single place that flips it, so the six API-driven rows can't drift apart again.
function setApiWarnVisibility(prefix, show){
  let warn = document.getElementById(prefix + '_warn_API_needed');
  if(warn) warn.style.display = show ? 'inline-block' : 'none';
}

// Shared handling for the four API-driven feature rows (add_tags, spamfilter,
// summarize, translate): they differ only by element ids.
function disable_ApiFeature(prefs_opt, prefix, manageBtnId){
  let checkbox = document.getElementById(prefix);
  if(!checkbox) return;
  let state = getFeatureConnState(prefs_opt, prefix);

  let checked_original = checkbox.checked;
  // Only the "nothing selected at all" state clears the flag. With ChatGPT Web the user
  // is on their way to configuring a per-feature API, and that page is behind this very
  // toggle — clearing it here used to strand them: the feature switched itself back off
  // between enabling it and finishing the setup.
  // Never for a policy-locked flag: a policy-enabled feature with an unusable connection
  // stays on (see _reconcileFeatureFlags() in mzta-background.js), so the page must keep
  // showing the enforced value rather than a switch-off the write guard would refuse anyway.
  if (!isLockedKey(prefix)) {
    checkbox.checked = state.disabled ? false : checkbox.checked;
  }
  // With no connection selected the toggle is greyed out: there is nothing to
  // enable the feature against yet. A policy-locked toggle stays disabled regardless.
  setDisabledRespectingManaged(checkbox, state.no_connection);

  setFeatureManageVisibility(document.getElementById(manageBtnId), checkbox.checked);
  setApiWarnVisibility(prefix, state.show_api_warning);

  if(checked_original != checkbox.checked){
    mztaPrefs.setPref(prefix, checkbox.checked);
  }
}

function disable_AddTags(prefs_opt){
  disable_ApiFeature(prefs_opt, 'add_tags', 'btnManageTagsInfo');
}

function disable_SpamFilter(prefs_opt){
  disable_ApiFeature(prefs_opt, 'spamfilter', 'btnManageSpamFilterInfo');
}

function disable_Summarize(prefs_opt){
  disable_ApiFeature(prefs_opt, 'summarize', 'btnManageSummarizeInfo');
}

function disable_Translate(prefs_opt){
  disable_ApiFeature(prefs_opt, 'translate', 'btnManageTranslateInfo');
}

async function disable_GetCalendarEvent(prefs_opt){
  let get_calendar_event = document.getElementById('get_calendar_event');
  let get_task = document.getElementById('get_task');
  let no_sparks_tr = document.getElementById('no_sparks');
  let no_sparks_text = document.getElementById('no_sparks_text');
  let wrong_sparks_text = document.getElementById('wrong_sparks_text');
  let is_spark_present = await checkSparksPresence();
  // These features need an API, so they follow the same rule as the other API-driven
  // rows: only "no connection selected" takes them away, while ChatGPT Web leaves them
  // usable and merely shows the warn_API_needed hint (the per-feature API is configured
  // from the feature's own settings page, which is reachable only once it is enabled).
  // Judged per feature, so a specific integration keeps them available whatever the
  // global connection is.
  let cal_state = getFeatureConnState(prefs_opt, 'get_calendar_event');
  let task_state = getFeatureConnState(prefs_opt, 'get_task');
  let cal_unusable = cal_state.disabled;
  let task_unusable = task_state.disabled;
  setApiWarnVisibility('get_calendar_event', cal_state.show_api_warning);
  setApiWarnVisibility('get_task', task_state.show_api_warning);
  // Sparks presence is an orthogonal requirement: both features live in that add-on.
  const cal_hidden = cal_unusable || !(is_spark_present == 1);
  const task_hidden = task_unusable || !(is_spark_present == 1);
  setDisabledRespectingManaged(get_calendar_event, cal_hidden);
  setDisabledRespectingManaged(get_task, task_hidden);
  // Row visibility follows usability, not the input's disabled flag: a policy lock also
  // disables the control, and that must grey the row out rather than remove it.
  let get_calendar_event_tr_elements = document.querySelectorAll('.get_calendar_event_tr');
  get_calendar_event_tr_elements.forEach(get_calendar_event_tr => {
    get_calendar_event_tr.style.display = cal_hidden ? 'none' : '';
  });
  let get_task_tr_elements = document.querySelectorAll('.get_task_tr');
  get_task_tr_elements.forEach(get_task_tr => {
    get_task_tr.style.display = task_hidden ? 'none' : '';
  });
  // The "Sparks missing" notice is only worth showing when at least one of the two
  // features could actually run: if both are unusable on their connection anyway,
  // the missing add-on is not what stands in the way.
  // #no_sparks is deliberately not a .get_calendar_event_tr: its visibility follows the
  // Sparks add-on, not the calendar-event toggle. Explicit 'block' because the CSS keeps
  // it hidden by default (no flash before this runs), so '' would leave it hidden.
  no_sparks_tr.style.display = ((is_spark_present == 1) || (cal_unusable && task_unusable)) ? 'none' : 'block';
  no_sparks_text.style.display = (is_spark_present == -1) ? 'inline' : 'none';
  wrong_sparks_text.style.display = (is_spark_present == 0) ? 'inline' : 'none';
}

// The last probe of ThunderAI Privacy, kept so that its model updates (download progress)
// can be drawn without asking again.
let privacyCompanion = null;

// The ThunderAI Privacy switch is offered only when a compatible companion answers, but it
// stays visible while it is on: with the companion gone, every AI request is blocked and
// switching it off here is the way out. The notice follows the companion alone.
async function updatePrivacyCompanion(){
  try {
    privacyCompanion = await pageProcessingClient.probe();
  } catch (error) {
    privacyCompanion = null;
  }
  renderPrivacyCompanion();
}

// It can be turned on only once the companion's model is ready, as in the companion's own
// settings page; it can always be turned off. Until then the row offers the download.
function renderPrivacyCompanion(downloadError = null){
  const companion = privacyCompanion;
  const usable = !!(companion?.installed && companion?.compatible);
  const missing = usable && !companion.ready;
  const toggle = document.getElementById('ai_processing_enabled');
  document.getElementById('ai_processing_tr').style.display = (usable || toggle.checked) ? '' : 'none';
  setDisabledRespectingManaged(toggle, !toggle.checked && !(usable && companion.ready));
  // Explicit 'block' because the CSS keeps the notice hidden by default, as #no_sparks.
  document.getElementById('no_privacy').style.display = usable ? 'none' : 'block';
  document.getElementById('no_privacy_text').style.display = companion?.installed ? 'none' : 'inline';
  document.getElementById('wrong_privacy_text').style.display = companion?.installed ? 'inline' : 'none';
  const downloading = missing && companion.downloading;
  document.getElementById('ai_processing_model').style.display = missing ? '' : 'none';
  document.getElementById('ai_processing_model_missing').style.display = downloading ? 'none' : '';
  document.getElementById('ai_processing_model_downloading').textContent = downloading
    ? browser.i18n.getMessage('prefs_OptionText_ai_processing_model_downloading', [String(companion.progress ?? 0)]) : '';
  const progress = document.getElementById('ai_processing_model_progress');
  progress.style.display = downloading ? '' : 'none';
  progress.value = downloading ? (companion.progress ?? 0) : 0;
  document.getElementById('ai_processing_model_error').textContent = downloadError || (missing && !downloading ? companion.error || '' : '');
  document.getElementById('ai_processing_actions').style.display = usable ? '' : 'none';
  const download_btn = document.getElementById('btnAiProcessingDownload');
  download_btn.style.display = missing ? '' : 'none';
  download_btn.disabled = downloading;
}

// ---- QNote integration row [#980] ------------------------------------------------------
// Deliberately outside the connection logic (getFeatureConnState(), disable_ApiFeature(),
// updateNoConnectionBanner()): the QNote placeholders work with every integration, ChatGPT Web
// included. Not a permission-gated toggle either: it needs no Thunderbird permission, only
// QNote's own consent, asked through requestAccess (QNote's modal dialog) and ONLY from the two
// user actions below - never at load, which asks getStatus (it never prompts).

// The last answer of QNote ({ ok, reason } or { ok, access }), null before the first one.
let qnoteState = null;
// A requestAccess waiting for the user's answer in QNote's dialog.
let qnoteWaiting = false;
// Bumped by every requestAccess: the answer to an older one is ignored (a newer one is coming).
let qnoteRequestSeq = 0;
// Bumped each time a requestAccess answer is applied: the load's getStatus, answered after it,
// is older and must not overwrite it.
let qnoteAnswerSeq = 0;

function qnoteStatusText(){
  if (qnoteWaiting) return browser.i18n.getMessage('prefs_qnote_status_waiting');
  if (!qnoteState) return '';
  if (!qnoteState.ok) {
    switch (qnoteState.reason) {
      case QNOTE_REASONS.UNSUPPORTED: return browser.i18n.getMessage('prefs_qnote_status_unsupported');
      case QNOTE_REASONS.NOT_REACHABLE: return browser.i18n.getMessage('prefs_qnote_status_not_reachable');
      default: return browser.i18n.getMessage('prefs_qnote_status_error');
    }
  }
  switch (qnoteState.access) {
    case 'granted': return browser.i18n.getMessage('prefs_qnote_status_granted');
    case 'denied': return browser.i18n.getMessage('prefs_qnote_status_denied');
    default: return browser.i18n.getMessage('prefs_qnote_status_not_granted');   // unknown, pending
  }
}

// The colour of the status line (data-state, see mzta-options.css): green once access is granted,
// red while QNote answers that it is not (denied, unknown, pending). Neutral otherwise: waiting for
// QNote's dialog, no answer yet, or QNote missing/old/in error.
function qnoteStatusState(){
  if (qnoteWaiting || !qnoteState?.ok) return '';
  return qnoteState.access === 'granted' ? 'granted' : 'not_granted';
}

// The row shows once QNote answered with its API, or while the switch is on (with QNote gone,
// switching it off here is the way out). Explicit 'flex' because the CSS hides it by default.
function renderQNote(){
  const toggle = document.getElementById('qnote_integration');
  const usable = qnoteState?.ok === true;
  document.getElementById('qnote_tr').style.display = (usable || toggle.checked) ? 'flex' : 'none';
  const status = document.getElementById('qnote_status');
  status.style.display = toggle.checked ? '' : 'none';
  status.textContent = toggle.checked ? qnoteStatusText() : '';
  const state = toggle.checked ? qnoteStatusState() : '';
  if (state) status.dataset.state = state;
  else delete status.dataset.state;
  const btn = document.getElementById('btnQNoteCheckAccess');
  btn.style.display = toggle.checked ? '' : 'none';
  btn.disabled = qnoteWaiting;
}

async function updateQNote(){
  const answered = qnoteAnswerSeq;
  const result = await getQNoteStatus();
  if (answered !== qnoteAnswerSeq) return;   // a requestAccess answer arrived meanwhile: it is newer
  qnoteState = result;
  renderQNote();
}

// From a user action only: switching the toggle on, or "Check access" (which, with the access
// already decided, just returns the current state, so it works as a refresh too).
async function askQNoteAccess(){
  const seq = ++qnoteRequestSeq;
  qnoteWaiting = true;
  renderQNote();
  const result = await requestQNoteAccess();
  if (seq !== qnoteRequestSeq) return;   // asked again in the meantime: that answer counts
  // Applied even when the switch was turned off while the dialog was open: it is QNote's
  // current state, which the row's visibility follows (the status line stays hidden while off).
  qnoteWaiting = false;
  qnoteState = result;
  qnoteAnswerSeq++;
  renderQNote();
}

// The preference itself is written by saveOptions() (the switch is an .option-input); whatever
// QNote answers, it stays as the user set it: only the status line follows the answer.
function onQNoteToggle(event){
  if (event.target.checked) {
    askQNoteAccess();
  } else {
    // No sequence bump: neither the load's getStatus nor an open dialog's answer is stale for
    // being answered after the switch went off (dropping them hid a row QNote can use).
    qnoteWaiting = false;
    renderQNote();
  }
}

const CONN_TYPES = ["chatgpt_web", "chatgpt_api", "ollama_api", "openai_comp_api", "open_responses_api", "google_gemini_api", "anthropic_api"];

// Setup guide on micz.it behind the "Full guide" link of the provider setup callout.
// Translated in all the micz.it languages. Open Responses has none yet: its link is hidden.
const CONN_GUIDE_PATH = {
  chatgpt_web:       'thunderbird-addon-thunderai/guides/chatgpt-web/',
  chatgpt_api:       'thunderbird-addon-thunderai/guides/openai-api/',
  ollama_api:        'thunderbird-addon-thunderai/guides/ollama/',
  openai_comp_api:   'thunderbird-addon-thunderai/guides/openai-compatible-api/',
  google_gemini_api: 'thunderbird-addon-thunderai/guides/google-gemini/',
  anthropic_api:     'thunderbird-addon-thunderai/guides/claude-api/',
};

// Second link next to "Full guide", only for the providers that have one more page.
// url is already final: the CORS page is translated on micz.it, the status page is English only.
const CONN_EXTRA_LINK = {
  chatgpt_web: { msg: 'prefs_status_page', url: () => 'https://micz.it/thunderbird-addon-thunderai/chatgptweb_status/' },
  ollama_api:  { msg: 'CORS_alternative_1', url: () => getMiczItUrl('thunderbird-addon-thunderai/ollama-cors-information/') },
};

function updateDescription(){
  let conntype_select = document.getElementById("connection_type");
  let conntype = conntype_select.value;
  let desc = document.getElementById("miczDescription");
  for(let t of CONN_TYPES){
    desc.querySelectorAll(".conntype_" + t).forEach(el => {
      el.style.display = (conntype === t) ? "" : "none";
    });
  }
  // Tint the provider setup callout (border/background/pill) to the selected provider.
  for(let t of CONN_TYPES){
    desc.classList.toggle("tint_" + t, conntype === t);
  }
  // Point the provider's links at its pages, hiding the ones it does not have.
  // Their row is moved inside the active provider's span, so it sits below that
  // text and still within the tinted accent bar.
  let links = document.getElementById("mzta_info_links");
  let guide_link = document.getElementById("mzta_info_guide");
  let extra_link = document.getElementById("mzta_info_extra");
  if(links && guide_link && extra_link){
    let guide_path = CONN_GUIDE_PATH[conntype];
    let extra = CONN_EXTRA_LINK[conntype];
    if(guide_path){
      guide_link.href = getMiczItUrl(guide_path);
      guide_link.style.display = "";
    }else{
      guide_link.style.display = "none";
    }
    if(extra){
      extra_link.href = extra.url();
      extra_link.textContent = browser.i18n.getMessage(extra.msg) + " ›";
      extra_link.style.display = "";
    }else{
      extra_link.style.display = "none";
    }
    let active_span = desc.querySelector(".conntype_" + conntype + ".info_specific");
    if((guide_path || extra) && active_span){
      if(links.parentElement !== active_span){
        active_span.appendChild(links);
      }
      links.style.display = "";
    }else{
      links.style.display = "none";
    }
  }
}

// Show the real shortcut assigned to the ThunderAI menu command, so the chips
// stay correct if the user rebinds it. The static Ctrl/Alt/A chips in the HTML
// are kept as a fallback if the command is unavailable or has been cleared.
async function updateShortcutChips(){
  let keys_container = document.getElementById("mzta_shortcut_keys");
  if(!keys_container) return;
  try{
    let commands = await browser.commands.getAll();
    let command = commands.find(c => c.name === '_thunderai__do_action');
    if(!command || !command.shortcut) return;
    let keys = command.shortcut.split('+').map(k => k.trim()).filter(k => k !== '');
    if(keys.length === 0) return;
    keys_container.textContent = '';
    for(let key of keys){
      let kbd = document.createElement('kbd');
      kbd.textContent = key;
      keys_container.appendChild(kbd);
    }
  }catch(error){
    console.error("[ThunderAI] Unable to read the menu keyboard shortcut: " + error);
  }
}

// Re-tint the connection panel (border/background/pill) and set the provider
// pill name to match the selected connection type.
function updateConnPanelTint(){
  let conntype_select = document.getElementById("connection_type");
  if(!conntype_select) return;
  let conntype = conntype_select.value;
  let panel = document.getElementById("mzta_conn_panel");
  if(panel){
    for(let t of CONN_TYPES){
      panel.classList.toggle("tint_" + t, conntype === t);
    }
  }
  let pillName = document.getElementById("mzta_conn_pill_name");
  if(pillName){
    // getConnectionTypeLabel() returns '' for the empty type, which would leave the pill as a
    // bare dot; here the panel is always visible, so name the empty state explicitly with the
    // same string the select's placeholder option uses.
    pillName.textContent = hasNoConnectionSelected(conntype)
      ? browser.i18n.getMessage('prefs_Connection_type_none')
      : getConnectionTypeLabel(conntype);
  }
}

async function openSetupWizard(){
  // Belt and braces: the links are disabled below, but a restriction must not depend on a
  // control staying disabled - the wizard page refuses to render as well.
  if(isSetupWizardDisabled()) return;
  await browser.tabs.create({ url: "../pages/setup-wizard/mzta-setup-wizard.html" });
}

// Show the blue "no AI connection selected" banner until the user picks a
// provider. Informational, not a warning: nothing is broken on a fresh install,
// the setup wizard is simply the way in.
// Also hides the per-connection "Advanced options" disclosure, which has nothing
// to disclose while no provider is selected (all its rows belong to a provider),
// and shows a note in the Features section explaining why its toggles are greyed.
function updateNoConnectionBanner(){
  let conntype_select = document.getElementById("connection_type");
  if(!conntype_select) return;
  let no_conn = hasNoConnectionSelected(conntype_select.value);

  let banner = document.getElementById('no_connection_banner');
  if(banner) banner.classList.toggle('shown', no_conn);

  let features_note = document.getElementById('features_no_connection_note');
  if(features_note) features_note.classList.toggle('shown', no_conn);

  let conn_adv_btn = document.getElementById('mzta_conn_adv_btn');
  if(conn_adv_btn) conn_adv_btn.style.display = no_conn ? 'none' : '';
  if(no_conn) resetConnAdv();   // collapse it, so it reopens closed once a provider is picked
}

// Collapse the per-connection advanced disclosure back to its default state
// (advanced panel hidden). Mirrors the app-level disclosure: static label,
// panel toggled below the button.
function resetConnAdv(){
  let btn = document.getElementById('mzta_conn_adv_btn');
  let panel = document.getElementById('connection_ui_adv_table');
  if(!btn || !panel) return;
  btn.setAttribute('aria-expanded', 'false');
  panel.classList.add('hidden');
}

// The advanced rows were moved out of #connection_ui_table into
// #connection_ui_adv_table, so showConnectionOptions() (which is scoped to the
// core table's tbody) no longer toggles their per-provider visibility. Mirror
// that logic here for the advanced table: show only the selected provider's rows.
function showAdvConnectionOptions(){
  let advTable = document.getElementById('connection_ui_adv_table');
  let conntype = document.getElementById('connection_type');
  if(!advTable || !conntype) return;
  advTable.querySelectorAll('tr[class*="conntype_"]').forEach(tr => {
    tr.style.display = tr.classList.contains('conntype_' + conntype.value) ? '' : 'none';
  });
}

// ---- Connection test status strip ------------------------------------------
// Non-persistent connectivity check. Reuses the provider fetchModels() logic via
// js/mzta-connection-test.js; reads the current form values and saves nothing.

// Show the strip only for connection types that have a testable endpoint
// (everything except ChatGPT Web). Resets to idle when shown/hidden.
function refreshConnTestVisibility(){
  let strip = document.getElementById('mzta_conn_test');
  if(!strip) return;
  let connType = document.getElementById('connection_type')?.value;
  if(isTestableConnection(connType)){
    strip.style.display = 'flex';
  }else{
    strip.style.display = 'none';
  }
  setConnTestState('idle');
}

function resetMaxPromptLength(){
  // The button being disabled is not the same as the action being unavailable.
  if (isLockedKey('max_prompt_length')) return;
  let maxPromptLength = document.getElementById('max_prompt_length');
  maxPromptLength.value = prefs_default.max_prompt_length;
  mztaPrefs.setPref('max_prompt_length', prefs_default.max_prompt_length);
}

function resetSpecialCommandTimeout(){
  if (isLockedKey('special_command_timeout')) return;
  let specialCommandTimeout = document.getElementById('special_command_timeout');
  specialCommandTimeout.value = prefs_default.special_command_timeout;
  mztaPrefs.setPref('special_command_timeout', prefs_default.special_command_timeout);
}

function resetApiStreamIdleTimeout(){
  if (isLockedKey('api_stream_idle_timeout')) return;
  let apiStreamIdleTimeout = document.getElementById('api_stream_idle_timeout');
  apiStreamIdleTimeout.value = prefs_default.api_stream_idle_timeout;
  mztaPrefs.setPref('api_stream_idle_timeout', prefs_default.api_stream_idle_timeout);
}

// The space taken by the saved spam reports, summaries and translations (IndexedDB). While the
// background is still moving them out of storage.local (the migration flag), a notice says so,
// since the size does not count them yet; another one when the last attempt failed.
async function updateMessageStorageSize() {
  const migration = await taStorage.getMigrationState();
  document.getElementById('message_storage_migrating').style.display = migration === 'migrating' ? '' : 'none';
  document.getElementById('message_storage_migration_failed').style.display = migration === 'failed' ? '' : 'none';
  try {
    document.getElementById('message_storage_size').textContent = await getMessageStorageUsedSpace();
  } catch (e) {
    taLog.error('Could not read the message storage size: ' + e);
    document.getElementById('message_storage_size').textContent = '';
  }
}

// The unencrypted (http:) servers the user allowed [#1000], each with a button that
// withdraws the permission: the next request to it is blocked until confirmed again.
// Only the user's own: the servers the enterprise policy sets are never asked about.
async function renderInsecureOrigins() {
  const list = document.getElementById('insecure_origins_list');
  const origins = await getUserApprovedInsecureOrigins();
  list.replaceChildren();
  if (origins.length === 0) {
    const empty = document.createElement('li');
    empty.textContent = browser.i18n.getMessage('prefs_insecure_origins_empty');
    list.appendChild(empty);
    return;
  }
  for (const origin of origins) {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = origin;
    const btn = document.createElement('button');
    btn.className = 'btn_small';
    btn.textContent = browser.i18n.getMessage('prefs_insecure_origins_remove');
    btn.addEventListener('click', async () => {
      await revokeInsecureOrigin(origin);
      await renderInsecureOrigins();
    });
    item.append(name, btn);
    list.appendChild(item);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  await injectConnectionUI({
    afterTrId: 'connection_ui_anchor',
    selectId: 'connection_type',
    taLog: taLog
  });

  // Relocate the advanced connection rows into a separate table that sits below
  // the "Advanced options" disclosure button, so expanding it opens the fields
  // BELOW the button (button stays fixed) — mirroring the app-level disclosure.
  // showConnectionOptions() queries the whole #mzta_conn_panel, so per-provider
  // visibility still works after the move.
  let conn_adv_body = document.querySelector('#connection_ui_adv_table tbody');
  if(conn_adv_body){
    document.querySelectorAll('#connection_ui_table tr.conn_adv').forEach(tr => conn_adv_body.appendChild(tr));
  }
  // Keep the moved advanced rows in sync with the selected provider (see comment
  // on showAdvConnectionOptions). The initial call happens after restoreOptions()
  // sets the saved provider, next to the showConnectionOptions() init call below.
  document.getElementById('connection_type').addEventListener('change', showAdvConnectionOptions);

  await restoreOptions();

  varConnectionUI.permission_all_urls = await messenger.permissions.contains({ origins: ["<all_urls>"] })

  // show Owl warning
  const accountList = await messenger.accounts.list(false);
  if(accountList.some(account => account.type.toLowerCase().includes('owl'))) {
    taLog.log('OWL detected, displaying the warning.');
    document.getElementById('owl_warning').style.display = 'block';
  }

  i18n.updateDocument();

  document.getElementById('link_doc_guides').href = getMiczItUrl('thunderbird-addon-thunderai/guides/');
  document.getElementById('link_doc_tutorial').href = getMiczItUrl('thunderbird-addon-thunderai/tutorial/');
  document.getElementById('mzta_shortcut_help').href = getMiczItUrl('thunderbird-addon-keyboard-shortcut/');

  // After i18n and restoreOptions(): the inputs must already hold their resolved values
  // (js/mzta-prefs.js has folded in the policy) before they are disabled and marked.
  // This is presentation only - the write guard in js/mzta-prefs.js is what actually
  // prevents a locked preference being written.
  // true, like this page's own taLogger above: these two only ever log a failure to
  // reach the background page, which is worth seeing whenever it happens.
  await showManagedBanner('managed_config_banner', true);
  await applyManagedUI(document, true);

  document.querySelectorAll(".option-input").forEach(element => {
    element.addEventListener("change", saveOptions);
  });
  
  // Both need optional permissions: the preference is written only once they are granted
  // (pages/_lib/permission-toggle.js), never by saveOptions().
  let addtags_el = document.getElementById('add_tags');
  let addtags_info_btn = document.getElementById('btnManageTagsInfo');
  bindPermissionToggle(addtags_el, 'add_tags', {
    taLog: taLog,
    onChange: (checked) => setFeatureManageVisibility(addtags_info_btn, checked),
  });
  setFeatureManageVisibility(addtags_info_btn, addtags_el.checked);
  await showLockedPermissionWarning(addtags_el, 'add_tags');

  let spamfilter_el = document.getElementById('spamfilter');
  let spamfilter_info_btn = document.getElementById('btnManageSpamFilterInfo');
  bindPermissionToggle(spamfilter_el, 'spamfilter', {
    taLog: taLog,
    onChange: (checked) => setFeatureManageVisibility(spamfilter_info_btn, checked),
  });
  setFeatureManageVisibility(spamfilter_info_btn, spamfilter_el.checked);
  await showLockedPermissionWarning(spamfilter_el, 'spamfilter');

  let summarize_el = document.getElementById('summarize');
  let summarize_info_btn = document.getElementById('btnManageSummarizeInfo');
  summarize_el.addEventListener('click', (event) => {
    setFeatureManageVisibility(summarize_info_btn, event.target.checked);
  });
  setFeatureManageVisibility(summarize_info_btn, summarize_el.checked);

  let translate_el = document.getElementById('translate');
  let translate_info_btn = document.getElementById('btnManageTranslateInfo');
  translate_el.addEventListener('click', (event) => {
    setFeatureManageVisibility(translate_info_btn, event.target.checked);
  });
  setFeatureManageVisibility(translate_info_btn, translate_el.checked);

  let get_calendar_event_el = document.getElementById('get_calendar_event');
  let get_calendar_event_info_btn = document.getElementById('btnManageCalendarEventInfo');
  get_calendar_event_el.addEventListener('click', (event) => {
    setFeatureManageVisibility(get_calendar_event_info_btn, event.target.checked);
  });
  setFeatureManageVisibility(get_calendar_event_info_btn, get_calendar_event_el.checked);

  let get_task_el = document.getElementById('get_task');
  let get_task_info_btn = document.getElementById('btnManageTaskInfo');
  get_task_el.addEventListener('click', (event) => {
    setFeatureManageVisibility(get_task_info_btn, event.target.checked);
  });
  setFeatureManageVisibility(get_task_info_btn, get_task_el.checked);

  document.getElementById('qnote_integration').addEventListener('change', onQNoteToggle);
  document.getElementById('btnQNoteCheckAccess').addEventListener('click', askQNoteAccess);
  renderQNote();
  updateQNote();

  document.getElementById('btnManagePrompts').addEventListener('click', () => {
    openTab('/pages/customprompts/mzta-custom-prompts.html');
  });

  document.getElementById('btnManageCustomDataPH').addEventListener('click', () => {
    openTab('/pages/customdataplaceholders/mzta-custom-dataplaceholders.html');
  });

  document.getElementById('btnMenuOrder').addEventListener('click', () => {
    openTab('/pages/menu_order/mzta-menu-order.html');
  });

  document.getElementById('btnManageTagsInfo').addEventListener('click', () => {
    openTab('/pages/addtags/mzta-add-tags.html');
  });

  document.getElementById('btnManageSpamFilterInfo').addEventListener('click', () => {
    openTab('/pages/spamfilter/mzta-spamfilter.html');
  });
  
  document.getElementById('btnManageSummarizeInfo').addEventListener('click', () => {
    openTab('/pages/summarize/mzta-summarize.html');
  });

  document.getElementById('btnManageTranslateInfo').addEventListener('click', () => {
    openTab('/pages/translate/mzta-translate.html');
  });

  document.getElementById('btnManageCalendarEventInfo').addEventListener('click', () => {
    openTab('/pages/get-calendar-event/mzta-get-calendar-event.html');
  });

  document.getElementById('btnManageTaskInfo').addEventListener('click', () => {
    openTab('/pages/get-task/mzta-get-task.html');
  });

  document.querySelectorAll(".conntype_chatgpt_web_option").forEach(element => {
    element.addEventListener("click", () => {
      let el = document.getElementById("chatgpt_web_model");
      el.value = element.textContent;
      el.dispatchEvent(new Event('change'), { bubbles: true });
    });
  });

  let prefs_opt = await mztaPrefs.getPrefs(
    Object.keys(getDynamicSettingsDefaults(['use_specific_integration', 'connection_type']))
  );

  let conntype_select = document.getElementById("connection_type");
  conntype_select.addEventListener("change", disable_MaxPromptLength);
  conntype_select.addEventListener("change", () => disable_AddTags(prefs_opt));
  conntype_select.addEventListener("change", () => disable_SpamFilter(prefs_opt));
  conntype_select.addEventListener("change", () => disable_Summarize(prefs_opt));
  conntype_select.addEventListener("change", () => disable_Translate(prefs_opt));
  conntype_select.addEventListener("change", () => disable_GetCalendarEvent(prefs_opt));
  conntype_select.addEventListener("change", () => disable_ChatShowUsageData(prefs_opt));
  conntype_select.addEventListener("change", updateDescription);
  conntype_select.addEventListener("change", updateConnPanelTint);

  showConnectionOptions(conntype_select);
  showAdvConnectionOptions();
  updateAnthropicModelCapabilityUI();
  updateOllamaModelCapabilityUI();
  updateOpenAIModelCapabilityUI();
  checkJsonFields();
  updateDescription();
  updateConnPanelTint();
  updateShortcutChips();
  disable_MaxPromptLength();
  disable_AddTags(prefs_opt);
  disable_SpamFilter(prefs_opt);
  disable_Summarize(prefs_opt);
  disable_Translate(prefs_opt);
  disable_GetCalendarEvent(prefs_opt);
  disable_ChatShowUsageData(prefs_opt);
  updateSpecificApiIndicators(prefs_opt);
  updatePrivacyCompanion();
  // The companion may be installed, removed or updated while this page is open.
  window.addEventListener('focus', updatePrivacyCompanion);
  // Its model changes (download progress, completion, deletion) are relayed by the
  // background, whoever started them.
  browser.runtime.onMessage.addListener((message) => {
    if (message?.command !== 'ai_processing_readiness' || !privacyCompanion?.compatible) return;
    privacyCompanion = { ...privacyCompanion, ...message };
    renderPrivacyCompanion();
  });
  document.getElementById('btnAiProcessingDownload').addEventListener('click', async () => {
    try {
      privacyCompanion = { ...privacyCompanion, ...await pageProcessingClient.downloadModel() };
      renderPrivacyCompanion();
    } catch (error) {
      renderPrivacyCompanion(error.message);
    }
  });
  document.getElementById('btnAiProcessingOpenSettings').addEventListener('click', async () => {
    try {
      await pageProcessingClient.openSettings();
    } catch (error) {
      renderPrivacyCompanion(error.message);
    }
  });

  browser.storage.onChanged.addListener(async (changes, area) => {
    // Preferences live in storage.local — see js/mzta-prefs.js.
    if (area !== 'local') return;
    // The ThunderAI Privacy settings page writes the same switch.
    if (Object.hasOwn(changes, 'ai_processing_enabled')) {
      document.getElementById('ai_processing_enabled').checked = await mztaPrefs.getPref('ai_processing_enabled');
      updatePrivacyCompanion();
    }
    // A policy-enforced key cannot have meaningfully changed: whatever was written to
    // storage.local for it is shadowed on every read by the policy value, so reacting
    // would recompute the indicators to land on the values already displayed.
    // A mirror record of the per-message data (spam:, summary:, translation:<Message-ID>) is
    // written at every save, and a Message-ID may end with anything: never a preference.
    const hasRelevantChange = Object.keys(changes).some(key =>
      !isMirrorKey(key) &&
      !isLockedKey(key) &&
      (key.endsWith('_use_specific_integration') || key.endsWith('_connection_type'))
    );
    if (hasRelevantChange) {
      prefs_opt = await mztaPrefs.getPrefs(
        Object.keys(getDynamicSettingsDefaults(['use_specific_integration', 'connection_type']))
      );
      updateSpecificApiIndicators(prefs_opt);
      // The feature rows are computed from prefs_opt too: configuring a per-feature
      // integration in another tab changes that feature's effective connection, so the
      // row (and its "API needed" badge) must be recomputed here as well. Without this
      // they kept showing the state from the snapshot taken at page load.
      disable_AddTags(prefs_opt);
      disable_SpamFilter(prefs_opt);
      disable_Summarize(prefs_opt);
      disable_Translate(prefs_opt);
      await disable_GetCalendarEvent(prefs_opt);
      disable_ChatShowUsageData(prefs_opt);
    }
  });

  document.getElementById('reset_max_prompt_length').addEventListener('click', resetMaxPromptLength);
  document.getElementById('reset_special_command_timeout').addEventListener('click', resetSpecialCommandTimeout);
  document.getElementById('reset_api_stream_idle_timeout').addEventListener('click', resetApiStreamIdleTimeout);

  // App-level "Advanced options" disclosure (purely UI, no pref persisted)
  let adv_toggle = document.getElementById('mzta_adv_toggle');
  let adv_panel = document.getElementById('mzta_adv_panel');
  adv_toggle.addEventListener('click', () => {
    let expanded = adv_toggle.getAttribute('aria-expanded') === 'true';
    adv_toggle.setAttribute('aria-expanded', expanded ? 'false' : 'true');
    adv_panel.classList.toggle('hidden', expanded);
  });

  // Per-connection "Advanced options" disclosure (purely UI, no pref persisted).
  // Advanced field rows are tagged conn_adv in the shared template and were moved
  // above into #connection_ui_adv_table, which sits below this button. Toggling
  // the .hidden class opens the advanced fields BELOW the button (button stays
  // fixed), mirroring the app-level disclosure; the label stays static.
  let conn_adv_btn = document.getElementById('mzta_conn_adv_btn');
  let conn_adv_panel = document.getElementById('connection_ui_adv_table');
  let conn_ui_table = document.getElementById('connection_ui_table');
  conn_adv_btn.addEventListener('click', () => {
    let expanded = conn_adv_btn.getAttribute('aria-expanded') === 'true';
    conn_adv_btn.setAttribute('aria-expanded', expanded ? 'false' : 'true');
    conn_adv_panel.classList.toggle('hidden', expanded);
  });
  // Start collapsed and reset to collapsed whenever the connection type changes.
  resetConnAdv();
  document.getElementById('connection_type').addEventListener('change', resetConnAdv);

  // Connection test status strip: show for testable types, reset on any field change,
  // and run the (non-persistent) connectivity check when the action link is clicked.
  refreshConnTestVisibility();
  document.getElementById('connection_type').addEventListener('change', refreshConnTestVisibility);
  // Any edit to a connection field invalidates a prior result → back to idle.
  // The advanced fields now live in a separate table, so listen on both.
  conn_ui_table.addEventListener('input', () => setConnTestState('idle'));
  conn_ui_table.addEventListener('change', () => setConnTestState('idle'));
  conn_adv_panel.addEventListener('input', () => setConnTestState('idle'));
  conn_adv_panel.addEventListener('change', () => setConnTestState('idle'));
  let conn_test_link = document.getElementById('mzta_conn_test_link');
  conn_test_link.addEventListener('click', async (e) => {
    e.preventDefault();
    let connType = document.getElementById('connection_type').value;
    if(!isTestableConnection(connType)) return;
    setConnTestState('loading');
    let result = await runConnectionTest(connType);
    showConnTestResult(result);
    // A successful test may have been the moment the host permission was granted,
    // so re-probe the model capabilities now that /api/show can actually be reached.
    if(connType === 'ollama_api' && result.status === 'ok'){
      updateOllamaModelCapabilityUI();
    }
  });

  document.getElementById('btn_welcome').addEventListener('click', async () => {
      await browser.tabs.create({ url: "../pages/onboarding/onboarding.html" });
  });

  document.getElementById('btn_setup_wizard').addEventListener('click', openSetupWizard);

  // A policy may forbid the setup wizard: the connection is configured centrally, so the
  // guided setup would only offer to overwrite what the policy already enforces.
  if(isSetupWizardDisabled()){
      disableForManagedRestriction(document.getElementById('btn_setup_wizard'));
      disableForManagedRestriction(document.getElementById('btn_options_setup_wizard'));
  }

  // "No connection selected" banner: shown until a provider is chosen.
  updateNoConnectionBanner();
  document.getElementById('connection_type').addEventListener('change', updateNoConnectionBanner);
  document.getElementById('btn_options_setup_wizard').addEventListener('click', async (e) => {
      e.preventDefault();
      await openSetupWizard();
  });

  // Unencrypted servers the user allowed: refreshed when a connection panel of this page
  // (or any other page) adds or removes one.
  renderInsecureOrigins();
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.prototype.hasOwnProperty.call(changes, '_approved_insecure_origins')) {
      renderInsecureOrigins();
    }
  });

  // The saved spam reports, summaries and translations
  updateMessageStorageSize();

  // Everything else (the overview, the retention rules, the deletions) is on the storage
  // management page.
  document.getElementById('btnManageMessageStorage').addEventListener('click', () => {
    openTab('/pages/storage/mzta-storage-manager.html');
  });

  browser.runtime.getPlatformInfo().then(info => {
    taLog.log("OS: " + info.os);
    if ((info.os === "linux")&&(prefs_opt.chatgpt_win_height!=0)&&(prefs_opt.chatgpt_win_width!=0)){
      document.getElementById('hyprland_warning').style.display = 'block';
    }
  });

  updateWarnings();

}, { once: true });
