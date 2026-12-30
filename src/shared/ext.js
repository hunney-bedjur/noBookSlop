/*
 * noBookSlop: cross-browser shim and namespace.
 * Firefox exposes the WebExtensions API as `browser.*`; Chromium browsers as `chrome.*`.
 * Both return promises in Manifest V3, so the rest of the code uses `ext.*` only.
 */
globalThis.ext = globalThis.browser ?? globalThis.chrome;
globalThis.NBS = globalThis.NBS || {};
