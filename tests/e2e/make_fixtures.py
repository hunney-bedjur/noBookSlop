#!/usr/bin/env python3
"""
Writes synthetic amazon.in pages for the end-to-end test. They follow the page structure
documented in content/selectors.js, so they test noBookSlop's logic and UI against that
documented structure. They are NOT copies of real Amazon pages; replace them with pages saved
through the popup's Report a problem when a layout changes.

Usage: python tests/e2e/make_fixtures.py [--out DIR]   (default: tests/fixtures/synthetic)
"""
from __future__ import annotations

import argparse
import html
from pathlib import Path

DEFAULT_OUT = Path(__file__).resolve().parent.parent / "fixtures" / "synthetic"
LRM = "\u200f"  # Amazon puts bidi marks around detail-bullet separators
LTR = "\u200e"

BOOKS = [
    dict(asin="B0HERBEL01", title="Herbel Remedies for Beginners: The Ultimate Guide to Natural Healing, Herbal Medicine and Home Apothecary (2027 Edition)",
         author="Mara Ellison", fmt="Paperback", avg="4.6", count="14", crumb="Books › Health, Family & Personal Development › Alternative Medicine",
         publisher="Independently published (12 October 2026)", date="12 October 2026",
         desc="Unlock the secrets of nature's pharmacy! ✅ Embark on a journey through 300 time-tested remedies. ✅ Delve into the rich tapestry of herbal wisdom. ✅ Whether you're a beginner or an expert, this comprehensive guide will empower you. Navigate the landscape of natural healing with seamless, step-by-step instructions that unlock holistic wellness for your family and your home.",
         reviews=[(1, "ChatGPT nonsense", "This is clearly AI generated. It repeats the same advice on every page.", "12 people found this helpful", "1 November 2026"),
                  (2, "Filler", "Repetitive, no real information at all.", "", "3 November 2026"),
                  (5, "Great", "Loved it", "", "14 October 2026")]),
    dict(asin="B0KYOTO001", title="Kyoto in 7 Days: The Complete Guide for First-Time Visitors, Hidden Gems, Itineraries and Food (2027 Edition)",
         author="Jonah P. Hartwell", fmt="Kindle Edition", avg="4.1", count="9", crumb="Kindle Store › Kindle eBooks › Travel",
         publisher="Independently published (2 November 2026)", date="2 November 2026",
         desc="Embark on an unforgettable journey to Kyoto! Discover hidden gems nestled in bustling streets and vibrant markets. This comprehensive guide will help you navigate the city seamlessly. Unlock the secrets of ancient temples and elevate your trip with step-by-step itineraries. Whether you're a beginner or a seasoned traveller, this treasure trove of tips is your beacon.",
         reviews=[(2, "Not much here", "Very generic, lots of filler and no maps.", "", "10 November 2026"),
                  (4, "OK", "Decent overview for a first trip.", "", "12 November 2026")]),
    dict(asin="B0SALTROAD", title="The Salt Road", author="Anika Varde", fmt="Hardcover", avg="4.4", count="2,318",
         crumb="Books › Literature & Fiction", publisher="Harbourline Press (2 March 2023)", date="2 March 2023",
         desc="A family, a coastline and a secret that waited forty years. Varde writes with restraint and precision about the debts we inherit.",
         reviews=[(5, "Lovely", "Beautiful prose and a slow, rewarding ending.", "3 people found this helpful", "9 April 2023")]),
    dict(asin="B0QUIETSUM", title="Summary of The Quiet Engine: A Complete Workbook and Analysis of the Bestselling Book",
         author="QuickRead Summaries", fmt="Paperback", avg="3.2", count="41", crumb="Books › Business & Economics",
         publisher="Independently published (20 September 2026)", date="20 September 2026",
         desc="This workbook summarises the key ideas of the original book.",
         reviews=[(1, "AI junk", "Written by AI, avoid.", "5 people found this helpful", "1 October 2026"),
                  (1, "Not the real book", "AI generated summary with mistakes.", "", "2 October 2026"),
                  (2, "Meh", "Clearly made by AI, nothing original.", "", "4 October 2026")]),
    dict(asin="B0MONSOON1", title="Monsoon Ledger", author="Devika Moreshwar", fmt="Paperback", avg="4.5", count="312",
         crumb="Books › Literature & Fiction", publisher="Westland Books (5 June 2025)", date="5 June 2025",
         desc="Bombay, 1961. An accountant finds a second set of books, and a second life, in the flood records of a mill.",
         reviews=[(5, "Gripping", "Could not put it down.", "", "20 June 2025")]),
    dict(asin="9353450001", title="A Field Guide to the Birds of the Western Ghats", author="Neel Damle", fmt="Paperback", avg="4.7", count="586",
         crumb="Books › Sciences, Technology & Medicine", publisher="Pan Macmillan India (1 January 2018)", date="1 January 2018",
         desc="Over 500 species with range maps and field notes.", reviews=[]),
]
ROBOT_ASIN = "B0ROBOT001"
NON_BOOK_ASIN = "B0LAMP0001"


