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

/* Config properties for the Open Responses API, same shape and semantics as
   js/api/openai_comp_configs.js:
    id: <unique ID>
    name: <AI services Name>
    chat_name: <AI Name used in the API webchat>
    host: <API endpoint>, the requests go to {host}[/v1]/responses and {host}[/v1]/models
    use_v1: <true/false> (keep "v1" path segment)
    defaults: <optional> { <open_responses option key>: <value> } suggested for the service,
              applied by the connection panel only to a field still at its default value,
              never over a value the user set (see applyOpenResponsesPresetDefaults()).
*/

export const openResponsesConfigs = [
    {
        id: 'custom',
        name: browser.i18n.getMessage('Custom'),
        chat_name: 'Open Responses',
        host: '',
        use_v1: true,
    },
    {
        // POST /v1/responses is an alias of the Agent API's /v1/agent; GET /v1/models
        // lists the provider/model ids [#1059].
        id: 'perplexity',
        name: 'Perplexity API',
        chat_name: 'Perplexity',
        host: 'https://api.perplexity.ai',
        use_v1: true,
    },
    {
        id: 'openrouter',
        name: 'OpenRouter API',
        chat_name: 'OpenRouter',
        host: 'https://openrouter.ai/api',
        use_v1: true,
    },
    {
        // Ollama 0.13.3 and later, stateless only (no previous_response_id).
        id: 'ollama',
        name: 'Ollama',
        chat_name: 'Ollama',
        host: 'http://localhost:11434',
        use_v1: true,
    },
    {
        id: 'lmstudio',
        name: 'LM Studio',
        chat_name: 'LM Studio',
        host: 'http://localhost:1234',
        use_v1: true,
    },
];
