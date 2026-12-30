#!/usr/bin/env python3
"""
noBookSlop end-to-end test: loads dist/chromium into Chrome with Playwright, answers every
amazon.in request with the synthetic fixtures, and checks verdicts, UI, rate limiting and the
robot-check pause. Writes screenshots for review.

Requires: Python 3.9+, `pip install playwright`, and a Chrome or Chromium build that can load
unpacked extensions. Usage:
  python tests/e2e/run_e2e.py [--chrome PATH] [--shots DIR] [--headed]
"""
from __future__ import annotations

import argparse
import re
import shutil
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent.parent
EXT = ROOT / "dist" / "chromium"  # build first: python tools/build.py --target chromium --test-build
FIXTURES = ROOT / "tests" / "fixtures" / "synthetic"
DEFAULT_SHOTS = ROOT / "tests" / "e2e" / "screenshots"
ORIGIN = "https://www.amazon.in"
EXPECTED = {  # verdicts at the default (Cautious) sensitivity
    "B0HERBEL01": "slop", "B0KYOTO001": "review", "B0SALTROAD": "none",
    "B0QUIETSUM": "slop", "B0MONSOON1": "none", "9353450001": "none",
}
# Waits use page.wait_for_timeout, never time.sleep: the sync API handles routed requests only
# while Python is inside a Playwright call, so sleeping would delay them and skew the timing check.
SCAN_TIMEOUT_S = 60      # time allowed for all tiles to be checked at 1 request per 1.5 s
MIN_GAP_S = 0.7          # allowed lower bound for the gap between Amazon requests (MIN_REQUEST_GAP_MS 800)


