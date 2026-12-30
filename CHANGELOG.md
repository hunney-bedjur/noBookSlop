# Changelog

## v1.0.0 — 30 Dec 2026

First production release. It is v0.3.1 with its own logo. How books are judged, what is read, requested, kept or sent, the permissions, `PRIVACY.md`, `CONSENT_VERSION`, the weights (w0.5) and saved results are unchanged, so nobody is asked again.

- **Added: the noBookSlop logo**, the name with "Slop" struck out in red pen. It stands in the band of the popup, the evidence panel, Options, the first-run page and the privacy page. A struck-out page is the toolbar and store icon; the 16 and 32 px sizes are drawn for their size.
- **Changed: the hunney_bedjur marks.** The badger stands only beside the publisher's name and address, on the first-run page and in Options. The claw mark stands only on the dark notice of a greyed-out book.
- **Added:** the publisher and the contact address on the first-run page.
- **Changed:** `LICENSE` also excludes the noBookSlop logo from the MIT grant.
- **Changed:** the script that runs on amazon.in carries the logo in place of the badger picture.
- **Removed:** a first name in a code comment and in the documents, and a real city in a test page.
- **Tests:** `run_ui.py` checks where each mark stands.

## v0.3.1 — 29 Dec 2026

Fixes from adversarial review A3: 13 of its 14 findings. Weights w0.5; saved results and author records are dropped once, lists and settings are kept. Permissions, `PRIVACY.md` and `CONSENT_VERSION` are unchanged: nothing new is read, sent or kept.

- **Fixed (A3 F-01): reviews that accuse nobody.** "Written by AI researchers", "a rant about AI slop", "the blurb is AI generated" and "I thought it was written by AI" no longer count. The words on both sides of a phrase now decide. More real accusations are recognised, such as "ChatGPT wrote this" and "100% AI".
- **Fixed (F-02): one junk edition flagged every book under the same author name.** The same-author rule now needs the same publisher for AI Slop and otherwise asks for a review at most. Pace counts releases after 30 Nov 2022 only.
- **Changed (F-03): a book dated before 30 Nov 2022 is never AI Slop**, however many readers say it. The book's page is therefore always read before a verdict, which costs one more request for books that their 1-star reviews used to settle. Three readers still outvote a listed publisher.
- **Fixed (F-04): one reviewer could count twice**, once in the 1-star list and once on the book's page. Reviews are matched by Amazon's review id, otherwise by text, stars and date.
- **Fixed (F-05): 176 more publishers and imprints** get the credit that a known publisher gives.
- **Not changed (F-06): AI Slop without a reader who mentions AI** stays possible, as decided.
- **Fixed (F-07): records outlived their period when noBookSlop was off.** Expired ones are now also deleted when the browser starts, after an update, when Options opens and when an amazon.in page loads.
- **Fixed (F-08): amazon.in in other languages** gave wrong results. Such pages are left alone and the popup says why. English pages under `/-/en/` are checked. *Save this page* removes the name from a greeting in any language.
- **Fixed (F-09): spinners during a pause**, on the page that met the check, on other open pages and on pages opened later. Rescan says that checking is paused.
- **Fixed (F-10):** "never repetitive" and "does not feel AI-generated" no longer count against a book.
- **Fixed (F-11):** the first-run page no longer reopens at every update for people who chose *Not now*.
- **Fixed (F-12):** Undo works for as long as its notice is shown, also after Chrome has restarted the background.
- **Fixed (F-13):** each button's accessible name includes the book.
- **Fixed (F-14):** cards that Amazon removes from the page are let go.
- **Tests:** 85 unit tests, `tests/fixtures/review_sentences.json`, and a review A3 part in `run_regressions.py`.

## v0.3.0 — 29 Dec 2026

The interface is rebuilt on the hunney_bedjur design system v3.2. How books are judged, what is read, requested, kept or sent, the permissions, the weights (w0.4) and saved results are unchanged, so nobody is asked to agree again.

