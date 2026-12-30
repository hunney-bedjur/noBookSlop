/*
 * noBookSlop: background context. Chromium runs it as a service worker (via sw.js), Firefox as an
 * event page. Limits, pause, consent and cache are in storage. The popup asks each page for its counts.
 *
 * Every handler that reads and then writes storage runs through `locked`, one at a time (F-08). The popup,
 * the options page and the first-run page send their changes here instead of writing storage themselves.
 */
(function (NBS) {
  'use strict';
  const C = NBS.CONFIG;
  // mode: 'always' checks every page noBookSlop runs on; 'ask' checks a page only after Check this page.
  const DEFAULT_SETTINGS = Object.freeze({ mode: 'always', sensitivity: C.DEFAULT_SENSITIVITY, hideMode: false, oneStarFirst: true, knownAuthors: true, marketplaces: { 'amazon.in': true } });
  const defaultLists = () => ({ trusted: [], blocked: [] }); // fresh arrays each time; callers change them
  const CACHE_PREFIX = 'c:';
  const AUTHOR_PREFIX = 'a:';          // per-author record: releases seen and books settled by readers
  const BADGE_COLOR = '#A81C32';       // crimson, design system v3.2
  const BADGE_PAUSED_COLOR = '#C89B3C'; // attention

  const inFlight = new Map();         // slotId -> started at (ms)
  let slotCounter = 0;
  let newResults = 0;                 // results saved since the last tidy()

  // ---- storage helpers ------------------------------------------------------------------
  async function get(key, fallback) {
    const r = await ext.storage.local.get(key);
    return r[key] === undefined ? fallback : r[key];
  }
  // Storage is limited to 10 MB. If a write does not fit, the older half of the saved results makes room for it.
  async function set(obj) {
    try { await ext.storage.local.set(obj); } catch (e) {
      const saved = Object.entries(await ext.storage.local.get(null)).filter(([k]) => k.startsWith(CACHE_PREFIX)).sort((a, b) => a[1].ts - b[1].ts);
      if (!saved.length) throw e;
      await ext.storage.local.remove(saved.slice(0, Math.ceil(saved.length / 2)).map(([k]) => k));
      await ext.storage.local.set(obj);
    }
  }
  async function settings() { return { ...DEFAULT_SETTINGS, ...(await get('settings', {})) }; }
  async function lists() { return { ...defaultLists(), ...(await get('lists', {})) }; }

  // Runs fn after every earlier locked call has finished, whether or not it failed.
  let tail = Promise.resolve();
  function locked(fn) {
    const run = tail.then(fn, fn);
    tail = run.catch(() => {});
    return run;
  }

  // ---- consent (F-05) ------------------------------------------------------------------------------
  // Nothing is read, requested or downloaded until the user presses Turn on on the first-run page.
  async function consented() {
    const c = await get('consent', null);
    return !!(c && c.version === C.CONSENT_VERSION);
  }
  // The choice made on the first-run page is saved with the consent, so no page starts in the wrong mode.
  async function giveConsent(msg) {
    const s = await settings();
    await set({ settings: { ...s, mode: msg.mode === 'ask' ? 'ask' : 'always' }, consent: { version: C.CONSENT_VERSION, at: Date.now() } });
    return { ok: true };
  }
  // True when checking is allowed on a marketplace: supported, switched on and agreed to.
  async function isOn(marketplace) {
    const mp = marketplaceById(marketplace);
    const s = await settings();
    return !!(mp && mp.available && s.marketplaces[mp.id]) && consented();
  }

  // Results saved under older weights are dropped once, author records included: v0.1.5 could record an
  // author as flagged by readers on the evidence F-01 to F-03 describe.
  let migrated = null;
  function migrate() {
    migrated = migrated || (async () => {
      if ((await get('weights', null)) === NBS.WEIGHTS.version) return;
      await clearCache();
      await set({ weights: NBS.WEIGHTS.version });
    })();
    return migrated;
  }

  function marketplaceById(id) {
    return Object.values(NBS.MARKETPLACES).find((m) => m.id === id) || null;
  }

  // ---- rate limiter (spec §5.1) ------------------------------------------------------------------
  async function slot(msg) {
    if (!(await isOn(msg.marketplace))) return { off: true };
    const now = Date.now();
    for (const [id, t] of inFlight) if (now - t > C.IN_FLIGHT_TIMEOUT_MS) inFlight.delete(id);
    const rl = await get('rl', {});
    // A pause further off than the longest possible one, or a request in the future, means the system clock
    // was set back: ignore it rather than wait for it.
    if (rl.pausedUntil > now && rl.pausedUntil <= now + C.MAX_PAUSE_MS) return { paused: true, until: rl.pausedUntil, reason: rl.pauseReason };
    rl.times = (rl.times || []).filter((t) => t <= now && now - t < C.HOUR_MS); // requests of the last hour, oldest first
    if (rl.times.length >= C.HOURLY_REQUEST_CAP) return { paused: true, until: rl.times[0] + C.HOUR_MS, reason: 'hourly-cap' };
    if (inFlight.size >= C.MAX_IN_FLIGHT) return { wait: 400 };
    const want = NBS.pacing.gapOf(rl, C);
    const gap = rl.times.length ? now - rl.times[rl.times.length - 1] : want;
    if (gap < want) return { wait: want - gap };
    rl.times.push(now);
    await set({ rl });
    const id = ++slotCounter;
    inFlight.set(id, now);
    return { ok: true, id };
  }

  // msg: { slotId, blocked, status, ms, retryAfter }. A robot check or sign-in redirect pauses at once; replies
  // otherwise adjust the gap (shared/pacing.js), and repeated 5xx replies pause.
  async function fetchDone(msg) {
    inFlight.delete(msg.slotId);
    const now = Date.now();
    let rl = await get('rl', {});
    let reason = msg.blocked || null;
    if (!reason && (msg.status || msg.ms)) {
      const r = NBS.pacing.afterReply(rl, { ms: msg.ms || 0, status: msg.status || 0, now }, C);
      rl = r.rl; reason = r.pause;
    }
    if (reason) { rl.pausedUntil = now + NBS.pacing.pauseMs(msg.retryAfter, now, C); rl.pauseReason = reason; }
    await set({ rl });
    return reason ? { paused: true, until: rl.pausedUntil, reason } : { gap: NBS.pacing.gapOf(rl, C) };
  }

  // ---- known AI authors list (v0.1.5) ------------------------------------------------------------
  // The copy shipped with the extension (data/known-authors.js) or the one downloaded from the repository, whichever is newer.
  let knownIdx = null;
  let knownMeta = null;
  let knownFetching = false;
  async function knownIndex() {
    if (!knownIdx) {
      const stored = await get('known', {});
      const bundled = NBS.known.validate(NBS.KNOWN_AUTHORS, C);
      const list = NBS.known.newest(bundled, stored.list ? NBS.known.validate(stored.list, C) : null);
      knownIdx = NBS.known.index(list);
      knownMeta = { authors: new Set(knownIdx.values()).size, updated: list ? list.updated : null, downloadedAt: stored.fetchedAt || null, url: (NBS.BUILD || {}).knownAuthorsUrl || null };
    }
    refreshKnown();
    return knownIdx;
  }
  async function refreshKnown() {
    const url = (NBS.BUILD || {}).knownAuthorsUrl;
    if (!url || knownFetching || !(await consented()) || (await settings()).knownAuthors === false || knownFetching) return;
    const stored = await get('known', {});
    const now = Date.now();
    if (stored.fetchedAt && now - stored.fetchedAt < C.KNOWN_REFRESH_MS) return;
    if (stored.failedAt && now - stored.failedAt < C.KNOWN_RETRY_MS) return;
    knownFetching = true;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), C.KNOWN_FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, { credentials: 'omit', cache: 'no-cache', signal: ctrl.signal });
      const text = res.ok ? await res.text() : '';
      const list = text && text.length <= C.KNOWN_MAX_BYTES ? NBS.known.validate(JSON.parse(text), C) : null;
      if (!list) throw new Error(`unusable list (HTTP ${res.status})`);
      await set({ known: { fetchedAt: now, list } });
    } catch (e) {
      await set({ known: { ...stored, failedAt: now, error: String(e && e.message || e).slice(0, 200) } });
    } finally { clearTimeout(timer); knownFetching = false; }
  }
  ext.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.known) knownIdx = null; });
  async function knownInfo() { await knownIndex(); const s = await get('known', {}); return { ...knownMeta, error: s.error || null, failedAt: s.failedAt || null }; }

  // ---- scoring and cache ---------------------------------------------------------------------------
  function summary(facts) {
    return { asin: facts.asin, marketplace: facts.marketplace, title: facts.title, author: facts.author, format: facts.format, signedIn: facts.signedIn, publisher: facts.publisher, oneStarRead: facts.oneStarRead || 0, twoStarRead: facts.twoStarRead || 0, pubDate: facts.pubDate || null };
  }

  function listMatch(l, facts) {
    const a = (facts.author || '').trim().toLowerCase();
    const p = NBS.signals.publisherName(facts.publisher).toLowerCase();
    const inList = (arr) => arr.find((v) => { const x = v.toLowerCase(); return (a && x === a) || (p && x === p); });
    return { trusted: inList(l.trusted) || null, blocked: inList(l.blocked) || null };
  }

  // ---- author record (D1 pace, R1 same author) ---------------------------------------------------
  // Null for bylines that are not one person ("Various", a publisher): nothing is recorded against those (F-10).
  function authorKey(marketplace, name) {
    const n = (NBS.signals.personName(name) || '').toLowerCase();
    return n ? `${AUTHOR_PREFIX}${marketplace}:${n}` : null;
  }
  async function getAuthor(marketplace, name) {
    const k = authorKey(marketplace, name);
    return k ? get(k, null) : null;
  }
  async function noteReleases(marketplace, items) { // items: [{ asin, author, pubDate, title }]
    const now = Date.now();
    const byKey = new Map();
    for (const it of items) {
      const k = authorKey(marketplace, it.author);
      if (!k || !it.asin || !it.pubDate) continue;
      if (!byKey.has(k)) byKey.set(k, { name: it.author.trim(), items: [] });
      byKey.get(k).items.push(it);
    }
    for (const [k, v] of byKey) {
      const rec = await get(k, { name: v.name, seen: 0, releases: {}, readerSlop: {} });
      let changed = now - rec.seen > C.AUTHOR_TOUCH_MS;
      rec.seen = now;
      for (const it of v.items) {
        const was = rec.releases[it.asin]; const is = [it.pubDate, NBS.signals.titleKey(it.title)];
        if (!was || was[0] !== is[0] || (is[1] && was[1] !== is[1])) { rec.releases[it.asin] = is; changed = true; }
      }
      const asins = Object.keys(rec.releases);
      if (asins.length > C.AUTHOR_MAX_RELEASES) { // drop the oldest releases
        asins.sort((a, b) => String(rec.releases[a][0]).localeCompare(String(rec.releases[b][0])));
        for (const a of asins.slice(0, asins.length - C.AUTHOR_MAX_RELEASES)) delete rec.releases[a];
      }
      if (changed) await set({ [k]: rec });
    }
  }
  async function recordTiles(msg) { await noteReleases(msg.marketplace, msg.tiles || []); return {}; }

  async function finalize(entry) {
    const s = await settings();
    const l = await lists();
    const f = entry.facts;
    const author = await getAuthor(f.marketplace, f.author);
    const extra = NBS.signals.authorSignals(f, author, { cfg: C, w: NBS.WEIGHTS }, await sameHouse(entry, author));
    const computed = { ...entry.computed, signals: entry.computed.signals.concat(extra) };
    const known = s.knownAuthors !== false ? NBS.known.match(await knownIndex(), f) : null;
    if (known) {
      computed.signals = computed.signals.concat([{ id: 'K1', family: 'K', ev: 0, source: 'Known AI authors list',
        reason: `${known.name} is on the known AI authors list`, detail: [known.evidence, known.added ? `added ${known.added}` : ''].filter(Boolean).join('; ') }]);
    }
    const r = NBS.scoring.score(computed, { sensitivity: s.sensitivity, depth: entry.depth, partial: entry.partial, lists: listMatch(l, f), known });
    // A book settled by its own readers alone is recorded against its author (R1 for the author's other
    // books). Books settled through R1 are not recorded, so one flag cannot cascade through a catalogue.
    let newReaderSlop = false;
    const k = authorKey(f.marketplace, f.author);
    if (r.readersAlone && k) {
      const rec = author || { name: f.author.trim(), seen: Date.now(), releases: {}, readerSlop: {} };
      if (!rec.readerSlop[f.asin]) { rec.readerSlop[f.asin] = f.title || f.asin; await set({ [k]: rec }); newReaderSlop = true; }
    } else if (entry.level === LEVEL.full && author && author.readerSlop[f.asin] && r.decidedBy !== 'list' && r.decidedBy !== 'known') await dropReaderSlop(f.marketplace, f.author, f.asin); // its readers no longer say so (F-11)
    return {
      ...r, facts: f, signals: computed.signals, prior: entry.computed.prior, niche: entry.computed.niche,
      notes: entry.computed.notes, checkedAt: entry.ts, sensitivity: s.sensitivity, newReaderSlop, complete: entry.level === LEVEL.full,
    };
  }
  // The author's other flagged books that come from the same publisher, by their saved results. A result that has expired
  // leaves the publisher unknown, and unknown is not the same.
  async function sameHouse(entry, author) {
    const f = entry.facts; const mine = NBS.signals.houseKey(f, entry.computed.signals);
    const others = author && mine ? Object.keys(author.readerSlop).filter((a) => a !== f.asin) : [];
    if (!others.length) return [];
    const key = (a) => `${CACHE_PREFIX}${f.marketplace}:${a}`;
    const saved = await ext.storage.local.get(others.map(key));
    return others.filter((a) => { const e = saved[key(a)]; return !!e && NBS.signals.houseKey(e.facts, e.computed.signals) === mine; });
  }
  async function dropReaderSlop(marketplace, name, asin) {
    const k = authorKey(marketplace, name); const rec = k && await get(k, null);
    if (!rec || !rec.readerSlop[asin]) return;
    delete rec.readerSlop[asin];
    await set({ [k]: rec });
  }

  // What a result rests on (F-12). A result is replaced only by one that rests on as much or more, so opening a flagged
  // book signed out does not clear it.
  const LEVEL = Object.freeze({ page: 1, full: 2 }); // the book's page; its page and its 1-star list
  const usable = (e, now) => !!e && e.weights === NBS.WEIGHTS.version && now - e.ts < cacheTtl(e);

  async function score(msg) {
    const facts = msg.facts;
    const mp = marketplaceById(facts.marketplace);
    const ctx = { cfg: C, w: NBS.WEIGHTS, lex: NBS.LEXICONS, imprints: NBS.IMPRINTS, langs: mp ? mp.lexicons : ['en'] };
    const computed = NBS.signals.computeSignals(facts, ctx);
    const now = Date.now();
    const level = facts.depth !== 'product' || facts.partial ? 0 : facts.lowStarRead ? LEVEL.full : LEVEL.page; // 0 is never saved
    const entry = { computed, facts: summary(facts), depth: facts.depth, partial: !!facts.partial, level, ts: now, weights: NBS.WEIGHTS.version };
    if (facts.author && facts.pubDate) await noteReleases(facts.marketplace, [facts]);
    const key = `${CACHE_PREFIX}${facts.marketplace}:${facts.asin}`;
    const saved = level ? await get(key, null) : null;
    if (usable(saved, now) && saved.level > level) return finalize(saved);
    const result = await finalize(entry);
    if (level && result.verdict !== 'pending') { // an unfinished check is never saved
      entry.lastVerdict = result.verdict; // sets how long the entry is kept (cacheTtl)
      await set({ [key]: entry });
      newResults += 1;
    }
    await tidy(now);
    return result;
  }

  // Search tiles and store cards: verdicts that need no Amazon request (your lists). A listed author's book comes back as
  // 'pending' with `known`: its page alone is read, for the publisher.
  async function scoreTiles(msg) {
    const out = {};
    for (const facts of msg.tiles || []) {
      const r = await score({ facts: { ...facts, depth: 'tile' } });
      if (r && (r.verdict !== 'pending' || r.known)) out[facts.asin] = r;
    }
    return out;
  }

  // AI Slop and Known AI Author verdicts are kept longer; they rarely change, and books seen again
  // are then shown at once.
  function cacheTtl(e) {
    return e.lastVerdict === 'slop' || e.lastVerdict === 'known' ? C.CACHE_TTL_FLAGGED_MS : C.CACHE_TTL_MS;
  }

  async function getCached(msg) {
    const keys = msg.asins.map((a) => `${CACHE_PREFIX}${msg.marketplace}:${a}`);
    const found = await ext.storage.local.get(keys);
    const out = {};
    const now = Date.now();
    for (const a of msg.asins) {
      const e = found[`${CACHE_PREFIX}${msg.marketplace}:${a}`];
      if (!usable(e, now)) continue;
      const r = await finalize(e);
      if (r.verdict !== 'pending') out[a] = { ...r, keptDays: Math.round(cacheTtl(e) / 86400000) };
    }
    return out;
  }

  // Deletes expired results and authors, and the oldest beyond the limits. The time of the last run is stored: Chrome stops
  // the background after 30 s without work, so a count kept in memory alone might never be reached.
  async function tidy(now, force) {
    const last = await get('tidiedAt', 0);
    if (!force && newResults < C.TIDY_EVERY_WRITES && last <= now && now - last < C.TIDY_EVERY_MS) return;
    newResults = 0;
    const all = Object.entries(await ext.storage.local.get(null));
    const drop = (prefix, time, expired, max) => {
      const old = []; const keep = [];
      for (const [k, v] of all) if (k.startsWith(prefix)) (expired(v) ? old : keep).push([k, v]);
      keep.sort((a, b) => time(a[1]) - time(b[1]));
      return old.concat(keep.slice(0, Math.max(0, keep.length - max))).map(([k]) => k);
    };
    const gone = drop(CACHE_PREFIX, (e) => e.ts, (e) => !usable(e, now), C.CACHE_MAX_ENTRIES)
      .concat(drop(AUTHOR_PREFIX, (a) => a.seen, (a) => now - a.seen >= C.AUTHOR_TTL_MS, C.AUTHOR_MAX_RECORDS));
    if (gone.length) await ext.storage.local.remove(gone);
    await set({ tidiedAt: now });
  }

  // Expiry must not depend on books being checked, or records would outlive their period once noBookSlop is off (A3 F-07). Runs
  // when the browser starts, after an update, when Options opens and when an amazon.in page loads. Does nothing before the first choice.
  const sweep = (force) => locked(async () => { if (await get('consent', null)) await tidy(Date.now(), force); });

  async function clearCache() {
    const all = await ext.storage.local.get(null);
    await ext.storage.local.remove(Object.keys(all).filter((k) => k.startsWith(CACHE_PREFIX) || k.startsWith(AUTHOR_PREFIX)));
    return { cleared: true };
  }

  async function cacheStats() {
    await sweep(true).catch(() => {}); // the count must not include expired books
    const all = await ext.storage.local.get(null);
    return { entries: Object.keys(all).filter((k) => k.startsWith(CACHE_PREFIX)).length };
  }

  // ---- lists (spec §3.8) ---------------------------------------------------------------------------
  // The last name added from a page, so that its Undo can put both lists back: { tabId, value, before, after }. Session storage
  // outlives the background, which Chrome stops after 30 s; the notice can stay longer than that (A3 F-12). It is never written to disk.
  const lastAdd = async (value) => (value === undefined ? (await ext.storage.session.get('lastAdd')).lastAdd || null : ext.storage.session.set({ lastAdd: value }));
  async function listAdd(msg, sender) {
    const l = await lists();
    const before = JSON.stringify(l);
    const v = String(msg.value || '').trim();
    if (!v || !Object.hasOwn(l, msg.list)) return { ok: false };
    const other = msg.list === 'trusted' ? 'blocked' : msg.list === 'blocked' ? 'trusted' : null;
    if (other) l[other] = l[other].filter((x) => x.toLowerCase() !== v.toLowerCase());
    if (!l[msg.list].some((x) => x.toLowerCase() === v.toLowerCase())) l[msg.list] = l[msg.list].concat(v).slice(-C.LIST_MAX);
    await set({ lists: l });
    await lastAdd({ tabId: sender && sender.tab && sender.tab.id, value: v, before, after: JSON.stringify(l) });
    return { ok: true };
  }
  // A page may take back only what the same tab just added, and only while nothing else has changed the lists.
  async function listUndo(msg, sender) {
    const u = await lastAdd();
    if (!u || u.tabId !== (sender && sender.tab && sender.tab.id) || u.value !== String(msg.value || '').trim()) return { ok: false };
    if (JSON.stringify(await lists()) !== u.after) return { ok: false };
    await set({ lists: JSON.parse(u.before) });
    await lastAdd(null);
    return { ok: true };
  }
  async function listRemove(msg) {
    const l = await lists();
    if (!Object.hasOwn(l, msg.list)) return { ok: false };
    l[msg.list] = l[msg.list].filter((x) => x !== msg.value);
    await set({ lists: l });
    return { ok: true };
  }
  // msg.lists: the lists of an exported file; anything that is not a non-empty string is dropped.
  async function listImport(msg) {
    const l = await lists();
    for (const key of Object.keys(defaultLists())) {
      const incoming = Array.isArray(msg.lists && msg.lists[key]) ? msg.lists[key].filter((x) => typeof x === 'string' && x.trim()) : [];
      l[key] = [...new Set([...l[key], ...incoming.map((x) => x.trim().slice(0, C.KNOWN_MAX_NAME_CHARS))])].slice(0, C.LIST_MAX);
    }
    await set({ lists: l });
    return { ok: true };
  }

  // ---- settings ------------------------------------------------------------------------------------
  // msg.patch: the changed settings only. Marketplace switches are merged one by one.
  async function saveSettings(msg) {
    const s = await settings();
    const patch = msg.patch || {};
    await set({ settings: { ...s, ...patch, marketplaces: { ...s.marketplaces, ...(patch.marketplaces || {}) } } });
    return { ok: true };
  }

  // ---- tab state and badge ------------------------------------------------------------------------
  async function tabState(msg, sender) {
    const tabId = sender.tab && sender.tab.id;
    if (tabId === undefined) return {};
    const s = msg.state;
    const action = ext.action || ext.browserAction;
    try {
      if (s.paused) {
        await action.setBadgeBackgroundColor({ tabId, color: BADGE_PAUSED_COLOR });
        await action.setBadgeText({ tabId, text: '||' });
      } else {
        await action.setBadgeBackgroundColor({ tabId, color: BADGE_COLOR });
        await action.setBadgeText({ tabId, text: s.counts && (s.counts.slop || s.counts.known) ? String((s.counts.slop || 0) + (s.counts.known || 0)) : '' });
      }
    } catch (e) { /* tab closed */ }
    return {};
  }

  async function getConfig(msg) {
    sweep().catch(() => {});
    const s = await settings();
    const mp = marketplaceById(msg.marketplace);
    const build = NBS.BUILD || {};
    return {
      available: !!(mp && mp.available), enabled: await isOn(msg.marketplace), consented: await consented(),
      mode: s.mode, sensitivity: s.sensitivity, hideMode: s.hideMode, oneStarFirst: s.oneStarFirst !== false, knownAuthors: s.knownAuthors !== false,
      repoUrl: build.repoUrl || null, contactEmail: build.contactEmail || null, version: ext.runtime.getManifest().version,
      ...(await getPause()),
    };
  }

  async function getPause() {
    const rl = await get('rl', {});
    const pausedUntil = rl.pausedUntil && rl.pausedUntil > Date.now() ? rl.pausedUntil : null;
    return { pausedUntil, pauseReason: pausedUntil ? rl.pauseReason : null };
  }

  // ---- message router -------------------------------------------------------------------------------
  const WRITERS = { slot, fetchDone, score, scoreTiles, getCached, cacheDelete, clearCache, listAdd, listUndo, listRemove, listImport, saveSettings, giveConsent, recordTiles };
  const READERS = { getConfig, cacheStats, tabState, getPause, knownInfo };
  // Consent, settings and bulk list changes are accepted from the extension's own pages only, never from a script in a web page.
  const OWN_PAGES_ONLY = new Set(['giveConsent', 'saveSettings', 'listRemove', 'listImport', 'clearCache']);
  const fromOwnPage = (sender) => String((sender && sender.url) || '').startsWith(ext.runtime.getURL(''));
  // Rescan: the saved result goes, and with it what the book had recorded against its author.
  async function cacheDelete(msg) {
    const key = `${CACHE_PREFIX}${msg.marketplace}:${msg.asin}`;
    const e = await get(key, null);
    if (e) await dropReaderSlop(msg.marketplace, e.facts.author, msg.asin);
    await ext.storage.local.remove(key);
    return {};
  }

  ext.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const type = msg && msg.type;
    const writes = Object.hasOwn(WRITERS, type);
    if (!writes && !Object.hasOwn(READERS, type)) return false;
    if (OWN_PAGES_ONLY.has(type) && !fromOwnPage(sender)) return false;
    const work = writes ? locked(async () => { await migrate(); return WRITERS[type](msg, sender); }) : Promise.resolve().then(() => READERS[type](msg, sender));
    work.then(sendResponse, (e) => { console.error('noBookSlop', msg.type, e); sendResponse(null); });
    return true; // keep the channel open for the async reply (Chromium and Firefox)
  });

  ext.runtime.onStartup.addListener(() => { sweep(true).catch(() => {}); });

  // The first-run page opens on install, and after an update when the disclosure has changed since the user agreed. Somebody
  // who has not agreed is not asked again at every update; the popup leads to the page (A3 F-11).
  ext.runtime.onInstalled.addListener(async (details) => {
    if (details.reason !== 'install' && details.reason !== 'update') return;
    sweep(true).catch(() => {});
    const c = await get('consent', null);
    if (c ? c.version !== C.CONSENT_VERSION : details.reason === 'install') ext.tabs.create({ url: ext.runtime.getURL('onboarding/onboarding.html') });
  });
})(globalThis.NBS);
