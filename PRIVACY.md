# "ThunderAI" Thunderbird Add-on Privacy Policy

Last updated: 2026/12/22

This policy covers the ThunderAI add-on for Thunderbird only.

## Summary

- ThunderAI does not collect any data for itself. It has no telemetry, analytics or tracking, and the developer receives none of your data.
- ThunderAI sends email content only to the AI service that you choose and configure. It sends it when you run a prompt, or when you have turned on an automatic feature (see "Automatic features").
- Your settings, prompts and API keys are stored locally in your Thunderbird profile.
- The developer has no access to your data in any way.

## What data is sent

When a prompt runs, ThunderAI sends the AI service the prompt text together with the data that the prompt uses. This can include:

- the body and subject of the email, or the text you selected;
- email metadata such as the author, recipients and date, when the prompt uses them;
- any additional text you type when a prompt asks for it, and the messages you write in the chat window;
- the text in your clipboard, for the prompt that creates a calendar event from it. ThunderAI reads the clipboard only when you run that prompt.

What is sent depends on the prompt. You can view and edit every prompt in the add-on settings.

## Where data is sent, by integration

### ChatGPT web interface

ThunderAI opens chatgpt.com in a ChatGPT window, logged in with your own ChatGPT account, and enters the prompt there. The text is sent to OpenAI's servers and handled under OpenAI's data retention policy.

**Website detection:** to enter the prompt and read the answer, ThunderAI injects a script into chatgpt.com. Because of this, chatgpt.com may be able to detect that the add-on is installed. No other integration injects scripts into websites.

- OpenAI's privacy policy: https://openai.com/policies/privacy-policy

### OpenAI API

ThunderAI sends the prompt to OpenAI's API (api.openai.com) using your API key. The text is handled under OpenAI's data retention policy.

- OpenAI's privacy policy: https://openai.com/policies/privacy-policy
- OpenAI's API data usage policy: https://openai.com/policies/api-data-usage-policies

### Google Gemini API

ThunderAI sends the prompt to Google's Gemini API using your API key.

- Google Gemini privacy information: https://safety.google/gemini/

### Claude API (Anthropic)

ThunderAI sends the prompt to Anthropic's API (api.anthropic.com) using your API key.

- Anthropic privacy information: https://privacy.claude.com

### Ollama

ThunderAI sends the prompt only to the Ollama server whose address you entered, which is usually on your own computer. How that server handles the data depends on how it is set up.

### OpenAI Compatible API

ThunderAI sends the prompt to the server you configured. The settings offer ready-made presets for these services:

| Preset | Server |
|---|---|
| DeepSeek API | https://api.deepseek.com |
| Grok API (xAI) | https://api.x.ai |
| Mistral API | https://api.mistral.ai |
| OpenRouter API | https://openrouter.ai/api |

A preset only fills in the server address for you. Nothing is sent to these services unless you select one, enter your own API key and use it. With a custom address, data goes only to the server you entered.

How the data is handled depends on the service you connect to. Please read its privacy policy:

- DeepSeek: https://platform.deepseek.com/downloads/DeepSeek%20Privacy%20Policy.html
- xAI: https://x.ai/legal/privacy-policy
- Mistral AI: https://mistral.ai/terms#privacy-policy
- OpenRouter: https://openrouter.ai/privacy

### Open Responses API

ThunderAI sends the prompt to the server you configured, which must support the Open Responses standard. The settings offer ready-made presets for these services:

| Preset | Server |
|---|---|
| Perplexity API | https://api.perplexity.ai |
| OpenRouter API | https://openrouter.ai/api |
| Ollama | http://localhost:11434 (your own computer) |
| LM Studio | http://localhost:1234 (your own computer) |

A preset only fills in the server address for you. Nothing is sent to these services unless you select one and use it. With a custom address, data goes only to the server you entered.

**Stored responses:** the "Store the responses" option is off by default. If you turn it on, ThunderAI asks the service to store each response, so that the next message of the chat can continue from it. When it is off, ThunderAI asks the service not to store the responses, but the service may still keep data under its own policy.

How the data is handled depends on the service you connect to. Please read its privacy policy:

- Perplexity: https://www.perplexity.ai/hub/legal/privacy-policy
- OpenRouter: https://openrouter.ai/privacy

For Ollama, LM Studio or another server of your own, it depends on how that server is set up.

## Automatic features

These features send email content to the configured AI service without a separate action for each message:

- **Auto-tagging**: tags incoming emails.
- **Spam filter**: checks incoming emails and can move spam to the junk folder.
- **Auto-summarize**: summarizes emails when they arrive or when you open them.
- **Auto-translate**: translates incoming emails.

A feature runs only after you turn it on, and only for the accounts and with the AI service you chose in the settings. While it is on, ThunderAI sends the prompt to that service for every email the feature processes.

Some emails are never sent:

- drafts, templates and the outbox are skipped, and so are sent messages, unless you turn on "Also add tags to sent emails" for auto-tagging (off by default);
- for the spam filter, senders on the skip list or block list, or in your address book when you turn on that option, are decided locally, without asking the AI. ThunderAI only reads your address books, never changes them, and does not send their contents to the AI service.

How the data is handled depends on the service you connect to.

## Optional: ThunderAI Privacy companion add-on

The separate ThunderAI Privacy add-on replaces personal data with placeholders on your computer before a request is sent to the AI service, and restores the original data in the answer. When it is turned on but not available, ThunderAI blocks the request instead of sending data that has not been masked.

## Data stored locally

ThunderAI stores the following data only in your Thunderbird profile:

- settings, including API keys and server addresses;
- custom prompts;
- results of the automatic features: saved summaries, saved translations and the spam filter log.

API keys are saved in plain text, without encryption, in ThunderAI's own extension storage. Other add-ons and websites cannot read this storage, but anyone or anything that can read the files of your Thunderbird profile can read the keys. Keep your profile protected, and revoke a key from the provider's website if you think it has been exposed.

This data is never sent to the developer or to anyone else. You can delete it from the add-on settings, or by removing the add-on. The spam filter log has no size limit by default, and you can clear it from the settings.

## Permissions

ThunderAI asks for access to websites (such as chatgpt.com, openai.com, anthropic.com, or any address for a custom server) only to reach the AI service you configured. These permissions are optional and are requested only when you choose an integration that needs them.

ThunderAI always needs to read your messages and to write into the messages you compose. It asks for the other permissions only when you turn on a feature that needs them: changing and creating tags, moving spam, reading your address books, reading the clipboard.

The full list of permissions, with what each one is used for: https://micz.it/thunderbird-addon-thunderai/permissions/

## Changes to this policy

Updates to this policy are published with new versions of the add-on on addons.thunderbird.net and in the GitHub repository.

## Contact

https://github.com/micz/ThunderAI/issues