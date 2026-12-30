#!/usr/bin/env python3
"""
noBookSlop interface test in Chrome, against hunney_bedjur design system v3.2: every state of the popup, the options and
first-run pages, the notices, the evidence panel, Undo, the keyboard, and an audit of the rendered styles.

Build first: python tools/build.py --target chromium --test-build   (never ship that build)
Usage: python tests/e2e/run_ui.py [--chrome PATH] [--shots DIR]
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

from run_regressions import ASINS, ORIGIN, SET, Browser, page, product, reviews, search, tile

ACCUSED = [(1, "AI generated."), (1, "AI slop."), (1, "Written by AI.")]
SLOP, REVIEW, CLEAN = ASINS[0], ASINS[1], ASINS[2]

# Rendered styles that v3.2 forbids, in the page and in noBookSlop's own shadow roots.
AUDIT = r"""() => {
  const out = [], seen = [];
  const walk = (root) => { for (const e of root.querySelectorAll('*')) { seen.push(e); if (e.shadowRoot) walk(e.shadowRoot); } };
  const own = [...document.querySelectorAll('nobookslop-ui')];
  if (own.length || location.protocol !== 'chrome-extension:') own.forEach((e) => e.shadowRoot && walk(e.shadowRoot)); else walk(document.body);
  const lum = (c) => { const v = c.slice(0, 3).map((x) => { x /= 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
  const rgb = (s) => { const m = (s.match(/[\d.]+/g) || []).map(Number); return m.length < 3 ? null : m.length === 3 ? [...m, 1] : m; };
  const up = (e) => e.parentElement || (e.getRootNode().host || null);
  const ground = (e) => { for (let x = e; x; x = up(x)) { const c = rgb(getComputedStyle(x).backgroundColor); if (c && c[3] > .99) return c; } return [255, 255, 255, 1]; };
  for (const e of seen) {
    if (!e.getClientRects().length || ['STYLE', 'SCRIPT'].includes(e.tagName) || e.closest('svg') && e.tagName !== 'svg') continue;
    const s = getComputedStyle(e), who = `${e.tagName.toLowerCase()}.${e.getAttribute('class') || ''}`;
    const text = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').trim();
    if (text) {
      if (parseFloat(s.fontSize) < 12) out.push(`${who}: text of ${s.fontSize}`);
      if (s.textTransform !== 'none' || s.letterSpacing !== 'normal') out.push(`${who}: transformed or spaced text`);
      if (/[·→←✕✓•]|\p{Extended_Pictographic}/u.test(text)) out.push(`${who}: symbol in "${text}"`);
      const a = lum(rgb(s.color)), b = lum(ground(e)), r = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      if (r < 4.5) out.push(`${who}: contrast ${r.toFixed(2)} for "${text.slice(0, 40)}"`);
    }
    if (parseFloat(s.borderLeftWidth) > 1 && !/spin/.test(who)) out.push(`${who}: left edge ${s.borderLeftWidth}`);
    if (parseFloat(s.borderTopWidth) > 1 && !/spin/.test(who) || parseFloat(s.borderBottomWidth) > 1 && !/band|dh|spin/.test(who)) out.push(`${who}: coloured edge`);
    if (s.boxShadow !== 'none' || /gradient/.test(s.backgroundImage)) out.push(`${who}: shadow or gradient`);
    if (['BUTTON', 'A'].includes(e.tagName) || ['button', 'switch', 'radio'].includes(e.getAttribute('role'))) {
      if (!(e.getAttribute('aria-label') || e.textContent.trim())) out.push(`${who}: no name`);
      const b = e.getBoundingClientRect(); if (e.tagName === 'BUTTON' && (b.height < 24 || b.width < 24)) out.push(`${who}: target ${b.width}x${b.height}`);
    }
    if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && s.overflowX !== 'visible' && s.display !== 'inline') out.push(`${who}: overflows sideways`);
  }
  const filled = seen.filter((e) => /(^| )primary( |$)/.test(e.getAttribute('class') || '') && e.getClientRects().length).length;
  return { problems: [...new Set(out)], filled, wide: document.documentElement.scrollWidth > innerWidth };
}"""

# The popup asks for the active tab, which in a test is the popup itself. This answers with an amazon.in tab instead.
FAKE = """(cfg) => { const q = chrome.tabs.query.bind(chrome.tabs), m = chrome.tabs.sendMessage.bind(chrome.tabs), r = chrome.runtime.sendMessage.bind(chrome.runtime);
  chrome.tabs.query = async (x) => (x.active ? [{ id: cfg.tab || 1, url: cfg.url }] : q(x));
  if (cfg.state !== undefined) chrome.tabs.sendMessage = async (id, msg) => { if (msg.type !== 'getPageState') return m(id, msg); if (!cfg.state) throw new Error('no receiver'); return cfg.state; };
  if (cfg.pause) chrome.runtime.sendMessage = async (msg) => (msg.type === 'getPause' ? cfg.pause : r(msg));
  if (cfg.denied) chrome.permissions.contains = async () => false;
  window.close = () => { window.closedByCode = true; }; }"""


def state(**kw) -> dict:
    counts = dict(blocked=0, known=0, slop=0, review=0, checking=0, later=0, unclear=0, none=0)
    counts.update({k: kw.pop(k) for k in list(kw) if k in counts})
    return {**dict(pageType="search", counts=counts, signedIn=True, paused=None, layoutOk=True, enabled=True, checking=True), **kw}


def main() -> int:
    ap = argparse.ArgumentParser(description="noBookSlop interface test")
    ap.add_argument("--chrome")
    ap.add_argument("--shots", type=Path)
    a = ap.parse_args()
    fails: list[str] = []

    def check(ok: bool, msg: str) -> None:
        print(("  ok   " if ok else "  FAIL ") + msg)
        if not ok:
            fails.append(msg)

    def shot(p, name: str, full: bool = True) -> None:
        if a.shots:
            a.shots.mkdir(parents=True, exist_ok=True)
            p.screenshot(path=str(a.shots / f"{name}.png"), full_page=full)

    def audit(p, name: str, filled: int | None = None) -> None:
        r = p.evaluate(AUDIT)
        check(not r["problems"] and not r["wide"], f"{name}: styles {r['problems'] or 'as specified'}{', page scrolls sideways' if r['wide'] else ''}")
        if filled is not None:
            check(r["filled"] == filled, f"{name}: {r['filled']} filled button(s), expected {filled}")

    def site(q: str):
        if q.startswith("/s?"):
            return search([tile(SLOP, "Herbal Cures", "Mara Ellison"), tile(REVIEW, "Kyoto in a Week", "Jonah Hartwell"), tile(CLEAN, "The Salt Road", "Anika Varde")])
        if q.startswith("/product-reviews"):
            return page(reviews(ACCUSED if SLOP in q else ACCUSED[:1] if REVIEW in q else [(1, "Dull.")]) if "one_star" in q else "")
        who = "Mara Ellison" if SLOP in q else "Jonah Hartwell" if REVIEW in q else "Anika Varde"
        return product(title="Herbal Cures" if SLOP in q else "Kyoto in a Week" if REVIEW in q else "The Salt Road", author=who)

    with sync_playwright() as pw:
        b = Browser(pw, a.chrome, site, agree=None)
        popup_url = f"chrome-extension://{b.id}/popup/popup.html"

        def popup(url=f"{ORIGIN}/s?k=x", **cfg):
            p = b.ctx.new_page()
            p.set_viewport_size({"width": 380, "height": 520})
            p.on("pageerror", lambda e: check(False, f"popup error: {e}"))
            p.add_init_script(f"({FAKE})({json.dumps(dict(url=url, **cfg))})")
            p.goto(popup_url)
            p.wait_for_selector("#title", timeout=8000)
            return p

        print("First run")
        b.ext.set_viewport_size({"width": 1280, "height": 900})
        audit(b.ext, "first run", 1); shot(b.ext, "first-run")
        BRAND = """() => ({ logo: document.querySelectorAll('.band img.logo[alt=noBookSlop]').length && document.querySelector('.band img.logo').naturalWidth > 0, claw: document.querySelectorAll('.claw').length, badger: [...document.querySelectorAll('img')].filter((i) => i.src.endsWith('publisher.png')).length })"""
        brand = lambda p, badgers, name: check(p.evaluate(BRAND) == {"logo": True, "claw": 0, "badger": badgers}, f"{name}: the noBookSlop logo in the band, no claw mark, badger only beside the publisher {p.evaluate(BRAND)}")
        brand(b.ext, 1, "first run"); check("talktohunney.bedjur@gmail.com" in b.ext.inner_text(".publisher"), "first run: the contact address stands beside the badger")
        p = popup(); check("not turned on yet" in p.inner_text("#title"), "popup before agreeing"); audit(p, "popup, not agreed", 1); shot(p, "popup-not-agreed"); p.close()
        b.ext.locator("button[data-mode=ask]").click(); b.ext.wait_for_selector("text=noBookSlop is on.")
        check(b.ext.evaluate("() => document.activeElement.textContent") == "noBookSlop is on.", "the focus is on the new title after the choice")
        b.ext.locator("text=Check as I browse instead").click(); b.ext.wait_for_selector("text=Check only when I ask instead")
        check(b.ext.evaluate("async () => (await chrome.storage.local.get('settings')).settings.mode") == "always", "the other way of checking can be chosen on the same page")
        audit(b.ext, "first run, on", 1); shot(b.ext, "first-run-on")
        b.ext.reload(); b.ext.wait_for_timeout(300); check("noBookSlop is on." in b.ext.inner_text("h1"), "opened again, the page says it is on")

        print("Popup states")
        resume = int((time.time() + 1500) * 1000)
        STATES = [  # name, title contains, filled buttons, what the popup is told
            ("loading", "Checking the books", 0, dict(state=state(slop=1, checking=3, none=4, later=12))),
            ("partial", "3 books marked", 0, dict(state=state(slop=2, review=1, none=17, unclear=2))),
            ("success", "No book marked", 0, dict(state=state(none=16))),
            ("many-kinds", "7 books marked", 0, dict(state=state(slop=3, known=1, review=2, blocked=1, none=23))),
            ("empty", "No books found", 0, dict(state=state())),
            ("error", "could not be read", 0, dict(state=state(layoutOk=False))),
            ("language", "not in English", 0, dict(state=state(pageType="language"))),
            ("paused", "Paused until", 0, dict(state=state(slop=1, none=3), pause=dict(pausedUntil=resume, pauseReason="robot-check"))),
            ("denied", "can't read amazon.in", 1, dict(state=None, denied=True)),
            ("signed-out", "1 book marked", 0, dict(state=state(slop=1, none=15, signedIn=False))),
            ("not-running", "Nothing is checked", 0, dict(state=None)),
            ("elsewhere", "Open a book page", 1, dict(url="https://example.org/")),
            ("other-amazon", "not supported", 1, dict(url="https://www.amazon.com/s?k=x")),
            ("product", "Strong signs of AI", 0, dict(state=state(slop=1, pageType="product"))),
            ("not-a-book", "not a book", 0, dict(state=state(pageType="product-not-book"))),
        ]
        for name, title, filled, cfg in STATES:
            p = popup(**cfg); got = p.inner_text("#title"); check(title in got, f"{name}: \"{got}\""); audit(p, f"popup, {name}", filled); shot(p, f"popup-{name}"); p.close()
        b.ext.evaluate(SET, {"mode": "ask"})
        p = popup(state={**state(), "checking": False}); check(p.locator("text=Check this page").count() == 1, "only when I ask: the popup offers the check"); audit(p, "popup, ask", 1); shot(p, "popup-ask"); p.close()
        b.ext.evaluate(SET, {"mode": "always"})

        p = popup(state=state(none=3)); brand(p, 0, "popup"); sw = p.locator("[role=switch]"); sw.focus(); p.keyboard.press("Space"); p.wait_for_selector("text=Off for amazon.in")
        check(p.evaluate("() => document.activeElement.id") == "title", "switched off from the keyboard: the focus goes to the title"); audit(p, "popup, off", 1); shot(p, "popup-off")
        p.locator("text=Turn on for amazon.in").click(); p.wait_for_selector("[role=switch]"); check(b.ext.evaluate("async () => (await chrome.storage.local.get('settings')).settings.marketplaces['amazon.in']"), "Turn on turns it on again"); p.close()

        print("On the page")
        s = b.open("/s?k=x"); b.settle(s, 3); m = b.marks(s); check([m[x] for x in (SLOP, REVIEW, CLEAN)] == ["slop", "review", "none"], f"verdicts {m}")
        audit(s, "search results", 0); shot(s, "page-search")
        CLAWS = "() => [...document.querySelectorAll('nobookslop-ui')].filter((e) => e.shadowRoot.querySelector('.claw')).map((e) => e.shadowRoot.querySelector('.claw').closest('.slop,.cslop,.banner,.drawer').className)"
        check(s.evaluate(CLAWS) == ["slop"], f"the claw mark stands on the greyed-out notice only: {s.evaluate(CLAWS)}")
        tid = b.ext.evaluate("async () => (await chrome.tabs.query({url: 'https://www.amazon.in/s*'}))[0].id")
        p = popup(tab=tid); check(p.inner_text("#title") == "2 books marked", f"the popup counts the real page: {p.inner_text('#title')}")
        p.locator("text=Report a problem with this page").click(); p.wait_for_timeout(200); audit(p, "popup, report"); shot(p, "popup-report")
        p.locator("text=Copy diagnostic report").click(); p.wait_for_timeout(400); said = p.inner_text("[role=status]"); check("Copied" in said or "Copy the text below" in said, f"the report is handed over: {said}"); shot(p, "popup-report-copied")
        with p.expect_download(timeout=5000) as d:
            p.locator("text=Save this page").click()
        check(d.value.suggested_filename.startswith("nobookslop-amazon.in-search-"), f"the page is saved as {d.value.suggested_filename}")
        p.locator("text=Back").click(); p.wait_for_selector("text=2 books marked"); check(True, "Back returns to the page view"); p.close()

        s.bring_to_front(); why = s.locator(f"[data-asin={SLOP}] nobookslop-ui >> text=Why?"); why.focus(); s.keyboard.press("Enter"); dlg = s.locator("nobookslop-ui >> role=dialog"); dlg.wait_for()
        audit(s, "evidence panel", 0); check(s.evaluate(CLAWS) == ["slop"] and s.evaluate("() => [...document.querySelectorAll('nobookslop-ui')].map((e) => e.shadowRoot.querySelector('.dh')).filter(Boolean).map((d) => [d.querySelector('img').alt, d.querySelector('img').naturalWidth > 0, d.textContent.trim()])[0]") == ["noBookSlop", True, ""], "evidence panel: the full noBookSlop logo, no title beside it, no claw mark"); shot(s, "page-evidence", full=False)
        names = []
        for _ in range(6):
            names.append(s.evaluate("() => { let e = document.activeElement; while (e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; return e.getAttribute('aria-label') || e.textContent; }")); s.keyboard.press("Tab")
        check(names[0].startswith("Close") and names[4] == names[0] and "Rescan" in names and "Report a wrong flag" in names, f"Tab stays inside the panel: {names}")
        s.keyboard.press("Escape"); check(dlg.count() == 0 and s.evaluate("() => document.activeElement.shadowRoot.activeElement.textContent") == "Why?", "Esc closes it and the focus returns to Why?")

        prod = b.open(f"/dp/{REVIEW}"); prod.wait_for_selector("#nobookslop-banner"); prod.wait_for_timeout(1500); audit(prod, "banner, Review first", 1); shot(prod, "page-banner-review")
        prod.goto(f"{ORIGIN}/dp/{SLOP}"); ban = prod.locator("#nobookslop-banner"); ban.wait_for(); prod.wait_for_timeout(1500); audit(prod, "banner, AI Slop", 1); shot(prod, "page-banner-slop")
        LISTS = "async () => (await chrome.storage.local.get('lists')).lists || { trusted: [], blocked: [] }"
        ban.locator("text=Block this author").focus(); prod.keyboard.press("Enter"); prod.wait_for_selector("text=Blocked by you"); prod.wait_for_timeout(300)
        check(b.ext.evaluate(LISTS)["blocked"] == ["Mara Ellison"], "Block stores the author"); audit(prod, "banner, blocked, with the confirmation"); shot(prod, "page-banner-blocked", full=False)
        check(prod.evaluate("() => document.activeElement.shadowRoot.activeElement.textContent") == "Undo", "blocked from the keyboard: the focus is on Undo")
        prod.keyboard.press("Enter"); prod.wait_for_selector("#nobookslop-banner >> text=AI Slop: strong signs"); check(b.ext.evaluate(LISTS) == {"trusted": [], "blocked": []}, "Undo puts the lists and the notice back")
        ban.locator("text=trust this author").click(); prod.wait_for_selector("text=will not be flagged"); check(ban.count() == 0, "trusted: the notice goes"); prod.locator("nobookslop-ui >> text=Undo").click(); ban.wait_for(); check(True, "Undo brings it back")
        ban.locator("text=trust this author").click(); prod.wait_for_selector("text=will not be flagged"); b.ext.evaluate("() => chrome.runtime.sendMessage({type: 'listAdd', list: 'blocked', value: 'Somebody Else'})"); prod.locator("nobookslop-ui >> text=Undo").click(); prod.wait_for_selector("text=could not be undone here")
        check(b.ext.evaluate(LISTS) == {"trusted": ["Mara Ellison"], "blocked": ["Somebody Else"]}, "Undo is refused when the lists have changed since, and says so")

        # The list ships empty, so an invented entry stands in for it.
        b.ext.evaluate("""() => chrome.storage.local.set({ known: { fetchedAt: Date.now(), list: { version: 1, updated: '2026-12-29', authors: [{ name: 'Anika Varde', evidence: 'Invented entry for this test.' }] } } })""")
        s.bring_to_front(); s.reload(); b.settle(s, 3); m = b.marks(s); check(m[CLEAN] == "known", f"a listed author's book is marked {m[CLEAN]}"); audit(s, "search results with Known AI Author", 0); shot(s, "page-known")
        prod.goto(f"{ORIGIN}/dp/{CLEAN}"); ban.wait_for(); prod.wait_for_timeout(1500); audit(prod, "banner, Known AI Author", 1); shot(prod, "page-banner-known"); ban.locator("text=See full evidence").click(); audit(prod, "evidence, Known AI Author"); prod.keyboard.press("Escape")

        print("Options")
        o = b.open(f"chrome-extension://{b.id}/options/options.html"); o.wait_for_selector("text=Your lists"); o.wait_for_timeout(300); audit(o, "options", 0); brand(o, 1, "options"); shot(o, "options")
        o.locator("[aria-label='When to check'] [aria-checked=true]").focus(); o.keyboard.press("ArrowRight"); o.wait_for_timeout(300)
        check(b.ext.evaluate("async () => (await chrome.storage.local.get('settings')).settings.mode") == "ask" and o.evaluate("() => document.activeElement.textContent") == "Only when I ask", "the arrow keys move the choice and save it")
        o.keyboard.press("ArrowRight"); o.wait_for_timeout(300)
        o.locator("[aria-label='Remove Mara Ellison']").click(); o.wait_for_selector("text=Removed Mara Ellison."); check(o.evaluate("() => document.activeElement.textContent") == "Undo", "Remove offers Undo and moves the focus there"); shot(o, "options-undo")
        o.keyboard.press("Enter"); o.wait_for_selector("[aria-label='Remove Mara Ellison']"); check("Mara Ellison" in b.ext.evaluate(LISTS)["trusted"], "Undo adds the name again")
        kept = "async () => Object.keys(await chrome.storage.local.get(null)).filter(k => k.startsWith('c:')).length"; n = b.ext.evaluate(kept)
        o.locator("text=Clear saved results").click(); check(o.evaluate("() => document.activeElement.textContent") == "Keep them" and b.ext.evaluate(kept) == n, "Clear asks first, with the focus on Keep them"); shot(o, "options-clear")
        o.locator("text=Keep them").click(); check(b.ext.evaluate(kept) == n, "Keep them keeps them")
        o.locator("text=Clear saved results").click(); o.locator(f"text=Clear {n} saved books").last.click(); o.wait_for_selector("text=No saved books."); check(b.ext.evaluate(kept) == 0, f"{n} saved books cleared after the second press")
        o.set_viewport_size({"width": 400, "height": 800}); audit(o, "options, 400 px wide"); shot(o, "options-narrow")
        o.set_viewport_size({"width": 1280, "height": 900}); o.emulate_media(forced_colors="active"); o.wait_for_timeout(200); shot(o, "options-contrast-theme"); o.close()
        v = b.open(f"chrome-extension://{b.id}/pages/privacy.html"); audit(v, "privacy page"); brand(v, 0, "privacy page"); shot(v, "privacy")
        b.ext.goto(f"chrome-extension://{b.id}/onboarding/onboarding.html"); b.close()

    print(f"\n{'FAILED' if fails else 'PASSED'}: {len(fails)} failure(s)")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
