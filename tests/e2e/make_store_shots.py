#!/usr/bin/env python3
"""
Chrome Web Store screenshots (1280 x 800) of the real extension on a demo shop. Shop, books, authors and reviews are
invented, so no real author is shown as AI Slop and no Amazon branding is used.

Build first: python tools/build.py --target chromium --test-build
Usage: python tests/e2e/make_store_shots.py --out DIR [--chrome PATH]      needs: playwright, pillow
"""
from __future__ import annotations

import argparse
import html
import json
import re
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

from run_regressions import ORIGIN, Browser
from run_ui import FAKE

SIZE = {"width": 1280, "height": 800}
AI = [(1, "ChatGPT nonsense", "This is clearly AI generated. The same advice on every page."), (1, "AI slop", "AI slop. Do not buy."), (1, "Written by AI", "Written by AI, and nobody read it afterwards.")]
OK = [(1, "Late", "Arrived late.")]
# asin, title, author, format, publisher, date, rating, count, price, cover colours, 1-star reviews
BOOKS = [
    ("B0DEMO0001", "Herbal Remedies for Beginners: The Ultimate Guide to Natural Healing (2027 Edition)", "Mara Ellison", "Paperback", "Independently published", "12 October 2026", "4.6", "14", "399", "#5B7F57 #DDE6CF", AI),
    ("B0DEMO0002", "Plants of the Monsoon Hills", "Devika Moreshwar", "Hardcover", "Harbourline Press", "4 June 2019", "4.5", "312", "850", "#1F4E4A #E9D9A8", OK),
    ("B0DEMO0003", "The Kitchen Garden Year", "Neel Damle", "Paperback", "Harbourline Press", "2 March 2021", "4.7", "586", "499", "#B4552D #F3E3CB", OK),
    ("B0DEMO0004", "Healing Teas in 7 Days: The Complete Step-by-Step Guide", "Jonah P. Hartwell", "Kindle Edition", "Independently published", "2 November 2026", "4.1", "9", "149", "#8C6A9E #EFE6F3", AI[:1]),
    ("B0DEMO0005", "A Field Guide to Kitchen Spices", "Anika Varde", "Paperback", "Two Rivers Books", "9 January 2018", "4.4", "2318", "350", "#A33B2E #F6D9B8", OK),
    ("B0DEMO0006", "Roots, Bark and Leaf", "Ishaan Kelkar", "Hardcover", "Two Rivers Books", "17 August 2020", "4.6", "741", "699", "#3F3A33 #C9B99B", OK),
]
CSS = """*{box-sizing:border-box}body{margin:0;font:15px/22px Inter,Arial,sans-serif;color:#1b1b1b;background:#fff}header{height:56px;background:#e9edf1;display:flex;align-items:center;gap:24px;padding:0 32px;font-weight:600}
header .q{flex:1;background:#fff;border:1px solid #c5ccd3;border-radius:4px;padding:6px 12px;font-weight:400;color:#555}header a{font-weight:400;color:#333}
.g{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;padding:24px 32px}.t{border:1px solid #e2e5e8;border-radius:8px;padding:16px}.t .c{display:grid;grid-template-columns:96px 1fr;gap:16px}
h2{font-size:15px;line-height:21px;margin:0 0 4px;font-weight:600}h2 a{color:#1b1b1b;text-decoration:none}.m{color:#555;font-size:13px}.p{font-weight:600;margin-top:4px}
#dp{display:grid;grid-template-columns:260px 1fr;gap:40px;padding:32px}#dp h1{font-size:26px;line-height:34px;margin:0 0 8px}#crumb{padding:16px 32px 0;color:#555;font-size:13px}.d{margin:16px 0;max-width:70ch}ul.b{list-style:none;padding:0;margin:0;color:#444}"""


def cover(b, w: int) -> str:
    dark, light = b[9].split()
    words, lines = b[1].split(":")[0].split(), [""]
    for x in words:
        if len(lines[-1]) + len(x) > 12 and lines[-1]:
            lines.append("")
        lines[-1] = (lines[-1] + " " + x).strip()
    text = "".join(f'<text x="10" y="{34 + i * 15}" font-family="Georgia,serif" font-size="13" fill="{light}">{html.escape(s)}</text>' for i, s in enumerate(lines))
    return f'<svg viewBox="0 0 96 144" width="{w}" height="{w * 1.5:.0f}" style="border-radius:2px;display:block"><rect width="96" height="144" fill="{dark}"/><rect x="0" y="112" width="96" height="32" fill="{light}" opacity=".22"/>{text}</svg>'


def shell(body: str, title: str) -> str:
    return (f'<!DOCTYPE html><html><head><meta charset="utf-8"><title>{html.escape(title)}</title><style>{CSS}</style></head><body><header><span>Demo Bookshop</span><span class="q">herbal remedies</span>'
            f'<a id="nav-link-accountList"><span id="nav-link-accountList-nav-line-1">Hello, Reader</span></a></header>{body}</body></html>')


