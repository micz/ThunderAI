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

// The access check every page and the background run before a request is sent to a
// custom endpoint (Ollama, OpenAI Compatible) [#1000, #1062], with the localized message
// of a refusal. The rules themselves are in js/mzta-endpoint-policy.js. There is no
// approval of any kind: plain http: goes only to this machine, whoever set the address.
//
// For the extension pages and the background only: a Web Worker has no browser.i18n, and
// its API class runs checkEndpoint() itself (js/mzta-endpoint-policy.js).

import {
    ENDPOINT_PROBLEM,
    checkEndpoint
} from './mzta-endpoint-policy.js';

/** The localized message of a problem found by checkEndpoint(). */
export function endpointProblemMessage(problem, origin = '') {
    switch (problem) {
        case ENDPOINT_PROBLEM.SCHEME:
            return browser.i18n.getMessage('endpoint_error_scheme');
        case ENDPOINT_PROBLEM.CREDENTIALS:
            return browser.i18n.getMessage('endpoint_error_credentials');
        case ENDPOINT_PROBLEM.INSECURE:
            return browser.i18n.getMessage('endpoint_insecure_not_confirmed', [origin]);
        default:
            return browser.i18n.getMessage('endpoint_error_invalid');
    }
}

/**
 * Check an endpoint before a request is sent to it. Nothing is ever asked: an address
 * that breaks a rule is refused, with its localized message.
 * Nothing about the URL is logged here: it may carry a user name and password.
 *
 * @param {string} host the endpoint as configured
 * @returns {{ok: true} | {ok: false, problem: string, message: string}}
 */
export function resolveEndpointAccess(host) {
    const check = checkEndpoint(host);
    if (check.ok) return { ok: true };
    return { ok: false, problem: check.problem, message: endpointProblemMessage(check.problem, check.origin) };
}
