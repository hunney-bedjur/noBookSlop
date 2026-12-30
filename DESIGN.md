# noBookSlop: design record

**Standard:** hunney_bedjur Desktop UI Design System v3.2, second draft (2026-12-29). This file holds what is particular to noBookSlop.
**Applies from:** v0.3.0; v0.3.1 adds the language message and names the book in every button; v1.0.0 adds the noBookSlop logo

## 1. Direction

| Field | Decision |
|---|---|
| Product | Marks books on amazon.in that show signs of AI generation, and says why |
| User | Somebody choosing a book, whose attention belongs to the book |
| Focal object | On the page: the marked book. Popup: this page. Evidence panel: the reasons |
| Principle | Nothing important happens away from its book. The notice, the reasons and the way to overrule them sit on the book |
| Boldness spent on | The notice. Everything else is quiet |
| Accent budget | Crown fill: band and one main button. Crimson: band rule, the pen stroke in the logo, claw mark, selection, focus, and exception E1. Claw Red: the AI Slop tag in the evidence panel |

## 2. Surfaces

| Surface | Band | Margins | Filled buttons |
|---|---|---|---|
| Options, first run, privacy policy | 56 px | 40 px top, centred column of 560 or 800 px | First run 1; Options 0, because changes save at once |
| Popup, 380 px | 48 px (v3.2 §8.2, narrow surface) | 24 px | 0 or 1 |
| Evidence panel, 480 px | 48 px | 24 px | 0 |
| Notice in a search result, or over a small card | none | 16 or 8 px | 0 |
| Notice on a book's page | none | 24 px | 1; Blocked by you 0 |

### Logo and brand marks

| Mark | Stands for | Where | File |
|---|---|---|---|
| Struck-out name | noBookSlop | The band of every page, 32 px high; 28 px in the popup and the evidence panel, which has no other title | `src/icons/logo.svg`, `src/content/logo.js` |
| Struck-out page | noBookSlop | Toolbar and store icon | `src/icons/icon-*.png` |
| Badger | hunney_bedjur, the publisher | Beside the publisher's name and address: first run and Options, nowhere else | `src/icons/publisher.png` |
| Claw mark | hunney_bedjur | The dark notice on a greyed-out book: AI Slop and Blocked by you | `src/shared/claw.js` |

The 16 and 32 px icons are drawn separately: heavier letter and stroke, no folded corner, and at 16 px a straight stroke. The delete loop is never used alone, because at small sizes it reads as an awareness ribbon. `run_ui.py` checks where each mark stands.

## 3. Status

| Verdict | Family | Shown as |
|---|---|---|
| AI Slop | Fault | Dark notice; filled tag in the evidence panel; fault-coloured words in the popup |
| Review first | Attention | Yellow bar (E2); attention-coloured words elsewhere |
| Known AI Author | own colour | Crimson notice and tag (E1) |
| Blocked by you | Wait | Dark notice that makes no claim about AI |
| No signs found | Wait | Nothing on the page; one line in the popup |

## 4. Exceptions to v3.2

| # | Exception | Reason |
|---|---|---|
| E1 | Crimson fill on the Known AI Author notice, although crimson otherwise never shows a state | Decided 2026-12-21: the two kinds of flag must differ at a glance. The claw mark is left out there, because crimson does not show on crimson |
| E2 | Yellow `#FFE066` bar, square corners | Decided 2026-12-21: prominent yellow. Square, because Amazon's buy buttons are rounded and yellow |
| E3 | The signed-in chip is text, and is left out when the title says the same | No page of Options belongs to it, and the Options button is beside it |
| E4 | No progress bar or estimate while books are checked | The number of books grows as the page is scrolled, so an estimate would be invented. The popup counts what is done, under way and still to come |
| E5 | The evidence panel has no Offline or Permission state | It opens only from a finished verdict. The popup carries those states |

## 5. The seven states

| State | Popup |
|---|---|
| Loading | Checking the books on this page. 4 with no signs found, 3 being checked, 12 more when you scroll to them. |
| Empty | No books found on this page |
| Partial | 3 books marked. 17 with no signs found, 2 could not be checked. |
| Success | No book marked on this page. 16 with no signs found. |
| Error | This page could not be read. Amazon changed the page layout. |
| Offline | Paused until 14:32. Amazon is not answering right now. |
| Permission denied | noBookSlop can't read amazon.in |

Besides these, a page in another language than English: *This page is not in English*, with what to change.

## 6. Rules for changing the interface

- Colours come from `src/shared/theme.js`. `src/pages/ui.css` repeats them for pages without scripts. A unit test fails on any other hex value.
- Use what is there: `band`, `diag`, `switchButton`, `segmented` in `src/pages/common.js`; `.btn`, `.btn.primary`, `.link` everywhere. Do not write second versions.
- Load the claw mark from `src/shared/claw.js`. Never redraw it, and keep each mark to the places in section 2.
- One job per screen. Space before lines, lines before boxes. No outlines around panels, no box in a box, no coloured edges, no shadow.
- One filled button at most, one or two outlined, the rest underlined.
- Name the book in a button's accessible name (`named()` in `ui.js`), beginning with the visible words.
- No spinner while checking is paused.
- Say each fact once. Marked books are listed; everything else is one line.
- Every control works, is absent, or says why not. Success is shown after the stored result is known.
- Undo where it can be undone. Ask first where it cannot, with the focus on the safe answer.
- Sentence case. No middle dots, arrows, emoji, symbols typed as text, or notes about how the interface was built.
- The first-run text must say what `PRIVACY.md` says. Raise `CONSENT_VERSION` when what users agree to changes.
- Run `tests/unit/run.js`, `run_e2e.py`, `run_regressions.py` and `run_ui.py`, then look at every screen (`run_ui.py --shots DIR`).

## 7. Not proven

Segoe UI Variable widths, Windows contrast themes, 125 to 200 % scaling, screen readers, live amazon.in pages, and browsers other than Chrome. The tests ran in Chrome 159 on Linux with Inter in place of Segoe UI.
