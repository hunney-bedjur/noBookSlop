/*
 * noBookSlop: Chromium service-worker entry. Firefox loads the same files as an event page
 * from the manifest's background.scripts list instead (tools/build.py writes both).
 */
importScripts(
  '/shared/ext.js', '/shared/build-config.js', '/shared/config.js',
  '/data/weights.js', '/data/marketplaces.js', '/data/lexicons.js', '/data/imprints.js', '/data/known-authors.js',
  '/shared/text.js', '/shared/signals.js', '/shared/scoring.js', '/shared/pacing.js', '/shared/known.js',
  '/background/main.js'
);
