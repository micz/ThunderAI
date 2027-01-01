# ![ThunderAI icon](images/icon-32px.png "ThunderAI") ThunderAI

*Use ChatGPT, Google Gemini, Claude or Ollama to enhance your emails!*

[![Latest release](https://micz.it/badges/thunderai/release.svg)](https://github.com/micz/ThunderAI/releases/latest)
[![Latest pre-release](https://micz.it/badges/thunderai/prerelease.svg)](https://github.com/micz/ThunderAI/releases)
[![Development version](https://micz.it/badges/thunderai/dev.svg)](https://github.com/micz/ThunderAI/tree/dev)
[![Thunderbird Add-ons](https://img.shields.io/badge/Thunderbird%20Add--ons-install-blue?logo=thunderbird)](https://addons.thunderbird.net/thunderbird/addon/thunderai/)
[![Thunderbird 140.0+](https://img.shields.io/badge/Thunderbird-140.0%2B-informational?logo=thunderbird)](https://www.thunderbird.net/)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-green.svg)](LICENSE)

ThunderAI is a Thunderbird add-on that brings AI directly into your mailbox: analyse, write, correct, translate, summarize, tag and optimize your emails, and turn them into calendar events or tasks — without leaving Thunderbird.

You can connect it to a **cloud provider** (ChatGPT, OpenAI, Google Gemini, Claude) or keep everything **local** with Ollama or a server compatible with the OpenAI API or the Open Responses API.

You can also define, export and import your own **[custom prompts](https://micz.it/thunderbird-addon-thunderai/custom-prompts/)**, and use additional **[data placeholders](https://micz.it/thunderbird-addon-thunderai/data-placeholders/)** in any of them.

## Installation

Install ThunderAI from the [Thunderbird Add-on site](https://addons.thunderbird.net/thunderbird/addon/thunderai/), or download the last release from the [release page](https://github.com/micz/ThunderAI/releases).

> [!NOTE]
> **Requirements:** Thunderbird **140.0** or later.

On first run a **Setup Wizard** guides you through choosing an AI provider, testing the connection and enabling the automatic features, no manual configuration needed. You can launch it again at any time from the welcome page, the toolbar popup or the settings page.

## Features

### Email actions

| | Action | Description |
|---|---|---|
| ![](images/context_menu/prompt_reply.png) | **Reply** | Draft a reply to the selected email, with a simple or an advanced prompt, or with your own custom instruction |
| ![](images/context_menu/proofread.png) | **Proofread** | Correct grammar and spelling, then review the result in an **interactive change picker**: original and suggestion side by side, accept or reject each change, or edit manually |
| ![](images/context_menu/rewrite_polite.png) | **Rewrite** | Rewrite the selected text in a polite or a formal tone, preserving the HTML formatting |
| ![](images/context_menu/summarize.png) | **Summarize** | Summarize one or more emails, in the chat window or inline in the message pane, optionally always in a chosen language |
| ![](images/context_menu/translate.png) | **Translate** | Translate an email or the selected text, in the chat window or inline |
| ![](images/context_menu/autotags.png) | **Add tags** | Let the AI suggest and assign Thunderbird tags |
| ![](images/context_menu/classify.png) | **Classify** | Classify an email according to your own criteria |
| ![](images/context_menu/getcalendarevent.png) | **Calendar event** | Extract an event from an email — or from the clipboard — with date, location and description. The AI can also set a reminder following your rules written in natural language, and a link to the original email can be appended (the link is never sent to the AI) |
| ![](images/context_menu/gettask.png) | **Task** | Extract a task from an email, with due date and description, with the same reminder and link options as calendar events |
| ![](images/context_menu/prompt_this.png) | **Prompt this** | Send the email or the selected text to the AI with a free-form prompt |

> The **Calendar event** and **Task** actions also require the companion add-on [ThunderAI Sparks](https://addons.thunderbird.net/thunderbird/addon/thunderai-sparks/).

### Automatic features

Using an API integration, ThunderAI can work on incoming mail on its own:

| | Feature | Description |
|---|---|---|
| ![](images/context_menu/autotags.png) | **Auto-tagging** | Tag incoming emails automatically, with an exclusion list, an option for sent mail and separate settings for each account |
| ![](images/context_menu/spamfilter.png) | **Spam filter** | Move spam to the junk folder, with a per-message report and a consultable log, kept without a limit by default. A skip list and a block list, of addresses or whole domains (`@domain.com`), decide some senders without asking the AI |
| ![](images/context_menu/summarize.png) | **Auto-summarize** | Summarize on open, on receive or on demand, with the summary saved for each email and an optional list of senders/domains always summarized |
| ![](images/context_menu/translate.png) | **Auto-translate** | Translate incoming emails inline, with the translation saved for each email |

Drafts, templates, outbox and sent messages are skipped, so a draft is never processed while you are writing it. Several emails can be processed in parallel, and the same feature never runs twice on the same email. When the AI server is temporarily unavailable a request is repeated automatically, and the automatic processing stops by itself when the provider's rate limit or quota is exceeded.

### Privacy

With the companion add-on [ThunderAI Privacy](https://addons.thunderbird.net/thunderbird/addon/thunderai-privacy/), personal data is masked locally before it is sent to the AI provider and restored in the answer. Download its local model (also from ThunderAI's advanced options), then turn on **Use ThunderAI Privacy**: the switch is the same in both add-ons. While it is on, AI requests are blocked if ThunderAI Privacy is not available, so unfiltered data is never sent by mistake. ThunderAI Privacy requires Thunderbird 153 or later, 64-bit.

### Customization

- **Custom prompts** — create, edit, export and import your own prompts in a list with a detail editor, or review all of them and their options in a table view, with `{%placeholder%}` highlighting, autocomplete and validation while you type. Every change is saved immediately
- **Custom data placeholders** — define your own reusable data tokens
- **Menu order** — drag and drop to choose which prompts appear in the popup and in the context menu, and in which order
- **Per-prompt and per-feature integration** — any prompt, and any feature such as Summarize, Translate or the Spam filter, can use a different AI provider, model and advanced options than the global one
- **AI chat window** — conversation turns, the API and model in use, light/dark theme following Thunderbird, per-answer actions, thinking/reasoning blocks and, optionally, the tokens used by each answer
- **Quick access** — search box in the popup and the `Ctrl+Alt+A` shortcut
- **Batch processing** — run a prompt on many emails, with a progress counter and a stop button
- **Many interface languages**, check [here](https://micz.it/thunderbird-addon-thunderai/translate/) the list

### For administrators

ThunderAI supports the **Thunderbird Enterprise Policies**: with `policies.json` an administrator can pre-configure or enforce any setting, including the AI connections, provide organization prompts, turn off prompt management, hide the built-in prompts and disable the setup wizard. They can also enforce ThunderAI Privacy and have its local model downloaded automatically. See the [Enterprise Configuration guide](https://micz.it/thunderbird-addon-thunderai/guides/enterprise-configuration/) for where `policies.json` goes, a worked example and the full key reference.

## Integrations

| Provider | API key | Notes |
|---|---|---|
| **ChatGPT Web** | not needed | Works with a free account: the prompt is sent through a ChatGPT window. Supports a specific model, a Project, a Custom GPT and temporary chats. An optional extended model check makes sure the requested model is selected before sending |
| **OpenAI API** | required | Model, developer messages, temperature, Top P, max output tokens, verbosity, output format (JSON schema), truncation, prompt cache key, service tier, safety identifier and conversation storage. On reasoning models you can set the *reasoning summary* and the *effort*, and send extra JSON parameters with every request. The options adapt to the selected model |
| **Google Gemini** | required | Model, temperature, Top P, Top K, max output tokens, *System Instructions*, extra body data and *thinking budget* — leave the budget empty to let the model decide |
| **Claude API** | required | Model, system prompt, max tokens, temperature, Top P, Top K, stop sequences, extended thinking budget and *effort*. The request adapts to the selected model, so the options that a model rejects are disabled instead of failing. Requires the permission *"Access your data for sites in the https://anthropic.com domain"* |
| **Ollama** | optional | Runs fully locally: model, context size, temperature, reasoning level, system prompt, keep model loaded, extra options and forced JSON output, adapting to the selected model. The API key is needed only for the hosted API at ollama.com or for a server behind an authenticating proxy. The server must accept requests from the add-on, adding `OLLAMA_ORIGINS = moz-extension://*` to its environment variables — [more info about CORS](https://micz.it/thunderbird-addon-thunderai/ollama-cors-information/) |
| **OpenAI Compatible** | optional | Any OpenAI-compatible server, local or remote, such as LM Studio. Ready-made configurations for **DeepSeek**, **Grok**, **Mistral** and **OpenRouter**, or set the host by hand. The *"v1"* compatibility segment can be turned off, the model name typed manually when the server exposes no models list, and extra JSON parameters and custom HTTP headers sent with every request |
| **Open Responses API** | optional | Any service or server, local or remote, that implements the open [Open Responses](https://www.openresponses.org) standard. Ready-made configurations for **Perplexity**, **OpenRouter**, **Ollama** and **LM Studio**, or set the host by hand. Model, instructions, temperature, Top P, max output tokens, *reasoning effort* and *reasoning summary*, and optional storage of the responses on the service. The *"v1"* compatibility segment can be turned off, and extra JSON parameters and custom HTTP headers sent with every request |

## Documentation

- [ThunderAI home page](https://micz.it/thunderbird-addon-thunderai/) — features and guides
- [Setup Guides](https://micz.it/thunderbird-addon-thunderai/guides/) — step-by-step guides to connect ThunderAI to the AI backend of your choice, from ChatGPT to local models with Ollama
- [Enterprise Configuration](https://micz.it/thunderbird-addon-thunderai/guides/enterprise-configuration/) — deploy ThunderAI across an organization: pre-configure or enforce settings and distribute a shared set of prompts with the Thunderbird Enterprise Policies
- [Custom Prompt Tutorial](https://micz.it/thunderbird-addon-thunderai/tutorial/) — learn how to build your first custom prompt from scratch, combining placeholders and user input to automate your email replies
- [ThunderAI Prompt Architect](https://chatgpt.com/g/g-69b6b11c89b88191a6798be6e97025f1-thunder-ai-prompt-architect) — let ChatGPT help you crafting your custom prompts. Thanks to [Paweł](https://github.com/PawelKinczyk) for this tool!
- [Changelog](CHANGELOG.md) — all of the changes of ThunderAI

## Contributing

Before opening an issue or a pull request, please read the [contributing guidelines](CONTRIBUTING.md): they explain how to report issues, help with translations and which branch to target with a pull request.

- **Found a bug, or have an idea?** Open an issue using the [bug report or feature request templates](https://github.com/micz/ThunderAI/issues/new/choose).
- **Do you want to help translate this add-on?** [Find out how!](https://micz.it/thunderbird-addon-thunderai/translate/) Translations are managed on [Weblate](https://hosted.weblate.org/engage/thunderai/) — please do not edit the locale files directly, only `_locales/en/messages.json` is edited by hand.

### Running the tests

The add-on itself has no build step and no dependencies: it is plain JavaScript loaded as it is by Thunderbird. ThunderAI has an automated test suite in [`tests/`](tests/), covering one area at a time — the enterprise managed configuration, the prompts and placeholders, the API integrations, the settings pages, the AI chat window, what the add-on reads from and writes into a mail, the background, ChatGPT Web and more — in two levels, both run from the repository root with Node's built-in test runner:

```sh
# Once: the development tooling (jsdom, fake-indexeddb). Node 22.22+ or 24.15+
npm ci

# Level 1 - the modules
node --test "tests/**/*.test.mjs"

# Everything, including the DOM tests (the pages loaded in jsdom)
npm test
```

`npm` is used for development tooling only: the two development dependencies are [jsdom](https://github.com/jsdom/jsdom) and [fake-indexeddb](https://github.com/dumbmatter/fakeIndexedDB), and nothing in `package.json` or `node_modules` is part of the add-on or ends up in the XPI. The tests run in CI on demand only — manually from the Actions tab, or by adding the `run-tests` label to a pull request — not on every commit. How they work, and how to add a scenario or a page, is explained in [`tests/README.md`](tests/README.md).

Some behaviours are still checked by hand in Thunderbird. For the API answers that stop arriving in the middle (the stream idle timeout and the Stop button during a stall), use the stall server in [`tests/_stall_server/`](tests/_stall_server/): a small local OpenAI-compatible and Ollama server, with no dependency, that sends a few tokens and then goes silent. How to start it, point ThunderAI at it and what to check is explained in [`tests/_stall_server/README.md`](tests/_stall_server/README.md).

## Privacy and Permissions

The privacy policy is in [`PRIVACY.md`](PRIVACY.md), with a summary on the [Privacy](https://micz.it/thunderbird-addon-thunderai/privacy/) page. The permissions ThunderAI uses, and what each one is for, are listed on the [Permissions](https://micz.it/thunderbird-addon-thunderai/permissions/) page.

## Support this addon!

Are you using this addon in your Thunderbird?<br>
Consider supporting the development with a small donation. [Click here!](https://www.paypal.com/donate/?business=UHN4SXPGEXWQL&no_recurring=1&item_name=Thunderbird+Addon+ThunderAI&currency_code=EUR)

## License

ThunderAI is released under the **GNU General Public License v3.0**. See [LICENSE](LICENSE) for the full text.

<h2 style="display:inline">Attributions</h2>

### Translations
<!-- translations:start -->
- Brazilian Portuguese - Português Brasileiro (pt-br): [Bruno Scatolin](https://github.com/Brusca), Bruno Pereira de Souza, Generated automatically <img src="https://micz.it/weblate/thunderai/pt-br.svg">
- Chinese (Simplified) - Jiǎntǐ Zhōngwén (简体中文) (zh_Hans): [tszlznl](https://hosted.weblate.org/user/tszlznl/), [jeklau](https://github.com/jeklau), [Min9X1n](https://github.com/Min9X1n), [Evereasy](https://github.com/evez) <img src="https://micz.it/weblate/thunderai/zh_Hans.svg">
- Chinese (Traditional) - Fántǐ Zhōngwén (繁體中文) (zh_Hant): [tszlznl](https://hosted.weblate.org/user/tszlznl/), [Evereasy](https://github.com/evez) <img src="https://micz.it/weblate/thunderai/zh_Hant.svg">
- Croatian - Hrvatski (hr): [Maurizio Domba Cerin](https://github.com/mdomba), Petar Jedvaj <img src="https://micz.it/weblate/thunderai/hr.svg">
- Czech - Čeština (cs): [Jaroslav Staněk](https://hosted.weblate.org/user/jaroush/), [Fjuro](https://hosted.weblate.org/user/Fjuro/) <img src="https://micz.it/weblate/thunderai/cs.svg">
- French - Français (fr): [Noam](https://github.com/noam-sc), Generated automatically <img src="https://micz.it/weblate/thunderai/fr.svg">
- German - Deutsch (de): [Adrian-1611](https://hosted.weblate.org/user/adrian-1611/), Generated automatically <img src="https://micz.it/weblate/thunderai/de.svg">
- Greek - Elliniká (Ελληνικά) (el): [ChristosK.](https://github.com/christoskaterini), [Christos Kanotidis](https://hosted.weblate.org/user/christoskanotidis/) <img src="https://micz.it/weblate/thunderai/el.svg">
- Hungarian - Magyar (hu): [Roland S](https://hosted.weblate.org/user/simaphonesave/), [Benedek Vigh (冯白诺)](https://github.com/fengbainuo) <img src="https://micz.it/weblate/thunderai/hu.svg">
- Indonesian - Bahasa Indonesia (id): [Arif Budiman](https://github.com/arifpedia) <img src="https://micz.it/weblate/thunderai/id.svg">
- Italian - Italiano (it): [Mic](https://github.com/micz) <img src="https://micz.it/weblate/thunderai/it.svg">
- Japanese - Nihongo (日本語) (ja): [Taichi Ito](https://github.com/watya1), Generated automatically <img src="https://micz.it/weblate/thunderai/ja.svg">
- Polish - Polski (pl): [Michał Stankiewicz](https://github.com/stankiewiczmichal), [makkacprzak](https://github.com/makkacprzak), [LukaszJal](https://github.com/LukaszJal), [neexpl](https://github.com/neexpl), Generated automatically <img src="https://micz.it/weblate/thunderai/pl.svg">
- Portuguese - Português (pt): [Silvério Santos](https://github.com/SantosSi), [Afonso Nóbrega](https://github.com/nobrega8), [Carlos Alberto Eusébio Correia](https://hosted.weblate.org/user/carlos.alberto.correia/), [Antonio Lucena de Faria](https://github.com/mystratex) <img src="https://micz.it/weblate/thunderai/pt.svg">
- Russian - Russkiy (русский) (ru): [Maksim_220 Кабанов](https://hosted.weblate.org/user/law820314/), [G S (TAra)](https://hosted.weblate.org/user/gebekovasmobile/), [Konstantin Spirin](https://hosted.weblate.org/user/PouncePanda/) <img src="https://micz.it/weblate/thunderai/ru.svg">
- Slovak - Slovenčina (sk): [YACHTSHOP.SK](https://github.com/yachtshop-sk), MIRT M <img src="https://micz.it/weblate/thunderai/sk.svg">
- Spanish - Español (es): [Gerardo Sobarzo](https://github.com/gerald-CL), [Andrés Rendón Hernández](https://github.com/arendon1), [Erick Limon](https://github.com/ErickLimonG) <img src="https://micz.it/weblate/thunderai/es.svg">
- Swedish - Svenska (sv): [Andreas Pettersson](https://github.com/andy-moz), [Daniel Nylander](https://hosted.weblate.org/user/yeagersthlm2/), [Luna Jernberg](https://github.com/bittin) <img src="https://micz.it/weblate/thunderai/sv.svg">
- Turkish - Türkçe (tr): [Cahit Cengizhan](https://github.com/cahitcengizhan), [Müslüm Barış Korkmazer](https://github.com/babico) <img src="https://micz.it/weblate/thunderai/tr.svg">
<!-- translations:end -->
<br>

Do you want to help translate this addon? [Find out how!](https://micz.it/thunderbird-addon-thunderai/translate/)<br>
_The language status represents the percentage of translated strings in the latest stable release._


<br>

### Graphics
- ChatGPT-4 for the help with the addon icon ;-)
- <a href="https://loading.io">loading.io</a> for the loading SVGs
- [Fluent Design System](https://www.iconfinder.com/fluent-designsystem) for the Custom Prompts table sorting icons
- [JessiGue](https://www.flaticon.com/authors/jessigue) for the show/hide icon for api key fields
- [Iconka.com](https://www.iconarchive.com/artist/iconka.html) for various context menu icons
- [Icojam](https://www.iconarchive.com/artist/icojam.html) for various context menu icons
- [Roundicons](https://www.flaticon.com/authors/roundicons) for the summarize context menu icon
- [HideMau](https://www.flaticon.com/authors/hidemaru) for the ai summarize icon
- [Hilmy Abiyyu A.](https://www.flaticon.com/authors/hilmy-abiyyu-a) for various context menu icons
- [bearicons](https://www.flaticon.com/authors/bearicons) for the empty context menu icon
- [meaicon](https://www.flaticon.com/authors/meaicon) for the add task context menu icon


<br>


### Miscellaneous
- <a href="https://github.com/KudoAI/chatgpt.js">chatgpt.js</a> for providing methods to interact with the ChatGPT web frontend
- <a href="https://github.com/boxabirds">Julian Harris</a> for his project <a href="https://github.com/boxabirds/chatgpt-frontend-nobuild">chatgpt-frontend-nobuild</a>, that has been used as a starting point for the API Web Interface
- <a href="https://hosted.weblate.org/engage/thunderai/">Hosted Weblate</a> for managing the localization
- <a href="https://github.com/micz/Thunderbird-Addon-Options-Manager">Thunderbird Addon Options Manager</a> as the basis for the preference handling
