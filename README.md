# hunney_bedjur's noBookSlop, v1.0.0

Browser extension that checks books on amazon.in for signs of AI generation. Books with strong signs are greyed out under an **AI Slop** notice. Uncertain ones get a yellow **Review first** bar. Every flag shows its reasons, and every verdict is an estimate, not proof.

Published by hunney_bedjur. Contact: talktohunney.bedjur@gmail.com. Privacy policy: https://hunney-bedjur.in/privacy/nobookslop. Not affiliated with or endorsed by Amazon.

## Install

| Browser | Steps |
|---|---|
| Chrome, Brave, Vivaldi, Edge, Opera | Open the browser's extensions page, turn on **Developer mode**, **Load unpacked**, pick `dist/chromium` |
| Firefox 140+ | `about:debugging#/runtime/this-firefox`, **Load Temporary Add-on**, pick `dist/firefox/manifest.json` |

A page opens on install and explains what noBookSlop reads, requests and keeps. Nothing is checked until you agree there: *Turn on and keep it on*, or *Turn on only when I ask*. Options switches between the two.

## Use

1. Search for books, or open a category page, a bestseller list or a book. Signed in, noBookSlop can also read each book's 1-star reviews.
2. **AI Slop**: greyed out. **Why?** shows the evidence; **Show anyway** restores the book.
3. **Review first**: yellow bar. Point at it for the top reasons.
4. On a book's page: **Not AI, trust this author**, **Block this author**, **Rescan**, **Report a wrong flag**. A blocked book is marked **Blocked by you**, which says nothing about AI. Trust and Block offer **Undo** for ten seconds; both lists are edited in **Options**.
5. The toolbar popup counts the marked books on the page and has the off switch. Sensitivity and when to check are in **Options**.

One request runs at a time in each tab, at least 0.8 s apart across all tabs and at most 450 in any hour. A robot check, HTTP 429 or HTTP 403 pauses checking for 30 minutes, or longer when Amazon says so. **Off** aborts the request in flight and removes every notice.

It reads amazon.in in English only. On a page in another language it checks nothing, and the popup says so.

noBookSlop does not run in private windows, on cart, checkout, payment, order or account pages, or on any other site.

## How a book is judged

| Family | Signals |
|---|---|
| A, reader reviews | Low-star reviews that say this book's text is AI-made (English, Hindi, romanised Hindi); low-star reviews describing repetition or filler; helpful votes; Amazon's "Customers say" summary |
| B, review pattern | 5-star reviews clustered after publication; high average from few ratings in a high-risk subject; generic 5-star reviews |
| C, listing text | Keyword-stuffed title; summary or workbook of another book; AI-style description |
| D, publisher and author | Independently published; five or more titles within 90 days, all after 30 Nov 2022, among the books you have seen; one of the publishers in `imprints.js` (counts against); published before 30 Nov 2022 (never AI Slop) |
| R, same author | Another book by the same author settled as AI Slop by its own readers. From another publisher it counts towards Review first only |
| K, known AI authors | Author on the list in `known-authors.json` (empty in this version; rules in `KNOWN-AUTHORS.md`) |

Default sensitivity is **Cautious**: Review first from a score of 2.5, AI Slop from 4.0 with evidence from at least two independent sources.

| Readers saying it is AI-made | Verdict |
|---|---|
| 3 or more | AI Slop, unless the book is dated before 30 Nov 2022 |
| 2, and the book is self-published | AI Slop at Balanced and Strict; Review first at Cautious |
| 1 | Review first, unless a listed publisher or an earlier date counts against it |
| 0, but the same author has a reader-flagged book | Review first; AI Slop if the publisher is the same too and the author's pace is fast. Self-published books count as one publisher |

A review counts only when a sentence in it says so about this book's text, as the reviewer's own view. Reviews of a book *about* AI, AI in the story, denials, doubts, other people's claims, narration, covers and translations do not count. A sentence that is unclear is left out. A reviewer who appears in the 1-star list and on the book's page counts once.

AI Slop does not need a reader who mentions AI: listing, publisher and pace can add up to it. Decided on 29 Dec 2026, with the wrong-flag rate still unmeasured.

A book whose date Amazon does not show cannot be protected by it.

Not checked: the text of the book, its cover, and the author's full catalogue.

## Build

Python 3.9+, standard library only.

```
python tools/build.py                          # dist/chromium and dist/firefox
python tools/build.py --zip --target chromium  # store package; refuses if anything a store needs is missing
python tools/check_private.py                  # account identifiers in project files; --deny FILE adds names to look for
```

Settings come from command-line flags, then environment variables (`NBS_REPO_URL`, `NBS_PRIVACY_URL`, `NBS_CONTACT_EMAIL`, `NBS_FIREFOX_ID`, `NBS_KNOWN_AUTHORS_URL`), then `config.json`. `config.example.json` documents every key. With `repo_url` set, wrong-flag reports open a draft GitHub issue and the authors list is downloaded once a day; the build then adds that host to the permissions. The same source always gives the same package, byte for byte.

`PRIVACY.md` is the policy. The build writes it into the extension; the page at `privacy_url` must hold the same text. When a change affects what users agreed to, raise `CONSENT_VERSION` in `src/shared/config.js`; everyone is then asked again.

## Tests

```
node tests/unit/run.js                                  # Node 18+
python tests/e2e/make_fixtures.py
python tools/build.py --target chromium --test-build    # opens the Shadow DOM for the tests; never ship it
python tests/e2e/run_e2e.py [--chrome PATH]             # needs: pip install playwright
python tests/e2e/run_regressions.py [--chrome PATH]
python tests/e2e/run_ui.py [--chrome PATH]              # interface, against DESIGN.md
python tests/e2e/make_store_shots.py --out DIR          # store screenshots on a demo shop
```

Books, authors and reviews in the tests are invented, and every amazon.in request is answered by the test.

| Item | Status |
|---|---|
| Unit tests | 85 pass |
| `run_e2e.py`, `run_regressions.py`, `run_ui.py` in Chrome 159 | Pass |
| Card recognition on saved amazon.in pages (search, category, bestseller, store front) | Checked December 2026 |
| Placement of notices on the live pages; a print book's page; Hindi phrase lists on real reviews | **UNVERIFIED** |
| Edge, Brave, Opera, Vivaldi (same build), Firefox | **UNVERIFIED** |
| Segoe UI widths on Windows, Windows contrast themes, 125 to 200 % scaling | **UNVERIFIED** (tested on Linux with Inter) |
| How often real books are wrongly flagged | **Not measured** |
| Invented review sentences, first run on 50 that the code had not been written for | 21 of 25 harmless ones ignored, 23 of 25 accusations recognised (v0.3.0: 16 and 22). Corrected since; the set is in `tests/fixtures/review_sentences.json` |

## Design

The interface follows the hunney_bedjur design system v3.2. `DESIGN.md` holds the decisions, the exceptions and the rules for changing it. Colours are in `src/shared/theme.js`.

## Layout

`src/` holds the extension: `shared/` (constants in `config.js`, colours in `theme.js`, text, signals, scoring, pacing), `data/` (weights, phrases, imprints, marketplaces), `content/` (selectors, extraction, in-page UI), `background/` (limits, saved results), `popup/`, `options/`, `onboarding/`, `pages/`. `tools/` builds and checks it.

MIT licence. It does not cover the hunney_bedjur name, the honey badger logo, the claw mark or the noBookSlop logo, in any form (`src/icons/*.png`, `src/icons/logo.svg`, `src/content/logo.js`, `src/shared/claw.js`). See the Exclusion section of `LICENSE`.
