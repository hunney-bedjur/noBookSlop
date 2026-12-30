#!/usr/bin/env python3
"""
noBookSlop regression test in Chrome: findings of review A1, category pages, the two ways of running (always on, only
when asked), then findings of reviews A2 and A3 (numbers with "A2" and "A3"). Pages, books,
authors and reviews are invented and every amazon.in request is answered here.

Build first: python tools/build.py --target chromium --test-build   (never ship that build)
Usage: python tests/e2e/run_regressions.py [--chrome PATH] [--shots DIR]
"""
from __future__ import annotations

import argparse
import html
import re
import shutil
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent.parent
EXT = ROOT / "dist" / "chromium"
ORIGIN = "https://www.amazon.in"
ASINS = [f"B0REG{i:05d}" for i in range(1, 25)]
# Invented. The session number is joined here so that tools/check_private.py does not take this file for a leak.
READER_NAME, PIN, SESSION, CUSTOMER = "Zebulon", "999888", "-".join(("123", "1234567", "7654321")), "A1TESTCUSTOMER"
FOOTER = "AI Generated from the text of customer reviews"
SET = """async (patch) => chrome.runtime.sendMessage({type: 'saveSettings', patch})"""

NAV = (f'<header id="navbar-main"><span id="glow-ingress-line2">Testville {PIN}</span><a id="nav-link-accountList">'
       f'<span id="nav-link-accountList-nav-line-1">Hello, {READER_NAME}</span></a></header>')


def page(body: str, title: str = "Amazon.in") -> str:
    return (f'<!DOCTYPE html><html><head><meta charset="utf-8"><title>{html.escape(title)}</title><style>.g{{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}}'
            f'[data-asin]{{border:1px solid #ddd;padding:10px}}</style></head><body>{NAV}{body}</body></html>')


def tile(asin: str, title: str = "A Book", author: str = "An Author", date: str = "1 January 2026") -> str:
    return (f'<div data-component-type="s-search-result" data-asin="{asin}"><div class="card"><h2><a href="/dp/{asin}"><span>{html.escape(title)}</span></a></h2>'
            f'<div class="a-row a-size-base a-color-secondary"><span>by {html.escape(author)} | {date}</span></div><a href="/dp/{asin}">Paperback</a></div></div>')


def search(tiles: list[str]) -> str:
    return page(f'<div class="g">{"".join(tiles)}</div>')


def reviews(items: list[tuple[int, str]]) -> str:
    return "".join(f'<div data-hook="review"><span class="a-profile-name">Some Reviewer</span><i data-hook="review-star-rating" class="a-star-{s}"><span>{s}.0 out of 5 stars</span></i>'
                   f'<span data-hook="review-title">.</span><span data-hook="review-body">{html.escape(b)}</span></div>' for s, b in items)


def product(title: str = "A Book", publisher: str = "Harbourline Press", date: str = "2 March 2026", revs=(), summary: str = "", author: str = "An Author") -> str:
    say = f'<div><div><h3>Customers say</h3><div data-testid="overall-summary">{summary}</div><div data-testid="ai-disclaimer">{FOOTER}</div><p>"...AI slop..." Read more</p></div></div>' if summary else ""
    return page(f'<div id="wayfinding-breadcrumbs_feature_div">Books › Fiction</div><div id="centerCol"><div id="titleSection"><span id="productTitle">{html.escape(title)}</span></div>'
                f'<div id="bylineInfo"><span class="author"><a href="#">{html.escape(author)}</a> (Author)</span></div></div><input type="hidden" name="session-id" value="{SESSION}">'
                f'<script type="application/json">{{"customerId":"{CUSTOMER}"}}</script><div data-x="{SESSION}" id="contextualIngressPtLabel">Deliver to {READER_NAME} {PIN}</div>'
                f'<div id="detailBullets_feature_div"><ul><li>Publisher : {publisher} ({date})</li><li>Publication date : {date}</li></ul></div>{say}<div id="cm-cr-dp-review-list">{reviews(revs)}</div>', f"{title} : Amazon.in: Books")


def ordinary(path: str):
    if path.startswith("/s?"):
        return search([tile(a, f"Book {i}") for i, a in enumerate(ASINS)])
    if path.startswith("/product-reviews/"):
        return page(reviews([(1, "Not for me.")]))
    return product() if path.startswith("/dp/") else (404, "")


