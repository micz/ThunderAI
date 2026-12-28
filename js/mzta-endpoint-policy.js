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

// The rules a custom API endpoint (Ollama, OpenAI Compatible) must follow before
// any request is sent to it [#1000, #1062]:
//  - only http: and https: URLs;
//  - no user name or password in the URL;
//  - plain http: only to a loopback host. Everything that leaves this machine goes over
//    an encrypted channel: there is no way to approve an unencrypted remote server. A
//    remote http: address is upgraded to https: where it is entered
//    (upgradeInsecureEndpoint()), and refused if it reaches a request anyway.
//
// Pure functions, with no WebExtension or DOM dependency: the API classes in js/api/
// call them inside the Web Workers too. Nothing here ever logs a URL.
//
// The approach (the loopback rule, refusing credentials in the URL) follows Pedro
// Madruga's endpoint policy in his ThunderAI fork,
// https://github.com/pmadruga/thunderai-sidebar/blob/12255dfc75a1b6eeeb0ab92e90865c14c29ee796/js/endpoint-policy.js
// (GPL-3.0), adapted to this codebase.

export const ENDPOINT_PROBLEM = {
    INVALID: 'invalid',          // empty, or not a URL at all
    SCHEME: 'scheme',            // a URL, but neither http: nor https:
    CREDENTIALS: 'credentials',  // a user name or a password in the URL
    INSECURE: 'insecure',        // http: to a non-loopback host
};

/**
 * Parse an endpoint as typed in a host field.
 *
 * @param {string} value
 * @returns {{ok: true, url: URL} | {ok: false, problem: string}} problem is one of
 *   ENDPOINT_PROBLEM.INVALID, SCHEME or CREDENTIALS
 */
export function parseEndpoint(value) {
    const text = String(value ?? '').trim();
    if (text === '') return { ok: false, problem: ENDPOINT_PROBLEM.INVALID };
    let url;
    try {
        url = new URL(text);
    } catch (e) {
        return { ok: false, problem: ENDPOINT_PROBLEM.INVALID };
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return { ok: false, problem: ENDPOINT_PROBLEM.SCHEME };
    }
    if (url.username !== '' || url.password !== '') {
        return { ok: false, problem: ENDPOINT_PROBLEM.CREDENTIALS };
    }
    return { ok: true, url };
}

/**
 * True for a host that can only be this machine: localhost (any case, with or
 * without the trailing dot), any 127.0.0.0/8 address, and ::1 (with or without
 * the brackets URL.hostname keeps). 0.0.0.0, the private LAN ranges and *.local
 * are other machines, or may be: they are not loopback.
 *
 * @param {string} hostname a URL.hostname
 */
export function isLoopbackHost(hostname) {
    let host = String(hostname ?? '').trim().toLowerCase();
    if (host.endsWith('.')) host = host.slice(0, -1);
    if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
    if (host === 'localhost' || host === '::1') return true;
    const m = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    return m !== null && m.slice(1).every(n => Number(n) <= 255);
}

/**
 * True when the endpoint is a valid http: URL to a host that is not loopback: the
 * requests would travel unencrypted to another machine, which is never allowed. False
 * for anything else, an unusable URL included (parseEndpoint() says why that one cannot
 * be used).
 *
 * @param {string|URL} value
 */
export function isInsecureRemoteEndpoint(value) {
    const parsed = parseEndpoint(value instanceof URL ? value.href : value);
    return parsed.ok && parsed.url.protocol === 'http:' && !isLoopbackHost(parsed.url.hostname);
}

/**
 * The address with its plain http: scheme replaced by https: when it is an unencrypted
 * remote endpoint (isInsecureRemoteEndpoint()), or the value unchanged otherwise. Only
 * the scheme is rewritten, the rest of the text is kept as typed (surrounding spaces
 * aside): an explicit port stays, so http://host:11434 becomes https://host:11434.
 *
 * @param {string} value
 * @returns {string}
 */
export function upgradeInsecureEndpoint(value) {
    if (typeof value !== 'string' || !isInsecureRemoteEndpoint(value)) return value;
    return value.trim().replace(/^http:/i, 'https:');
}

/**
 * Whether a request may be sent to this endpoint.
 *
 * @param {string} value the host as configured
 * @returns {{ok: true, url: URL} | {ok: false, problem: string, origin: string}}
 *   origin is set for ENDPOINT_PROBLEM.INSECURE only, for the message
 */
export function checkEndpoint(value) {
    const parsed = parseEndpoint(value);
    if (!parsed.ok) return { ok: false, problem: parsed.problem, origin: '' };
    const url = parsed.url;
    if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) {
        return { ok: false, problem: ENDPOINT_PROBLEM.INSECURE, origin: url.origin };
    }
    return { ok: true, url };
}

/**
 * The text with the user name and password of every URL in it masked, for a log line:
 * a host field may hold an address with credentials, which are never logged.
 *
 * @param {string} text a URL, or any text holding one (a JSON-encoded value)
 */
export function maskUrlCredentials(text) {
    return String(text).replace(/(\/\/)[^\/?#@\s"']*@/g, '$1****@');
}

// English text of a problem, for the API classes' error results: a Web Worker has no
// browser.i18n. The pages and the background show the localized messages of
// js/mzta-endpoint-access.js instead, before a request is ever attempted.
export function endpointProblemText(problem) {
    switch (problem) {
        case ENDPOINT_PROBLEM.SCHEME:
            return 'the server address must start with http:// or https://';
        case ENDPOINT_PROBLEM.CREDENTIALS:
            return 'the server address must not contain a user name or password';
        case ENDPOINT_PROBLEM.INSECURE:
            return 'plain http:// is allowed only for a server on this computer (localhost): use https:// for any other server';
        default:
            return 'the server address is not a valid URL';
    }
}
