/*
 * noBookSlop: extractors. DOM in, plain facts out (shape documented in shared/signals.js).
 * Works on the live page and on product pages fetched and parsed with DOMParser.
 */
(function (NBS) {
  const T = () => NBS.text;

  function q(root, list) {
    for (const sel of list) {
      const el = root.querySelector(sel);
      if (el) return el;
    }
    return null;
  }
  function qa(root, list) {
    for (const sel of list) {
      const els = root.querySelectorAll(sel);
      if (els.length) return [...els];
    }
    return [];
  }
  function txt(el) {
    return el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : '';
  }

  // ---- Sign-in state -------------------------------------------------------------------
  function signedIn(doc, sel, mp) {
    const el = q(doc, sel.account);
    if (!el) return null;
    return !mp.signedOutPattern.test(txt(el));
  }

  // ---- Page language (A3 F-08) ------------------------------------------------------------
  // Amazon names it in <html lang>, and in addresses such as /-/hi/s?k=... The greeting in the account menu is a second cue,
  // in case neither is there: "Hello, ..." on English pages, an Indian script on the others. True when nothing says otherwise.
  const LOCALE_PREFIX = /^\/-\/([a-z]{2})(?:[_-][a-z]{2})?(?=\/)/i;
  const INDIC = /[\u0900-\u0DFF]/; // Devanagari to Sinhala
  function readable(doc, sel, mp, path) {
    const greeting = txt(q(doc, sel.account));
    if (INDIC.test(greeting) && !/^hello\b/i.test(greeting)) return false;
    const lang = doc.documentElement.getAttribute('lang') || (String(path || '').match(LOCALE_PREFIX) || [])[1];
    return !lang || lang.trim().slice(0, 2).toLowerCase() === mp.language;
  }

  // ---- Robot checks and sign-in redirects in a fetched page (spec §5.1) ------------------
  function detectBlock(doc, responseUrl, status, sel) {
    if (status === 503 || status === 429 || status === 403) return `status-${status}`;
    if (sel.robot.signinPath.test(responseUrl || '')) return 'signin-redirect';
    if (doc.querySelector(sel.robot.form)) return 'robot-check';
    const body = txt(doc.body).slice(0, 4000);
    if (sel.robot.text.some((re) => re.test(body)) && !doc.querySelector('#productTitle')) return 'robot-check';
    return null;
  }

  // ---- Search tile -----------------------------------------------------------------------
  function tileIsBook(card, sel, mp, cardAsin) {
    const asin = cardAsin || card.getAttribute('data-asin') || '';
    if (/^\d{9}[\dX]$/.test(asin)) return true;
    const formats = mp.bookFormats.map((f) => f.toLowerCase());
    const links = card.querySelectorAll('a');
    for (const a of links) if (formats.includes(txt(a).toLowerCase())) return true;
    return false;
  }

  function extractTile(card, sel, mp, cardAsin) {
    const s = sel.search;
    const asin = cardAsin || card.getAttribute('data-asin');
    const title = txt(q(card, s.title));
    const ratingEl = q(card, s.rating);
    const ratingAvg = T().parseRating(ratingEl ? (ratingEl.getAttribute('aria-label') || txt(ratingEl)) : '');
    let ratingCount = null;
    const countLabel = card.querySelector('[aria-label$="ratings"], [aria-label$="rating"]');
    if (countLabel) ratingCount = T().parseCount(countLabel.getAttribute('aria-label'));
    if (ratingCount === null) {
      const m = txt(card).match(/\(?([\d,]+)\)?\s*ratings?\b/i);
      if (m) ratingCount = T().parseCount(m[1]);
    }
    const authorRow = txt(q(card, s.authorRow));
    const byMatch = authorRow.match(/^by\s+(.+?)(\s+\|\s+|$)/i);
    const tileDate = T().parseDate(authorRow.split('|').slice(1).join(' ')); // "by Author | 26 August 2026"
    const formats = mp.bookFormats.map((f) => f.toLowerCase());
    const formatLink = [...card.querySelectorAll('a')].find((a) => formats.includes(txt(a).toLowerCase()));
    return {
      asin, marketplace: mp.id, depth: 'tile', signedIn: null,
      title, author: byMatch ? byMatch[1].split(/\s+and\s+|,\s*/)[0].trim() : null,
      format: formatLink ? txt(formatLink) : null,
      ratingAvg, ratingCount, breadcrumb: null,
      description: null, publisher: null, pubDate: tileDate, customersSay: null, reviews: null,
    };
  }

  // ---- Store-front and carousel cards (compact) ---------------------------------------------------
  function faceoutCards(doc, sel) {
    return [...doc.querySelectorAll(sel.faceout.card)];
  }
  function faceoutIsBook(card, sel, mp) {
    const fmt = (card.getAttribute(sel.faceout.formatAttr) || '').toLowerCase();
    return mp.bookFormats.some((f) => f.toLowerCase() === fmt);
  }
  function extractFaceout(card, sel, mp) {
    return {
      asin: card.getAttribute(sel.faceout.asinAttr), marketplace: mp.id, depth: 'tile', signedIn: null,
      title: '', author: null, format: card.getAttribute(sel.faceout.formatAttr) || null,
      ratingAvg: null, ratingCount: null, breadcrumb: null,
      description: null, publisher: null, pubDate: null, customersSay: null, reviews: null,
    };
  }
  // ---- Category pages: shelf items and grid cards ---------------------------------------------------
  // ASIN of a card without data-asin: from its links, sponsored ones included (/sspa/click?url=%2F...%2Fdp%2F...).
  function linkedAsin(card) {
    for (const a of card.querySelectorAll('a[href]')) {
      let href = a.getAttribute('href');
      try { href = decodeURIComponent(href); } catch (e) { /* use it as it is */ }
      const m = href.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?![A-Z0-9])/);
      if (m) return m[1];
    }
    return null;
  }
  // Shelf items name no format. An ISBN settles it; otherwise the page must be a books category.
  function shelfIsBook(doc, asin, sel) { return /^\d{9}[\dX]$/.test(asin || '') || sel.category.booksTitle.test(doc.title || ''); }
  function extractShelf(card, sel, mp, asin) {
    const t = q(card, sel.category.shelfTitle);
    return {
      asin, marketplace: mp.id, depth: 'tile', signedIn: null,
      title: t ? txt(t) || t.getAttribute('title') || '' : '', author: null, format: null,
      ratingAvg: T().parseRating(txt(q(card, sel.category.shelfRating))), ratingCount: null, breadcrumb: null,
      description: null, publisher: null, pubDate: null, customersSay: null, reviews: null,
    };
  }
  // Bestseller lists: author and format are the first two small rows, and either can be missing.
  function rankedRows(item, sel, mp) {
    const rows = [...item.querySelectorAll(sel.ranked.smallRow)].map(txt).filter(Boolean);
    const isFormat = (r) => mp.bookFormats.some((f) => f.toLowerCase() === r.toLowerCase());
    return { format: rows.find(isFormat) || null, author: rows.length && !isFormat(rows[0]) ? rows[0] : null };
  }
  function rankedIsBook(item, sel, mp) { return /^\d{9}[\dX]$/.test(item.id) || rankedRows(item, sel, mp).format !== null; }
  function extractRanked(item, sel, mp) {
    const img = item.querySelector(sel.ranked.titleImage); const r = item.querySelector(sel.ranked.rating);
    const label = r ? r.getAttribute('aria-label') : ''; const rows = rankedRows(item, sel, mp);
    return {
      asin: item.id, marketplace: mp.id, depth: 'tile', signedIn: null,
      title: img ? img.getAttribute('alt').trim() : '', author: rows.author ? rows.author.split(/\s+and\s+|,\s*/)[0].trim() : null, format: rows.format,
      ratingAvg: T().parseRating(label), ratingCount: T().parseCount((label.match(/([\d,]+)\s+ratings?/i) || [])[1]), breadcrumb: null,
      description: null, publisher: null, pubDate: null, customersSay: null, reviews: null,
    };
  }
  function gridCards(doc, sel) {
    return [...doc.querySelectorAll(sel.category.grid)].filter((c) => !sel.search.card.some((s) => c.closest(s)));
  }

  // Title and author from a review page's JSON (store-front cards show neither outside their shadow root).
  function reviewPageProduct(doc, sel) {
    const boot = doc.querySelector(sel.reviewsPage.bootstrap);
    if (!boot) return null;
    try {
      const p = JSON.parse(boot.textContent).product || {};
      const first = Array.isArray(p.bylineLinks) && p.bylineLinks[0] && p.bylineLinks[0].text;
      return { title: String(p.productTitle || ''), author: String(first || p.byline || '').split(/,\s*|\s+and\s+/)[0].trim() || null };
    } catch (e) { return null; }
  }

  // ---- Product page --------------------------------------------------------------------------
  // Returns the name of the first cue that marks the page as a book, or null. Several independent
  // cues, because Kindle pages carry no ISBN and their header layout differs from print books.
  function bookCue(doc, sel, mp) {
    const p = sel.product;
    const formats = mp.bookFormats.map((f) => f.toLowerCase());
    const crumb = txt(q(doc, p.breadcrumb)).toLowerCase();
    if (mp.bookRoots.some((r) => crumb.startsWith(r.toLowerCase()))) return 'breadcrumb';
    if (doc.querySelector(sel.bookCues.rpiAny)) return 'book-details-carousel';
    const sub = txt(q(doc, p.subtitle)).toLowerCase();
    if (formats.some((f) => sub.startsWith(f))) return 'subtitle';
    const swatches = txt(q(doc, sel.bookCues.formatSwatches)).toLowerCase();
    if (swatches && formats.some((f) => T().hasPhrase(swatches, f))) return 'format-swatches';
    if (sel.bookCues.bylineRole.test(txt(q(doc, sel.bookCues.byline)))) return 'byline-author';
    if (detailRows(doc, sel).some((r) => sel.bookCues.detailRow.test(r))) return 'detail-rows';
    if (sel.bookCues.docTitle.test(doc.title || '')) return 'page-title';
    return null;
  }
  function productIsBook(doc, sel, mp) { return bookCue(doc, sel, mp) !== null; }

  function detailRows(doc, sel) {
    return qa(doc, sel.product.detailRows).map((el) => T().norm(el.textContent));
  }

  function detailValue(rows, re) {
    for (const r of rows) {
      const m = r.match(re);
      if (m) return m[1].trim();
    }
    return null;
  }

  // Amazon signs its own summary "AI Generated from the text of customer reviews" and prints review
  // excerpts below it. Neither is the summary, so the text is cut at that line (F-01).
  const SAY_FOOTER = /\b(?:ai[- ]?generated|generated) from the text of customer reviews[\s\S]*$/i;
  function customersSay(doc, sel) {
    const t = customersSayBlock(doc, sel);
    return t ? t.replace(SAY_FOOTER, '').trim() || null : null;
  }
  function customersSayBlock(doc, sel) {
    const el = q(doc, sel.product.customersSay);
    if (el) return txt(el).slice(0, 2000);
    const heads = doc.querySelectorAll('h2, h3, span');
    for (const h of heads) {
      if (sel.customersSayHeading.test(txt(h))) {
        const box = h.closest('div');
        if (box) return txt(box.parentElement || box).slice(0, 2000);
      }
    }
    return null;
  }

  // Amazon's id of a review ("R" and capitals or digits), from the element's id or its link. Null when there is none.
  const REVIEW_ID = /(?:^|[^A-Z0-9])(R(?=[A-Z0-9]*\d)[A-Z0-9]{9,20})(?![A-Z0-9])/;
  function reviewId(el) {
    const a = el.querySelector('a[href*="/customer-reviews/"]');
    return ((el.id || '').match(REVIEW_ID) || (a && a.getAttribute('href').match(REVIEW_ID)) || [])[1] || null;
  }
  function jsonReviewId(r) {
    const v = Object.entries(r).find(([k, x]) => k !== 'title' && k !== 'body' && typeof x === 'string' && x.length <= 21 && REVIEW_ID.test(x));
    return v ? v[1].match(REVIEW_ID)[1] : null;
  }
  const EXPANDER = /\s*\bread (?:more|less)\s*$/i; // the label of Amazon's expander is part of the review element

  // The 1-star list and a book's page show some of the same reviews. Each reviewer counts once (A3 F-04).
  const letters = (s) => NBS.text.norm(s).replace(EXPANDER, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const PREFIX_CHARS = 60; // one text cut short by Amazon still matches when at least this much of it is there
  function sameReview(a, b) {
    if (a.id && b.id) return a.id === b.id;
    if ((a.stars && b.stars && a.stars !== b.stars) || (a.date && b.date && a.date !== b.date)) return false;
    const [s, l] = [letters(a.body), letters(b.body)].sort((x, y) => x.length - y.length); const [t, u] = [letters(a.title), letters(b.title)];
    return (s === l || (s.length >= PREFIX_CHARS && l.startsWith(s))) && (!t || !u || t === u);
  }
  function mergeReviews(first, rest) {
    const out = [];
    for (const x of (first || []).concat(rest || [])) if (!out.some((y) => sameReview(x, y))) out.push(x);
    return out;
  }

  // Reviews in the product-page layout (data-hook="review"), new and old hooks.
  function reviews(doc, sel) {
    const p = sel.product;
    return qa(doc, p.review).map((r) => {
      const starsEl = q(r, p.reviewStars);
      let stars = T().parseRating(starsEl ? txt(starsEl) : '');
      if (stars === null) {
        const m = String(starsEl ? starsEl.className : '').match(/a-star-(?:small-)?(\d)/);
        stars = m ? +m[1] : null;
      }
      // Older layouts repeat the star text inside the title link; drop it.
      const title = txt(q(r, p.reviewTitle)).replace(/^\d(?:[.,]\d)? out of 5 stars\s*/i, '');
      return {
        id: reviewId(r),
        stars,
        title,
        body: txt(q(r, p.reviewBody)).replace(EXPANDER, '').slice(0, 3000),
        helpful: T().parseHelpful(txt(q(r, p.reviewHelpful))),
        date: T().parseDate(txt(q(r, p.reviewDate))),
      };
    });
  }

  // Reviews on a review-list page: the JSON bootstrap first (present in the fetched HTML), then the
  // drawn list (present after Amazon's scripts run), then the product-page layout.
  function reviewList(doc, sel) {
    const rp = sel.reviewsPage;
    const boot = doc.querySelector(rp.bootstrap);
    if (boot) {
      try {
        const data = JSON.parse(boot.textContent);
        const list = data && data.reviewList && Array.isArray(data.reviewList.reviews) ? data.reviewList.reviews : null;
        if (list) {
          return list.map((r) => ({
            id: jsonReviewId(r),
            stars: typeof r.rating === 'number' ? Math.round(r.rating) : null,
            title: String(r.title || ''),
            body: String(r.body || '').slice(0, 3000),
            helpful: typeof r.helpfulCount === 'number' ? r.helpfulCount : 0,
            date: T().parseDate(r.dateText || ''),
          }));
        }
      } catch (e) { /* fall through to the drawn list */ }
    }
    const items = qa(doc, rp.item);
    if (items.length) {
      return items.map((r) => {
        const st = q(r, rp.stars);
        return {
          id: reviewId(r),
          stars: T().parseRating(st ? st.getAttribute('aria-label') : ''),
          title: txt(q(r, rp.title)),
          body: txt(q(r, rp.body)).replace(EXPANDER, '').slice(0, 3000),
          helpful: 0,
          date: T().parseDate(txt(q(r, rp.date))),
        };
      });
    }
    return reviews(doc, sel);
  }

  // Rating shares from the review page's JSON, as percentages for 1 to 5 stars (checked against a
  // saved page: [3, 2, 12, 20, 63] for a 4.3 average). Null when absent.
  function reviewHistogram(doc, sel) {
    const boot = doc.querySelector(sel.reviewsPage.bootstrap);
    if (!boot) return null;
    try {
      const h = JSON.parse(boot.textContent).ratings.histogram;
      return Array.isArray(h) && h.length === 5 && h.every((x) => typeof x === 'number') ? h : null;
    } catch (e) { return null; }
  }

  function extractProduct(doc, sel, mp, asin, base) {
    const p = sel.product;
    const rows = detailRows(doc, sel);
    const publisherRpi = txt(q(doc, p.rpiPublisher));
    const publisher = publisherRpi || detailValue(rows, sel.labels.publisher);
    const dateText = txt(q(doc, p.rpiDate)) || detailValue(rows, sel.labels.pubDate) || publisher;
    const ratingEl = q(doc, p.ratingAvg);
    const ratingAvg = T().parseRating(ratingEl ? (ratingEl.getAttribute('title') || txt(ratingEl)) : '');
    const authorEl = q(doc, p.author);
    // KDP Kindle editions on amazon.in list no publisher at all (checked 21 Dec 2026), while traditional
    // publishers' Kindle editions do. Recorded so signal D3 can use it.
    const isKindle = /kindle/i.test(`${doc.title} ${txt(q(doc, p.subtitle))} ${(base && base.format) || ''}`);
    const rpiCount = doc.querySelectorAll(sel.bookCues.rpiAny).length;
    const out = {
      ...(base || {}),
      asin, marketplace: mp.id, depth: 'product',
      signedIn: signedIn(doc, sel, mp),
      title: txt(q(doc, p.title)) || (base && base.title) || '',
      author: authorEl ? txt(authorEl) : (base && base.author) || null,
      ratingAvg: ratingAvg !== null ? ratingAvg : (base ? base.ratingAvg : null),
      ratingCount: T().parseCount(txt(q(doc, p.ratingCount))) ?? (base ? base.ratingCount : null),
      breadcrumb: txt(q(doc, p.breadcrumb)) || null,
      description: txt(q(doc, p.description)).slice(0, 6000) || null,
      publisher: publisher || null,
      kindleNoPublisher: !publisher && isKindle && (rows.length > 0 || rpiCount > 0),
      pubDate: T().parseDate(dateText) || (base && base.pubDate) || null, // the date on the card, when the page shows none
      customersSay: customersSay(doc, sel),
      reviews: reviews(doc, sel),
    };
    return out;
  }

  // ---- Self-test (spec §6.3): which selector keys match on this page ---------------------
  function selfTest(doc, sel, pageType) {
    const groups = pageType === 'search' ? { search: sel.search } : pageType === 'product' ? { product: sel.product } : {};
    const report = { pageType, keys: {}, critical: true };
    for (const [gname, group] of Object.entries(groups)) {
      for (const [k, list] of Object.entries(group)) {
        let n = 0; let used = null;
        for (const s of list) {
          const c = doc.querySelectorAll(s).length;
          if (c) { n = c; used = s; break; }
        }
        report.keys[`${gname}.${k}`] = { count: n, selector: used };
      }
    }
    report.keys['account'] = { count: q(doc, sel.account) ? 1 : 0 };
    report.keys['store.bookCard'] = { count: doc.querySelectorAll(sel.faceout.card).length, selector: sel.faceout.card };
    report.keys['category.shelf'] = { count: doc.querySelectorAll(sel.category.shelf).length, selector: sel.category.shelf };
    report.keys['category.grid'] = { count: gridCards(doc, sel).length, selector: sel.category.grid };
    report.keys['ranked.item'] = { count: doc.querySelectorAll(sel.ranked.item).length, selector: sel.ranked.item };
    // A listing page uses one or two of these layouts; it is unknown only when it has none.
    if (pageType === 'search' || pageType === 'store') report.critical = ['search.card', 'store.bookCard', 'category.shelf', 'category.grid', 'ranked.item'].some((k) => report.keys[k] && report.keys[k].count > 0);
    if (pageType === 'product') report.critical = report.keys['product.title'].count > 0;
    return report;
  }

  NBS.extract = { LOCALE_PREFIX, readable, q, qa, txt, signedIn, mergeReviews, detectBlock, tileIsBook, extractTile, faceoutCards, faceoutIsBook, extractFaceout, linkedAsin, shelfIsBook, extractShelf, gridCards, rankedIsBook, extractRanked, reviewPageProduct, productIsBook, bookCue, reviewList, reviewHistogram, extractProduct, selfTest };
})(globalThis.NBS);