class Browser:
    """A fresh profile with the extension loaded. answer(path) returns HTML, (status, html), (status, html, headers) or None to leave the request hanging."""

    def __init__(self, pw, chrome: str | None, answer, agree: str | None = "always"):
        self.requests: list[str] = []
        self.profile = tempfile.mkdtemp(prefix="nbs-reg-")
        self.ctx = pw.chromium.launch_persistent_context(self.profile, headless=False, executable_path=chrome, viewport={"width": 1280, "height": 900},
                                                         args=[f"--disable-extensions-except={EXT}", f"--load-extension={EXT}", "--headless=new"])

        def route(rt, request):
            path = request.url[len(ORIGIN):]
            if request.resource_type == "fetch" and re.match(r"/(dp|product-reviews)/", path):  # noBookSlop's requests, not pages opened by the test
                self.requests.append(path)
            r = answer(path)
            if r is None:
                return
            status, body, headers = (r + ({},))[:3] if isinstance(r, tuple) else (200, r, {})
            rt.fulfill(status=status, headers={"content-type": "text/html; charset=utf-8", **headers}, body=body)
        self.ctx.route(f"{ORIGIN}/**", route)
        sw = self.ctx.service_workers[0] if self.ctx.service_workers else self.ctx.wait_for_event("serviceworker", timeout=15000)
        self.id = sw.url.split("/")[2]
        self.ext = self.open(f"chrome-extension://{self.id}/onboarding/onboarding.html")
        if agree:
            self.ext.locator(f"button[data-mode={agree}]").click()
            self.ext.wait_for_selector("text=noBookSlop is on")

    def open(self, url: str):
        p = self.ctx.new_page()
        p.goto(url if "://" in url else ORIGIN + url)
        return p

    def marks(self, p) -> dict:
        return dict(p.eval_on_selector_all("[data-asin]", "els => els.map(e => [e.dataset.asin, e.getAttribute('data-nbs')])"))

    def settle(self, p, n: int, timeout: int = 40000):
        p.wait_for_function("(n) => document.querySelectorAll('[data-nbs]:not([data-nbs=checking])').length >= n", arg=n, timeout=timeout)

    def close(self, worker_stopped: bool = False):
        if not worker_stopped:  # Playwright waits for ever here once a service worker has been stopped
            self.ctx.unroute_all(behavior="ignoreErrors")
        self.ctx.close()
        shutil.rmtree(self.profile, ignore_errors=True)


