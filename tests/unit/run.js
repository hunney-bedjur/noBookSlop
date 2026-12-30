#!/usr/bin/env node
/*
 * noBookSlop unit tests: text helpers, signals, scoring, pacing and the known AI authors list, and the background. Node 18+, no dependencies.
 * Usage: node tests/unit/run.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.resolve(__dirname, '..', '..', 'src');
const FILES = ['shared/ext.js', 'shared/config.js', 'data/weights.js', 'data/marketplaces.js', 'data/lexicons.js',
  'data/imprints.js', 'shared/text.js', 'shared/signals.js', 'shared/scoring.js', 'shared/pacing.js', 'shared/known.js', 'shared/theme.js', 'content/extract.js'];

const sandbox = { console };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
for (const f of FILES) vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), sandbox, { filename: f });
const NBS = sandbox.NBS;

let passed = 0; let failed = 0;
function test(name, fn) {
  try { fn(); passed += 1; console.log(`  ok   ${name}`); } catch (e) { failed += 1; console.log(`  FAIL ${name}\n       ${e.message}`); }
}
function eq(a, b, msg) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg || ''} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }
function ok(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }

const ctx = { cfg: NBS.CONFIG, w: NBS.WEIGHTS, lex: NBS.LEXICONS, imprints: NBS.IMPRINTS, langs: ['en', 'hi', 'hi-Latn'] };
const run = (facts, sensitivity = 'balanced', lists) => {
  const c = NBS.signals.computeSignals(facts, ctx);
  return { c, r: NBS.scoring.score(c, { sensitivity, depth: facts.depth, lists }) };
};
const ids = (c) => c.signals.map((s) => s.id).sort();

console.log('text');
test('parseDate formats', () => {
  eq(NBS.text.parseDate('12 October 2026'), '2026-10-12');
  eq(NBS.text.parseDate('October 12, 2026'), '2026-10-12');
  eq(NBS.text.parseDate('Independently published (3 Sept. 2026)'), '2026-09-03');
  eq(NBS.text.parseDate('Reviewed in India on 5 November 2026'), '2026-11-05');
  eq(NBS.text.parseDate('no date'), null);
  eq(NBS.text.parseDate('31 February 2026'), null);
});
test('parseRating, parseCount, parseHelpful', () => {
  eq(NBS.text.parseRating('4.6 out of 5 stars'), 4.6);
  eq(NBS.text.parseRating('1.0 out of 5 stars'), 1);
  eq(NBS.text.parseCount('2,318 ratings'), 2318);
  eq(NBS.text.parseHelpful('One person found this helpful'), 1);
  eq(NBS.text.parseHelpful('12 people found this helpful'), 12);
});
test('phrase matching is whole-word', () => {
  ok(NBS.text.hasPhrase('this is ai generated junk', 'ai generated'));
  ok(!NBS.text.hasPhrase('said generated revenue', 'ai generated'));
  ok(!NBS.text.hasPhrase('maintain the garden', 'ai'), 'ai inside maintain');
});

console.log('signals and scoring');
const slopFacts = {
  asin: 'B0TEST0001', marketplace: 'amazon.in', depth: 'product', signedIn: true,
  title: 'Herbel Remedies for Beginners: The Ultimate Guide to Natural Healing, Herbal Medicine and Home Apothecary (2027 Edition)',
  author: 'Mara Ellison', ratingAvg: 4.6, ratingCount: 14, breadcrumb: 'Books › Health',
  description: 'Unlock the secrets of nature\'s pharmacy! ✅ Embark on a journey through 300 time-tested remedies. ✅ Delve into the rich tapestry of herbal wisdom. ✅ Whether you\'re a beginner or an expert, this comprehensive guide will empower you. Navigate the landscape of natural healing with seamless, step-by-step instructions that unlock holistic wellness for your family and your home.',
  publisher: 'Independently published (12 October 2026)', pubDate: '2026-10-12', customersSay: null,
  reviews: [
    { stars: 1, title: 'ChatGPT nonsense', body: 'This is clearly AI generated. Repeats the same advice.', helpful: 12, date: '2026-11-01' },
    { stars: 2, title: 'Filler', body: 'Repetitive, no real information at all.', helpful: 0, date: '2026-11-03' },
    { stars: 5, title: 'Great', body: 'Loved it', helpful: 0, date: '2026-10-14' },
  ],
};
test('slop example produces expected signals', () => {
  const { c } = run(slopFacts);
  eq(ids(c), ['A1', 'A2', 'B2', 'C1', 'C3', 'D3']);
  eq(c.prior, 0.5);
});
test('slop example: AI Slop at balanced and cautious', () => {
  const b = run(slopFacts, 'balanced').r; const k = run(slopFacts, 'cautious').r;
  eq(b.verdict, 'slop', `balanced score ${b.score}`);
  eq(k.verdict, 'slop', `cautious score ${k.score}`);
  ok(b.positiveFamilies.length >= 2);
});
test('traditional imprint caps at Review first unless readers say AI', () => {
  const f = { ...slopFacts, publisher: 'Penguin Random House India; First Edition (12 October 2026)', reviews: [slopFacts.reviews[1]] };
  const { c, r } = run(f, 'strict');
  ok(ids(c).includes('D5'));
  ok(r.verdict !== 'slop', `got ${r.verdict}`);
});
test('pre-ChatGPT first edition counts strongly against', () => {
  const f = { ...slopFacts, pubDate: '2019-03-01', reviews: [] };
  const { c, r } = run(f);
  ok(ids(c).includes('D4'));
  eq(r.verdict, 'none');
});
test('three readers saying AI decide alone', () => {
  const rv = (n) => ({ stars: 1, title: 'AI', body: 'written by AI, avoid', helpful: 0, date: '2026-11-0' + n });
  const f = { ...slopFacts, title: 'The River House', description: null, publisher: null, pubDate: null, reviews: [rv(1), rv(2), rv(3)] };
  const { r } = run(f, 'balanced');
  eq(r.verdict, 'slop'); ok(/^3 readers say it is AI-written/.test(r.rule), r.rule);
});
test('book about ChatGPT: weak phrase "chatgpt" ignored', () => {
  const f = { ...slopFacts, title: 'ChatGPT for Teachers', description: null, publisher: null, pubDate: null,
    reviews: [{ stars: 4, title: 'Useful', body: 'Good prompts for ChatGPT in class', helpful: 0 }] };
  const { c } = run(f);
  ok(!ids(c).includes('A1'));
});
test('Hindi strong phrase counts', () => {
  const f = { ...slopFacts, title: 'Kahaniyan', description: null, publisher: null, pubDate: null,
    reviews: [{ stars: 1, title: '', body: 'यह किताब एआई से लिखी गई है', helpful: 0 }] };
  ok(ids(run(f).c).includes('A1'));
});
test('ordinary novel scores none', () => {
  const f = { asin: 'B0TEST0003', marketplace: 'amazon.in', depth: 'product', signedIn: true, title: 'The Salt Road',
    author: 'Anika Varde', ratingAvg: 4.4, ratingCount: 2318, description: 'A family, a coastline and a secret that waited forty years.',
    publisher: 'Harbourline Press (2 March 2023)', pubDate: '2023-03-02', reviews: [{ stars: 5, title: 'Lovely', body: 'Beautiful prose.', helpful: 3 }] };
  eq(run(f).r.verdict, 'none');
});
test('tile depth gives pending', () => {
  eq(run({ ...slopFacts, depth: 'tile' }).r.verdict, 'pending');
});
test('lists override', () => {
  eq(run(slopFacts, 'balanced', { trusted: 'Mara Ellison' }).r.verdict, 'none');
  eq(run({ ...slopFacts, reviews: [] }, 'balanced', { blocked: 'X' }).r.verdict, 'blocked');
});
test('companion book signal', () => {
  ok(ids(run({ ...slopFacts, title: 'Summary of The Quiet Engine: A Complete Workbook' }).c).includes('C2'));
});
test('B only reaches at most Review first', () => {
  const rv = { stars: 5, title: 'x', body: 'y', helpful: 0, date: '2026-10-13' };
  const f = { ...slopFacts, title: 'Herbs', description: null, publisher: null, pubDate: '2026-10-12', reviews: [rv, rv, rv] };
  const { r } = run(f, 'strict');
  ok(r.verdict !== 'slop', r.verdict);
});

test('four readers saying AI in their own ways decide AI Slop at Cautious', () => {
  const f = { asin: 'B0GRAVEL01', marketplace: 'amazon.in', depth: 'product', signedIn: true,
    title: 'Gravelmark: An Invented Fantasy', author: 'Testa Penworth', format: 'Kindle Edition', ratingAvg: 4.3, ratingCount: 639,
    description: null, publisher: null, pubDate: '2026-08-26', customersSay: null,
    reviews: [
      { stars: 1, title: 'Skip it', body: 'I only review a book I could not finish when it is AI slop. Scenes repeat and go nowhere.', helpful: 0, date: '2026-12-08' },
      { stars: 1, title: 'AI written, one long monologue', body: 'AI generated. Nobody and nothing is described.', helpful: 0, date: '2026-10-30' },
      { stars: 1, title: 'In my view AI generated', body: 'The shop should label books like this.', helpful: 0, date: '2026-11-02' },
      { stars: 1, title: 'Reads like AI', body: 'The rhythm of every sentence is the same.', helpful: 0, date: '2026-10-12' },
    ] };
  const { c, r } = run(f, 'cautious');
  eq(c.signals.find((x) => x.id === 'A1').reason.startsWith('4 of 4'), true);
  eq(r.verdict, 'slop', `score ${r.score}, rule ${r.rule}`);
});

// ---- author pace and same-author rules ----
const RELEASES = Object.fromEntries(['2026-08-26', '2026-09-03', '2026-09-27', '2026-10-21', '2026-10-27', '2026-11-05', '2026-11-20', '2026-12-14']
  .map((d, i) => [`B0GRAVEL0${i + 1}`, [d, `gravelmark${i ? ` ${i + 1}` : ''} an invented fantasy`]]));
const withAuthor = (facts, author, sensitivity = 'balanced', sameHouse = []) => {
  const c = NBS.signals.computeSignals(facts, ctx);
  const extra = NBS.signals.authorSignals(facts, author, ctx, sameHouse);
  const all = { ...c, signals: c.signals.concat(extra) };
  return { c: all, r: NBS.scoring.score(all, { sensitivity, depth: facts.depth }) };
};
const second = { asin: 'B0GRAVEL02', marketplace: 'amazon.in', depth: 'product', signedIn: true,
  title: 'Gravelmark 2: An Invented Sequel', author: 'Testa Penworth', ratingAvg: 4.5, ratingCount: 270,
  description: null, publisher: null, kindleNoPublisher: true, pubDate: '2026-09-03', customersSay: null,
  reviews: [{ stars: 5, title: 'Great', body: 'Loved it.', helpful: 0 }] };
test('D1: 7 Gravelmark releases within 90 days count as a fast pace', () => {
  const sig = NBS.signals.authorSignals(second, { releases: RELEASES, readerSlop: {} }, ctx);
  const d1 = sig.find((x) => x.id === 'D1');
  ok(d1 && d1.ev === 1.0, JSON.stringify(sig)); ok(/released 7 books between 26 Aug 2026 and 20 Nov 2026/.test(d1.reason), d1.reason);
});
test('series: Gravelmark 2 is AI Slop once Gravelmark is settled by readers (fast pace)', () => {
  const { r } = withAuthor(second, { releases: RELEASES, readerSlop: { B0GRAVEL01: 'Gravelmark: An Invented Fantasy' } }, 'cautious', ['B0GRAVEL01']);
  eq(r.verdict, 'slop', r.rule); eq(r.decidedBy, 'series');
});
test('series without pace or a reader of its own: Review first only', () => {
  const { r } = withAuthor({ ...second, kindleNoPublisher: false }, { releases: { B0GRAVEL02: ['2026-09-03', 'gravelmark 2'] }, readerSlop: { B0GRAVEL01: 'Gravelmark' } }, 'balanced', ['B0GRAVEL01']);
  eq(r.verdict, 'review', r.rule);
});
test('the flagged book does not count as its own sibling', () => {
  const sig = NBS.signals.authorSignals({ ...second, asin: 'B0GRAVEL01' }, { releases: {}, readerSlop: { B0GRAVEL01: 'Gravelmark' } }, ctx);
  ok(!sig.some((x) => x.id === 'R1'));
});
const oneReader = { ...second, author: 'Someone Else', reviews: [{ stars: 2, title: 'Meh', body: 'Honestly this is AI slop.', helpful: 0 }] };
test('one reader saying AI slop gives Review first', () => {
  const { r } = withAuthor(oneReader, null, 'cautious');
  eq(r.verdict, 'review', r.rule);
});
test('two readers and self-published: AI Slop at Balanced, Review first at Cautious', () => {
  const two = { ...oneReader, reviews: [...oneReader.reviews, { stars: 1, title: 'AI', body: 'AI generated junk.', helpful: 0 }] };
  eq(withAuthor(two, null, 'balanced').r.verdict, 'slop');
  eq(withAuthor(two, null, 'cautious').r.verdict, 'review');
});
test('traditional publisher blocks the reader floor', () => {
  const f = { ...oneReader, kindleNoPublisher: false, publisher: 'HarperCollins India (1 May 2025)' };
  eq(withAuthor(f, null, 'strict').r.verdict, 'none');
});

// ---- review A1, findings F-01 to F-03. Invented books and reviews; Cautious sensitivity. ----
console.log('false accusations (review A1)');
const rv = (stars, body, helpful = 0) => ({ stars, title: '', body, helpful, date: null });
const book = { asin: 'B0TESTA100', marketplace: 'amazon.in', depth: 'product', signedIn: true, title: 'Harbour Lights', author: 'A Novelist',
  ratingAvg: 4.3, ratingCount: 5000, breadcrumb: 'Books', description: null, customersSay: null, publisher: 'Small Press', pubDate: '2026-02-01', reviews: [] };
const verdict = (f, s = 'cautious') => run({ ...book, ...f }, s).r;
const noA1 = (reviews) => { const { c, r } = run({ ...book, reviews }, 'strict'); ok(!ids(c).includes('A1'), JSON.stringify(c.signals)); ok(r.verdict !== 'slop', r.rule); };
test('F-02: novels about an AI are not accused, at any star rating', () => {
  noA1([rv(5, 'Told by an AI who watches a family fall apart.'), rv(4, 'A quiet book about artificial intelligence and grief.'), rv(5, 'The narrator is an AI.')]);
  noA1([rv(1, 'Dull. The narrator is an AI and nothing happens.'), rv(1, 'An AI babysitter mopes for 300 pages.'), rv(2, 'I expected a thriller about artificial intelligence.')]);
});
test('F-02: denials and praise are not accusations', () => {
  noA1([rv(5, 'Clearly not AI generated.'), rv(5, 'In an age of AI slop this is the real thing.'), rv(3, 'Say what you like, it was not written by AI.')]);
  noA1([rv(2, "It isn't AI generated, just badly edited."), rv(3, 'Yeh kitab ai se likhi nahi hai.'), rv(1, 'यह एआई से लिखी नहीं है')]);
});
test('F-02: complaints about the narration or the cover are not about the text', () => {
  noA1([rv(2, 'The narration is AI generated. Read the print edition.'), rv(1, 'AI generated voice ruins a wonderful book.'), rv(1, 'New cover looks AI generated.')]);
});
test('F-02: real accusations still count', () => {
  for (const t of ['AI generated junk.', 'This was clearly written by ChatGPT!', 'No doubt AI generated.', 'Not written by a human.', 'ChatGPT nonsense', 'Avoid.AI slop.', 'ai se likhi hui kitab', 'यह किताब एआई से लिखी गई है']) {
    ok(ids(run({ ...book, reviews: [rv(1, t)] }).c).includes('A1'), t);
  }
});
test('F-03: one reader never decides, whatever the votes', () => {
  for (const s of ['cautious', 'balanced', 'strict']) eq(verdict({ reviews: [rv(1, 'Total AI slop.', 400)] }, s).verdict, 'review', s);
  ok(verdict({ publisher: 'Random House', pubDate: '2018-10-18', reviews: [rv(1, 'Total AI slop.', 400)] }).verdict !== 'slop');
});
test('F-03: complaints about filler never decide', () => {
  const eight = ['Very repetitive.', 'Mostly fluff.', 'Padded to book length.', 'All filler.', 'It repeats itself.', 'No substance.', 'Very generic advice.', 'Same thing over and over.'].map((b) => rv(1, b));
  for (const s of ['cautious', 'balanced', 'strict']) ok(verdict({ publisher: 'Random House', pubDate: '2018-10-18', reviews: eight }, s).verdict === 'none', s);
  ok(!ids(run({ ...book, reviews: [rv(1, 'Bekar kitab hai')] }).c).includes('A2'), 'bekar only means bad');
});
test('F-03: three readers decide, two do not at Cautious', () => {
  const r = verdict({ reviews: [rv(1, 'AI generated.'), rv(1, 'Written by AI.'), rv(2, 'AI slop.')] }); eq(r.verdict, 'slop'); eq(r.readersAlone, true);
  eq(verdict({ reviews: [rv(1, 'AI generated.'), rv(1, 'Written by AI.')] }).verdict, 'review');
});

// ---- review A2: what counts as an accusation. All sentences are invented. ----
console.log('reading reviews (review A2)');
const readers = (title, texts, more) => { const a = run({ ...book, title, ...more, reviews: texts.map((x) => rv(2, x)) }).c.signals.find((x) => x.id === 'A1'); return a ? a.n : 0; };
test('F-01: books about AI are not accused by reviews of their subject', () => {
  for (const [title, texts] of Object.entries({
    'AI-Assisted Programming': ['Outdated. AI-assisted coding has moved on since.', 'The chapter on AI-generated code is shallow.', 'Too basic if you already use AI-assisted tools.'],
    'Teaching in the Age of ChatGPT': ['Only one page on how to spot essays written by ChatGPT.', 'I wanted advice on marking work written with AI.', 'AI slop gets one paragraph.', 'The guide is for people who sell AI-generated content.'],
  })) eq(readers(title, texts), 0, title);
  eq(readers('Prompt Engineering for Beginners', ['This book was written by ChatGPT.', 'It is clearly AI generated.', 'AI slop.', 'The text reads like ChatGPT wrote it.']), 4, 'accusing such a book still works');
});
test('F-01: AI inside the story, other people\'s claims, doubts and questions are not accusations', () => {
  for (const x of ['The AI-generated girlfriend plot was silly.', 'He falls in love with a poem written by AI.', 'Set in a city where every law is written by AI.', 'A dry history of machine-generated poetry.', 'Characters discuss AI-generated music for forty pages.',
    'Some reviewers claim this is AI generated. It is just boring.', 'I doubt this was written by AI.', 'People calling it AI slop are wrong.', 'Is this AI generated?', 'If it was AI generated it would be better.',
    'Nothing suggests it was written by AI, it is simply bad.', 'The translation is AI generated.', 'Feels dated in an age of AI slop.', 'It is not, as some say, AI generated.']) eq(readers('Harbour Lights', [x]), 0, x);
});
test('F-02: plain accusations are not mistaken for denials', () => {
  for (const x of ['Do not buy, AI generated.', 'Not worth the money, AI slop.', 'Never buying again: written by AI.', "Don't waste your time on this AI slop.", 'I did not realise this was written by AI.', 'This is A.I. generated.', 'AI\u2011generated rubbish.',
    'AI slop from cover to cover.', 'Seems to be written by AI', 'Entire thing is AI generated and it shows.', 'It is AI generated; the author admits it.', 'No surprise it was written with AI.', 'Another AI-written book flooding the store.']) eq(readers('Harbour Lights', [x]), 1, x);
});
test('F-08: an imprint must be the whole publisher name', () => {
  const m = (p) => !!NBS.signals.matchImprint(p, NBS.IMPRINTS, 'amazon.in');
  for (const p of ['Penguin', 'Penguin Random House India; First Edition (12 October 2026)', 'Penguin Books Ltd', 'HarperCollins Publishers India', 'Bloomsbury Publishing India Pvt. Ltd', 'Little, Brown Book Group', "O'Reilly", 'Simon & Schuster UK', 'Rupa Publications India', 'Tor Books', 'S. Chand Publishing', "St. Martin's Press"]) ok(m(p), p);
  for (const p of ['Crown Success Books', 'Penguin Wellness Press', 'Tor Mentor Media', 'Context Creations', 'Independently published', '']) ok(!m(p), p);
});
test('F-08: a typed imprint does not silence two readers', () => {
  const two = { publisher: 'Crown Publishing', reviews: [rv(1, 'AI generated.'), rv(1, 'Written by AI.')] };
  eq(verdict(two).verdict, 'review'); eq(verdict({ ...two, pubDate: '2015-01-01' }).verdict, 'none');
});
test('F-06: five formats of one title are one release; numbered sequels are not', () => {
  const pace = (titles) => NBS.signals.authorSignals(book, { releases: Object.fromEntries(titles.map((x, i) => [`B0F${i}`, ['2026-10-12', NBS.signals.titleKey(x)]])), readerSlop: {} }, ctx).length;
  eq(pace(['The Tide', 'The Tide: A Novel', 'The Tide (Kindle Edition)', 'The Tide: A Novel [Hardcover]', 'The Tide Audiobook']), 0);
  eq(pace(['Tide', 'Tide 2', 'Tide 3', 'Tide 4', 'Tide 5']), 1); eq(pace(['Rome Guide 2027', 'Oslo Guide 2027', 'Bonn Guide 2027', 'Bern Guide 2027', 'Kyiv Guide 2027']), 1);
  for (const n of ['Various', 'Unknown', 'Penguin Books', 'Example Press']) eq(NBS.signals.personName(n), null, n);
  for (const n of ['Anika Varde', 'J.K. Example', 'Bookman Singh', 'Press Lee']) ok(NBS.signals.personName(n), n);
});

// ---- review A3 -----------------------------------------------------------------------------------
console.log('review A3');
const SENTENCES = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'fixtures', 'review_sentences.json'), 'utf8'));
test('F-01: invented sentences are read as they are meant, apart from the listed ones', () => {
  const wrong = [];
  for (const [kind, want] of [['not_accusations', 0], ['accusations', 1]]) for (const set of Object.values(SENTENCES[kind])) for (const [text, title] of set) if (readers(title, [text]) !== want) wrong.push(text);
  eq(wrong, SENTENCES.known_wrong);
});
test('F-02: a flagged edition by another publisher asks for a review at most', () => {
  const novel = { ...book, title: 'Great Expectations', author: 'An Old Classic', publisher: 'Maple House', reviews: [rv(5, 'A classic.')] };
  const author = { releases: RELEASES, readerSlop: { B0JUNK: 'Annotated Study' } };
  for (const s of ['cautious', 'balanced', 'strict']) { eq(withAuthor(novel, author, s).r.verdict, 'review', s); eq(withAuthor({ ...novel, reviews: [rv(1, 'AI slop.')] }, author, s).r.verdict, 'review', `${s}, one reader`); }
  const heavy = { ...slopFacts, asin: 'B0HEAVY', publisher: 'Maple House', reviews: [] }; const only = withAuthor(heavy, author, 'balanced').r;
  ok(only.verdict !== 'slop' || only.score - 1.5 >= only.thresholds.slop, 'R1 from another publisher does not add up to AI Slop');
  eq(withAuthor(novel, author, 'cautious', ['B0JUNK']).r.verdict, 'slop', 'same publisher');
});
test('F-02: releases from before ChatGPT are no sign of pace', () => {
  const old = Object.fromEntries(['One', 'Two Rivers', 'Third Man', 'Four Winds', 'Fifth Gate', 'Sixpence'].map((x, i) => [`B0OLD${i}`, [`2014-01-0${i + 1}`, NBS.signals.titleKey(x)]]));
  eq(NBS.signals.authorSignals(book, { releases: old, readerSlop: {} }, ctx), []);
});
test('F-03: a date before ChatGPT rules AI Slop out, whatever readers, lists of phrases and sensitivity say', () => {
  const many = Array.from({ length: 12 }, () => rv(1, 'AI slop. Written by AI. Repetitive.', 50));
  for (const s of ['cautious', 'balanced', 'strict']) for (const publisher of ['Penguin', 'Small Press', 'Independently published']) for (const pubDate of ['1998-07-01', '2022-11-29'])
    ok(withAuthor({ ...book, publisher, pubDate, reviews: many }, { releases: RELEASES, readerSlop: { B0X: 'x' } }, s, ['B0X']).r.verdict !== 'slop', `${s} ${publisher} ${pubDate}`);
  eq(verdict({ pubDate: '2022-11-30', reviews: many }).verdict, 'slop', 'the day of the release');
  eq(NBS.scoring.score(NBS.signals.computeSignals({ ...book, partial: 'one-star', reviews: many }, ctx), { sensitivity: 'cautious', depth: 'product', partial: true }).verdict, 'pending', 'no verdict before the page is read');
});
test('F-04: one reviewer in two places counts once, two reviewers count twice', () => {
  const m = (a, b) => NBS.extract.mergeReviews([].concat(a), [].concat(b)).length; const r = (body, more) => ({ id: null, stars: 1, title: '', body, helpful: 0, date: null, ...more });
  eq(m(r('AI slop.'), r('AI slop. Read more')), 1); eq(m(r('AI slop.', { title: 'Poor' }), r('AI slop', { title: 'Poor' })), 1); eq(m(r('AI slop.', { id: 'R1AAAAAAAAA' }), r('Edited since.', { id: 'R1AAAAAAAAA' })), 1);
  eq(m(r('AI slop.', { id: 'R1AAAAAAAAA' }), r('AI slop.', { id: 'R2AAAAAAAAA' })), 2); eq(m(r('AI slop.', { date: '2026-10-01' }), r('AI slop.', { date: '2026-10-02' })), 2); eq(m(r('AI slop.', { title: 'Poor' }), r('AI slop.', { title: 'Avoid' })), 2);
  const long = 'The same advice comes back in every chapter and nobody seems to have read it before it was printed.'; eq(m(r(long), r(long.slice(0, 80))), 1); eq(m(r('AI slop.'), r('AI slop, and torn.')), 2);
});
test('F-05: established publishers are recognised', () => {
  const names = ['Fourth Estate', '4th Estate', 'John Murray', 'W. W. Norton & Company', 'W.W. Norton & Company', 'Scribner', 'Profile Books', 'Farrar, Straus and Giroux', 'Packt Publishing', 'Apress', 'Orient BlackSwan', 'National Book Trust, India', 'Sahitya Akademi', 'Wonder House Books', 'Dover Publications Inc.', 'Motilal Banarsidass Publishers'];
  eq(names.filter((n) => !NBS.signals.matchImprint(n, NBS.IMPRINTS, 'amazon.in')), []);
});
test('F-10: what is denied is not a symptom', () => {
  const s = (f) => ids(run({ ...book, ...f }).c);
  for (const x of ['Never repetitive, but the binding broke.', 'No filler here, yet it arrived torn.', 'Not full of errors as others said.']) ok(!s({ reviews: [rv(2, x)] }).includes('A2'), x);
  for (const x of ['The book does not feel AI-generated and has a human voice.', 'Readers find it well paced, never repetitive and free of errors.']) ok(!s({ customersSay: x }).includes('A4'), x);
  ok(s({ reviews: [rv(2, 'Not good. Repetitive.')] }).includes('A2')); ok(s({ customersSay: 'Customers find it repetitive and say it seems AI-generated.' }).includes('A4'));
});

console.log('known AI authors list');
const C = NBS.CONFIG;
const KL = NBS.known.validate({ version: 1, updated: '2026-12-21', authors: [
  { name: 'Testa Penworth', aliases: ['T. Penworth'], evidence: 'Readers of 8 books say AI-written', added: '2026-12-21' },
  { name: 'Only Dot Com', marketplaces: ['amazon.com'] },
  { name: '' }, { nope: true }, 'junk',
] }, C);
const KI = NBS.known.index(KL);
test('list validation drops malformed entries', () => { eq(KL.authors.length, 2); });
test('names match across case, accents and punctuation', () => {
  ok(NBS.known.match(KI, { author: 'testa  PENWORTH', marketplace: 'amazon.in' }));
  ok(NBS.known.match(KI, { author: 'T Penworth', marketplace: 'amazon.in' }), 'alias');
  eq(NBS.known.normName('Zoë  O\'Brien-Smith'), 'zoe o brien smith');
  ok(!NBS.known.match(KI, { author: 'Testa Penworthy', marketplace: 'amazon.in' }));
});
test('marketplace scope is respected', () => {
  ok(!NBS.known.match(KI, { author: 'Only Dot Com', marketplace: 'amazon.in' }));
  ok(NBS.known.match(KI, { author: 'Only Dot Com', marketplace: 'amazon.com' }));
});
test('oversized list is rejected whole', () => {
  eq(NBS.known.validate({ authors: new Array(C.KNOWN_MAX_AUTHORS + 1).fill({ name: 'x' }) }, C), null);
});
const tileFacts = { asin: 'B0TILE0001', marketplace: 'amazon.in', depth: 'tile', title: 'Gravelmark 3', author: 'Testa Penworth', format: 'Kindle Edition', pubDate: '2026-10-01' };
const knownScore = (f, lists) => NBS.scoring.score(NBS.signals.computeSignals(f, ctx), { sensitivity: 'cautious', depth: f.depth, lists, known: NBS.known.match(KI, f) });
test('F-05: a listed author is not named on a card; the book page decides', () => {
  const tile = knownScore(tileFacts); eq(tile.verdict, 'pending'); ok(tile.known);
  const page = knownScore({ ...tileFacts, depth: 'product', kindleNoPublisher: true, reviews: [] }); eq(page.verdict, 'known'); eq(page.decidedBy, 'known');
});
test('trusting the author overrides the list', () => {
  eq(knownScore(tileFacts, { trusted: 'Testa Penworth' }).verdict, 'none');
});
test('pre-ChatGPT date or traditional imprint ignores the list entry', () => {
  eq(knownScore({ ...tileFacts, pubDate: '2019-04-02' }).verdict, 'pending');
  eq(knownScore({ ...tileFacts, depth: 'product', publisher: 'HarperCollins India (1 May 2025)', reviews: [] }).verdict, 'none');
});

console.log('pacing');
const reply = (rl, ms, status = 200, now = 1e9) => NBS.pacing.afterReply(rl, { ms, status, now }, C);
test('starts at the minimum gap', () => { eq(NBS.pacing.gapOf({}, C), C.MIN_REQUEST_GAP_MS); });
test('slow reply doubles the gap, capped', () => {
  let rl = {};
  rl = reply(rl, C.SLOW_REPLY_MS + 1).rl; eq(rl.gap, C.MIN_REQUEST_GAP_MS * 2);
  for (let i = 0; i < 10; i += 1) rl = reply(rl, C.SLOW_REPLY_MS + 1).rl;
  eq(rl.gap, C.MAX_REQUEST_GAP_MS);
});
test('normal replies ease the gap back', () => {
  let rl = { gap: 1600 };
  for (let i = 0; i < C.PACE_EASE_AFTER; i += 1) rl = reply(rl, 300).rl;
  eq(rl.gap, 1600 - C.PACE_EASE_STEP_MS);
  rl = { gap: C.MIN_REQUEST_GAP_MS };
  for (let i = 0; i < C.PACE_EASE_AFTER * 3; i += 1) rl = reply(rl, 300).rl;
  eq(rl.gap, C.MIN_REQUEST_GAP_MS, 'never below the minimum');
});
test('one 503 backs off, a second within the window pauses', () => {
  const a = reply({}, 300, 503, 1e9);
  eq(a.pause, null); eq(a.rl.gap, C.MIN_REQUEST_GAP_MS * 2);
  const b = reply(a.rl, 300, 503, 1e9 + 60000);
  eq(b.pause, 'status-503');
  const c = reply(a.rl, 300, 503, 1e9 + C.SERVER_ERROR_WINDOW_MS + 1);
  eq(c.pause, null, 'outside the window');
});

test('F-07: 429 and 403 pause at once', () => {
  for (const s of [429, 403]) eq(reply({ gap: 4000 }, 100, s).pause, `status-${s}`);
});
test('F-07: other refusals slow down, three in a row pause; 404 and no reply are neutral', () => {
  let r = reply({}, 100, 410); eq(r.pause, null); eq(r.rl.gap, C.MIN_REQUEST_GAP_MS * 2);
  r = reply(reply(r.rl, 100, 404).rl, 100, 410); eq(r.pause, null); eq(reply(r.rl, 100, 410).pause, 'status-410');
  eq(reply(reply(r.rl, 100, 200).rl, 100, 410).pause, null, 'a normal reply starts the count again');
  let rl = { gap: 1600 }; for (let i = 0; i < 30; i += 1) rl = reply(rl, 100, i % 2 ? 404 : 0).rl; eq(rl.gap, 1600);
});
test('F-07: Retry-After can lengthen a pause, within limits', () => {
  const p = (h) => NBS.pacing.pauseMs(h, 1e12, C);
  eq(p(null), C.PAUSE_AFTER_CHECK_MS); eq(p('10'), C.PAUSE_AFTER_CHECK_MS); eq(p('3600'), 3600e3); eq(p('9999999'), C.MAX_PAUSE_MS); eq(p('soon'), C.PAUSE_AFTER_CHECK_MS);
  eq(p(new Date(1e12 + 7200e3).toUTCString()), 7200e3);
});

console.log('design system v3.2');
const T = NBS.THEME;
test('pages/ui.css and shared/theme.js hold the same colours, and no other file holds one', () => {
  const css = fs.readFileSync(path.join(SRC, 'pages/ui.css'), 'utf8');
  const root = Object.fromEntries([...css.match(/:root\{[\s\S]*?\n\}/)[0].matchAll(/--([\w-]+):(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
  eq(root, { ...T });
  const HEX = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g;
  eq(css.replace(/:root\{[\s\S]*?\n\}/, '').match(HEX), null, 'ui.css');
  for (const f of ['content/ui.js', 'content/page.css', 'popup/popup.css', 'popup/popup.js', 'options/options.html', 'options/options.js', 'onboarding/onboarding.html', 'onboarding/onboarding.js', 'pages/common.js', 'pages/privacy.html']) eq(fs.readFileSync(path.join(SRC, f), 'utf8').match(HEX), null, f);
  for (const f of ['content/ui.js', 'pages/ui.css', 'popup/popup.css']) for (const m of fs.readFileSync(path.join(SRC, f), 'utf8').matchAll(/var\(--([\w-]+)\)/g)) ok(m[1] in T || m[1] === 'font', `${f}: --${m[1]} is not defined`);
});
test('contrast of every pair in use: 4.5 for text, 3 for edges, marks and focus rings', () => {
  const lum = (h) => { const v = [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const WHITE = '#FFFFFF';
  const text = { ground: ['text', 'muted', 'faint', 'fault-text', 'attn-text', 'done-text'], surface: ['text', 'muted', 'faint'], raised: ['text', 'muted'], hover: ['text'], 'attn-soft': ['text', 'muted', 'attn-text'], 'fault-soft': ['text', 'muted', 'fault-text'],
    crown: ['on-crown', 'on-crown-muted'], 'crown-hover': ['on-crown'], 'crown-pressed': ['on-crown'], fault: ['crown'], 'review-bar': ['review-text', 'review-muted'], 'review-text': ['review-bar'], crimson: ['known-text', 'known-muted'], 'known-text': ['known-deep'] };
  const marks = { ground: ['ctl', 'focus', 'crimson-line'], surface: ['ctl', 'focus'], raised: ['ctl', 'crimson-line', 'muted'], hover: ['ctl-hover', 'crimson-line'], crown: ['on-crown-ok', 'on-crown-attn', 'on-crown', 'ground'], 'review-bar': ['review-text'], crimson: ['known-text', 'known-muted'] };
  const low = [];
  for (const [need, set] of [[4.5, text], [3, marks]]) for (const [bg, list] of Object.entries(set)) for (const fg of list) { const r = ratio(T[fg], T[bg]); if (r < need) low.push(`${fg} on ${bg} ${r.toFixed(2)}`); }
  if (ratio(T['page-faint'], WHITE) < 4.5) low.push('page-faint on white');
  eq(low, []);
});

// ---- the background itself, with chrome.storage stood in for by an object that answers after 1 ms ----
function background(store = {}, clock = {}, opts = {}) {
  const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
  const lag = () => new Promise((r) => setTimeout(r, 1));
  let onMsg; let onInstalled; let onStartup; const opened = []; const session = opts.session || {};
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(FakeDate.now()); } static now() { return clock.t || Date.now(); } }
  const sb = { console, setTimeout, clearTimeout, AbortController, Date: FakeDate, fetch: async () => { sb.fetches += 1; throw new Error('offline'); }, fetches: 0 };
  sb.chrome = {
    storage: { local: {
      get: async (k) => { await lag(); if (k === null) return clone(store); const o = {}; for (const x of [].concat(k)) if (x in store) o[x] = clone(store[x]); return o; },
      set: async (o) => { await lag(); if (opts.fails && opts.fails(store)) throw new Error('QUOTA_BYTES quota exceeded'); Object.assign(store, clone(o)); },
      remove: async (k) => { await lag(); for (const x of [].concat(k)) delete store[x]; },
    }, session: { get: async (k) => (k in session ? { [k]: clone(session[k]) } : {}), set: async (o) => { Object.assign(session, clone(o)); } }, onChanged: { addListener() {} } },
    runtime: { onMessage: { addListener: (f) => { onMsg = f; } }, onInstalled: { addListener: (f) => { onInstalled = f; } }, onStartup: { addListener: (f) => { onStartup = f; } }, getManifest: () => ({ version: 'test' }), getURL: (x) => `ext://${x}` },
    tabs: { onRemoved: { addListener() {} }, create: (o) => opened.push(o.url) },
    action: { setBadgeBackgroundColor: async () => {}, setBadgeText: async () => {} },
  };
  sb.globalThis = sb; vm.createContext(sb);
  vm.runInContext('globalThis.NBS = { BUILD: { knownAuthorsUrl: "https://example.invalid/list.json" }, KNOWN_AUTHORS: ' + JSON.stringify(opts.bundled || { authors: [] }) + ' };', sb);
  for (const f of [...FILES, 'background/main.js']) vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), sb, { filename: f });
  return { sb, store, opened, install: (reason) => onInstalled({ reason }), startup: () => onStartup(), call: (type, data) => new Promise((res) => { if (!onMsg({ type, marketplace: 'amazon.in', ...data }, { tab: { id: opts.tab ? opts.tab() : 1 }, url: opts.page ? 'https://www.amazon.in/s?k=x' : 'ext://options' }, res)) res('no handler'); }) };
}
const AGREED = () => ({ consent: { version: C.CONSENT_VERSION, at: 1 }, weights: NBS.WEIGHTS.version });
async function atest(name, fn) { try { await fn(); passed += 1; console.log(`  ok   ${name}`); } catch (e) { failed += 1; console.log(`  FAIL ${name}\n       ${e.message}`); } }

(async () => {
console.log('background');
await atest('F-05: nothing is allowed or downloaded before consent; Turn on allows it', async () => {
  const b = background();
  eq((await b.call('getConfig')).enabled, false); eq((await b.call('slot')).off, true); await b.call('knownInfo'); eq(b.sb.fetches, 0);
  await b.call('giveConsent');
  eq((await b.call('getConfig')).enabled, true); eq((await b.call('slot')).ok, true); await b.call('knownInfo'); await new Promise((r) => setTimeout(r, 20)); eq(b.sb.fetches, 1);
});
await atest('the first-run choice is saved with the consent; always on is the default for earlier users', async () => {
  const b = background(); await b.call('giveConsent', { mode: 'ask' }); eq((await b.call('getConfig')).mode, 'ask'); await b.call('giveConsent', { mode: 'always' }); eq((await b.call('getConfig')).mode, 'always');
  eq((await background(AGREED()).call('getConfig')).mode, 'always');
});
await atest('F-05: an older consent version asks again, on update too', async () => {
  const b = background({ consent: { version: 0, at: 1 } }); eq((await b.call('getConfig')).enabled, false); await b.install('update'); eq(b.opened.length, 1);
  const c = background(AGREED()); await c.install('update'); eq(c.opened.length, 0);
});
await atest('known list switched off: no download', async () => { const b = background({ ...AGREED(), settings: { knownAuthors: false } }); await b.call('knownInfo'); await new Promise((r) => setTimeout(r, 20)); eq(b.sb.fetches, 0); });
await atest('F-04: switched off gives no request slots', async () => { const b = background(AGREED()); await b.call('saveSettings', { patch: { marketplaces: { 'amazon.in': false } } }); eq((await b.call('slot')).off, true); });
await atest('F-08: 20 tabs asking together get one slot', async () => {
  const b = background(AGREED()); const got = await Promise.all(Array.from({ length: 20 }, () => b.call('slot'))); eq(got.filter((x) => x.ok).length, 1);
});
await atest('F-08: a robot-check pause survives replies that arrive with it', async () => {
  const b = background(AGREED());
  await Promise.all([b.call('fetchDone', { slotId: 1, blocked: 'robot-check' }), ...Array.from({ length: 5 }, (_, i) => b.call('fetchDone', { slotId: i + 2, status: 200, ms: 100 }))]);
  eq((await b.call('slot')).reason, 'robot-check');
});
await atest('F-08: simultaneous list, settings and author updates are all kept', async () => {
  const b = background(AGREED()); const bad = (asin) => b.call('score', { facts: { ...book, asin, author: 'Q', reviews: [rv(1, 'AI generated.'), rv(1, 'AI slop.'), rv(1, 'Written by AI.')] } });
  await Promise.all([...['A', 'B', 'C'].map((v) => b.call('listAdd', { list: 'trusted', value: v })), b.call('listAdd', { list: 'blocked', value: 'D' }), b.call('saveSettings', { patch: { hideMode: true } }), b.call('saveSettings', { patch: { sensitivity: 'strict' } }), bad('B0A'), bad('B0B')]);
  eq(b.store.lists.trusted.length + b.store.lists.blocked.length, 4); eq([b.store.settings.hideMode, b.store.settings.sensitivity], [true, 'strict']); eq(Object.keys(b.store['a:amazon.in:q'].readerSlop).length, 2);
});
await atest('a failing handler does not hold up the next one', async () => { const b = background(AGREED()); const [x, y] = await Promise.all([b.call('getCached', { asins: null }), b.call('slot')]); eq(x, null); eq(y.ok, true); });
await atest('hourly cap holds over any hour; a clock set back does not stall checking', async () => {
  const clock = { t: 1.8e12 }; const b = background(AGREED(), clock); const ok1 = [];
  for (let i = 0; i < 1000; i += 1) { const s = await b.call('slot'); if (s.ok) { ok1.push(clock.t); await b.call('fetchDone', { slotId: s.id, status: 200, ms: 100 }); clock.t += 4000; } else clock.t += 60000; }
  for (const t of ok1) ok(ok1.filter((x) => x >= t && x - t < C.HOUR_MS).length <= C.HOURLY_REQUEST_CAP, 'over the cap');
  clock.t -= 24 * 3600e3; eq((await b.call('slot')).ok, true);
});
await atest('update from v0.1.5: results and author flags from older weights are dropped, lists and settings kept', async () => {
  const b = background({ consent: AGREED().consent, 'c:amazon.in:B0OLD': { ts: 1 }, 'a:amazon.in:q': { releases: {}, readerSlop: { B0OLD: 'x' } }, lists: { trusted: ['T'], blocked: [], notAi: [] }, settings: { sensitivity: 'strict' } });
  await b.call('slot'); eq(Object.keys(b.store).filter((k) => /^[ac]:/.test(k)).length, 0); eq(b.store.lists.trusted, ['T']); eq(b.store.settings.sensitivity, 'strict');
});
await atest('import keeps text only', async () => { const b = background(AGREED()); await b.call('listImport', { lists: { trusted: [' A ', 3, '', 'A'], blocked: 'x', other: ['y'] } }); eq(b.store.lists, { trusted: ['A'], blocked: [] }); });


console.log('background (review A2)');
const accused = [rv(1, 'AI generated.'), rv(1, 'Written by AI.'), rv(1, 'AI slop.')];
const scoreOn = (b) => (f) => b.call('score', { facts: { ...book, lowStarRead: true, ...f } });
await atest('F-05: neither a listed name nor a sibling settles a book before its page is read', async () => {
  const b = background({ ...AGREED(), 'a:amazon.in:q': { name: 'Q', seen: Date.now(), releases: RELEASES, readerSlop: {} } }, {}, { bundled: { version: 1, updated: '2026-12-01', authors: [{ name: 'Sam Example' }] } }); const s = scoreOn(b);
  eq((await s({ asin: 'B0GRAVEL01', author: 'Q', publisher: null, kindleNoPublisher: true, reviews: accused })).verdict, 'slop');
  eq((await s({ asin: 'B0A', author: 'Q', publisher: null, partial: 'one-star', reviews: [rv(1, 'Dull.')] })).verdict, 'pending'); eq((await s({ asin: 'B0A', author: 'Q', publisher: 'HarperCollins India' })).verdict, 'none');
  eq((await s({ asin: 'B0B', author: 'Q', publisher: null, kindleNoPublisher: true })).verdict, 'slop');
  eq((await b.call('scoreTiles', { tiles: [{ ...book, asin: 'B0C', author: 'Sam Example', depth: 'tile' }] })).B0C.verdict, 'pending'); eq((await s({ asin: 'B0C', author: 'Sam Example', publisher: 'HarperCollins India' })).verdict, 'none');
});
await atest('F-07: a clean check or Rescan takes the flag off the author again', async () => {
  const b = background(AGREED()); const s = scoreOn(b); const other = () => s({ asin: 'B0Z', author: 'Q' });
  await s({ asin: 'B0A', author: 'Q', reviews: accused }); eq((await other()).verdict, 'review'); await s({ asin: 'B0A', author: 'Q', reviews: [rv(5, 'Lovely.')] }); eq((await other()).verdict, 'none');
  await s({ asin: 'B0A', author: 'Q', reviews: accused }); await b.call('cacheDelete', { asin: 'B0A' }); eq((await other()).verdict, 'none');
});
await atest('F-07: nothing is recorded against "Various" or a publisher', async () => { const b = background(AGREED()); await scoreOn(b)({ asin: 'B0A', author: 'Various', reviews: accused }); eq(Object.keys(b.store).filter((k) => k.startsWith('a:')), []); });
await atest('F-07: limits and expiry hold when the background restarts all the time', async () => {
  const store = AGREED(); const clock = { t: 1.8e12 }; const n = 60;
  for (let w = 0; w < 200; w += 1) { const b = background(store, clock); clock.t += 6 * 3600e3; const s = scoreOn(b); for (let i = 0; i < 5; i += 1) await s({ asin: `B${w}x${i}`, author: `Writer ${w}` }); }
  const of = (p) => Object.entries(store).filter(([k]) => k.startsWith(p)).map(([, v]) => v); ok(of('c:').length <= n * 5 && of('c:').every((e) => clock.t - e.ts <= C.CACHE_TTL_MS + C.TIDY_EVERY_MS), `${of('c:').length} results`);
  clock.t += C.AUTHOR_TTL_MS; await scoreOn(background(store, clock))({ asin: 'B0LAST0000', author: 'Last' }); eq(of('a:').length, 1);
});
await atest('F-09: an unfinished check is not saved, and weaker evidence does not replace stronger', async () => {
  const b = background(AGREED()); const s = scoreOn(b); const got = async (asin) => (await b.call('getCached', { asins: [asin] }))[asin];
  await s({ asin: 'B0A', partial: 'one-star', reviews: [] }); eq(await got('B0A'), undefined);
  const early = await s({ asin: 'B0B', partial: 'one-star', reviews: accused }); eq([early.verdict, early.enough], ['pending', true]); eq(await got('B0B'), undefined);
  await s({ asin: 'B0B', reviews: accused }); eq((await got('B0B')).verdict, 'slop'); eq((await s({ asin: 'B0B', lowStarRead: false, reviews: [rv(5, 'Nice.')] })).verdict, 'slop'); eq((await s({ asin: 'B0B', reviews: [rv(5, 'Nice.')] })).verdict, 'none');
  b.store['c:amazon.in:B0B'].ts = 1; eq(await got('B0B'), undefined);
});
await atest('F-10: only the newer authors list is used', async () => {
  const b = background({ ...AGREED(), known: { fetchedAt: Date.now(), list: { version: 1, updated: '2027-01-15', authors: [] } } }, {}, { bundled: { version: 1, updated: '2026-12-01', authors: [{ name: 'Sam Example' }] } });
  eq((await scoreOn(b)({ asin: 'B0A', author: 'Sam Example' })).verdict, 'none');
});
await atest('F-13: consent and settings cannot be changed from a web page', async () => {
  const b = background({}, {}, { page: true }); eq(await b.call('giveConsent', { mode: 'always' }), 'no handler'); eq(await b.call('saveSettings', { patch: { sensitivity: 'strict' } }), 'no handler'); eq(b.store.consent, undefined);
  const c = background(AGREED(), {}, { page: true }); eq((await c.call('listAdd', { list: 'trusted', value: 'A' })).ok, true);
});
await atest('Undo takes back only what the same tab just added, while nothing else has changed', async () => {
  let tab = 1; const clock = { t: 5e12 }; const b = background({ ...AGREED(), lists: { trusted: ['X', 'Mara'], blocked: [] } }, clock, { page: true, tab: () => tab }); const L = () => b.store.lists;
  eq((await b.call('listUndo', { value: 'X' })).ok, false, 'nothing added yet');
  await b.call('listAdd', { list: 'blocked', value: 'Mara' }); eq(L(), { trusted: ['X'], blocked: ['Mara'] });
  eq((await b.call('listUndo', { value: 'X' })).ok, false, 'another name'); tab = 2; eq((await b.call('listUndo', { value: 'Mara' })).ok, false, 'another tab'); tab = 1;
  eq((await b.call('listUndo', { value: 'Mara' })).ok, true); eq(L(), { trusted: ['X', 'Mara'], blocked: [] }); eq((await b.call('listUndo', { value: 'Mara' })).ok, false, 'twice');
  await b.call('listAdd', { list: 'blocked', value: 'A' }); b.store.lists.trusted.push('B'); eq((await b.call('listUndo', { value: 'A' })).ok, false, 'lists changed since');
});
await atest('A3 F-12: Undo still works after Chrome has stopped and restarted the background', async () => {
  const store = AGREED(); const session = {}; await background(store, {}, { page: true, session }).call('listAdd', { list: 'blocked', value: 'C' });
  eq((await background(store, {}, { page: true, session }).call('listUndo', { value: 'C' })).ok, true); eq(store.lists.blocked, []);
});
await atest('A3 F-07: records expire with checking switched off', async () => {
  for (const how of ['startup', 'update', 'options', 'page']) {
    const clock = { t: 1.8e12 }; const store = AGREED(); const b = background(store, clock); for (let i = 0; i < 20; i += 1) await scoreOn(b)({ asin: `B0KEEP${i}`, author: 'Q' });
    await b.call('saveSettings', { patch: { marketplaces: { 'amazon.in': false } } }); clock.t += C.AUTHOR_TTL_MS + 1;
    const c = background(store, clock); if (how === 'startup') c.startup(); else if (how === 'update') await c.install('update'); else await c.call(how === 'options' ? 'cacheStats' : 'getConfig');
    if (how === 'options') eq((await c.call('cacheStats')).entries, 0); await c.call('getCached', { asins: [] }); // waits for the queue
    eq(Object.keys(store).filter((k) => /^[ac]:/.test(k)), [], how);
  }
});
await atest('A3 F-07: nothing is stored before the first choice', async () => { const b = background({}); await b.install('install'); b.startup(); await b.call('getConfig'); await b.call('cacheStats'); await new Promise((r) => setTimeout(r, 30)); eq(Object.keys(b.store), []); });
await atest('A3 F-11: the first-run page opens on install, and later only when the disclosure has changed', async () => {
  const store = {}; const n = []; for (const why of ['install', 'update', 'update']) { const b = background(store); await b.install(why); n.push(b.opened.length); } eq(n, [1, 0, 0]);
});
await atest('A3 F-02: a junk edition of a classic does not grey out editions by other publishers', async () => {
  const b = background(AGREED()); const T = ['Great Expectations', 'Hard Times', 'Bleak House', 'Oliver Twist', 'Little Dorrit', 'David Copperfield'];
  await b.call('recordTiles', { tiles: T.map((title, i) => ({ asin: `93500000${10 + i}`, author: 'Charles Dickens', title, pubDate: `2024-01-1${i}` })) });
  const s = (asin, title, publisher, reviews) => scoreOn(b)({ asin, title, author: 'Charles Dickens', publisher, pubDate: '2024-01-10', reviews });
  eq((await s('B0JUNKEDIT', 'Oliver Twist Annotated', 'Independently published', accused)).verdict, 'slop'); eq((await s('9350000010', T[0], 'Harbourline', [rv(5, 'A classic.')])).verdict, 'review'); eq((await s('9350000012', T[2], 'Penguin Classics', [rv(5, 'A classic.')])).verdict, 'none');
});
await atest('storage full: older results make room; with none to drop, the failure is reported', async () => {
  const old = Object.fromEntries([1, 2, 3, 4].map((i) => [`c:amazon.in:B0OLD${i}`, { ts: i }])); const b = background({ ...AGREED(), ...old, tidiedAt: Date.now() }, {}, { fails: (s) => Object.keys(s).filter((k) => k.startsWith('c:')).length > 3 });
  eq((await b.call('saveSettings', { patch: { hideMode: true } })).ok, true); ok(!b.store['c:amazon.in:B0OLD1'] && b.store['c:amazon.in:B0OLD4']);
  eq(await background(AGREED(), {}, { fails: () => true }).call('saveSettings', { patch: {} }), null);
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
})();
