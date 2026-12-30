#!/usr/bin/env python3
"""
Fails when a file in the project holds Amazon account identifiers: customer and session IDs, CSRF tokens
(review A1, F-06). build.py --zip runs it first; run it by hand before the first push and after adding a fixture.

  python tools/check_private.py [FOLDER] [--deny FILE]     default: the project folder

--deny (or NBS_DENY_FILE) names a text file kept outside the repository, one word or name per line, for example real
authors used while testing. A line that holds one of them is reported too.

Values are never printed, only the file, the line and the kind.
"""
from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path

PATTERNS = {  # each needs a value after the name, so code that only mentions the name passes
    "customer ID": re.compile(r"customerId\W{1,12}A[A-Z0-9]{9,20}\b"),
    "session ID": re.compile(r"\b\d{3}-\d{7}-\d{7}\b"),
    "CSRF token": re.compile(r"csrf[\w-]*\W{1,12}[A-Za-z0-9+/=_-]{20,}", re.I),
    "account ID": re.compile(r"\bamzn1\.account\.\w+"),
}
TEXT_SUFFIXES = {".html", ".htm", ".js", ".json", ".md", ".py", ".css", ".txt"}
SKIP_DIRS = {".git", "dist", "node_modules", "__pycache__"}


def scan(root: Path, deny: Path | None = None) -> list[str]:
    found = []
    deny = deny or (Path(os.environ["NBS_DENY_FILE"]) if os.environ.get("NBS_DENY_FILE") else None)
    names = [x.strip().lower() for x in deny.read_text(encoding="utf-8").splitlines() if x.strip()] if deny else []
    for f in sorted(root.rglob("*")):
        if not f.is_file() or f.suffix.lower() not in TEXT_SUFFIXES or SKIP_DIRS & set(f.relative_to(root).parts):
            continue
        for n, line in enumerate(f.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
            found += [f"{f.relative_to(root).as_posix()}:{n}: {kind}" for kind, p in PATTERNS.items() if p.search(line)]
            if any(x in line.lower() for x in names):
                found.append(f"{f.relative_to(root).as_posix()}:{n}: name on the deny list")
    return found


def main() -> int:
    p = argparse.ArgumentParser(description="Look for Amazon account identifiers in project files.")
    p.add_argument("folder", nargs="?", type=Path, default=Path(__file__).resolve().parent.parent)
    p.add_argument("--deny", type=Path, help="text file of names that must not appear, kept outside the project")
    a = p.parse_args()
    if not a.folder.is_dir():
        sys.exit(f"not a folder: {a.folder}")
    found = scan(a.folder, a.deny)
    print("\n".join(found) if found else f"no account identifiers in {a.folder}")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
