/*
 * noBookSlop: per-build values. tools/build.py overwrites this file in dist/ from config.json.
 * In src/ every value is null, which the code treats as "not set up in this build".
 */
globalThis.NBS = globalThis.NBS || {};
globalThis.NBS.BUILD = Object.freeze({ repoUrl: null, privacyUrl: null, contactEmail: null, browser: null, shadowMode: 'closed' });