def main() -> int:
    p = argparse.ArgumentParser(description="noBookSlop end-to-end test")
    p.add_argument("--chrome", help="path to a Chrome/Chromium executable (default: Playwright's)")
    p.add_argument("--shots", type=Path, default=DEFAULT_SHOTS)
    p.add_argument("--headed", action="store_true")
    a = p.parse_args()
    if not EXT.is_dir():
        sys.exit("dist/chromium not found; run tools/build.py first")
    if not FIXTURES.is_dir():
        sys.exit("fixtures not found; run tests/e2e/make_fixtures.py first")
    a.shots.mkdir(parents=True, exist_ok=True)
    fails: list[str] = []
    dp_times: list[float] = []
    fetch_log: list[tuple] = []  # (time, kind, asin) for every product page and 1-star list request

    def check(cond: bool, msg: str) -> None:
        print(("  ok   " if cond else "  FAIL ") + msg)
        if not cond:
            fails.append(msg)

    def route(rt, request):
        url = request.url
        path = url[len(ORIGIN):].split("?")[0]
        m = re.match(r"^/dp/([A-Z0-9]{10})", path)
        rv = re.match(r"^/product-reviews/([A-Z0-9]{10})", path)
        if rv:
            fetch_log.append((time.monotonic(), "onestar", rv.group(1)))
            f = FIXTURES / f"onestar_{rv.group(1)}.html"
        elif path.startswith("/s"):
            f = FIXTURES / "search.html"
        elif m:
            dp_times.append(time.monotonic())
            fetch_log.append((time.monotonic(), "dp", m.group(1)))
            variant = "_signedout" if "signedout=1" in url else ""
            f = FIXTURES / f"dp_{m.group(1)}{variant}.html"
        else:
            f = None
        if f and f.is_file():
            rt.fulfill(status=200, content_type="text/html; charset=utf-8", body=f.read_text(encoding="utf-8"))
        else:
            rt.fulfill(status=404, content_type="text/html", body="<html><body>not found</body></html>")

    profile = Path(tempfile.mkdtemp(prefix="nbs-e2e-"))
    try:
        with sync_playwright() as pw:
            args = [f"--disable-extensions-except={EXT}", f"--load-extension={EXT}"]
            if not a.headed:
                args.append("--headless=new")
            ctx = pw.chromium.launch_persistent_context(str(profile), headless=False, executable_path=a.chrome, args=args,
                                                        viewport={"width": 1280, "height": 900})
            ctx.route(f"{ORIGIN}/**", route)
            sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=15000)
            ext_id = sw.url.split("/")[2]
            print(f"extension id {ext_id}")
            ctx.pages[0].wait_for_timeout(1000) if ctx.pages else None
            for pg in ctx.pages:  # the onboarding tab opened on install
                if "onboarding" in pg.url:
                    pg.screenshot(path=str(a.shots / "6-onboarding.png"))
                    pg.locator("button[data-mode=always]").click()  # nothing is checked before this (run_regressions.py tests it)
                    pg.wait_for_selector("text=noBookSlop is on.")
                    check(True, "first-run page turns noBookSlop on")

            # ---- search page -------------------------------------------------------------
            print("search page")
            page = ctx.new_page()
            page.goto(f"{ORIGIN}/s?k=herbal+remedies+book")
            deadline = time.time() + SCAN_TIMEOUT_S
            while time.time() < deadline:
                got = page.eval_on_selector_all('[data-component-type="s-search-result"]', "els => els.map(e => [e.dataset.asin, e.getAttribute('data-nbs')])")
                done = {k: v for k, v in got if k in EXPECTED and v not in (None, "checking")}
                if len(done) == len(EXPECTED):
                    break
                page.wait_for_timeout(500)
            got = dict(page.eval_on_selector_all('[data-component-type="s-search-result"]', "els => els.map(e => [e.dataset.asin, e.getAttribute('data-nbs')])"))
            for asin, want in EXPECTED.items():
                check(got.get(asin) == want, f"{asin} verdict {got.get(asin)!r}, expected {want!r}")
            check(got.get("B0LAMP0001") is None, "non-book tile left alone")
            page.screenshot(path=str(a.shots / "1-search.png"), full_page=True)

            times = [t for t, _, _ in fetch_log]
            gaps = [round(b - a_, 2) for a_, b in zip(times, times[1:])]
            check(all(g >= MIN_GAP_S for g in gaps), f"all Amazon requests spaced at least {MIN_GAP_S}s apart: {gaps}")
            kinds = [(k, asin) for _, k, asin in fetch_log]
            check(kinds and kinds[0][0] == "onestar", f"1-star reviews read before the product page: {kinds[:2]}")
            check(kinds.count(("onestar", "B0QUIETSUM")) == 1 and kinds.count(("dp", "B0QUIETSUM")) == 1, "a book accused in its 1-star reviews still has its page read, for the publisher and the date")

            # robot check -> pause (wait for it: the robot tile is the last one checked)
            check("B0ROBOT001" in got, "robot-check tile present")
            popup = ctx.new_page()
            popup.goto(f"chrome-extension://{ext_id}/popup/popup.html")
            rl = None
            for _ in range(30):
                rl = popup.evaluate("async () => (await chrome.storage.local.get('rl')).rl")
                if rl and rl.get("pausedUntil", 0) > time.time() * 1000:
                    break
                popup.wait_for_timeout(500)
            page.wait_for_timeout(300)
            check(bool(rl and rl.get("pausedUntil", 0) > time.time() * 1000 and rl.get("pauseReason") == "robot-check"), f"robot check pauses scanning: {rl and rl.get('pauseReason')}")
            check(page.locator('[data-asin="B0ROBOT001"]').get_attribute("data-nbs") is None, "paused tile shows no spinner or verdict")

            # Show anyway
            card = page.locator('[data-asin="B0HERBEL01"]')
            card.locator("nobookslop-ui").locator("text=Show anyway").click()
            check(card.get_attribute("data-nbs-shown") == "", "Show anyway sets the shown flag")
            filt = card.locator("div.puis-card-container").evaluate("e => getComputedStyle(e).filter")
            check(filt == "none", f"shown tile is in colour (filter {filt})")
            card.locator("nobookslop-ui").locator("text=Hide again").click()
            filt = card.locator("div.puis-card-container").evaluate("e => getComputedStyle(e).filter")
            check("grayscale" in filt, f"hidden tile is greyed (filter {filt})")
            page.locator('[data-asin="B0KYOTO001"] nobookslop-ui').hover()
            page.screenshot(path=str(a.shots / "1b-search-review-tooltip.png"))

            # Why? -> drawer
            card.locator("nobookslop-ui").locator("text=Why?").click()
            check(page.locator("nobookslop-ui >> role=dialog").count() == 1, "Why? opens the evidence drawer")
            page.screenshot(path=str(a.shots / "4-drawer.png"))
            page.keyboard.press("Escape")
            check(page.locator("nobookslop-ui >> role=dialog").count() == 0, "Esc closes the drawer")

            # popup state for the search tab (cross-tab, so ask the background directly)
            page.bring_to_front()
            tab_id = popup.evaluate("async () => (await chrome.tabs.query({url: 'https://www.amazon.in/s*'}))[0].id")
            state = popup.evaluate(f"async () => chrome.tabs.sendMessage({tab_id}, {{type: 'getPageState'}})")
            counts = state["counts"] if state else {}
            want_slop = sum(v == "slop" for v in EXPECTED.values()); want_review = sum(v == "review" for v in EXPECTED.values())
            check(counts.get("slop") == want_slop and counts.get("review") == want_review, f"tab counts reported: {counts}, expected {want_slop} slop, {want_review} review")
            ds = popup.evaluate(f"async () => chrome.tabs.sendMessage({tab_id}, {{type: 'getDiagnostics'}})")
            books = ds.get("books", {}) if ds else {}
            check(books.get("B0HERBEL01", {}).get("verdict") == "slop" and books.get("B0HERBEL01", {}).get("http") == 200, f"diagnostics log per book: {books.get('B0HERBEL01')}")
            check(books.get("B0LAMP0001", {}).get("tile") == "not a book", "diagnostics log records non-book tile")
            check(books.get("B0QUIETSUM", {}).get("decidedBy") == "readers", f"diagnostics says the low-star reviews decided: {books.get('B0QUIETSUM', {}).get('decidedBy')}")
            check(state["signedIn"] is True, "signed-in state detected")

            # ---- product pages (no fetch: read from the live page) -------------------------
            print("product pages")
            # clear the pause so it does not affect product pages (they need no fetch anyway)
            popup.evaluate("async () => chrome.storage.local.remove('rl')")
            prod = ctx.new_page()
            prod.goto(f"{ORIGIN}/dp/B0HERBEL01")
            prod.wait_for_selector("#nobookslop-banner", timeout=10000)
            check(prod.locator("#nobookslop-banner").locator("text=AI Slop: strong signs").count() == 1, "product page shows AI Slop banner")
            prod.screenshot(path=str(a.shots / "2-product-slop.png"))
            prod.goto(f"{ORIGIN}/dp/B0KYOTO001")
            prod.wait_for_selector("#nobookslop-banner", timeout=10000)
            check(prod.locator("#nobookslop-banner").locator("text=Some signs of AI generation").count() == 1, "product page shows Review first banner")
            prod.screenshot(path=str(a.shots / "3-product-review.png"))
            prod.goto(f"{ORIGIN}/dp/B0SALTROAD")
            prod.wait_for_timeout(2000)
            check(prod.locator("#nobookslop-banner").count() == 0, "clean book shows no banner")

            # trust author -> verdict cleared
            prod.goto(f"{ORIGIN}/dp/B0HERBEL01")
            prod.wait_for_selector("#nobookslop-banner", timeout=10000)
            prod.locator("#nobookslop-banner").locator("text=Not AI, trust this author").click()
            prod.wait_for_timeout(1500)
            check(prod.locator("#nobookslop-banner").count() == 0, "trusting the author removes the banner")
            lists = popup.evaluate("async () => (await chrome.storage.local.get('lists')).lists")
            check(lists and "Mara Ellison" in lists.get("trusted", []), f"author stored in trust list: {lists}")

            # Kindle page with only byline and page-title cues 
            prod.goto(f"{ORIGIN}/dp/B0KINDLE01")
            prod.wait_for_selector("#nobookslop-banner", timeout=10000)
            check(prod.locator("#nobookslop-banner").locator("text=AI Slop: strong signs").count() == 1, "Kindle page with reader AI reviews shows AI Slop")
            kid = popup.evaluate("async () => (await chrome.tabs.query({url: 'https://www.amazon.in/dp/B0KINDLE01*'}))[0].id")
            d = popup.evaluate(f"async () => chrome.tabs.sendMessage({kid}, {{type: 'getDiagnostics'}})")
            check(d and d["product"] and d["product"].get("bookCue") in ("byline-author", "page-title") and d["product"].get("verdict") == "slop", f"diagnostics report product: {d and d.get('product', {}).get('bookCue')}, {d and d.get('product', {}).get('verdict')}")
            html = popup.evaluate(f"async () => (await chrome.tabs.sendMessage({kid}, {{type: 'getPageHtml'}})).html.length")
            check(html > 500, f"page HTML handed to the popup for saving ({html} chars)")

            # product page upgrades from Review first to AI Slop after reading 1-star reviews
            prod.goto(f"{ORIGIN}/dp/B0UPGRADE1")
            prod.wait_for_selector("#nobookslop-banner", timeout=10000)
            prod.wait_for_function("() => { const h = document.getElementById('nobookslop-banner'); return h && h.shadowRoot && h.shadowRoot.textContent.includes('AI Slop: strong'); }", timeout=15000)
            check(prod.locator("#nobookslop-banner").locator("text=one-star reviews").count() == 1, "banner says 1-star reviews were read")
            prod.screenshot(path=str(a.shots / "2b-product-upgraded-by-1-star.png"))

            # signed out page
            popup.evaluate("async () => chrome.storage.local.set({lists: {trusted: [], blocked: []}})")
            prod.goto(f"{ORIGIN}/dp/B0HERBEL01?signedout=1")
            prod.wait_for_selector("#nobookslop-banner", timeout=10000)
            tid = popup.evaluate("async () => (await chrome.tabs.query({url: 'https://www.amazon.in/dp/*'}))[0].id")
            st = popup.evaluate(f"async () => chrome.tabs.sendMessage({tid}, {{type: 'getPageState'}})")
            check(st["signedIn"] is False, "signed-out state detected")
            n = len(fetch_log)
            prod.wait_for_timeout(2500)
            check(len(fetch_log) == n, "signed out: no 1-star review list requested")

            # ---- popup and options screenshots ----------------------------------------------------
            print("extension pages")
            popup.set_viewport_size({"width": 340, "height": 640})
            popup.goto(f"chrome-extension://{ext_id}/popup/popup.html")
            popup.wait_for_timeout(500)
            popup.screenshot(path=str(a.shots / "5-popup.png"), full_page=True)
            opts = ctx.new_page()
            opts.goto(f"chrome-extension://{ext_id}/options/options.html")
            opts.wait_for_timeout(500)
            opts.screenshot(path=str(a.shots / "7-options.png"), full_page=True)

            # sensitivity change re-scores tiles without refetching
            n_before = len(dp_times)
            popup.evaluate("async () => { const s = (await chrome.storage.local.get('settings')).settings || {}; await chrome.storage.local.set({settings: {...s, sensitivity: 'strict', marketplaces: {'amazon.in': true}}}); }")
            page.bring_to_front()
            page.wait_for_timeout(2000)
            got2 = dict(page.eval_on_selector_all('[data-component-type="s-search-result"]', "els => els.map(e => [e.dataset.asin, e.getAttribute('data-nbs')])"))
            check(got2.get("B0KYOTO001") == "slop", f"Strict sensitivity re-scores from cache (Kyoto now {got2.get('B0KYOTO001')!r})")
            check(len(dp_times) == n_before, "re-scoring did not refetch product pages")

            errors = [m for m in getattr(ctx, "_nbs_console", [])]
            ctx.close()
    finally:
        shutil.rmtree(profile, ignore_errors=True)

    print(f"\n{'FAILED' if fails else 'PASSED'}: {len(fails)} failure(s). Screenshots in {a.shots}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