- **Popup.** One job: this page. It lists the marked books, says everything else in one line and follows the page while it is open. Books further down that have not been requested yet are counted as "more when you scroll", no longer as "being checked". Sensitivity and when to check moved to Options. Diagnostics became *Report a problem with this page*; the list of page selectors is now only in the copied report.
- **Notices.** No coloured edges or outlines. *Why?* and *Show anyway* are underlined text. The Review first bar loses its black stripe and stays square and yellow. Known AI Author stays crimson.
- **Book page.** One filled button (*See full evidence*), one outlined (*Not AI, trust this author*), the rest underlined. Reasons are plain text without source tags.
- **Evidence panel.** Families are separated by space instead of boxes, and internal signal codes are left out. The answer to *Report a wrong flag* appears below the buttons; it used to replace the button's label.
- **Added: Undo** after Trust and Block, and after Remove in Options. A page can take back only the name the same tab has just added, within a minute and while the lists are otherwise unchanged. The confirmation stays 10 seconds, longer while it is pointed at or focused.
- **Changed: Clear saved results asks first**, because it cannot be undone.
- **First-run page.** The same facts in five short groups with one main button. After the choice it says that noBookSlop is on, and offers the other way of checking.
- **Accessibility.** The choices in Options move with the arrow keys. Focus follows when a control disappears. Three contrasts below 3:1 are fixed: the amber dot (2.03), the edge of a hovered control (2.99) and the focus ring on the evidence panel's band (2.84). Shapes that would vanish in a Windows contrast theme have system colours.
- **Brand.** The band shows the full badger figure at 40 px. The claw mark is unchanged.
- **Tests:** 73 unit tests, which now compute the contrast of every colour pair and refuse a colour outside `shared/theme.js`. New `run_ui.py`: 16 popup states, keyboard, Undo, and an audit of the rendered styles. New `make_store_shots.py`.

## v0.2.0 — 29 Dec 2026

Fixes from adversarial review A2, and everything the Chrome Web Store asks of the package. Weights w0.4; saved results are dropped once, lists and settings are kept. The first-run page asks for agreement again, because it now says more.

- **Fixed (A2 F-01): reviews that accuse nobody flagged books.** Three readers of a book about AI, or of a novel with an AI in it, could turn it into AI Slop. A review now counts only when a sentence says it of this book, as the reviewer's own view.
- **Fixed (F-02): the plainest accusations were ignored.** "Do not buy, AI generated" was read as a denial. "A.I." and typographic hyphens are recognised.
- **Fixed (F-03): a card that Amazon uses again for another book** kept or received the notice of the book before it.
- **Changed (F-04): blocked books say "Blocked by you"**, not "strong signs this book was generated by AI".
- **Fixed (F-05): no verdict on an author before the book's page is read.** A listed name or a flagged sibling no longer settles a book until its publisher and date are known. Books by listed authors now cost one request.
- **Fixed (F-06, F-07): author records.** Formats of one title are one release; "Various" and publishers are not authors; a clean recheck or Rescan removes the flag; records expire after 90 days. Limits hold even when Chrome restarts the background often.
- **Fixed (F-08): an imprint must be the whole publisher name.** "Crown Success Books" is not Crown.
- **Fixed (F-09): unfinished checks were saved as "No signs found".** They are not saved, and weaker evidence no longer replaces stronger. The popup counts books that could not be checked.
- **Fixed (F-10): an author taken off the public list** stayed flagged by the copy in the extension.
- **Fixed (F-11): Hide flagged books and Show anyway** survive, and follow, a change of settings.
- **Changed (F-12): does not run in private windows.** What was browsed there used to be kept with everything else.
- **Fixed (F-13, F-14):** consent and settings are accepted only from the extension's own pages; a choice that could not be stored is reported instead of shown as done.
- **Changed (F-15): fewer permissions.** `unlimitedStorage` and review pages are gone.
- **Changed (F-16): `build.py --zip`** refuses without a privacy URL and contact address or with leftover files, and always gives the same package for the same source.
- **Changed (F-17): invented books and authors** in every test.
- **Changed (F-18, F-23): text.** The first-run page says what is kept, for how long, and that choosing an option is agreeing; it has a *Not now* button. Reports go to the contact address while there is no public issue tracker. Roadmap notes are gone.
- **Fixed (F-19 to F-21):** focus returns after the evidence panel; Trust and Block confirm visibly; pages that never stop changing are read.
- **Changed: the claw mark** is the jagged claw slash in every place that showed three bars, at 20 × 16 px. It is left out on the crimson Known AI Author band, where crimson does not show. `LICENSE` excludes the mark, the logo and the name.
- **Removed (F-22):** unused selectors, fields and the "Not AI" list that nothing could fill.
- **Tests:** 70 unit tests; `run_regressions.py` covers review A2.