def main() -> int:
    ap = argparse.ArgumentParser(description="noBookSlop regression test (review A1)")
    ap.add_argument("--chrome", help="Chrome/Chromium executable (default: Playwright's)")
    ap.add_argument("--shots", type=Path, help="folder for screenshots")
    a = ap.parse_args()
    if not EXT.is_dir():
        sys.exit("dist/chromium not found; run tools/build.py --target chromium --test-build first")
    fails: list[str] = []

    def check(ok: bool, msg: str) -> None:
        print(("  ok   " if ok else "  FAIL ") + msg)
        if not ok:
            fails.append(msg)

    def shot(p, name: str) -> None:
        if a.shots:
            a.shots.mkdir(parents=True, exist_ok=True)
            p.screenshot(path=str(a.shots / name), full_page=True)

    with sync_playwright() as pw:
        print("F-05 consent")
        b = Browser(pw, a.chrome, ordinary, agree=None)
        p = b.open("/s?k=books"); prod = b.open(f"/dp/{ASINS[0]}")
        p.wait_for_timeout(6000)
        check(not b.requests and not any(b.marks(p).values()), f"no request and no mark before Turn on ({len(b.requests)} requests)")
        pop = b.open(f"chrome-extension://{b.id}/popup/popup.html"); pop.wait_for_timeout(300)
        check("not turned on yet" in pop.inner_text("body") and pop.locator("text=Sensitivity").count() == 0, "popup says it is not turned on"); shot(pop, "popup-not-on.png")
        shot(b.ext, "first-run.png")
        prod.close(); p.bring_to_front(); b.ext.bring_to_front(); b.ext.locator("button[data-mode=always]").click()
        p.bring_to_front(); p.wait_for_timeout(4000)
        check(len(b.requests) > 0 and any(b.marks(p).values()), "after Turn on, the open search page is checked without a reload")

        print("F-04 off switch")
        n = len(b.requests); b.ext.evaluate(SET, {"marketplaces": {"amazon.in": False}}); p.wait_for_timeout(300)
        n0 = len(b.requests); p.wait_for_timeout(8000)
        check(len(b.requests) == n0 and n0 - n <= 1, f"no request in the 8 s after Off ({len(b.requests) - n0})")
        check(not any(b.marks(p).values()) and p.locator("nobookslop-ui").count() == 0, "every mark is gone and stays gone")
        b.ext.evaluate(SET, {"marketplaces": {"amazon.in": True}}); p.wait_for_timeout(4000)
        check(len(b.requests) > n0 and any(b.marks(p).values()), "On resumes checking on the same page")
        for _ in range(3):
            b.ext.evaluate(SET, {"marketplaces": {"amazon.in": False}}); b.ext.evaluate(SET, {"marketplaces": {"amazon.in": True}})
        b.settle(p, 8); m = b.marks(p)
        check(sum(v == "none" for v in m.values()) >= 8 and p.evaluate("() => [...document.querySelectorAll('[data-asin]')].every(e => e.querySelectorAll(':scope > nobookslop-ui').length <= 1)"), "quick Off/On/Off/On still finishes, one notice per book")
        b.close()

        print("F-04 off during a request that never answers")
        b = Browser(pw, a.chrome, lambda q: ordinary(q) if q.startswith("/s?") else None)
        p = b.open("/s?k=books"); p.wait_for_timeout(2500); b.ext.evaluate(SET, {"marketplaces": {"amazon.in": False}}); p.wait_for_timeout(1000)
        saved = b.ext.evaluate("async () => Object.keys(await chrome.storage.local.get(null)).filter(k => k.startsWith('c:')).length")
        check(len(b.requests) == 1 and saved == 0 and not any(b.marks(p).values()), "request aborted, nothing saved as a result"); b.close()

        print("F-07 HTTP 429")
        b = Browser(pw, a.chrome, lambda q: ordinary(q) if q.startswith("/s?") else (429, "slow down", {"retry-after": "7200"}))
        p = b.open("/s?k=books"); p.wait_for_timeout(5000); rl = b.ext.evaluate("async () => (await chrome.storage.local.get('rl')).rl")
        check(len(b.requests) == 1 and rl["pauseReason"] == "status-429", f"one 429 pauses everything ({len(b.requests)} request)")
        check(7100 < rl["pausedUntil"] / 1000 - time.time() <= 7200, "the pause follows Retry-After"); b.close()

        print("F-08 real chrome.storage")
        b = Browser(pw, a.chrome, ordinary)
        r = b.ext.evaluate("""async () => { const S = chrome.storage.local, send = (type, d) => chrome.runtime.sendMessage({type, marketplace: 'amazon.in', ...d}); let burst = 0, lost = 0, lists = 0;
          for (let i = 0; i < 25; i += 1) { await S.remove('rl'); const g = await Promise.all(Array.from({length: 6}, () => send('slot'))); if (g.filter(x => x.ok).length !== 1) burst += 1; for (const x of g) if (x.ok) await send('fetchDone', {slotId: x.id, status: 200, ms: 1});
            await Promise.all([send('fetchDone', {slotId: 901, blocked: 'robot-check'}), send('fetchDone', {slotId: 902, status: 200, ms: 1})]); if (!(await S.get('rl')).rl.pausedUntil) lost += 1;
            await S.remove('lists'); await Promise.all([send('listAdd', {list: 'trusted', value: 'A'}), send('listAdd', {list: 'blocked', value: 'B'})]); const l = (await S.get('lists')).lists; if (l.trusted.length + l.blocked.length !== 2) lists += 1; }
          return [burst, lost, lists]; }""")
        check(r == [0, 0, 0], f"25 rounds: extra slots {r[0]}, lost pauses {r[1]}, lost list edits {r[2]}"); b.close()

        print("F-01 to F-03 false accusations, on the page")
        filler = [(1, t) for t in ("Very repetitive.", "Mostly fluff.", "Padded.", "All filler.", "It repeats itself.", "No substance.", "Very generic.", "Same thing over and over.")]
        cases = {ASINS[0]: (filler, dict(title="Small Habits", publisher="Random House", date="18 October 2018", summary="Customers find it useful.")),
                 ASINS[1]: ([(1, "Dull. The narrator is an AI."), (1, "An AI babysitter mopes."), (2, "About artificial intelligence.")], dict(title="The Glass Companion", publisher="Faber", date="2 March 2021")),
                 ASINS[2]: ([(1, "Not AI generated, just dull.")], dict(title="Plain Tale", summary="Customers enjoy the characters.")),
                 ASINS[3]: ([(1, "AI generated."), (1, "Written by ChatGPT."), (2, "AI slop.")], dict(title="Junk", publisher="Independently published"))}

        def books(q: str):
            if q.startswith("/s?"):
                return search([tile(k, v[1]["title"], f"Author {k}") for k, v in cases.items()])
            revs, facts = cases[re.search(r"/(B0\w{8})", q)[1]]
            return page(reviews([x for x in revs if x[0] == (2 if "two_star" in q else 1)])) if q.startswith("/product-reviews") else product(revs=revs, author=f"Author {re.search(r'/(B0[A-Z0-9]{8})', q)[1]}", **facts)
        b = Browser(pw, a.chrome, books); p = b.open("/s?k=books"); b.settle(p, 4); m = b.marks(p); shot(p, "verdicts.png")
        check([m[x] for x in ASINS[:4]] == ["none", "none", "none", "slop"], f"bestseller, novel about an AI and denied book pass; the accused one is flagged: {[m[x] for x in ASINS[:4]]}")
        p = b.open(f"/dp/{ASINS[2]}"); p.wait_for_timeout(2500)
        sig = b.ext.evaluate("async (k) => (await chrome.storage.local.get(k))[k].computed.signals.map(s => s.id)", f"c:amazon.in:{ASINS[2]}")
        check("A4" not in sig, f"Amazon's footer and the excerpts below it are not evidence ({sig})")

        print("F-06 saved page")
        tid = b.ext.evaluate("async () => (await chrome.tabs.query({url: 'https://www.amazon.in/dp/*'}))[0].id")
        saved = b.ext.evaluate("async (t) => (await chrome.tabs.sendMessage(t, {type: 'getPageHtml'})).html", tid)
        left = [x for x in (READER_NAME, PIN, SESSION, CUSTOMER, "Some Reviewer", "nobookslop-ui") if x in saved]
        check(not left, f"name, PIN, session, customer ID and reviewer names removed {left}")
        check("Plain Tale" in saved and "Not AI generated, just dull." in saved and "Hello, Reader" in saved, "listing, reviews and signed-in state kept"); b.close()

        print("Category page: shelf items and grid cards")
        SHELF, HIDDEN, GRID, AD = ASINS[10], ASINS[11], ASINS[12], ASINS[13]
        shelf = lambda x, t: (f'<li class="octopus-pc-item" style="display:inline-block;width:200px;height:300px;margin:0"><a class="octopus-pc-item-link" href="/A-Very-Long-Book-Title-In-The-Link-2026/dp/{x}/ref=s_1" title="{t}">'
                              f'<div class="octopus-pc-asin-title">{t}</div></a><div class="octopus-pc-asin-review-star"><span class="a-icon-alt">4.7 out of 5 stars</span></div></li>')
        grid = lambda href, t: (f'<div data-cy="asin-faceout-container" style="width:300px"><a href="{href}"><h2><span>{t}</span></h2></a><div class="a-row a-size-base a-color-secondary"><span>by</span> <span>Some Writer</span></div>'
                                f'<a class="a-text-bold" href="{href}">Paperback</a></div>')
        def category(q: str):
            if q.startswith("/s?"):
                return page(f'<h1>Adventure Books</h1><ul class="octopus-pc-card-list" style="height:296px;width:1010px;white-space:normal;overflow:hidden;margin:0;padding:0">{shelf(SHELF, "Shelf Junk")}{shelf(ASINS[14], "Shelf Fine")}'
                            f'{"".join(shelf(x, "More") for x in ASINS[15:18])}{shelf(HIDDEN, "In the hidden second row")}</ul><ul class="octopus-pc-card-list" style="margin:0;padding:0">{shelf(SHELF, "Shelf Junk")}</ul>'
                            + grid(f"/x/dp/{GRID}/ref=1", "Grid Fine") + grid(f"/sspa/click?ie=UTF8&url=%2FSome-Book%2Fdp%2F{AD}%2Fref%3Dsr_1", "Grid Ad Junk"), "Adventure Books : Buy Books Online @ Amazon.in")
            bad = SHELF in q or AD in q
            return page(reviews([(1, "AI generated."), (1, "AI slop."), (1, "Written by AI.")] if bad and "one_star" in q else [])) if q.startswith("/product-reviews") else product(author=q[4:14])
        b = Browser(pw, a.chrome, category); p = b.open("/s?rh=n%3A1&dc"); b.settle(p, 8); p.wait_for_timeout(1500); shot(p, "category.png")
        state = p.evaluate("""(ids) => ids.map(id => [...document.querySelectorAll('li.octopus-pc-item, [data-cy=asin-faceout-container]')].filter(e => e.innerHTML.includes(id)).map(e => e.getAttribute('data-nbs')))""", [SHELF, ASINS[14], GRID, AD])
        check(state == [["slop", "slop"], ["none"], ["none"], ["slop"]], f"flagged in both shelves, sponsored card read, the others pass: {state}")
        check(not any(HIDDEN in x for x in b.requests), "a shelf item in a clipped row costs no request")
        boxes = p.evaluate("""() => { const li = document.querySelector('li[data-nbs=slop]'), n = [...li.parentElement.children].find(e => e.shadowRoot && e.shadowRoot.textContent.includes('Why?')); const x = li.getBoundingClientRect(), y = n.getBoundingClientRect(); return [Math.abs(x.left - y.left), Math.abs(x.top - y.top), Math.abs(x.width - y.width)]; }""")
        check(max(boxes) < 2, f"the notice sits on its own shelf item {boxes}")
        tid = b.ext.evaluate("async () => (await chrome.tabs.query({url: 'https://www.amazon.in/s*'}))[0].id")
        saved = b.ext.evaluate("async (t) => (await chrome.tabs.sendMessage(t, {type: 'getPageHtml'})).html", tid)
        check(all(x in saved for x in (SHELF, GRID, AD)), "a saved page keeps its product links")
        ask = "async (t) => (await chrome.tabs.sendMessage(t, {type: 'getPageState'})).counts"
        before = b.ext.evaluate(ask, tid); cdp = b.ctx.new_cdp_session(b.ext)
        running: dict[str, str] = {}
        cdp.on("ServiceWorker.workerVersionUpdated", lambda e: running.update({v["scriptURL"]: v["runningStatus"] for v in e["versions"]}))
        cdp.send("ServiceWorker.enable"); b.ext.wait_for_timeout(300); cdp.send("ServiceWorker.stopAllWorkers"); b.ext.wait_for_timeout(1000)
        check(any(b.id in u and s == "stopped" for u, s in running.items()), f"the background was stopped {list(running.values())}")
        check(before["slop"] == 2 and b.ext.evaluate(ask, tid) == before, f"F-18: the popup's counts survive the background being stopped {before}"); b.close(worker_stopped=True)

        b = Browser(pw, a.chrome, lambda q: page(shelf(ASINS[0], "Kettle"), "Kitchen appliances @ Amazon.in") if q.startswith("/s?") else ordinary(q))
        p = b.open("/s?rh=n%3A2"); p.wait_for_timeout(2500); check(not b.requests, "a category of other products is left alone"); b.close()

        print("Bestseller list")
        def ranked(n: int, x: str, title: str, who: str, fmt: str) -> str:
            return (f'<li style="display:inline-block;width:240px"><div data-asin="{x}"><div class="zg-bdg-ctr" style="height:24px">#{n}</div><div class="zg-grid-general-faceout"><span><div class="p13n-sc-uncoverable-faceout" id="{x}">'
                    f'<a href="/T/dp/{x}/ref=z"><img class="p13n-product-image" alt="{title}" style="width:100px;height:150px"></a><a href="/T/dp/{x}/ref=z"><span>{title}</span></a>'
                    + (f'<div class="a-row a-size-small"><a>{who}</a></div>' if who else "") + f'<div class="a-row"><a aria-label="4.7 out of 5 stars, 147,901 ratings" href="/product-reviews/{x}/ref=z">4.7</a></div>'
                    f'<div class="a-row a-size-small"><span>{fmt}</span></div></div></span></div></div></li>')
        R = ASINS[18:24]
        def bestsellers(q: str):
            if q.startswith("/gp/bestsellers"):
                return page("<ol>" + ranked(1, R[0], "Ranked Junk", "Bad Author", "Paperback") + ranked(2, R[1], "Ranked Fine", "Good Author", "Kindle Edition") + ranked(3, R[2], "No Author Shown", "", "Board book")
                            + ranked(4, R[3], "Lamp", "BrandCo", "Black") + ranked(5, R[4], "Blocked", "Blocked Writer", "Hardcover") + "</ol>", "Amazon.in Bestsellers: The most popular items in Adventure")
            return page(reviews([(1, "AI generated."), (1, "AI slop."), (1, "Written by AI.")] if R[0] in q and "one_star" in q else [])) if q.startswith("/product-reviews") else product(author=q[4:14])
        b = Browser(pw, a.chrome, bestsellers); b.ext.evaluate("async () => chrome.runtime.sendMessage({type: 'listAdd', list: 'blocked', value: 'Blocked Writer'})")
        p = b.open("/gp/bestsellers/books/1318158031?ref_=x"); b.settle(p, 4); p.wait_for_timeout(1500); shot(p, "bestsellers.png")
        got = p.eval_on_selector_all(".zg-grid-general-faceout", "els => els.map(e => e.getAttribute('data-nbs'))")
        check(got == ["slop", "none", "none", None, "blocked"], f"flagged, two clean, lamp left alone, blocked author marked as blocked: {got}")
        check(not any(R[4] in x or R[3] in x for x in b.requests), "author read from the card: the blocked one needs no request, nor does the lamp")
        check(p.evaluate("() => [...document.querySelectorAll('.zg-bdg-ctr')].every(e => !e.closest('[data-nbs]') && getComputedStyle(e).filter === 'none')"), "rank badges stay in colour"); b.close()

        print("F-16 update with tabs open")
        b = Browser(pw, a.chrome, ordinary); errors = []
        x = b.open("chrome://extensions")
        x.evaluate("async (id) => { await chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode: true}); await chrome.developerPrivate.updateExtensionConfiguration({extensionId: id, errorCollection: true}); }", b.id)
        p = b.open("/s?k=books"); p.on("pageerror", lambda e: errors.append(str(e))); p.wait_for_timeout(2500)
        idle = b.open(f"/dp/{ASINS[0]}"); idle.wait_for_timeout(1500); had = p.locator("nobookslop-ui").count()
        x.bring_to_front(); x.evaluate("async (id) => chrome.developerPrivate.reload(id, {failQuietly: true})", b.id); x.wait_for_timeout(2500)
        p.bring_to_front(); p.wait_for_timeout(1500); n = len(b.requests)
        p.mouse.wheel(0, 900); p.evaluate("() => document.body.append(document.createElement('i'))"); p.wait_for_timeout(2500)
        logged = x.evaluate("async (id) => (await chrome.developerPrivate.getExtensionInfo(id)).runtimeErrors.map(e => e.message)", b.id)
        check(had > 0 and p.locator("nobookslop-ui").count() == 0 and len(b.requests) == n, f"the old tab clears its {had} notices and stops")
        check(not errors and not logged, f"no error on the page or on the extensions page {errors + logged}")
        p.reload(); p.wait_for_timeout(3000); check(any(b.marks(p).values()), "after a reload the page is checked again"); b.close(worker_stopped=True)

        print("Only when I ask")
        CHECK = "async () => { const t = (await chrome.tabs.query({url: 'https://www.amazon.in/s*'}))[0].id; return chrome.tabs.sendMessage(t, {type: 'checkNow'}); }"
        b = Browser(pw, a.chrome, ordinary, agree="ask"); shot(b.ext, "first-run-ask.png")
        p = b.open("/s?k=books"); prod = b.open(f"/dp/{ASINS[0]}"); p.bring_to_front(); p.wait_for_timeout(4000)
        check(not b.requests and not any(b.marks(p).values()), "nothing is checked by browsing")
        b.ext.evaluate(CHECK); p.wait_for_timeout(3000); n = len(b.requests)
        check(n > 0 and any(b.marks(p).values()) and prod.locator("nobookslop-ui").count() == 0, "Check this page checks that page")
        b.ext.evaluate(SET, {"sensitivity": "strict"}); p.wait_for_timeout(2500); check(len(b.requests) > n, "changing another setting does not stop it")
        p.reload(); p.wait_for_timeout(500); n = len(b.requests); p.wait_for_timeout(3000); check(len(b.requests) == n and not any(b.marks(p).values()), "a reload waits again")
        b.ext.evaluate(SET, {"mode": "always"}); p.wait_for_timeout(3000); check(len(b.requests) > n, "Always on starts it on the open page")
        b.ext.evaluate(SET, {"mode": "ask"}); p.wait_for_timeout(500); n = len(b.requests); p.wait_for_timeout(3000)
        check(len(b.requests) == n and not any(b.marks(p).values()), "back to asking stops it and clears the page"); b.close()

        print("F-14 order, payment and cart pages")
        carousel = page(f'<div><bds-unified-book-faceout data-csa-c-item-id="{ASINS[0]}" data-csa-c-binding="Paperback" style="display:block;width:160px;height:240px"></bds-unified-book-faceout></div>')
        b = Browser(pw, a.chrome, lambda q: ordinary(q) if re.match(r"/(dp|product-reviews)/", q) else carousel)
        for path in ("/gp/css/order-history", "/your-orders/orders", "/gp/buy/payselect/handlers/display.html", "/checkout/p/x/dp/", "/gp/cart/view.html", "/cart?ref=/dp/", "/gp/your-account/order-details", "/hz/wishlist/ls", "/ap/signin"):
            p = b.open(path); p.wait_for_timeout(500)
            t = b.ext.evaluate("async (u) => { const t = (await chrome.tabs.query({url: u + '*'}))[0]; return chrome.tabs.sendMessage(t.id, {type: 'getDiagnostics'}).then(() => 'runs', () => 'absent'); }", ORIGIN + path.split("?")[0])
            check(t == "absent", f"{path}: {t}"); p.close()
        check(not b.requests, "no request came from any of them")
        for path in ("/s?k=x", f"/Some-Title/dp/{ASINS[0]}/ref=x", f"/gp/product/{ASINS[0]}", "/amz-books/store?node=1", "/gp/bestsellers/books", "/b?node=976389031", "/Best-Sellers-Books/zgbs/books/"):
            p = b.open(path); p.wait_for_timeout(500)
            t = b.ext.evaluate("async (u) => { const t = (await chrome.tabs.query({url: u + '*'}))[0]; return chrome.tabs.sendMessage(t.id, {type: 'getDiagnostics'}).then(() => 'runs', () => 'absent'); }", ORIGIN + path.split("?")[0])
            check(t == "runs", f"{path}: {t}"); p.close()
        b.close()

        def site(bad):
            def answer(q: str):
                if q.startswith("/s?"):
                    return search([tile(x, f"Book {i}", f"Writer {i}") for i, x in enumerate(ASINS[:4])])
                x = (re.search(r"/(B0\w{8})", q) or ["", ""])[1]
                revs = [(1, "AI generated."), (1, "AI slop."), (1, "Written by AI.")] if x in bad else [(1, "Dull.")]
                return page(reviews(revs if "one_star" in q else [])) if q.startswith("/product-reviews/") else product(title=f"Title {x}", author=f"Writer {x}")
            return answer
        FLAGGED, CLEAN = ASINS[3], ASINS[0]

        print("A2 F-03 cards used again for another book; F-11 display state")
        b = Browser(pw, a.chrome, site([FLAGGED])); p = b.open("/s?k=x"); b.settle(p, 4)
        p.evaluate("""([a, b]) => { const q = (x) => document.querySelector(`[data-asin=${x}]`), x = q(a), y = q(b);
          const fill = (c, id, n) => { c.dataset.asin = id; c.querySelector('h2 span').textContent = 'Book ' + n; c.querySelectorAll('.card a').forEach((e) => { e.href = '/dp/' + id; }); c.querySelector('.a-row span').textContent = 'by Writer ' + n + ' | 1 January 2026'; };
          fill(x, b, 3); fill(y, a, 0); }""", [CLEAN, FLAGGED]); p.wait_for_timeout(1500); m1 = b.marks(p)
        b.ext.evaluate(SET, {"sensitivity": "balanced"}); p.wait_for_timeout(1500); m2 = b.marks(p)
        check(all(m[FLAGGED] == "slop" and m[CLEAN] == "none" for m in (m1, m2)), f"after the list is sorted again, and after a settings change, each book has its own verdict {m1} {m2}")
        card = p.locator(f"[data-asin={FLAGGED}]"); look = lambda: card.locator(".card").evaluate("e => [getComputedStyle(e).display, getComputedStyle(e).filter]")
        b.ext.evaluate(SET, {"hideMode": True}); p.wait_for_timeout(700); hidden = look(); b.ext.evaluate(SET, {"hideMode": False}); p.wait_for_timeout(700)
        check(hidden[0] == "none" and look()[0] == "block", "Hide flagged books off shows them again")
        card.locator("text=Show anyway").click(); b.ext.evaluate(SET, {"sensitivity": "strict"}); p.wait_for_timeout(700)
        check(look()[1] == "none" and not card.locator("nobookslop-ui >> text=Strong signs").is_visible() and card.locator("text=Hide again").is_visible(), "Show anyway survives a settings change")
        p.evaluate("""(h) => { setInterval(() => document.body.append(document.createElement('i')), 300); document.querySelector('.g').insertAdjacentHTML('beforeend', h); }""", tile(ASINS[8], "Late", "Late Writer"))
        p.wait_for_timeout(3000); check(p.locator(f"[data-asin={ASINS[8]}]").get_attribute("data-nbs") is not None, "A2 F-21: a book added to a page that never stops changing is seen"); b.close()

        print("A2 F-04 blocked books, F-19 focus, F-20 confirmations")
        b = Browser(pw, a.chrome, site([FLAGGED])); p = b.open(f"/dp/{FLAGGED}"); banner = p.locator("#nobookslop-banner"); banner.wait_for(); p.wait_for_timeout(1500)
        banner.locator("text=See full evidence").click(); shot(p, "a2-evidence.png"); p.keyboard.press("Escape")
        check(p.evaluate("() => { const s = document.activeElement.shadowRoot; return !!s && s.activeElement && s.activeElement.textContent; }") == "See full evidence", "focus returns to the button that opened the evidence")
        banner.locator("text=Report a wrong flag").click(); p.wait_for_timeout(300); said = banner.locator(".msg").inner_text()
        check("build" not in said and ("Report copied" in said or "could not be copied" in said), f"wrong-flag report says what to do next: {said}")
        banner.locator("text=Block this author").click(); p.wait_for_selector("text=Undo in Options."); p.wait_for_timeout(500); text = p.evaluate("() => document.getElementById('nobookslop-banner').shadowRoot.querySelector('.banner').textContent")
        check(p.locator("nobookslop-ui >> [role=status] >> text=Blocked. Books by").count() == 1, "the confirmation is visible")
        check("Blocked by you" in text and "generated by AI" not in text and "AI Slop" not in text, "a blocked book is not called AI-generated"); shot(p, "a2-blocked.png")
        p = b.open(f"/dp/{CLEAN}"); p.wait_for_timeout(1500); b.ext.evaluate("() => chrome.runtime.sendMessage({type: 'listAdd', list: 'blocked', value: 'Harbourline Press'})"); p.wait_for_timeout(1000)
        check("Blocked by you" in p.evaluate("() => document.getElementById('nobookslop-banner').shadowRoot.querySelector('.bh').textContent"), "blocking a publisher says the same"); b.close()

        print("A2 F-09 checks that could not be finished")
        b = Browser(pw, a.chrome, lambda q: site([])(q) if not q.startswith("/dp/") else (500, "")); p = b.open("/s?k=x"); p.wait_for_timeout(5000); n = len(b.requests)
        kept = b.ext.evaluate("async () => { const k = Object.keys(await chrome.storage.local.get(null)).filter((x) => x.startsWith('c:')).length; await chrome.storage.local.remove('rl'); return k; }")
        q2 = b.open("/s?k=x"); q2.wait_for_timeout(2500); check(kept == 0 and "none" not in b.marks(q2).values() and len(b.requests) > n, "a book whose page did not load is not reported as clean, and is tried again"); b.close()

        print("A2 F-12 private windows, F-14 failed saves, F-15 permissions")
        b = Browser(pw, a.chrome, site([]), agree=None); man = b.ext.evaluate("() => chrome.runtime.getManifest()")
        check(man["permissions"] == ["storage"] and man["host_permissions"] == [ORIGIN + "/*"] and not any("product-reviews" in x for x in man["content_scripts"][0]["matches"]), f"permissions {man['permissions'] + man['host_permissions']}")
        x = b.open("chrome://extensions"); i = x.evaluate("async (id) => (await chrome.developerPrivate.getExtensionInfo(id)).incognitoAccess", b.id); check(man["incognito"] == "not_allowed" and not i["isEnabled"], f"cannot be switched on for private windows {i}")
        b.ctx.service_workers[0].evaluate("() => { chrome.storage.local.set = () => Promise.reject(new Error('disk full')); }")
        b.ext.locator("button[data-mode=always]").click(); b.ext.wait_for_timeout(500)
        check("still off" in b.ext.inner_text("[role=status]") and b.ext.locator("[aria-pressed=true]").count() == 0, "first-run page does not claim to be on when the choice was not stored")
        o = b.open(f"chrome-extension://{b.id}/options/options.html"); sw = o.locator("[role=switch]").first; was = sw.get_attribute("aria-checked"); sw.click(); o.wait_for_timeout(500)
        check(sw.get_attribute("aria-checked") == was and o.locator("[role=alert]").count() == 1, "a switch that was not stored goes back and says so"); b.close()

        print("A2 F-18, F-23 first-run page and options text")
        b = Browser(pw, a.chrome, site([]), agree=None); text = b.ext.inner_text("body")
        check(all(w in text for w in ("you agree", "record in this browser of the books", "60 if it was flagged, 90 for an author", "private windows")), "the first-run page asks for agreement and says what is kept and for how long")
        with b.ext.expect_event("close", timeout=5000):
            b.ext.locator("text=Not now, leave it off").click()
        o = b.open(f"chrome-extension://{b.id}/options/options.html"); o.wait_for_timeout(500); shot(o, "a2-options.png"); text = o.inner_text("body")
        check("not turned on yet" in text and "Known AI authors" not in text and "v1.0.0" not in text and "not affiliated" in text and "@" in text, "options: off after Not now; no empty list, no roadmap; contact and Amazon notice shown"); b.close()

        print("A3 F-03 date, F-04 the same reviewers twice")
        LABEL = '<div class="a-expander-header"><span class="a-expander-prompt">Read more</span></div>'
        two = [(1, "AI slop."), (1, "Written by AI.")]
        def again(q: str):  # both reviewers are in the 1-star list and, with Amazon's "Read more" label, on the book's page
            if q.startswith("/s?"):
                return search([tile(ASINS[0], "Quiet Hills", "Neel Damle"), tile(ASINS[1], "Old Hills", "Anika Varde", "")])
            if ASINS[1] in q:
                three = two + [(1, "AI generated.")]
                return page(reviews(three if "one_star" in q else [])) if q.startswith("/product-reviews/") else product("Old Hills", date="1 July 1998", author="Anika Varde", revs=three)
            return page(reviews(two if "one_star" in q else [])) if q.startswith("/product-reviews/") else product("Quiet Hills", author="Neel Damle").replace('<div id="cm-cr-dp-review-list">', '<div id="cm-cr-dp-review-list">' + reviews(two).replace("</span></div>", "</span>" + LABEL + "</div>").replace("</span>" + LABEL, LABEL + "</span>"))
        b = Browser(pw, a.chrome, again); p = b.open("/s?k=x"); b.settle(p, 2); p.wait_for_timeout(500); m = b.marks(p)
        n = b.ext.evaluate("async (k) => (await chrome.storage.local.get(k))[k].computed.signals.find((s) => s.id === 'A1').n", f"c:amazon.in:{ASINS[0]}")
        check(n == 2 and m[ASINS[0]] == "review", f"two reviewers seen in two places are two readers ({n}), not enough for AI Slop"); check(m[ASINS[1]] == "none", "a book from 1998 is not marked, whatever three readers say")
        q2 = b.open(f"/dp/{ASINS[1]}"); q2.wait_for_timeout(2500); check(q2.locator("#nobookslop-banner").count() == 0, "nor on its own page"); b.close()

        print("A3 F-08 other languages")
        hindi = lambda h, lang=' lang="hi-in"': h.replace("<html>", f"<html{lang}>").replace(f"Hello, {READER_NAME}", f"नमस्ते, {READER_NAME}").replace("</body>", f"<h3>{READER_NAME} के लिए</h3></body>")
        b = Browser(pw, a.chrome, lambda q: hindi(ordinary("/s?") if "/s?" in q else product(), *([""] if "nolang" in q else [])))
        for path in ("/s?k=x", "/-/hi/s?k=x", f"/dp/{ASINS[0]}", "/s?k=nolang"):
            p = b.open(path); p.wait_for_timeout(1500); st = b.ext.evaluate("async (u) => { const t = (await chrome.tabs.query({})).find((x) => (x.url || '').endsWith(u)); return chrome.tabs.sendMessage(t.id, {type: 'getPageState'}); }", path)
            check(st["pageType"] == "language" and not b.requests and not any(b.marks(p).values()), f"{path}: a page in Hindi is left alone and the popup is told")
        h = b.ext.evaluate("async () => { const t = (await chrome.tabs.query({url: 'https://www.amazon.in/s*'}))[0]; return (await chrome.tabs.sendMessage(t.id, {type: 'getPageHtml'})).html; }")
        check(READER_NAME not in h, "a saved page in Hindi does not hold the first name"); b.close()
        b = Browser(pw, a.chrome, lambda q: page("Your cart") if "/gp/cart/" in q else ordinary(q.replace("/-/en/", "/"))); p = b.open("/-/en/s?k=x"); p.wait_for_timeout(4000); check(any(v == "none" for v in b.marks(p).values()), "an English page under /-/en/ is checked"); c = b.open("/-/en/gp/cart/view.html"); c.wait_for_timeout(500)
        check(b.ext.evaluate("async () => { const t = (await chrome.tabs.query({url: 'https://www.amazon.in/-/en/gp/cart/*'}))[0]; return chrome.tabs.sendMessage(t.id, {type: 'getPageState'}).then(() => false, () => true); }"), "the cart under a language prefix is still left out"); b.close()

        print("A3 F-09 pause, F-13 names, F-14 cards taken off the page")
        def check_page(q: str):
            return search([tile(x, f"Book {i}") for i, x in enumerate(ASINS)]).replace("padding:10px", "padding:10px;min-height:300px") if q.startswith("/s?") else page('<form action="/errors/validateCaptcha"></form>Enter the characters you see below')
        b = Browser(pw, a.chrome, check_page); first = b.open("/s?k=a"); other = b.open("/s?k=b"); other.wait_for_timeout(4000); late = b.open("/s?k=c"); late.wait_for_timeout(1500)
        for name, p in (("the page that met the check", first), ("another open page", other), ("a page opened during the pause", late)):
            p.evaluate("() => window.scrollTo(0, document.body.scrollHeight)"); p.wait_for_timeout(400); check("checking" not in b.marks(p).values(), f"no spinner on {name}")
        n = len(b.requests); b.ext.evaluate("async () => { const { rl } = await chrome.storage.local.get('rl'); rl.pausedUntil = Date.now() + 1500; await chrome.storage.local.set({ rl }); }"); p = b.open("/s?k=d"); p.wait_for_timeout(4500)
        check(len(b.requests) > n, "checking goes on by itself when the pause is over"); b.close()
        b = Browser(pw, a.chrome, site(ASINS[:4])); p = b.open("/s?k=x"); b.settle(p, 4); p.wait_for_timeout(400)
        names = p.evaluate("() => [...document.querySelectorAll('nobookslop-ui')].flatMap((h) => [...h.shadowRoot.querySelectorAll('button')].filter((x) => x.offsetParent).map((x) => [x.textContent, x.getAttribute('aria-label') || x.textContent]))")
        check(len(names) == 8 and len({n for _, n in names}) == 8 and all(t.split()[0] in n for t, n in names), f"every button names its book: {names[:2]}"); b.close()
        b = Browser(pw, a.chrome, ordinary); p = b.open("/s?k=x"); p.wait_for_timeout(9000); cdp = b.ctx.new_cdp_session(p); cdp.send("Performance.enable")
        def nodes() -> int:
            cdp.send("HeapProfiler.collectGarbage"); return int(next(x["value"] for x in cdp.send("Performance.getMetrics")["metrics"] if x["name"] == "Nodes"))
        seen = []
        for _ in range(3):
            for _ in range(30):
                p.evaluate("() => { const g = document.querySelector('.g'); g.replaceChildren(...[...g.children].map((c) => { const x = c.cloneNode(true); x.querySelectorAll('nobookslop-ui').forEach((e) => e.remove()); x.removeAttribute('data-nbs'); return x; })); }"); p.wait_for_timeout(120)
            p.wait_for_timeout(1500); seen.append(nodes())
        check(seen[2] - seen[0] < 200, f"cards that were redrawn are let go (nodes {seen})"); b.close()

    print(f"\n{'FAILED' if fails else 'PASSED'}: {len(fails)} failure(s)")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