def tile(b) -> str:
    return (f'<div class="t" data-component-type="s-search-result" data-asin="{b[0]}"><div class="c">{cover(b, 96)}<div><h2><a href="/dp/{b[0]}"><span>{html.escape(b[1])}</span></a></h2>'
            f'<div class="a-row a-size-base a-color-secondary m"><span>by {b[2]} | {b[5]}</span></div><div class="m"><span class="a-icon-alt">{b[6]} out of 5 stars</span> ({b[7]})</div>'
            f'<a class="a-text-bold m" href="/dp/{b[0]}">{b[3]}</a><div class="p">₹{b[8]}</div></div></div></div>')


def revs(items) -> str:
    return "".join(f'<div data-hook="review"><i data-hook="review-star-rating" class="a-star-{s}"><span>{s}.0 out of 5 stars</span></i> <b data-hook="review-title">{t}</b> <span data-hook="review-body">{x}</span></div>' for s, t, x in items)


def book(b) -> str:
    return shell(f'<div id="wayfinding-breadcrumbs_feature_div"><div id="crumb">Books › Health and Nature</div></div><div id="dp"><div>{cover(b, 260)}</div><div id="centerCol"><div id="titleSection"><h1><span id="productTitle">{html.escape(b[1])}</span></h1></div>'
                 f'<div id="bylineInfo"><span class="author"><a href="#">{b[2]}</a> (Author)</span></div><p class="m">{b[6]} out of 5 stars, {b[7]} ratings</p><p class="d">A short book about plants and what people have made from them, with notes on growing, drying and storing them at home.</p>'
                 f'<div id="detailBullets_feature_div"><ul class="b"><li>Publisher : {b[4]} ({b[5]})</li><li>Publication date : {b[5]}</li></ul></div></div></div><div id="cm-cr-dp-review-list" style="padding:0 32px">{revs([(5, "Nice", "Nice little book.")])}</div>', f"{b[1]} : Amazon.in: Books")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, required=True); ap.add_argument("--chrome")
    a = ap.parse_args(); a.out.mkdir(parents=True, exist_ok=True)

    def answer(q: str):
        if q.startswith("/s?"):
            return shell(f'<div class="g">{"".join(map(tile, BOOKS))}</div>', "herbal remedies")
        b = next((x for x in BOOKS if x[0] in q), None)
        return (404, "") if not b else shell(revs(b[10]) if "one_star" in q else "", "Reviews") if q.startswith("/product-reviews") else book(b)

    with sync_playwright() as pw:
        b = Browser(pw, a.chrome, answer, agree=None)
        save = lambda p, name: p.screenshot(path=str(a.out / name))
        b.ext.set_viewport_size({"width": 1280, "height": 800}); b.ext.evaluate("() => { document.documentElement.style.zoom = 0.75; }")  # the whole page in one picture
        b.ext.wait_for_timeout(200); save(b.ext, "5-first-run.png")
        b.ext.locator("button[data-mode=always]").click(); b.ext.wait_for_selector("text=noBookSlop is on.")
        s = b.open("/s?k=herbal"); s.set_viewport_size(SIZE); b.settle(s, len(BOOKS)); s.wait_for_timeout(500); print(b.marks(s)); save(s, "1-search-results.png")
        tid = b.ext.evaluate("async () => (await chrome.tabs.query({url: 'https://www.amazon.in/s*'}))[0].id")
        p = b.ctx.new_page(); p.set_viewport_size({"width": 380, "height": 380}); p.add_init_script(f"({FAKE})({json.dumps(dict(url=ORIGIN + '/s?k=x', tab=tid))})")
        p.goto(f"chrome-extension://{b.id}/popup/popup.html"); p.wait_for_selector("text=marked"); h = int(p.evaluate("() => document.getElementById('app').getBoundingClientRect().height")); p.set_viewport_size({"width": 380, "height": h}); save(p, "popup.png"); p.close()
        shot = Image.open(a.out / "1-search-results.png").convert("RGB"); pop = Image.open(a.out / "popup.png").convert("RGB")
        edge = Image.new("RGB", (pop.width + 2, pop.height + 2), "#6b6b6b"); edge.paste(pop, (1, 1)); shot.paste(edge, (1280 - edge.width - 24, 0)); shot.save(a.out / "4-popup.png"); (a.out / "popup.png").unlink()
        s.bring_to_front(); s.locator("[data-asin=B0DEMO0001] nobookslop-ui >> text=Why?").click(); s.wait_for_timeout(300); save(s, "2-evidence.png")
        d = b.open("/dp/B0DEMO0001"); d.set_viewport_size(SIZE); d.wait_for_selector("#nobookslop-banner"); d.wait_for_timeout(1500); save(d, "3-book-page.png"); b.close()


if __name__ == "__main__":
    main()