## v0.1.8 — 28 Dec 2026

- **Fixed (F-16): "Extension context invalidated".** When the extension was updated or reloaded, an Amazon tab that was already open kept calling a background that no longer answered it. Chrome recorded an error, and spinners stayed on the page. The old tab now notices within about two seconds, removes its notices, stops its requests and stays silent. Reload the tab to check it again.
- **Fixed:** a message lost while Chrome restarts the background is sent once more. If a trust or block choice still cannot be saved, the panel says so.
- **Changed:** the Privacy links open https://hunney-bedjur.in/privacy/nobookslop, set in `config.json`. `PRIVACY.md` gives the contact e-mail address.
- **Tests:** `run_regressions.py` reloads the extension with tabs open and requires an empty error list.

## v0.1.7 — 28 Dec 2026

From three saved amazon.in pages on which v0.1.6 checked nothing.

- **Added: a choice of when to check.** The first-run page offers *Turn on and keep it on* or *Turn on only when I ask*. The second checks a page only after **Check this page** in the popup, until the page is left or reloaded. The popup and Options switch between them.
- **Added: category pages** (`/s?rh=...`, `/b?node=...`). Reads the shelves (Best sellers, Top rated, Hot new releases and so on) and the book grid, sponsored books included. Shelf books show no author or format there, so shelves are read only in a Books or Kindle category, or for a book with an ISBN.
- **Added: bestseller and new-release lists** (`/gp/bestsellers/...`). Title, author, format and rating come from the card, so your lists and the known authors list apply without a request.
- **Fixed (F-18): the popup forgot the page** when Chrome stopped the idle background, and v0.1.6 then said "Nothing is being checked on this page". The popup now asks the page itself.
- **Fixed: Save this page erased long product links**, which made saved pages less useful. Product links are kept as `/dp/ASIN`; ids of single page views are now removed.
- **Changed:** Diagnostics marks a book layout as missing only when the page has none that noBookSlop knows.
- **Tests:** 56 unit tests; `run_regressions.py` covers the new layouts and both ways of running.

## v0.1.6 — 28 Dec 2026

Fixes from adversarial review A1 (F-01 to F-08), with F-14 and F-19, which the new privacy policy depends on.

- **Fixed (F-01): Amazon's own footer was counted against the book.** The line "AI Generated from the text of customer reviews" and the review excerpts under it are no longer read as part of the summary.
- **Fixed (F-02): any mention of AI counted as an accusation.** A review counts only at 3 stars or fewer, and only when a sentence accuses the text. Denials (English, Hindi, romanised Hindi), stories about an AI, and complaints about narration or covers are skipped. The words "an AI", "artificial intelligence", "chatbot" and a bare "ChatGPT" are no longer matched.
- **Fixed (F-03): "readers alone decide" did not count readers.** It now needs three separate readers at every sensitivity. Helpful votes add at most 1.0 and complaints about filler at most 1.0. "Bekar" (bad) is no longer a symptom.
- **Fixed (F-04): Off did not stop checking.** Off aborts the request in flight, empties the queue and clears the page. The background also refuses requests while off. On resumes without reloading the page.
- **Added (F-05): consent.** Nothing is read, requested or downloaded until the user presses Turn on noBookSlop on the first-run page, which now says what is requested in the background. `PRIVACY.md` is the single source of the policy. Switching the known authors list off now also stops its download.
- **Fixed (F-06): saved pages held account identifiers.** Save this page removes them, `make_real_fixture.py` uses the same cleaner, and `build.py --zip` refuses to build while a project file holds any. `.gitignore` is back. The real-page fixtures and the screenshots of real pages are no longer in the release.
- **Fixed (F-07): HTTP 429 and 403 sped the queue up.** Both pause at once and follow Retry-After up to 6 hours. Three other refusals in a row also pause.
- **Fixed (F-08): storage updates raced.** Changes run one at a time in the background. The popup and options pages send their changes there.
- **Fixed (F-14):** no longer runs on cart, checkout, payment, order, account or sign-in pages, or on the home page.
- **Fixed (F-19):** the hourly cap holds over any 60 minutes, and a clock set back no longer stalls checking.
- **Changed:** weights w0.3. Saved results and author records from earlier versions are dropped once; lists and settings are kept.
- **Tests:** 21 new unit tests, new `run_regressions.py`. `run_e2e.py` closes its tabs between sections, which ends its random failure (F-28).
- **Still open:** F-09 to F-13, F-15 to F-18, F-20 to F-27.