def esc(s: str) -> str:
    return html.escape(s, quote=True)


def nav(signed_in: bool) -> str:
    who = "Hello, Tester" if signed_in else "Hello, sign in"
    return f'<div id="nav-tools"><a id="nav-link-accountList"><span id="nav-link-accountList-nav-line-1">{who}</span></a></div>'


def stars_icon(n: int, cls: str) -> str:
    return f'<i data-hook="{cls}" class="a-icon a-icon-star a-star-{n}"><span class="a-icon-alt">{n}.0 out of 5 stars</span></i>'


def search_card(b: dict) -> str:
    return f'''
<div data-component-type="s-search-result" data-asin="{b["asin"]}" class="s-result-item">
  <div class="puis-card-container">
    <div class="s-image"><img class="s-image" alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></div>
    <div data-cy="title-recipe"><h2><a class="a-link-normal" href="/dp/{b["asin"]}"><span>{esc(b["title"])}</span></a></h2>
      <div class="a-row a-size-base a-color-secondary"><span>by {esc(b["author"])} | 1 January 2026</span></div></div>
    <div class="a-row"><span aria-label="{b["avg"]} out of 5 stars"><span class="a-icon-alt">{b["avg"]} out of 5 stars</span></span>
      <a aria-label="{b["count"]} ratings" href="#"><span class="s-underline-text">({b["count"]})</span></a></div>
    <div class="a-row"><a class="a-link-normal s-underline-text a-text-bold" href="/dp/{b["asin"]}">{b["fmt"]}</a></div>
    <div class="a-row"><span class="a-price"><span class="a-offscreen">₹399</span></span></div>
  </div>
</div>'''


def search_page(books: list[dict]) -> str:
    extra = [
        dict(asin=ROBOT_ASIN, title="Crystal Healing for Beginners", author="Test Robot", fmt="Paperback", avg="4.9", count="7"),
    ]
    lamp = f'''<div data-component-type="s-search-result" data-asin="{NON_BOOK_ASIN}"><h2><a href="/dp/{NON_BOOK_ASIN}"><span>Reading lamp with clip</span></a></h2></div>'''
    cards = "".join(search_card(b) for b in books + extra) + lamp
    return f'''<!DOCTYPE html><html lang="en-in"><head><meta charset="utf-8"><title>Amazon.in : herbal remedies book</title>
<style>body{{font-family:Arial,sans-serif;margin:0}} .s-main-slot{{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;padding:16px}}
.s-result-item{{border:1px solid #ddd;border-radius:6px;padding:12px;min-height:220px}} h2{{font-size:15px;margin:0 0 6px}} a{{color:#1F5C99}}</style></head>
<body><header style="background:#3B4652;color:#fff;padding:10px 16px">{nav(True)}</header>
<div class="s-main-slot s-result-list">{cards}</div></body></html>'''


def product_page(b: dict, signed_in: bool = True) -> str:
    reviews = "".join(f'''
<div data-hook="review" class="a-section review">
  <a data-hook="review-title" class="review-title">{stars_icon(r[0], "review-star-rating")}<span>{esc(r[1])}</span></a>
  <span data-hook="review-date" class="review-date">Reviewed in India on {r[4]}</span>
  <span data-hook="review-body" class="review-text"><span>{esc(r[2])}</span></span>
  <span data-hook="helpful-vote-statement">{r[3]}</span>
</div>''' for r in b["reviews"])
    return f'''<!DOCTYPE html><html lang="en-in"><head><meta charset="utf-8"><title>{esc(b["title"])} : Amazon.in: Books</title>
<style>body{{font-family:Arial,sans-serif;margin:0}} #dp{{display:grid;grid-template-columns:260px 1fr;gap:24px;padding:20px}}
#imgBlock{{width:240px;height:360px;background:#3E6B3A}} #productTitle{{font-size:22px;font-weight:normal}}</style></head>
<body><header style="background:#3B4652;color:#fff;padding:10px 16px">{nav(signed_in)}</header>
<div id="wayfinding-breadcrumbs_feature_div"><ul><li>{esc(b["crumb"])}</li></ul></div>
<div id="dp" class="book"><div id="leftCol"><div id="imgBlock"></div></div>
<div id="centerCol">
  <div id="booksTitle"><div id="titleSection"><h1><span id="productTitle">{esc(b["title"])}</span></h1>
    <span id="productSubtitle">{b["fmt"]} – {b["date"]}</span></div>
  <div id="bylineInfo"><span class="author"><a class="a-link-normal" href="/e/B0AUTHOR">{esc(b["author"])}</a> (Author)</span></div></div>
  <div id="averageCustomerReviews"><span id="acrPopover" title="{b["avg"]} out of 5 stars"><span class="a-icon-alt">{b["avg"]} out of 5 stars</span></span>
    <a id="acrCustomerReviewLink"><span id="acrCustomerReviewText">{b["count"]} ratings</span></a></div>
  <div id="bookDescription_feature_div"><div class="a-expander-content"><span>{esc(b["desc"])}</span></div></div>
  <input type="hidden" id="ASIN" name="ASIN" value="{b["asin"]}">
</div></div>
<div id="detailBullets_feature_div"><ul>
  <li><span class="a-list-item"><span class="a-text-bold">Publisher {LRM}:{LTR}</span> <span>{esc(b["publisher"])}</span></span></li>
  <li><span class="a-list-item"><span class="a-text-bold">Publication date {LRM}:{LTR}</span> <span>{b["date"]}</span></span></li>
  <li><span class="a-list-item"><span class="a-text-bold">Language {LRM}:{LTR}</span> <span>English</span></span></li>
</ul></div>
<div id="cm-cr-dp-review-list">{reviews}</div>
</body></html>'''


