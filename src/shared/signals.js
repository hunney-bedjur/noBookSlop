/*
 * noBookSlop: turns extracted listing facts into signals (spec §3). Pure; no DOM.
 *
 * facts = {
 *   asin, marketplace, title, author, format, ratingAvg, ratingCount, breadcrumb,
 *   description, publisher, pubDate (YYYY-MM-DD), customersSay,
 *   reviews: [{ stars, title, body, helpful, date }] or null when not read,
 *   depth: 'tile' | 'product', signedIn: true | false | null
 * }
 * Returns { prior, niche, signals: [{ id, family, ev, reason, source, detail }], notes: [string] }.
 */
(function (NBS) {
  const T = () => NBS.text;
  const DAY_MS = 24 * 60 * 60 * 1000;

  function publisherName(publisher) {
    return String(publisher || '').split(/[;(]/)[0].trim();
  }

  function isNiche(facts, lex) {
    const hay = [facts.title, facts.breadcrumb].filter(Boolean).join(' ');
    return lex.nichePatterns.some((re) => re.test(hay));
  }

  function matchImprint(publisher, imprints, marketplaceId) {
    const name = T().norm(publisherName(publisher));
    if (!name) return null;
    const list = [...imprints.common, ...(imprints[marketplaceId] || [])];
    // The whole name must be the imprint, with nothing but house words and country names after it. "Crown Success Books"
    // is not Crown: a self-publisher can type any name (F-15).
    const bare = (s) => s.replace(/[^\p{L}\p{N}&' ]+/gu, ' ').replace(/\s+/g, ' ').trim();
    const n = bare(name);
    for (const imp of list) {
      const i = bare(T().norm(imp));
      if (n === i) return imp;
      if (n.startsWith(i + ' ') && n.slice(i.length + 1).split(' ').every((w) => imprints.houseWords.includes(w))) return imp;
    }
    return null;
  }

  function titleCues(title, lex, cfg) {
    const t = String(title || '');
    const cues = T().findPhrases(t, lex.titleCues);
    if (t.length > cfg.TITLE_LONG_CHARS) cues.push('long title');
    if (lex.titleYearPattern.test(t)) cues.push('year in title');
    if (lex.editionPattern.test(t) && lex.titleYearPattern.test(t)) cues.push('edition year');
    if ((t.match(/:/g) || []).length >= 2 || (t.includes(':') && (t.match(/,/g) || []).length >= 2)) cues.push('stacked subtitles');
    return cues;
  }

  // Phrases in which a reader accuses the text itself of being AI-made, sentence by sentence (F-02).
  // aboutAi: the book's own subject is AI, so more is asked of the sentence.
  function accusations(text, phrases, g, aboutAi) {
    const out = [];
    for (const raw of T().norm(text).split(/(?<=[.!?])\s*/)) {
      const s = raw.replace(g.idiom, 'throughout').replace(g.adverb, '$1 $2');
      if (g.otherSubject.test(s) || /\?$/.test(s)) continue; // a question is not an accusation
      for (const p of T().findPhrases(s, phrases)) {
        const at = s.indexOf(p.toLowerCase());
        const before = s.slice(0, at); const after = s.slice(at + p.length);
        const clause = before.split(g.clauseBreak).pop();
        if (!fits(p, before, after, g) || g.people.test(after) || g.aside.test(clause) || g.hypothetical.test(clause)) continue;
        if (denied(before, g) || g.deniedAfter.test(after) || g.reported.test(before) || g.story.test(before)) continue;
        if (aboutAi && !p.startsWith('reads like') && !g.ofTheBook.test(before) && (/[\p{L}\p{N}]/u.test(before) || /[\p{L}\p{N}]/u.test(after))) continue;
        out.push(p);
      }
    }
    return out;
  }
  function fits(phrase, before, after, g) {
    const rows = g.shapes.filter(([is]) => is.test(phrase));
    return !rows.length || rows.some(([, b, a]) => (!b || b.test(before)) && (!a || a.test(after)));
  }
  // Symptoms and Amazon's summary: phrases that are stated, not denied ("never repetitive", "free of errors") (A3 F-10).
  function stated(text, phrases, g) {
    const out = [];
    for (const s of T().norm(text).split(/(?<=[.!?])\s*/)) for (const p of T().findPhrases(s, phrases)) {
      const before = s.slice(0, s.indexOf(p.toLowerCase()));
      if (!denied(before, g) && !g.freeOf.test(before)) out.push(p);
    }
    return out;
  }
  function denied(before, g) {
    if (g.deniedAside.test(before)) return true;
    const m = before.split(g.clauseBreak).pop().match(g.denied);
    return !!m && !g.notDenial.test(m[1]);
  }

  // Bylines that are not one person: "Various", publishers and brands. Nothing is recorded against them (F-10).
  const NOT_A_PERSON = /^(?:various(?: authors| artists)?|multiple authors|anonymous|unknown(?: author)?|n\/?a|authors?|editors?|collective)$|\b(?:press|publish\w*|publications?|books|prakashan|editorial|editors|team|staff|group|classics|inc|llc|ltd|limited|pvt)\.?$/i;
  function personName(name) {
    const n = String(name || '').trim();
    return n && !NOT_A_PERSON.test(n) ? n : null;
  }

  function computeSignals(facts, ctx) {
    const { cfg, w, lex, imprints } = ctx;
    const langs = ctx.langs || ['en'];
    const signals = [];
    const notes = [];
    const dateSignal = (note) => {
      if (facts.pubDate && facts.pubDate < cfg.CHATGPT_RELEASE) add('D4', 'D', w.D4, `Published ${facts.pubDate}, before ChatGPT's release`, 'Publisher');
      else if (!facts.pubDate && note) notes.push('Publication date not found.');
    };
    const add = (id, family, ev, reason, source, detail) => signals.push({ id, family, ev: round(ev), reason, source, detail: detail || '' });

    // ---- C5 niche prior --------------------------------------------------------
    const niche = isNiche(facts, lex);
    const prior = niche ? w.prior.niche : w.prior.none;

    // ---- C1 title stuffing ----------------------------------------------------
    const cues = titleCues(facts.title, lex, cfg);
    if (cues.length >= 4) add('C1', 'C', w.C1_many, 'Keyword-heavy title', 'Listing', cues.join(', '));
    else if (cues.length >= 2) add('C1', 'C', w.C1_some, 'Title stacks search keywords', 'Listing', cues.join(', '));

    // ---- C2 companion book ------------------------------------------------------
    if (lex.companionPattern.test(facts.title || '')) add('C2', 'C', w.C2, 'Summary or workbook of another book', 'Listing', (facts.title || '').slice(0, 80));

    // ---- B2 high average from few ratings in a risky niche ---------------------------
    if (niche && facts.ratingAvg !== null && facts.ratingAvg !== undefined && facts.ratingCount !== null && facts.ratingCount !== undefined &&
        facts.ratingAvg >= cfg.B2_MIN_AVG && facts.ratingCount > 0 && facts.ratingCount <= cfg.B2_MAX_RATINGS) {
      add('B2', 'B', w.B2, `${facts.ratingAvg} average from ${facts.ratingCount} ratings in a high-risk subject`, 'Reviews');
    }

    if (facts.depth !== 'product') {
      dateSignal(false);
      notes.push('Book page not read yet.');
      return { prior, niche, signals, notes };
    }

    // ---- A: reader testimony --------------------------------------------------------
    const reviews = Array.isArray(facts.reviews) ? facts.reviews : null;
    if (!reviews) notes.push('Reviews could not be read.');
    else {
      const strong = T().phrasesFor(lex.a1Strong, langs);
      const aboutAi = lex.a1Guards.aboutAi.test(T().norm(`${facts.title || ''} ${facts.breadcrumb || ''}`));
      const symptom = T().phrasesFor(lex.a2, langs);
      let a1Votes = 0; let a1n = 0; let a1Helpful = 0; let a2n = 0; const quotes = [];
      for (const r of reviews) {
        const text = `${r.title || ''}. ${r.body || ''}`;
        const low = (r.stars || 5) <= cfg.LOW_STAR_MAX;
        const hits = low ? accusations(text, strong, lex.a1Guards, aboutAi) : [];
        if (hits.length) {
          a1n += 1;
          a1Votes += Math.floor((r.helpful || 0) / cfg.HELPFUL_STEP) * w.A1_helpful_bonus;
          a1Helpful = Math.max(a1Helpful, r.helpful || 0);
          quotes.push(hits[0]);
          continue;
        }
        if (low && stated(text, symptom, lex.a1Guards).length) a2n += 1;
      }
      if (a1n) {
        const helpfulText = a1Helpful ? `, top one with ${a1Helpful} helpful vote${a1Helpful === 1 ? '' : 's'}` : '';
        add('A1', 'A', Math.min(a1n * w.A1_per_review + Math.min(a1Votes, w.A1_helpful_max), w.A1_max), `${a1n} of ${reviews.length} reviews read${listedText(facts)} say it reads as AI-written${helpfulText}`, 'Reviews', `phrases: ${unique(quotes).join(', ')}`);
        signals[signals.length - 1].n = a1n; // readers saying it outright, for the reader rules in scoring
      }
      if (a2n) add('A2', 'A', Math.min(a2n * w.A2_per_review, w.A2_max), `${a2n} low-star review${a2n === 1 ? ' describes' : 's describe'} repetition, filler or mismatched content`, 'Reviews');
      if (!facts.signedIn) notes.push('Signed out: only featured reviews read.');

      // ---- B1 clustered 5-star reviews after publication -------------------------------
      if (facts.pubDate) {
        const early = reviews.filter((r) => r.stars === 5 && r.date && T().daysBetween(facts.pubDate, r.date) >= 0 && T().daysBetween(facts.pubDate, r.date) <= cfg.B1_DAYS_AFTER_PUB);
        if (early.length >= cfg.B1_MIN_REVIEWS) add('B1', 'B', w.B1, `${early.length} five-star reviews within ${cfg.B1_DAYS_AFTER_PUB} days of publication`, 'Reviews');
      }
      // ---- B3 generic-sounding 5-star reviews ------------------------------------------
      const generic = reviews.filter((r) => r.stars === 5 && T().stylometry(r.body, lex, { ...cfg, STYLO_MIN_WORDS: 25 }).level === 'high');
      if (generic.length >= cfg.B3_MIN_REVIEWS) add('B3', 'B', w.B3, `${generic.length} five-star reviews use stock AI-style phrasing`, 'Reviews');
    }

    // ---- A4 "Customers say" -------------------------------------------------------------
    if (facts.customersSay) {
      const aiHits = stated(facts.customersSay, lex.a4Ai, lex.a1Guards);
      const symHits = stated(facts.customersSay, lex.a4Symptom, lex.a1Guards);
      if (aiHits.length) add('A4', 'A', w.A4_ai, 'Amazon\'s review summary mentions AI-generated content', 'Reviews', aiHits.join(', '));
      else if (symHits.length) add('A4', 'A', w.A4_symptom, `Amazon's review summary mentions: ${symHits.join(', ')}`, 'Reviews');
    }

    if (facts.partial === 'one-star') {
      dateSignal(false); // the date on the card counts here too; the publisher is not known yet (F-09)
      notes.push('Book page not read: the 1-star reviews were enough.');
      return { prior, niche, signals, notes };
    }

    // ---- C3 description stylometry ----------------------------------------------------------
    if (facts.description) {
      const st = T().stylometry(facts.description, lex, cfg);
      if (st.level === 'high') add('C3', 'C', w.C3_high, 'Description uses stock AI-style phrasing', 'Listing', `${st.hits.slice(0, 5).join(', ')}${st.emojiBullets ? `; ${st.emojiBullets} emoji bullets` : ''}`);
    } else notes.push('No description found.');

    // ---- D: publication -------------------------------------------------------------------
    const imprint = matchImprint(facts.publisher, imprints, facts.marketplace);
    if (imprint) add('D5', 'D', w.D5, `Published by ${publisherName(facts.publisher)}`, 'Publisher');
    else if (/independently published/i.test(facts.publisher || '')) add('D3', 'D', w.D3, 'Independently published, no imprint', 'Publisher');
    else if (facts.kindleNoPublisher) add('D3', 'D', w.D3, 'Kindle edition with no publisher listed (self-published)', 'Publisher');
    if (!facts.publisher && !facts.kindleNoPublisher) notes.push('Publisher not found.');

    dateSignal(true);
    return { prior, niche, signals, notes };
  }

  // Author-level signals, added at scoring time from what the background has seen of this author
  // (spec §3.4 D1; R1 added 21 Dec 2026). author = { name, seen, releases: {asin: [date, title key]}, readerSlop: {asin: title} }.
  // sameHouse: which of the author's flagged books come from this book's publisher. An author is only a name, and a classic
  // has editions by many publishers, so without that R1 can ask for a review but never grey a book out (A3 F-02).
  function authorSignals(facts, author, ctx, sameHouse = []) {
    const { cfg, w } = ctx;
    const out = [];
    if (!author || !personName(facts.author)) return out;
    const dates = releaseDates(author.releases).filter((d) => d >= cfg.CHATGPT_RELEASE);
    let best = { n: 0, from: null, to: null };
    for (let i = 0; i < dates.length; i += 1) {
      const start = Date.parse(dates[i]);
      let j = i;
      while (j + 1 < dates.length && Date.parse(dates[j + 1]) - start <= cfg.D1_WINDOW_DAYS * DAY_MS) j += 1;
      if (j - i + 1 > best.n) best = { n: j - i + 1, from: dates[i], to: dates[j] };
    }
    if (best.n >= cfg.D1_FAST) {
      const ev = best.n >= cfg.D1_VERY_FAST ? w.D1_very_fast : w.D1_fast;
      out.push({ id: 'D1', family: 'D', ev, reason: `${facts.author} released ${best.n} books between ${fmtDate(best.from)} and ${fmtDate(best.to)}`, source: 'Author', detail: `${dates.length} releases seen` });
    }
    const siblings = Object.entries(author.readerSlop || {}).filter(([asin]) => asin !== facts.asin);
    if (siblings.length) {
      const ofHouse = siblings.find(([asin]) => sameHouse.includes(asin));
      const [, title] = ofHouse || siblings[0];
      out.push({ id: 'R1', family: 'R', ev: w.R1, same: !!ofHouse, reason: `Same author as "${short(title)}", which readers say is AI-written`, source: 'Author',
        detail: [ofHouse ? '' : 'by another publisher, or the publisher is not known', siblings.length > 1 ? `${siblings.length} of this author's books flagged by readers` : ''].filter(Boolean).join('; ') });
    }
    return out;
  }
  // Who published a book, for comparing two of them: 'self' for self-published books (D3), the bare publisher name, or null when it is not known.
  function houseKey(facts, signals) {
    if ((signals || []).some((s) => s.id === 'D3')) return 'self';
    return T().norm(publisherName(facts.publisher)).replace(/[^\p{L}\p{N}]+/gu, ' ').trim() || null;
  }
  // One title in several formats is one release (F-10). Release dates of distinct titles, oldest first; books without a title are left out.
  const FORMAT_WORDS = /\b(?:kindle edition|kindle|ebook|paperback|hardcover|hardback|audiobook|board book|large print)\b/g;
  function titleKey(title) { return T().norm(title).replace(FORMAT_WORDS, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 80); }
  // "the tide" and "the tide a novel" are one book; "the tide" and "the tide 2" are two.
  function sameTitle(a, b) {
    const [s, l] = a.length <= b.length ? [a, b] : [b, a];
    return !!s && (s === l || (l.startsWith(`${s} `) && !/^ (?:\d|ii|iii|iv|v|vi|vii|viii|ix|x|book|volume|vol|part)\b/.test(l.slice(s.length))));
  }
  function releaseDates(releases) {
    const kept = [];
    for (const [date, key] of Object.values(releases || {}).sort((x, y) => String(x[0]).localeCompare(String(y[0])))) if (key && !kept.some((k) => sameTitle(k[1], key))) kept.push([date, key]);
    return kept.map((k) => k[0]);
  }
  function fmtDate(iso) { return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); }
  function short(t) { const s = String(t || '').split(':')[0].trim(); return s.length > 60 ? `${s.slice(0, 57)}...` : s; }

  function listedText(f) {
    const parts = [];
    if (f.oneStarRead) parts.push(`${f.oneStarRead} 1-star`);
    if (f.twoStarRead) parts.push(`${f.twoStarRead} 2-star`);
    return parts.length ? ` (including ${parts.join(' and ')})` : '';
  }

  function unique(arr) { return [...new Set(arr)]; }
  function round(x) { return Math.round(x * 100) / 100; }

  NBS.signals = { computeSignals, authorSignals, matchImprint, titleCues, isNiche, publisherName, personName, titleKey, houseKey };
})(globalThis.NBS);
