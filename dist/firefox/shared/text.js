/*
 * noBookSlop: pure text helpers. No DOM, no browser APIs, so they run in Node tests too.
 */
(function (NBS) {
  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  const DAY_MS = 24 * 60 * 60 * 1000;

  function norm(s) {
    return String(s || '')
      .replace(/[\u2018\u2019\u02bc]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u200e\u200f\u202a-\u202e]/g, '') // bidi marks Amazon puts around detail labels
      .replace(/[\u2010-\u2012\u2212]/g, '-')
      .replace(/\bA\.\s?I\b\.?/gi, 'AI')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // True when `phrase` occurs in `text` as whole words. Scripts without word boundaries
  // (Devanagari) fall back to a substring test.
  function hasPhrase(text, phrase) {
    if (/[^\u0000-\u024f]/.test(phrase)) return text.includes(phrase);
    return new RegExp('(^|[^a-z0-9])' + escapeRe(phrase) + '($|[^a-z0-9])', 'i').test(text);
  }

  function findPhrases(text, phrases) {
    const t = norm(text);
    return phrases.filter((p) => hasPhrase(t, p.toLowerCase()));
  }

  function phrasesFor(lexicon, langs) {
    const out = [];
    for (const lang of langs) if (lexicon[lang]) out.push(...lexicon[lang]);
    return out;
  }

  function words(text) {
    return String(text || '').match(/[\p{L}\p{N}'-]+/gu) || [];
  }

  function sentences(text) {
    return String(text || '').split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => words(s).length >= 3);
  }

  // Stylometry for C3 / B3. Returns the measurements and a level: 'high' or 'low'.
  function stylometry(text, lex, cfg) {
    const w = words(text);
    const result = { words: w.length, hits: [], per100: 0, emojiBullets: 0, sentenceCV: null, level: 'low' };
    if (w.length < cfg.STYLO_MIN_WORDS) return result;
    result.hits = findPhrases(text, lex.stylometry);
    result.per100 = (result.hits.length * 100) / w.length;
    result.emojiBullets = (String(text).match(lex.emojiBulletPattern) || []).length;
    const lens = sentences(text).map((s) => words(s).length);
    if (lens.length >= 4) {
      const mean = lens.reduce((a, b) => a + b, 0) / lens.length;
      const sd = Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / lens.length);
      result.sentenceCV = mean ? sd / mean : null;
    }
    const uniform = result.sentenceCV !== null && result.sentenceCV < cfg.STYLO_LOW_SENTENCE_CV;
    if (result.per100 >= cfg.STYLO_HIGH_PER_100) result.level = 'high';
    else if (result.per100 >= cfg.STYLO_MEDIUM_PER_100 && (result.emojiBullets >= 2 || uniform)) result.level = 'high';
    return result;
  }

  // Parses dates as Amazon prints them: "12 October 2026", "October 12, 2026", "12 Oct. 2026", "2026-10-12".
  // Returns an ISO date string (YYYY-MM-DD) or null.
  function parseDate(str) {
    const s = norm(str).replace(/\./g, '');
    let m = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (m) return iso(+m[1], +m[2] - 1, +m[3]);
    m = s.match(/\b(\d{1,2})\s+([a-z]{3,9})\s+(\d{4})\b/);
    if (m && month(m[2]) !== null) return iso(+m[3], month(m[2]), +m[1]);
    m = s.match(/\b([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\b/);
    if (m && month(m[1]) !== null) return iso(+m[3], month(m[1]), +m[2]);
    m = s.match(/\b([a-z]{3,9})\s+(\d{4})\b/);
    if (m && month(m[1]) !== null) return iso(+m[2], month(m[1]), 1);
    return null;
  }
  function month(name) {
    const k = name.slice(0, 4) === 'sept' ? 'sept' : name.slice(0, 3);
    return k in MONTHS ? MONTHS[k] : null;
  }
  function iso(y, mo, d) {
    const dt = new Date(Date.UTC(y, mo, d));
    if (isNaN(dt) || dt.getUTCMonth() !== mo) return null;
    return dt.toISOString().slice(0, 10);
  }
  function daysBetween(isoA, isoB) {
    return Math.round((Date.parse(isoB) - Date.parse(isoA)) / DAY_MS);
  }

  // "2,318 ratings" -> 2318; "1 rating" -> 1; null when absent.
  function parseCount(str) {
    const m = String(str || '').replace(/[,\u00a0\s]/g, '').match(/(\d+)/);
    return m ? parseInt(m[1], 10) : null;
  }

  // "4.6 out of 5 stars" -> 4.6; "4,6 von 5" -> 4.6.
  function parseRating(str) {
    const m = String(str || '').match(/(\d)[.,](\d)\s*(out of|von|sur|su|de|of|\/)\s*5/i) || String(str || '').match(/^\s*(\d)[.,](\d)\s*$/);
    if (m) return parseFloat(m[1] + '.' + m[2]);
    const w = String(str || '').match(/\b([1-5])(\.0)?\s*(out of|of|\/)\s*5/i);
    return w ? parseFloat(w[1]) : null;
  }

  // "12 people found this helpful" -> 12; "One person found this helpful" -> 1.
  function parseHelpful(str) {
    const s = norm(str);
    if (!s) return 0;
    if (/^one\b/.test(s) || /\bone person\b/.test(s)) return 1;
    const n = parseCount(s);
    return n || 0;
  }

  NBS.text = { norm, hasPhrase, findPhrases, phrasesFor, words, sentences, stylometry, parseDate, daysBetween, parseCount, parseRating, parseHelpful };
})(globalThis.NBS);
