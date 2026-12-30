/*
 * noBookSlop: content script entry. Finds books on search, store-front and product pages, fetches product
 * pages through the background queue (spec §5.1), and renders verdicts.
 */
(function (NBS) {
  'use strict';
  if (window.top !== window) return;
  const mp = NBS.marketplaceFor(location.hostname);
  if (!mp) return;
  const sel = NBS.SELECTORS[mp.selectorSet];
  const E = NBS.extract;
  const C = NBS.CONFIG;
  // After the extension is updated or reloaded, the script already in an open tab is cut off from it for good (F-16).
  const RETRY_MS = 250;
  const LINK_CHECK_MS = 2000; // a message under way at that moment may never be answered, so the page also looks for itself
  let linkTimer = null;
  let retired = false;
  function connected() { try { return !!(ext.runtime && ext.runtime.id); } catch (e) { return false; } }
  // Asks the background. Never throws: null means no answer, and every caller handles it. One retry covers a
  // worker that was just stopped, and a page coming back from the back/forward cache.
  async function send(type, data) {
    for (let attempt = 0; attempt < 2 && !retired; attempt += 1) {
      if (!connected()) { retire(); return null; }
      try {
        const r = await ext.runtime.sendMessage({ type, marketplace: mp.id, ...(data || {}) });
        return r === undefined ? null : r;
      } catch (e) {
        if (!connected()) { retire(); return null; }
        await sleep(RETRY_MS);
      }
    }
    return null;
  }
  function retire() {
    if (retired) return;
    retired = true;
    clearInterval(linkTimer);
    if (on) stop(); // clears spinners and notices, whose buttons would no longer work
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Firefox runs content-script fetch with the extension's principal; content.fetch makes the
  // request as the page, which keeps it same-origin with the user's cookies.
  const pageFetch = (typeof content !== 'undefined' && content && content.fetch) ? content.fetch.bind(content) : fetch.bind(window);

  const tiles = new Map();   // asin -> { cards: [{ el, compact }], facts, status, result, shown, listed }
  const targetAsin = new WeakMap(); // element watched for visibility -> asin
  const queue = [];          // asins waiting for a product-page fetch
  let config = null;
  let pageType = 'other';
  let selfTest = null;
  let signedIn = null;
  let paused = null;         // { until, reason } while Amazon's check pause is on
  let working = false;
  let on = false;             // checking is running: agreed to, switched on, and always on or asked for (F-04)
  let manual = false;         // the user pressed Check this page (setting "Only when I ask")
  let run = 0;               // raised by stop(), so work started before it can tell that it is stale
  let aborter = null;        // aborts the Amazon request in flight
  let mutations = null;      // MutationObserver on listing pages
  let rescanTimer = null;
  let changedAt = 0;         // first page change not yet scanned (ms), 0 when none is waiting
  let productResult = null;
  let io = null;
  // Diagnostic log (popup > Report a problem with this page). Holds page structure and per-book outcomes,
  // never account details or review text.
  const diag = { version: null, path: location.pathname, pageType: null, selfTest: null, product: null, books: {} };
  const MAX_DIAG_BOOKS = 60; // books kept in the log; older entries are dropped
  function logBook(asin, patch) {
    diag.books[asin] = { ...(diag.books[asin] || {}), ...patch, at: new Date().toISOString().slice(11, 19) };
    const keys = Object.keys(diag.books);
    if (keys.length > MAX_DIAG_BOOKS) delete diag.books[keys[0]];
  }
  function verdictSummary(r) {
    return r ? { verdict: r.verdict, score: r.score, decidedBy: r.decidedBy || null, signals: (r.signals || []).map((x) => `${x.id} ${x.ev}`), rule: r.rule } : null;
  }

  // ---------------------------------------------------------------------------------------
  async function init() {
    ext.runtime.onMessage.addListener(onMessage);
    config = await send('getConfig');
    if (!config) { diag.error = 'background not reachable'; return; }
    const checkLink = () => { if (!connected()) retire(); };
    linkTimer = setInterval(checkLink, LINK_CHECK_MS);
    document.addEventListener('visibilitychange', checkLink);
    ext.storage.onChanged.addListener(onStorageChanged);
    if (!config || !config.available) return;
    diag.version = config.version;
    if (shouldRun()) await start(); else { diag.error = config.enabled ? 'waiting for Check this page' : 'off for this site'; report(); }
  }
  function shouldRun() { return !!config.enabled && (config.mode !== 'ask' || manual); }

  // Reads the page and begins checking. Runs at load, and again when the user turns noBookSlop on.
  async function start() {
    on = true;
    const mine = run;
    diag.error = undefined;
    pageType = 'other';
    const path = pagePath();
    // The phrases and labels are English. A page in another language is neither read nor checked, and the popup says so.
    if (!E.readable(document, sel, mp, location.pathname)) { pageType = 'language'; selfTest = null; diag.pageType = pageType; diag.selfTest = null; report(); return; }
    if (stillPaused(config.pausedUntil)) enterPause({ until: config.pausedUntil, reason: config.pauseReason });
    signedIn = E.signedIn(document, sel, mp);
    const asinFromPath = (path.match(/\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})/) || [])[1];
    if (asinFromPath || document.querySelector(sel.product.title[0])) pageType = 'product';
    else if (/^\/s(\/|$)/.test(path) || E.qa(document, sel.search.card).length || document.querySelector(sel.category.shelf) || E.gridCards(document, sel).length) pageType = 'search';
    else if (STORE_PATH.test(path) || E.faceoutCards(document, sel).length || document.querySelector(sel.ranked.item)) pageType = 'store';
    selfTest = E.selfTest(document, sel, pageType);
    diag.pageType = pageType; diag.selfTest = selfTest; diag.signedIn = signedIn;
    if (pageType === 'product') await runProduct(asinFromPath || pageAsin());
    if (mine !== run) return;
    if (pageType === 'search' || pageType === 'store') startListing();
    report();
  }

  // Ends everything at once: the request in flight, the queue, the observers and timers, and every mark on the page.
  function stop() {
    on = false; manual = false; run += 1;
    if (aborter) aborter.abort();
    queue.length = 0;
    for (const o of [io, vis, mutations]) if (o) o.disconnect();
    io = null; vis = null; mutations = null;
    clearTimeout(pauseTimer); clearTimeout(rescanTimer); changedAt = 0;
    paused = null; productResult = null;
    for (const t of tiles.values()) for (const c of t.cards) { NBS.ui.clearTile(c.el); delete c.el.__nbsSeen; }
    tiles.clear(); onScreen.clear();
    NBS.ui.closeDrawer();
    NBS.ui.removeBanner();
    diag.error = config.enabled ? 'waiting for Check this page' : 'off for this site';
    report();
  }

  // The address without Amazon's language prefix: /-/en/s?k=... is a search page like /s?k=...
  function pagePath() { return location.pathname.replace(E.LOCALE_PREFIX, ''); }

  function pageAsin() {
    const el = document.querySelector('input#ASIN, input[name="ASIN"]');
    return el ? el.value : null;
  }

  // ---- product page ----------------------------------------------------------------------------
  async function runProduct(asin) {
    const cue = E.bookCue(document, sel, mp);
    diag.product = { asin, bookCue: cue };
    if (!asin || !cue) { pageType = 'product-not-book'; diag.pageType = pageType; return; }
    let low = null;
    const mine = run;
    const score = async () => {
      if (mine !== run) return null;
      const facts = E.extractProduct(document, sel, mp, asin, null);
      if (low && low.reviews.length) { facts.reviews = E.mergeReviews(low.reviews, facts.reviews); facts.oneStarRead = low.oneStarRead; facts.twoStarRead = low.twoStarRead; }
      facts.lowStarRead = !!low;
      const r = await send('score', { facts });
      if (mine !== run || !r) return null;
      productResult = r;
      diag.product = { asin, bookCue: E.bookCue(document, sel, mp), facts: factsSummary(facts), ...verdictSummary(productResult) };
      renderProduct();
      report();
      return facts;
    };
    const facts = await score();
    if (!facts) return;
    // 1-star reviews: read them unless the featured reviews already decided it, or a saved result includes them.
    if (wantOneStar() && !settledEarly(productResult) && !productResult.complete) {
      const got = await readLowStar(asin, async (g) => {
        if (!g.read) return false;
        low = g; await score();
        return mine !== run || settledEarly(productResult);
      });
      if (mine !== run) return;
      const b = diag.books[asin] || {};
      diag.product.oneStar = b.oneStar; diag.product.twoStar = b.twoStar;
      if (!got.paused && got.twoStarRead) { low = got; await score(); } // the 2-star list was read after the last score
    }
    // Featured reviews can arrive after first paint; re-read once if none were found.
    if (!facts.reviews || facts.reviews.length === 0) {
      setTimeout(async () => {
        if (mine === run && E.qa(document, sel.product.review).length) await score();
      }, 4000);
    }
  }

  function renderProduct() {
    if (!productResult) return;
    NBS.ui.banner(E.q(document, sel.product.bannerAnchor), productResult, handlersFor(() => productResult, async () => {
      const { asin } = productResult.facts;
      if (sayPaused()) return;
      await send('cacheDelete', { asin });
      await runProduct(asin);
      report();
    }));
  }

  // ---- listing pages: search results and the Books store front ---------------------------------
  // Store-front, bestseller and carousel pages under these paths hold book cards that load as the
  // user scrolls.
  const STORE_PATH = /^\/(amz-books|gp\/bestsellers|gp\/new-releases|kindle-dbs)(\/|$)/;

  // Every card of a book: the same ASIN can sit in several carousels at once. A card that Amazon has since filled with
  // another book is left out, so no book gets the notice of the one before it.
  function cardsOf(t) {
    t.cards = t.cards.filter((c) => c.el.isConnected && c.asinNow() === t.facts.asin);
    return t.cards;
  }
  // No spinner while checking is paused: nothing is being checked (A3 F-09).
  function showChecking(t) { if (paused) { showClear(t); return; } for (const c of cardsOf(t)) NBS.ui.tileChecking(c.el, { compact: c.compact }); }
  function showClear(t) { for (const c of cardsOf(t)) NBS.ui.clearTile(c.el); }

  // Two observers on every waiting card: `io` queues cards on screen or just below it; `vis` tracks
  // which cards are on screen now, so those are checked first (takeNext).
  let vis = null;
  const onScreen = new Map(); // asin -> number of its cards on screen

  function startListing() {
    io = new IntersectionObserver(onIntersect, { rootMargin: `0px 0px ${C.PREFETCH_MARGIN_PX}px 0px` });
    vis = new IntersectionObserver(onVisible);
    scan();
    mutations = new MutationObserver(() => {
      changedAt = changedAt || Date.now();
      clearTimeout(rescanTimer);
      rescanTimer = setTimeout(scan, Math.max(0, Math.min(C.RESCAN_DEBOUNCE_MS, changedAt + C.RESCAN_MAX_WAIT_MS - Date.now())));
    });
    mutations.observe(document.body, { childList: true, subtree: true });
  }

  // Cards on the page now. Full cards: search tiles and category grid cards. Compact ones: store-front cards and
  // category shelf items. isBook and facts are called only for cards not seen before.
  // asinNow() reads the card again, because Amazon can reuse a card for another book.
  const ASIN = /^[A-Z0-9]{10}$/;
  function pageCards() {
    const out = [];
    const add = (c) => { const asin = c.asinNow(); out.push({ ...c, asin: ASIN.test(asin || '') ? asin : null }); };
    for (const el of E.qa(document, sel.search.card)) {
      add({ el, compact: false, asinNow: () => el.getAttribute('data-asin'), isBook: () => E.tileIsBook(el, sel, mp), facts: () => E.extractTile(el, sel, mp) });
    }
    for (const el of E.faceoutCards(document, sel)) {
      // A web component may have no box of its own, so its wrapper is the one watched.
      add({ el, compact: true, watched: el.parentElement, asinNow: () => el.getAttribute(sel.faceout.asinAttr), isBook: () => E.faceoutIsBook(el, sel, mp), facts: () => E.extractFaceout(el, sel, mp) });
    }
    for (const el of document.querySelectorAll(sel.category.shelf)) {
      const asin = E.linkedAsin(el);
      add({ el, compact: true, asinNow: () => E.linkedAsin(el), isBook: () => E.shelfIsBook(document, asin, sel), facts: () => E.extractShelf(el, sel, mp, asin) });
    }
    for (const item of document.querySelectorAll(sel.ranked.item)) {
      const el = item.closest(sel.ranked.frame) || item;
      add({ el, compact: true, asinNow: () => item.id, isBook: () => E.rankedIsBook(item, sel, mp), facts: () => E.extractRanked(item, sel, mp) });
    }
    for (const el of E.gridCards(document, sel)) {
      const asin = E.linkedAsin(el);
      add({ el, compact: false, asinNow: () => E.linkedAsin(el), isBook: () => E.tileIsBook(el, sel, mp, asin), facts: () => E.extractTile(el, sel, mp, asin) });
    }
    return out;
  }

  async function scan() {
    if (!on) return;
    changedAt = 0;
    const mine = run;
    const fresh = [];
    for (const c of pageCards()) {
      const { el, asin } = c;
      if (el.__nbsSeen === asin) continue;
      if (el.__nbsSeen) { onScreen.delete(el.__nbsSeen); NBS.ui.clearTile(el); for (const o of [io, vis]) o.unobserve(c.watched || el); } // the card held another book
      el.__nbsSeen = asin;
      if (!asin) continue;
      if (!c.isBook()) { logBook(asin, { tile: 'not a book' }); continue; }
      const card = { el, compact: c.compact, watched: c.watched || el, asinNow: c.asinNow };
      const existing = tiles.get(asin);
      if (existing) { // another card of a known book, or Amazon re-rendered the card
        existing.cards = existing.cards.filter((x) => x.el.isConnected); // cards that were taken off the page (A3 F-14)
        existing.cards.push(card);
        if (existing.result) render(asin);
        else if (existing.status === 'waiting' || existing.status === 'queued') {
          if (!paused) NBS.ui.tileChecking(el, { compact: c.compact });
          if (existing.status === 'waiting') watch(asin, card);
        }
        continue;
      }
      tiles.set(asin, { cards: [card], facts: c.facts(), status: 'new', result: null, shown: false, listed: false });
      logBook(asin, { tile: c.compact ? 'book (compact card)' : 'book' });
      fresh.push(asin);
    }
    if (!fresh.length) return;
    if (pageType !== 'product') { selfTest = E.selfTest(document, sel, pageType); diag.selfTest = selfTest; } // cards load late
    // Author and release date of every book tile: the author-pace signal needs no extra requests.
    await send('recordTiles', { tiles: fresh.map((a) => tiles.get(a).facts).filter((f) => f.author && f.pubDate)
      .map((f) => ({ asin: f.asin, author: f.author, pubDate: f.pubDate, title: f.title })) });
    const cached = await send('getCached', { asins: fresh });
    // Your own lists need no Amazon request. A book by a listed author needs its page only.
    const quick = await send('scoreTiles', { tiles: fresh.filter((a) => !(cached && cached[a])).map((a) => tiles.get(a).facts).filter((f) => f.author) });
    if (mine !== run) return; // switched off while waiting
    for (const asin of fresh) {
      const t = tiles.get(asin);
      const r = (cached && cached[asin]) || (quick && quick[asin]);
      t.listed = !!(r && r.verdict === 'pending' && r.known);
      if (r && !t.listed) { t.result = r; t.status = 'done'; logBook(asin, { source: cached && cached[asin] ? 'cache' : 'no request', ...verdictSummary(r) }); render(asin); }
      else { t.status = 'waiting'; showChecking(t); for (const c of t.cards) watch(asin, c); }
    }
    report();
  }

  function watch(asin, card) {
    const target = card.watched;
    targetAsin.set(target, asin);
    io.observe(target);
    vis.observe(target);
  }

  function onVisible(entries) {
    for (const e of entries) {
      const asin = targetAsin.get(e.target);
      if (!asin) continue;
      const n = (onScreen.get(asin) || 0) + (e.isIntersecting ? 1 : -1);
      if (n > 0) onScreen.set(asin, n); else onScreen.delete(asin);
      const t = tiles.get(asin);
      if (t && t.status === 'done') { vis.unobserve(e.target); onScreen.delete(asin); continue; }
      if (e.isIntersecting) queueCarouselNext(e.target);
    }
  }

  // A carousel scrolls sideways, so cards to the right of the visible ones never come near the
  // viewport's bottom margin. Queue the next few in the same carousel instead.
  function queueCarouselNext(target) {
    const el = target.matches(sel.faceout.card) ? target : target.querySelector(sel.faceout.card);
    const widget = el && el.getAttribute('data-csa-c-widget-id');
    const idx = el ? Number(el.getAttribute('data-csa-c-asin-index')) : NaN;
    if (!widget || !Number.isFinite(idx)) return;
    let added = false;
    for (const other of document.querySelectorAll(`${sel.faceout.card}[data-csa-c-widget-id="${CSS.escape(widget)}"]`)) {
      const j = Number(other.getAttribute('data-csa-c-asin-index'));
      if (!(j > idx && j <= idx + C.CAROUSEL_LOOKAHEAD)) continue;
      const t = tiles.get(other.getAttribute(sel.faceout.asinAttr));
      if (t && t.status === 'waiting') { t.status = 'queued'; queue.push(t.facts.asin); added = true; }
    }
    if (added) work();
  }

  // Next book to check: the first queued one with a card on screen, otherwise the oldest in the queue.
  function takeNext() {
    const i = queue.findIndex((a) => onScreen.has(a));
    return queue.splice(i >= 0 ? i : 0, 1)[0];
  }

  function onIntersect(entries) {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      const asin = targetAsin.get(e.target);
      const t = tiles.get(asin);
      if (t && t.status === 'waiting') { t.status = 'queued'; queue.push(asin); }
    }
    work();
  }

  // ---- fetching through the shared queue (spec §5.1) -------------------------------------------
  let pauseTimer = null;
  const waitingTiles = () => [...tiles.values()].filter((t) => !t.result && (t.status === 'waiting' || t.status === 'queued'));
  // A pause further off than the longest possible one means the clock was set back (background/main.js, slot).
  function stillPaused(until) { const now = Date.now(); return !!until && until > now && until <= now + C.MAX_PAUSE_MS; }
  function enterPause(p) {
    paused = { until: p.until, reason: p.reason };
    // A spinner for half an hour would mislead; show nothing until checking resumes, on cards further down the page too.
    for (const t of waitingTiles()) showClear(t);
    report();
    clearTimeout(pauseTimer);
    pauseTimer = setTimeout(() => {
      paused = null;
      for (const t of waitingTiles()) showChecking(t);
      work();
    }, Math.max(1000, p.until - Date.now()));
  }

  // Rescan during a pause would throw the saved result away and put nothing in its place.
  function sayPaused() {
    if (!paused) return false;
    NBS.ui.notice(`Checking is paused until ${new Date(paused.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Rescan after that.`);
    return true;
  }

  // Fetches one Amazon page. Returns { res, doc, html }, { paused: true }, { signin: true } (only when
  // signinIsSoft) or { error }. Switched off: { paused: true, off: true }, which every caller treats as "stop". A sign-in redirect on the review list means this session is signed out:
  // skip the list without pausing. Anything else that looks like a check pauses all checking.
  async function fetchPage(url, opts = {}) {
    const mine = run;
    const OFF = { paused: true, off: true };
    for (;;) {
      if (mine !== run) return OFF;
      const slot = await send('slot');
      if (mine !== run) { if (slot && slot.id) await send('fetchDone', { slotId: slot.id }); return OFF; }
      if (!slot) return { error: 'background not reachable' };
      if (slot.off) { if (on) stop(); return OFF; } // switched off, and this page has not heard yet
      if (slot.paused) { enterPause(slot); return { paused: true }; }
      if (slot.wait) { await sleep(slot.wait); continue; }
      const ctrl = new AbortController(); aborter = ctrl;
      const timer = setTimeout(() => ctrl.abort(), C.FETCH_TIMEOUT_MS);
      const started = Date.now();
      try {
        const res = await pageFetch(url, { credentials: 'include', signal: ctrl.signal });
        const html = await res.text();
        const ms = Date.now() - started;
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const block = E.detectBlock(doc, res.url, res.status, sel);
        const soft = opts.signinIsSoft && block === 'signin-redirect';
        // A 5xx slows the pace first and pauses only when repeated (shared/pacing.js).
        const serverError = res.status >= 500;
        const done = await send('fetchDone', { slotId: slot.id, blocked: soft || serverError ? null : block, status: res.status, ms, retryAfter: res.headers.get('retry-after') });
        if (mine !== run) return OFF;
        if (soft) return { signin: true, res };
        if (done && done.paused) { enterPause(done); return { paused: true, block: done.reason }; }
        if (serverError) return { error: `status-${res.status}` };
        if (block) { enterPause({ until: Date.now() + C.PAUSE_AFTER_CHECK_MS, reason: block }); return { paused: true, block }; }
        return { res, doc, html };
      } catch (e) {
        await send('fetchDone', { slotId: slot.id, error: String(e && e.name || e), ms: Date.now() - started });
        if (mine !== run) return OFF;
        return { error: String(e && (e.message || e.name) || e) };
      } finally { clearTimeout(timer); if (aborter === ctrl) aborter = null; }
    }
  }

  function pathOf(res) { try { return new URL(res.url).pathname; } catch (e) { return ''; } }

  // ---- low-star review lists first (1-star, then 2-star) -----------------------------------------
  function wantOneStar() { return config.oneStarFirst !== false && signedIn === true; }
  function starListUrl(asin, which) { return mp.origin + sel.reviewsPage[which].replace('{asin}', encodeURIComponent(asin)); }

  // Reads one filtered review list. which: 'oneStar' | 'twoStar'.
  // Returns { reviews, histogram } or { paused: true } or { reviews: null }.
  async function readStarList(asin, which) {
    const r = await fetchPage(starListUrl(asin, which), { signinIsSoft: true });
    if (r.paused) return { paused: true };
    if (r.signin) { signedIn = false; logBook(asin, { [which]: 'sign-in required' }); return { reviews: null }; }
    if (r.error) { logBook(asin, { [which]: `error: ${r.error}` }); return { reviews: null }; }
    if (!E.readable(r.doc, sel, mp)) { logBook(asin, { [which]: 'not in English' }); return { reviews: null }; }
    const stars = which === 'twoStar' ? 2 : 1;
    const reviews = E.reviewList(r.doc, sel).map((x) => ({ ...x, stars: x.stars === null ? stars : x.stars }));
    const histogram = E.reviewHistogram(r.doc, sel);
    // Store-front cards carry no title or author; the review page names both.
    const t = tiles.get(asin);
    if (t && r.res.ok && (!t.facts.title || !t.facts.author)) {
      const p = E.reviewPageProduct(r.doc, sel);
      if (p) { t.facts.title = t.facts.title || p.title; t.facts.author = t.facts.author || p.author; }
    }
    logBook(asin, { [which]: { http: r.res.status, finalPath: pathOf(r.res), reviews: reviews.length, histogram } });
    return { reviews: r.res.ok ? reviews : null, histogram };
  }

  // Reads the 1-star list, then the 2-star list when the book has 2-star ratings and is not settled.
  // stop(reviewsSoFar) returns true when nothing more needs reading.
  async function readLowStar(asin, stop) {
    const one = await readStarList(asin, 'oneStar');
    if (one.paused) return { paused: true };
    const got = { read: one.reviews !== null, reviews: one.reviews || [], oneStarRead: (one.reviews || []).length, twoStarRead: 0 };
    if (await stop(got)) return got;
    const h = one.histogram;
    if (h && h[1] >= C.TWO_STAR_MIN_PERCENT) {
      const two = await readStarList(asin, 'twoStar');
      if (two.paused) return { paused: true, ...got };
      if (two.reviews) { got.reviews = got.reviews.concat(two.reviews); got.twoStarRead = two.reviews.length; }
    }
    return got;
  }

  // On a book's own page: true when readers, or readers of the same author's other book, settle AI Slop already, so the
  // low-star reviews need not be requested.
  function settledEarly(result) {
    if (result && (result.decidedBy === 'known' || result.decidedBy === 'list')) return true; // known author, your lists
    return !!(result && result.verdict === 'slop' && (result.decidedBy === 'readers' || result.decidedBy === 'series') &&
      (result.decidedBy === 'series' || result.readersAlone));
  }

  // ---- search tiles ----------------------------------------------------------------------------
  async function work() {
    if (working || paused || !on) return;
    working = true;
    try {
      while (on && queue.length && !paused) {
        const mine = run;
        const asin = takeNext();
        const outcome = await checkTile(asin);
        if (mine !== run) continue; // switched off meanwhile; stop() has cleared the page
        if (outcome === 'paused') {
          queue.unshift(asin);
          const t = tiles.get(asin);
          if (t) showClear(t); // the book being checked when the pause began
          break;
        }
      }
    } finally { working = false; report(); }
    if (on && queue.length && !paused) work(); // cards queued by a new start() while the old loop was ending
  }

  async function checkTile(asin) {
    const t = tiles.get(asin);
    if (!t) return 'done';
    t.status = 'queued'; // a book put back by a pause says 'waiting'
    const mine = run;
    let low = null;
    if (wantOneStar() && !t.listed) {
      let early = null;
      low = await readLowStar(asin, async (got) => {
        if (!got.reviews.length && !t.facts.author) return false; // nothing yet that could settle it
        early = await send('score', { facts: { ...t.facts, depth: 'product', signedIn: true, partial: 'one-star', reviews: got.reviews, oneStarRead: got.oneStarRead, twoStarRead: got.twoStarRead } });
        return !!early && (early.enough || early.decidedBy === 'list');
      });
      if (low.paused) { t.status = 'waiting'; return 'paused'; }
      if (mine !== run) return 'done';
      if (early && early.decidedBy === 'list') { // the review page named an author on one of the user's lists
        t.result = early; t.status = 'done';
        logBook(asin, { ...verdictSummary(early), decidedBy: 'list (product page not fetched)' });
        render(asin);
        return 'done';
      }
    }
    // Always read, however clear the reviews are: only the book's page has its publisher, and often its date (A3 F-02, F-03).
    const r = await fetchPage(`${mp.origin}/dp/${asin}`);
    if (r.paused) { t.status = 'waiting'; return 'paused'; }
    if (r.error) { t.status = 'failed'; showClear(t); logBook(asin, { error: r.error }); return 'done'; } // Unclear (spec §4.3)
    logBook(asin, { http: r.res.status, finalPath: pathOf(r.res), bytes: r.html.length, bookCue: E.bookCue(r.doc, sel, mp) });
    if (r.res.ok && !E.readable(r.doc, sel, mp)) { t.status = 'failed'; showClear(t); logBook(asin, { error: 'not in English' }); return 'done'; }
    if (!r.res.ok || !E.productIsBook(r.doc, sel, mp)) { t.status = 'done'; t.result = null; showClear(t); return 'done'; }
    const facts = E.extractProduct(r.doc, sel, mp, asin, t.facts);
    if (facts.signedIn !== null) signedIn = facts.signedIn;
    if (low && low.reviews.length) { facts.reviews = E.mergeReviews(low.reviews, facts.reviews); facts.oneStarRead = low.oneStarRead; facts.twoStarRead = low.twoStarRead; }
    facts.lowStarRead = !!(low && low.read);
    const scored = await send('score', { facts });
    if (mine !== run) return 'done';
    if (!scored) { t.status = 'failed'; showClear(t); return 'done'; }
    t.result = scored;
    t.status = 'done';
    logBook(asin, { facts: factsSummary(facts), ...verdictSummary(t.result) });
    render(asin);
    if (t.result.newReaderSlop) refreshAll();
    return 'done';
  }

  function render(asin) {
    const t = tiles.get(asin);
    if (!on || !t || !t.result) return;
    const handlers = handlersFor(() => t.result, async () => {
      if (sayPaused()) return;
      await send('cacheDelete', { asin });
      t.status = 'queued'; t.result = null; showChecking(t); queue.push(asin); work();
    });
    for (const c of cardsOf(t)) NBS.ui.tileVerdict(c.el, t.result, handlers, { hideMode: config.hideMode, compact: c.compact, shown: t.shown, onShown: (v) => { t.shown = v; } });
    report();
  }

  // ---- actions shared by tiles, banner and drawer ------------------------------------------------
  const NOT_SAVED = 'That could not be saved. Reload the page and try again.';
  function handlersFor(getResult, rescan) {
    const handlers = {
      why: (opener) => NBS.ui.openDrawer(getResult(), handlers, opener),
      rescan,
      trust: (author, keys) => addToList('trusted', author, `Trusted. Books by ${author} will not be flagged.`, keys),
      block: (author, keys) => addToList('blocked', author, `Blocked. Books by ${author} will be greyed out.`, keys),
      report: async () => reportFlag(getResult()),
    };
    return handlers;
  }

  // Resolves to the text for the banner: empty when it worked, because the confirmation is a notice of its own.
  async function addToList(list, author, said, keys) {
    const r = await send('listAdd', { list, value: author });
    if (!r || r.ok === false) return NOT_SAVED;
    await refreshAll();
    NBS.ui.notice(said, { focus: keys, undo: async () => {
      const u = await send('listUndo', { value: author });
      if (u && u.ok) await refreshAll(); else NBS.ui.notice('That could not be undone here. Change it in Options.');
    } });
    return '';
  }

  async function reportFlag(result) {
    const r = result || {};
    const f = r.facts || {};
    const body = [
      `Marketplace: ${mp.id}`, `ASIN: ${f.asin}`, `Title: ${f.title}`, `Verdict: ${r.verdict}`, `Score: ${r.score}`,
      `Weights: ${r.weights}`, `noBookSlop: ${config.version}`, ...(r.known ? [`Known AI authors list entry: ${r.known.name}${r.known.added ? ` (added ${r.known.added})` : ''}`] : []), '', 'Signals:',
      ...(r.signals || []).map((s) => `- ${s.id} (${s.ev}): ${s.reason}`), '', 'Why I think this is wrong:', '',
    ].join('\n');
    const title = `Wrong flag: ${f.asin} on ${mp.id}`;
    if (config.repoUrl) {
      window.open(`${config.repoUrl}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`, '_blank', 'noopener');
      return 'Opened a prefilled report on GitHub. Nothing is posted until you submit it.';
    }
    const to = config.contactEmail || 'the address in the privacy policy';
    try { await navigator.clipboard.writeText(`${title}\n\n${body}`); return `Report copied. Paste it into an e-mail to ${to}. Nothing has been sent.`; }
    catch (e) { return `The report could not be copied. Write to ${to} with the book's address.`; }
  }

  async function refreshAll() {
    if (!on) return;
    const mine = run;
    const asins = [...tiles.keys()].filter((a) => tiles.get(a).result);
    if (asins.length) {
      const cached = (await send('getCached', { asins })) || {};
      // Verdicts that came without a request (known author, your lists) are not saved: work them out
      // again, and check the book as usual when none applies any more.
      const missing = asins.filter((a) => !cached[a]);
      const quick = missing.length ? ((await send('scoreTiles', { tiles: missing.map((a) => tiles.get(a).facts).filter((f) => f.author) })) || {}) : {};
      if (mine !== run) return;
      for (const a of asins) {
        const t = tiles.get(a);
        const r = cached[a] || quick[a];
        t.listed = !!(r && r.verdict === 'pending');
        if (r && !t.listed) { t.result = r; render(a); continue; }
        t.result = null; t.status = 'waiting'; showChecking(t);
        if (io) for (const c of cardsOf(t)) watch(a, c);
      }
    }
    if (productResult) {
      const cached = await send('getCached', { asins: [productResult.facts.asin] });
      if (mine !== run) return;
      if (cached && cached[productResult.facts.asin]) { productResult = cached[productResult.facts.asin]; renderProduct(); }
    }
    report();
  }

  async function onStorageChanged(changes, area) {
    // Another tab met a check: this one stops as well, instead of showing spinners until its own next request.
    const rl = area === 'local' && changes.rl && changes.rl.newValue;
    if (rl && on && !paused && pageType !== 'language' && stillPaused(rl.pausedUntil)) enterPause({ until: rl.pausedUntil, reason: rl.pauseReason });
    if (area !== 'local' || !(changes.settings || changes.lists || changes.known || changes.consent)) return;
    const next = await send('getConfig');
    if (!next || !next.available) return;
    config = next;
    if (!shouldRun()) { if (on) stop(); else { manual = false; report(); } return; }
    if (on) await refreshAll(); else await start();
  }

  function onMessage(msg) {
    if (!msg) return;
    if (msg.type === 'getDiagnostics') return Promise.resolve({ ...diag, signedIn, paused, queue: queue.length, marketplace: mp.id });
    if (msg.type === 'getPageState') return Promise.resolve(pageState());
    if (msg.type === 'checkNow') { manual = true; if (config && config.enabled && !on) start(); return Promise.resolve(pageState()); }
    if (msg.type === 'getSelfTest') return Promise.resolve(selfTest || E.selfTest(document, sel, pageType));
    // Report a problem > Save this page: the popup downloads it, because a download started from the page
    // without a click on the page is blocked by Brave and may be blocked by other browsers.
    if (msg.type === 'getPageHtml') return Promise.resolve({ html: NBS.sanitize.pageHtml(document), pageType, marketplace: mp.id });
  }

  // Facts for the diagnostic log: lengths and counts, not text.
  function factsSummary(f) {
    return {
      titleChars: (f.title || '').length, author: !!f.author, ratingAvg: f.ratingAvg, ratingCount: f.ratingCount,
      descriptionChars: (f.description || '').length, publisher: f.publisher ? f.publisher.slice(0, 60) : null, pubDate: f.pubDate,
      customersSay: !!f.customersSay, reviews: Array.isArray(f.reviews) ? f.reviews.length : null, oneStarRead: f.oneStarRead || 0, twoStarRead: f.twoStarRead || 0,
      reviewStars: Array.isArray(f.reviews) ? f.reviews.map((r) => r.stars) : null, signedIn: f.signedIn,
    };
  }

  // ---- tab state for the popup and badge --------------------------------------------------------
  // The popup asks the page for this directly: the background forgets it whenever Chrome stops the idle worker.
  function pageState() {
    // later: too far down the page to be asked for yet. It is not "being checked", and may never be.
    const counts = { blocked: 0, known: 0, slop: 0, review: 0, checking: 0, later: 0, unclear: 0, none: 0 };
    const kind = (v) => (Object.hasOwn(counts, v) ? v : 'none');
    for (const t of tiles.values()) {
      if (t.result) counts[kind(t.result.verdict)] += 1;
      else if (t.status === 'waiting') counts.later += 1;
      else if (t.status === 'queued') counts.checking += 1;
      else if (t.status === 'failed') counts.unclear += 1;
    }
    if (productResult) counts[kind(productResult.verdict)] += 1;
    return { pageType, counts, signedIn, paused, layoutOk: selfTest ? selfTest.critical : true, enabled: !!(config && config.enabled), checking: on };
  }
  function report() { if (!retired) send('tabState', { state: pageState() }); } // for the badge

  init();
})(globalThis.NBS);