def kindle_page() -> str:
    """Kindle product page with no breadcrumb, subtitle, ISBN or book-details carousel: only the byline
    role and the page title mark it as a book. Its reviews say it is AI-made."""
    reviews = [(1, "AI written and reads like an endless inner monologue", "AI generated. No descriptions of the people, places or monsters.", "", "30 October 2026"),
               (1, "Imho. AI generated", "AI generated. That's my opinion.", "", "2 November 2026"),
               (1, "Reads like AI", "The phrasing reads like heavy application of AI.", "", "12 October 2026")]
    body = "".join(f'''<div data-hook="review"><a data-hook="review-title">{stars_icon(r[0], "review-star-rating")}<span>{esc(r[1])}</span></a>
<span data-hook="review-date">Reviewed in the United States on {r[4]}</span><span data-hook="review-body"><span>{esc(r[2])}</span></span></div>''' for r in reviews)
    return f'''<!DOCTYPE html><html><head><meta charset="utf-8"><title>Test Kindle Novel eBook : Test Author: Amazon.in: Kindle Store</title></head>
<body>{nav(True)}<div id="centerCol"><div id="titleSection"><span id="productTitle">Test Kindle Novel: A LitRPG Progression Fantasy</span></div>
<div id="bylineInfo"><span class="author"><a href="#">Test Author</a> (Author)</span></div>
<span id="acrPopover" title="4.3 out of 5 stars"></span><span id="acrCustomerReviewText">639 ratings</span></div>
<div id="cm-cr-global-review-list">{body}</div></body></html>'''


def one_star_page(reviews: list[tuple]) -> str:
    """Review list filtered to 1-star reviews (/product-reviews/ASIN/?filterByStar=one_star)."""
    body = "".join(f'''<li><div data-hook="review"><a data-hook="review-title">{stars_icon(1, "review-star-rating")}<span>{esc(r[0])}</span></a>
<span data-hook="review-date">Reviewed in India on {r[2]}</span><span data-hook="review-body"><span>{esc(r[1])}</span></span></div></li>''' for r in reviews)
    return f'''<!DOCTYPE html><html><head><meta charset="utf-8"><title>Amazon.in:Customer reviews</title></head>
<body>{nav(True)}<ul id="cm_cr-review_list">{body}</ul></body></html>'''


ONE_STAR = {
    # Settles the search tile without a product-page request.
    "B0QUIETSUM": [("AI junk", "Written by AI, avoid.", "1 October 2026"), ("Not real", "AI generated summary.", "2 October 2026"),
                   ("Fake", "Reads like AI, nothing original.", "4 October 2026")],
    # Product page shows Review first from featured reviews, then AI Slop once 1-star reviews are read.
    "B0UPGRADE1": [("Avoid", "This is AI generated slop.", "5 December 2026"), ("AI", "Written by AI. Repeats itself.", "6 December 2026"),
                   ("Waste", "Reads like ChatGPT wrote it. AI slop.", "7 December 2026")],
}


def robot_page() -> str:
    return '''<!DOCTYPE html><html><head><title>Amazon.in</title></head><body>
<h4>Enter the characters you see below</h4><p>Sorry, we just need to make sure you're not a robot.</p>
<form method="get" action="/errors/validateCaptcha"><input name="field-keywords"></form></body></html>'''


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--out", type=Path, default=DEFAULT_OUT)
    a = p.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    (a.out / "search.html").write_text(search_page(BOOKS), encoding="utf-8")
    for b in BOOKS:
        (a.out / f"dp_{b['asin']}.html").write_text(product_page(b), encoding="utf-8")
    (a.out / f"dp_{BOOKS[0]['asin']}_signedout.html").write_text(product_page(BOOKS[0], signed_in=False), encoding="utf-8")
    (a.out / f"dp_{ROBOT_ASIN}.html").write_text(robot_page(), encoding="utf-8")
    (a.out / "dp_B0KINDLE01.html").write_text(kindle_page(), encoding="utf-8")
    upgrade = dict(BOOKS[1], asin="B0UPGRADE1")  # Kyoto listing: Review first on its own
    (a.out / "dp_B0UPGRADE1.html").write_text(product_page(upgrade), encoding="utf-8")
    for asin, reviews in ONE_STAR.items():
        (a.out / f"onestar_{asin}.html").write_text(one_star_page(reviews), encoding="utf-8")
    print(f"wrote fixtures to {a.out}")


if __name__ == "__main__":
    main()