## v0.1.5 — 21 Dec 2026

Faster checking, and the known AI authors list.

- **Changed: adaptive pacing.** Requests start one every 0.8 s (was 1.5 s), 3 at once (was 2). A reply slower than 4 s, or a 5xx, doubles the gap up to 4 s; 10 normal replies in a row shrink it by 0.1 s. One 503 now slows down instead of pausing; two within 5 minutes pause for 30 minutes, as does a robot check. Hourly cap 450 (was 300). Logic in `src/shared/pacing.js`.
- **Changed: viewing order.** Books on screen are checked first, then books up to 1,200 px below, then the next 4 cards in each carousel the user is looking at.
- **Changed: saved results.** AI Slop and Known AI Author verdicts are kept for 60 days, others for 14.
- **Added: known AI authors list.** `known-authors.json` in the repository (rules in `KNOWN-AUTHORS.md`), bundled at build and downloaded once a day when `repo_url` or `known_authors_url` is set. Books by a listed author get a crimson **Known AI Author** band and are greyed out without any Amazon request. On store cards the author is learned from the first review-page request, which then settles it. Ignored for books dated before 30 Nov 2022 or from a traditional imprint (likely a namesake); trusting an author overrides it; Options has an on/off switch and the list's status. The bundled list is empty.
- **Added:** trusted and blocked authors are applied to search tiles without a request.
- **Privacy:** the policy now discloses the daily list download.
- **Tests:** unit 34 (pacing, list matching, list verdict); end-to-end adds the known-author search, product banner and switch-off.

## v0.1.4 — 21 Dec 2026

From a saved Books store front (`/amz-books/store`), where noBookSlop did nothing.

