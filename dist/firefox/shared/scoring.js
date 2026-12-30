/*
 * noBookSlop: scoring and verdict rules (spec §4). Pure; no DOM.
 *
 * score({ prior, signals }, { sensitivity, depth, partial, lists, known }) returns
 *   { verdict: 'blocked' | 'known' | 'slop' | 'review' | 'none' | 'pending', score, families, positiveFamilies, rule, reasons, thresholds }
 * Verdicts: 'none' is shown to users as "No signs found"; 'pending' means the book's page is not
 * read yet; its `enough` says that more reviews would not change the outcome. 'blocked' is the user's own choice and says nothing about AI.
 */
(function (NBS) {
  function familyTotals(signals, caps) {
    const fam = {};
    for (const s of signals) {
      fam[s.family] = fam[s.family] || { raw: 0, sum: 0, cap: caps[s.family], signals: [] };
      fam[s.family].raw += s.ev;
      fam[s.family].signals.push(s.id);
    }
    for (const k of Object.keys(fam)) {
      const f = fam[k];
      f.sum = round(f.cap !== undefined ? Math.min(f.raw, f.cap) : f.raw);
      f.raw = round(f.raw);
      f.capped = f.cap !== undefined && f.raw > f.cap;
    }
    return fam;
  }

  function score(computed, opts) {
    const cfg = NBS.CONFIG;
    const w = NBS.WEIGHTS;
    const shift = cfg.SENSITIVITY_SHIFT[opts.sensitivity] ?? cfg.SENSITIVITY_SHIFT[cfg.DEFAULT_SENSITIVITY];
    const thresholds = {
      slop: cfg.SLOP_THRESHOLD + shift,
      review: cfg.REVIEW_THRESHOLD + shift,
    };
    const families = familyTotals(computed.signals, w.caps);
    const total = round(computed.prior + Object.values(families).reduce((a, f) => a + f.sum, 0));
    const positive = cfg.SLOP_FAMILIES.filter((k) => families[k] && families[k].sum > 0);
    const has = (id) => computed.signals.some((s) => s.id === id);
    const reasons = computed.signals.filter((s) => s.ev > 0).sort((a, b) => b.ev - a.ev);
    const base = { score: total, families, positiveFamilies: positive, reasons, thresholds, weights: w.version };

    // H lists override everything (spec §3.8).
    if (opts.lists && opts.lists.trusted) return { ...base, verdict: 'none', decidedBy: 'list', rule: `You trust ${opts.lists.trusted}.` };
    if (opts.lists && opts.lists.blocked) return { ...base, verdict: 'blocked', decidedBy: 'list', rule: `You blocked ${opts.lists.blocked}.` };

    // Known AI authors list (v0.1.5). A pre-ChatGPT date or a traditional imprint means the list
    // entry is probably a different person with the same name, so the book is scored normally. The publisher is on the
    // book's page only, so nobody is named before that page has been read (F-09).
    const pageRead = opts.depth === 'product' && !opts.partial;
    if (opts.known && !has('D4') && !has('D5')) {
      if (!pageRead) return { ...base, verdict: 'pending', known: opts.known, rule: 'The publisher has not been checked yet.' };
      return { ...base, verdict: 'known', decidedBy: 'known', known: opts.known,
        rule: `${opts.known.name} is on the known AI authors list${opts.known.added ? ` (added ${opts.known.added})` : ''}.` };
    }

    if (opts.depth !== 'product') return { ...base, verdict: 'pending', rule: 'Book page not read yet.' };

    // Readers alone decide only when enough separate readers say it outright (spec §4.3). It is a head count,
    // never a score: votes, complaints about filler and Amazon's summary cannot add up to it (F-03).
    // A date before ChatGPT's release always rules AI Slop out, however many readers say it (decided 29 Dec 2026; A3 F-03).
    const a1 = computed.signals.find((x) => x.id === 'A1');
    const readers = a1 ? (a1.n || 1) : 0;
    const tooOld = has('D4');
    const aAlone = readers >= cfg.READERS_ALONE && !tooOld;
    // With only the low-star reviews read, nothing settles a book: the publisher and the date are on its page.
    if (opts.partial) return { ...base, verdict: 'pending', enough: aAlone || tooOld, rule: 'Book page not read yet.' };

    const r1 = computed.signals.find((x) => x.id === 'R1');
    const sibling = !!r1;
    const sameHouse = !!(r1 && r1.same);
    // R1 from another publisher counts towards Review first only.
    const forSlop = sibling && !sameHouse ? { total: round(total - families.R.sum), sources: positive.filter((k) => k !== 'R').length } : { total, sources: positive.length };
    const capByEvidenceAgainst = (has('D4') || has('D5')) && !aAlone;
    const onlyWeakFamilies = positive.length === 0; // B and G alone never decide (G is in SLOP_FAMILIES but capped below)
    const onlyG = positive.length === 1 && positive[0] === 'G';

    let verdict = 'none';
    let rule = `Score ${f1(total)}, below ${f1(thresholds.review)} needed for Review first.`;
    if (aAlone && !capByEvidenceAgainst) {
      verdict = 'slop';
      rule = `${readers} readers say it is AI-written; ${cfg.READERS_ALONE} are enough on their own.`;
    } else if (forSlop.total >= thresholds.slop && forSlop.sources >= cfg.MIN_FAMILIES_FOR_SLOP && !capByEvidenceAgainst) {
      verdict = 'slop';
      rule = `Score ${f1(total)}, at or above ${f1(thresholds.slop)}, with evidence from ${positive.length} independent sources.`;
    } else if (total >= thresholds.review) {
      verdict = 'review';
      if (capByEvidenceAgainst && total >= thresholds.slop) rule = `Score ${f1(total)}, but the publisher or publication date counts against AI generation, so the book is not greyed out.`;
      else if (total >= thresholds.slop && forSlop.sources >= cfg.MIN_FAMILIES_FOR_SLOP) rule = `Score ${f1(total)}, but part of it comes from another publisher's book under the same author name, so the book is not greyed out.`;
      else if (total >= thresholds.slop) rule = `Score ${f1(total)}, but evidence comes from only ${positive.length} source${positive.length === 1 ? '' : 's'}; AI Slop needs ${cfg.MIN_FAMILIES_FOR_SLOP}.`;
      else rule = `Score ${f1(total)}, at or above ${f1(thresholds.review)} for Review first, below ${f1(thresholds.slop)} for AI Slop.`;
    }
    let decidedBy = verdict === 'slop' ? (aAlone ? 'readers' : 'score') : null;

    // Reader and same-author rules (21 Dec 2026). They never override a traditional publisher or a
    // pre-ChatGPT publication date unless readers alone decide.
    const fastPace = has('D1');
    const selfPublished = has('D3');
    if (!capByEvidenceAgainst && verdict !== 'slop') {
      if (sameHouse && (fastPace || readers >= 1)) {
        verdict = 'slop'; decidedBy = 'series';
        rule = `Same author and publisher as a book readers say is AI-written, and ${fastPace ? 'this author releases books at a fast pace' : 'a reader says this one is AI-written too'}.`;
      } else if (readers >= 2 && selfPublished && opts.sensitivity !== 'cautious') {
        verdict = 'slop'; decidedBy = 'readers';
        rule = `${readers} readers say it is AI-written, and it is self-published.`;
      } else if (verdict === 'none' && (readers >= 1 || sibling)) {
        verdict = 'review';
        rule = readers >= 1
          ? `${readers === 1 ? 'A reader says' : `${readers} readers say`} it is AI-written. One source is not enough to grey it out${readers >= 2 && selfPublished ? ' at Cautious sensitivity' : ''}.`
          : 'Same author as a book readers say is AI-written; no evidence about this book itself yet.';
      }
    } else if (verdict === 'none' && readers >= 1 && tooOld) {
      rule = 'Published before ChatGPT\'s release, so what readers say about AI is set aside.';
    } else if (verdict === 'none' && readers >= 2 && has('D5')) {
      // An imprint name can be typed by anyone, so it does not silence several readers (F-15).
      verdict = 'review';
      rule = `${readers} readers say it is AI-written, but the publisher counts against it, so the book is not greyed out.`;
    }
    // B alone, or G alone, can reach Review first but never AI Slop (spec §4.3). The family-count
    // rule above already enforces this; the check below states it for the reader of the rule text.
    if (verdict === 'review' && (onlyWeakFamilies || onlyG) && !(readers || sibling)) {
      rule = `Score ${f1(total)} from review patterns${onlyG ? ' and the on-device judge' : ''} only, which can flag a book for review but never grey it out.`;
    }
    return { ...base, verdict, rule, decidedBy, readersAlone: verdict === 'slop' && aAlone };
  }

  function round(x) { return Math.round(x * 100) / 100; }
  function f1(x) { return (Math.round(x * 10) / 10).toFixed(1); } // one decimal for user-facing rule text

  NBS.scoring = { score, familyTotals };
})(globalThis.NBS);
