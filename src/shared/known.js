/*
 * noBookSlop: known AI authors list (v0.1.5). Pure; no storage, no network.
 *
 * List format (known-authors.json in the repository):
 *   { "version": 1, "updated": "YYYY-MM-DD",
 *     "authors": [ { "name": "...", "aliases": ["..."], "marketplaces": ["amazon.in"],
 *                    "evidence": "...", "added": "YYYY-MM-DD" } ] }
 * aliases and marketplaces are optional; no marketplaces means every marketplace.
 *
 * validate(json, cfg) -> list or null; newest(bundled, downloaded) -> one of them; index(list) -> Map; match(index, facts) -> entry or null.
 */
(function (NBS) {
  const DATE = /^\d{4}-\d{2}-\d{2}$/;

  // Lower case, accents removed, punctuation and spacing collapsed: "J.R. Smith" and "j r  smith" match.
  function normName(s) {
    return String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }

  function str(v, max) { return typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null; }

  // Returns a clean copy of a downloaded or bundled list, or null when the list itself is unusable.
  // Malformed entries are dropped one by one, so one bad entry cannot disable the list.
  function validate(json, cfg) {
    if (!json || typeof json !== 'object' || !Array.isArray(json.authors)) return null;
    if (json.authors.length > cfg.KNOWN_MAX_AUTHORS) return null;
    const authors = [];
    for (const a of json.authors) {
      if (!a || typeof a !== 'object') continue;
      const name = str(a.name, cfg.KNOWN_MAX_NAME_CHARS);
      if (!name || !normName(name)) continue;
      const aliases = Array.isArray(a.aliases)
        ? a.aliases.slice(0, cfg.KNOWN_MAX_ALIASES).map((x) => str(x, cfg.KNOWN_MAX_NAME_CHARS)).filter(Boolean) : [];
      const marketplaces = Array.isArray(a.marketplaces) ? a.marketplaces.map((x) => str(x, 40)).filter(Boolean) : [];
      authors.push({
        name, aliases, marketplaces,
        evidence: str(a.evidence, cfg.KNOWN_MAX_EVIDENCE_CHARS) || '',
        added: typeof a.added === 'string' && DATE.test(a.added) ? a.added : null,
      });
    }
    return { version: Number(json.version) || 1, updated: typeof json.updated === 'string' && DATE.test(json.updated) ? json.updated : null, authors };
  }

  // The later of the two lists, alone. Merging them would keep an author flagged after their entry was removed (F-13).
  function newest(bundled, downloaded) {
    if (!bundled || !downloaded) return downloaded || bundled || null;
    return String(downloaded.updated || '') >= String(bundled.updated || '') ? downloaded : bundled;
  }

  function index(list) {
    const map = new Map();
    for (const a of list ? list.authors : []) for (const n of [a.name, ...a.aliases]) { const k = normName(n); if (k) map.set(k, a); }
    return map;
  }

  function match(idx, facts) {
    if (!idx || !facts || !facts.author) return null;
    const a = idx.get(normName(facts.author));
    if (!a) return null;
    if (a.marketplaces.length && !a.marketplaces.includes(facts.marketplace)) return null;
    return a;
  }

  NBS.known = { normName, validate, newest, index, match };
})(globalThis.NBS);