- **Added: store front and carousels (NBS-10).** The 2026 store front draws each book as a `bds-unified-book-faceout` web component with its content in a shadow root, so it has no `/dp/` links and no readable title or author. noBookSlop now reads the ASIN and format from the card's attributes (`data-csa-c-item-id`, `data-csa-c-binding`), skips non-book formats such as Product Bundle, and checks each card as it scrolls into view, 1-star reviews first, as on search pages. Title and author come from the review page's JSON.
- **Added: compact notice.** Store cards are small, so AI Slop shows as a short dark band over the top of the card ("AI Slop · Why? · Show") and Review first as a short yellow bar. The card itself is greyed. A book that appears in several carousels is checked once and marked in every carousel.
- **Changed:** page types `/amz-books/`, `/gp/bestsellers/`, `/gp/new-releases/` and `/kindle-dbs/` are treated as store pages. The popup reports them as "store". Carousel cards on other pages (for example a book's own page) are not checked yet.
- **Tests:** the saved store front is now a fixture (personal details removed). End-to-end: a book shown in two carousels is greyed in both, a clean book passes, the bundle is never requested.

## v0.1.3 — 21 Dec 2026

From a live test: the reported book flagged, but the reported book 2 to 7 and the reported book Origins passed, and a book whose 2-star review called it AI slop passed.

- **Added: author pace (D1).** Every search tile shows author and release date. noBookSlop keeps each author's releases and finds the busiest 90 days: 5 or more releases count as a fast pace (+1.0), 10 or more as very fast (+1.5). No extra requests. one author: 7 books between 26 Aug and 20 Nov 2026.
- **Added: same author (R1, NBS-8).** A book settled as AI Slop by its own readers is recorded against its author. That author's other books are at least Review first, and AI Slop when the author's pace is fast or one of their own readers says it is AI-written. Books flagged this way are not recorded in turn, so one flag cannot cascade through a catalogue. A traditional publisher or a pre-ChatGPT date still blocks it.
- **Changed: reader rules (NBS-9).** One reader saying a book is AI-made now gives Review first. Two readers on a self-published book give AI Slop at Balanced and Strict, Review first at Cautious. Three or more decide AI Slop at every setting, as before.
- **Added: 2-star reviews.** After the 1-star list, the 2-star list is read when the book has 2-star ratings (from the review page's rating breakdown) and is not yet settled.
- **Changed:** weights w0.2, so earlier saved results are re-checked. Clear saved results also clears the author records.
- **Tests:** a saved search page is now a fixture; all eight books of the flagged author come out AI Slop, the two by other authors do not.

## v0.1.2 — 21 Dec 2026

Fixes from the tester's diagnostic report and the saved the reported book pages (amazon.in, Brave).

- **Fixed (NBS-5):** the 1-star review list returned 0 reviews for every book. Amazon's 2026 review page sends its reviews as JSON in `script#arp-bootstrap` and draws the list with JavaScript, which a fetch never runs. Reviews are now read from that JSON, with the drawn list and the older layout as fallbacks.
- **Fixed (NBS-6):** product-page reviews were read without their text. The 2026 layout uses `data-hook="reviewTitle"` and `reviewRichContentContainer`; both are now read, the older hooks kept as fallbacks.
- **Fixed (NBS-7):** publisher was never found on KDP Kindle books, because amazon.in lists none for them. A Kindle edition with book details but no publisher now counts as signal D3 (self-published) instead of "publisher not found".
- **Added:** `tools/make_real_fixture.py` (saved page to test fixture, personal details removed) and `tests/e2e/run_real.py` (extractors on real pages). the reported book: 9 one-star reviews read, 7 say it is AI-written, AI Slop at Cautious from 1-star reviews alone.

## v0.1.1 — 21 Dec 2026

Patch after the first test on amazon.in (Brave).

- **Fixed (NBS-1):** Diagnostics > Save this page reported "saved" but nothing was saved. Brave blocks downloads started from a page without a click on that page. The popup now does the download.
- **Fixed (NBS-2):** Kindle product pages could be missed as books (no ISBN, different header). Book detection now accepts any of seven cues: breadcrumb, book-details carousel, subtitle, format swatches, "(Author)" in the byline, detail rows (ISBN, print length, file size), page title.
- **Fixed (NBS-3):** Three readers saying a book is AI-made now decide AI Slop at Cautious too, as spec §4.3 states. Cautious no longer raises that bar; Strict can lower it.
- **Added: 1-star reviews first.** When signed in, each book's 1-star review list (most helpful first) is read before its product page. If three or more readers there say outright it is AI-made, the book is AI Slop and its product page is not fetched (one request instead of two). Otherwise the product page is read and the 1-star reviews are scored first. On a book's own page the 1-star list is read after the featured reviews and can upgrade the verdict. Signed out: skipped. Options > Read 1-star reviews first turns it off. This brings forward signal A5 from v0.2.0.
- **Fixed (NBS-4):** the book being checked when an Amazon check paused everything kept its spinner.
- **Added:** reader phrases "reads like AI", "AI wrote", "heavy use of AI", "AI-assisted" and similar.
- **Added:** Diagnostics > Copy diagnostic report: page type, which page parts were found, and for each book the HTTP status, book cue, reviews read, signals and verdict. No account details or review text.
- **Added:** the popup says when a page type is not checked yet (store fronts, bestseller lists, carousels).

## v0.1.0 — 21 Dec 2026

First test release, unpacked only. Implements design spec D3 release plan row v0.1.0.

- amazon.in marketplace profile; amazon.com profile present but disabled.
- Search pages: book tiles detected, product pages read through one queue across all tabs (1 request per 1.5 s, 2 in flight, 300 per hour), viewport first.
- Product pages: read from the live page, no extra request.
- Signals: A1, A2, A4 (featured reviews, "Customers say"), B1, B2, B3, C1, C2, C3, C5 prior, D3, D4, D5, H lists.
- Scoring with family caps, two-source rule for AI Slop, D4/D5 caps, Cautious / Balanced / Strict.
- UI: AI Slop band with Show anyway, yellow Review-first bar with tooltip, product banner, evidence panel with focus trap and Esc, toolbar popup (five states, counts, diagnostics), options, first-run page, bundled privacy page.
- Pause for 30 min after a robot check, sign-in redirect or HTTP 503; waiting tiles show nothing while paused.
- 14-day verdict cache, re-scored on sensitivity or list changes without refetching.
- Diagnostics: selector self-test and "Save this page for testing".
- Build script for Chromium and Firefox from one source tree; unit and end-to-end tests.

Changes from the D3 mockup, as agreed: sentence-case labels, no ✕ on the AI Slop band, "No signs found" for Clear.
