#!/usr/bin/env python3
"""
Turns a saved amazon.in page into a test fixture with personal details removed.

Pages saved with Diagnostics > Save this page from v0.1.6 on are already clean. This tool is for pages saved by
older versions or by the browser. It runs the extension's own cleaner (src/content/sanitize.js) in Chrome with the
network blocked, then refuses to write a file that still holds account identifiers.

Requires: pip install playwright. Usage:
  python tools/make_real_fixture.py SAVED.html OUT.html [--raw-reviews] [--chrome PATH]
Fixtures hold Amazon's content and reviewers' text. Keep them out of the public repository (see .gitignore).
"""
from __future__ import annotations

import argparse
import re
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

from check_private import scan

CLEANER = Path(__file__).resolve().parent.parent / "src" / "content" / "sanitize.js"
DRAWN_REVIEW_LIST = "ul.arp-review-items"  # drawn by Amazon's scripts; a fetched page does not have it


def main() -> None:
    p = argparse.ArgumentParser(description="Saved Amazon page to test fixture, personal details removed.")
    p.add_argument("src", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--raw-reviews", action="store_true", help="empty the drawn review list, keep its JSON, as a fetch receives it")
    p.add_argument("--chrome", help="Chrome/Chromium executable (default: Playwright's)")
    a = p.parse_args()
    if not a.src.is_file():
        sys.exit(f"not found: {a.src}")
    # Amazon's scripts must not run here; the account greeting and JSON data stay for the cleaner to read.
    page_html = re.sub(r"(?is)<script(?![^>]*application/json)[^>]*>.*?</script>", "", a.src.read_text(encoding="utf-8", errors="replace"))
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=a.chrome, args=["--headless=new"])
        page = browser.new_page()
        page.route("**/*", lambda rt: rt.abort())
        page.set_content(page_html, wait_until="domcontentloaded")
        page.evaluate("globalThis.NBS = {};" + CLEANER.read_text(encoding="utf-8") + ";0")
        if a.raw_reviews:
            page.evaluate("(s) => document.querySelectorAll(s).forEach((u) => u.replaceChildren())", DRAWN_REVIEW_LIST)
        clean = page.evaluate("() => NBS.sanitize.pageHtml(document)")
        browser.close()
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "page.html").write_text(clean, encoding="utf-8")
        found = scan(Path(tmp))
    if found:
        sys.exit("still holds account identifiers, not written:\n  " + "\n  ".join(found))
    a.out.parent.mkdir(parents=True, exist_ok=True)
    a.out.write_text(clean, encoding="utf-8")
    print(f"wrote {a.out} ({len(clean):,} chars, was {len(page_html):,}). Look through it before sharing it.")


if __name__ == "__main__":
    main()
