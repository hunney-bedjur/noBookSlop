#!/usr/bin/env python3
"""
noBookSlop build: writes one unpacked extension per browser family from src/.

  dist/chromium/   Chrome, Edge, Brave, Opera, Vivaldi (Manifest V3 service worker)
  dist/firefox/    Firefox (Manifest V3 event page, gecko settings, data-collection declaration)

Optionally zips each folder for store upload. Standard library only; Python 3.9+.

Configuration (all optional for a local test build), in order of precedence:
  command-line flags > environment variables (NBS_REPO_URL, NBS_PRIVACY_URL, NBS_CONTACT_EMAIL, NBS_FIREFOX_ID) > config.json
  beside the project. --zip writes store packages and refuses when something a store needs is missing.
See config.example.json for every key.
"""
from __future__ import annotations

import argparse
import html
import json
import os
import re
import shutil
import sys
import zipfile
from pathlib import Path

from check_private import scan

PROJECT_ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = PROJECT_ROOT / "src"
MANIFEST_TEMPLATE = Path(__file__).resolve().parent / "manifest.base.json"
KNOWN_LIST_PATH = PROJECT_ROOT / "known-authors.json"  # the list also served from the repository
PRIVACY_PATH = PROJECT_ROOT / "PRIVACY.md"  # the policy; the same text goes on the website
PRIVACY_MARK = "<!-- PRIVACY.md is written here by tools/build.py -->"
DEFAULT_CONFIG = PROJECT_ROOT / "config.json"
DEFAULT_OUT = PROJECT_ROOT / "dist"
TARGETS = ("chromium", "firefox")
# Firefox needs an add-on ID in Manifest V3. Used only when none is configured; fine for
# about:debugging test loads, never for an addons.mozilla.org upload.
LOCAL_FIREFOX_ID = "nobookslop-local-test@invalid"
URL_PATTERN = re.compile(r"^https://[^\s<>]+$")  # store-facing URLs must be https and free of placeholders
EMAIL_PATTERN = re.compile(r"^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$")
KEYS = ("repo_url", "privacy_url", "contact_email", "firefox_id", "known_authors_url")
SHIPPED = {".js", ".html", ".css", ".png", ".svg", ".json"}  # any other file in src/ is a leftover and is refused
ZIP_TIME = (1980, 1, 1, 0, 0, 0)  # fixed, so the same source always gives the same package
GITHUB_REPO = re.compile(r"^https://github\.com/([^/]+)/([^/]+)$")
KNOWN_LIST_FILE = "known-authors.json"
KNOWN_LIST_BRANCH = "main"


def load_config(path: Path, args: argparse.Namespace) -> dict:
    cfg = {}
    if path.is_file():
        try:
            cfg = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as e:
            sys.exit(f"config file {path} is not valid JSON: {e}")
    env = {"repo_url": os.environ.get("NBS_REPO_URL"), "privacy_url": os.environ.get("NBS_PRIVACY_URL"),
           "firefox_id": os.environ.get("NBS_FIREFOX_ID"), "known_authors_url": os.environ.get("NBS_KNOWN_AUTHORS_URL"),
           "contact_email": os.environ.get("NBS_CONTACT_EMAIL")}
    cli = {"repo_url": args.repo_url, "privacy_url": args.privacy_url, "firefox_id": args.firefox_id,
           "known_authors_url": args.known_authors_url, "contact_email": args.contact_email}
    out = {}
    for key in KEYS:
        out[key] = cli[key] or env[key] or cfg.get(key) or None
    if not out["known_authors_url"] and out["repo_url"]:
        out["known_authors_url"] = known_list_url_from_repo(out["repo_url"])
    for key in ("repo_url", "privacy_url", "known_authors_url"):
        if out[key] and not URL_PATTERN.match(out[key]):
            sys.exit(f"{key} must be an https URL without placeholders, got: {out[key]}")
    if out["contact_email"] and not EMAIL_PATTERN.match(out["contact_email"]):
        sys.exit(f"contact_email is not an e-mail address: {out['contact_email']}")
    return out


def known_list_url_from_repo(repo_url: str) -> str | None:
    """The list file on the repository's default branch, served as plain JSON by GitHub."""
    m = GITHUB_REPO.match(repo_url.rstrip("/"))
    return f"https://raw.githubusercontent.com/{m.group(1)}/{m.group(2)}/{KNOWN_LIST_BRANCH}/{KNOWN_LIST_FILE}" if m else None


def bundled_known_js(path: Path) -> str:
    """The repository's known-authors.json, shipped inside the extension so the list works offline."""
    data = json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {"version": 1, "updated": None, "authors": []}
    if not isinstance(data.get("authors"), list):
        sys.exit(f"{path}: 'authors' must be a list")
    return ("/* noBookSlop: bundled known AI authors list, written by tools/build.py from known-authors.json. Do not edit. */\n"
            "globalThis.NBS = globalThis.NBS || {};\n"
            f"globalThis.NBS.KNOWN_AUTHORS = {json.dumps(data, ensure_ascii=False)};\n")


def policy_html(markdown: str) -> str:
    """PRIVACY.md as HTML. Covers what the policy uses: headings, paragraphs, bullets, one-level tables, bold and links."""
    def inline(s: str) -> str:
        s = html.escape(s, quote=False)
        s = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", s)
        return re.sub(r"\[(.+?)\]\(((?:https://|mailto:)[^)\s]+)\)", r'<a href="\2" target="_blank" rel="noopener">\1</a>', s)
    out = []
    for block in re.split(r"\n\s*\n", markdown.strip()):
        lines = block.splitlines()
        if m := re.match(r"(#{1,3}) (.+)", lines[0]):
            out.append(f"<h{len(m[1])}>{inline(m[2])}</h{len(m[1])}>")
        elif lines[0].startswith("- "):
            out.append("<ul>" + "".join(f"<li>{inline(x[2:])}</li>" for x in lines) + "</ul>")
        elif lines[0].startswith("|"):
            rows = [[inline(c.strip()) for c in x.strip("| ").split("|")] for x in lines if not re.fullmatch(r"[|\s:-]+", x)]
            cells = lambda row, tag: "<tr>" + "".join(f"<{tag}>{c}</{tag}>" for c in row) + "</tr>"
            out.append("<table>" + cells(rows[0], "th") + "".join(cells(r, "td") for r in rows[1:]) + "</table>")
        else:
            out.append(f"<p>{inline(' '.join(lines))}</p>")
    return "\n".join(out)


def write(path: Path, text: str) -> None:
    path.write_bytes(text.encode("utf-8"))  # bytes, so Windows does not change the line ends


def write_privacy_page(dest: Path) -> None:
    page = dest / "pages" / "privacy.html"
    template = page.read_text(encoding="utf-8")
    if PRIVACY_MARK not in template or not PRIVACY_PATH.is_file():
        sys.exit("privacy page: PRIVACY.md or its placeholder is missing")
    write(page, template.replace(PRIVACY_MARK, policy_html(PRIVACY_PATH.read_text(encoding="utf-8"))))


def manifest_for(target: str, template: dict, cfg: dict) -> dict:
    m = {k: v for k, v in template.items() if k not in ("background_files", "chromium", "firefox")}
    m.update(template[target])
    if cfg.get("known_authors_url"):  # the background downloads the list from this host
        origin = re.match(r"^(https://[^/]+)", cfg["known_authors_url"]).group(1) + "/*"
        m["host_permissions"] = m["host_permissions"] + ([origin] if origin not in m["host_permissions"] else [])
    if target == "firefox":
        m["background"] = {"scripts": template["background_files"]}
        gecko = m["browser_specific_settings"]["gecko"]
        gecko["id"] = cfg["firefox_id"] or LOCAL_FIREFOX_ID
    return m


def build_config_js(target: str, cfg: dict, test_build: bool) -> str:
    data = {"repoUrl": cfg["repo_url"], "privacyUrl": cfg["privacy_url"], "contactEmail": cfg["contact_email"], "knownAuthorsUrl": cfg.get("known_authors_url"), "browser": target,
            "shadowMode": "open" if test_build else "closed"}
    return ("/* noBookSlop: per-build values, written by tools/build.py. Do not edit. */\n"
            "globalThis.NBS = globalThis.NBS || {};\n"
            f"globalThis.NBS.BUILD = Object.freeze({json.dumps(data)});\n")


def check_files_exist(root: Path, manifest: dict) -> list[str]:
    missing = []
    paths = list(manifest.get("icons", {}).values())
    paths += [manifest["action"]["default_popup"], manifest["options_ui"]["page"]]
    for cs in manifest["content_scripts"]:
        paths += cs["js"] + cs.get("css", [])
    bg = manifest["background"]
    paths += bg.get("scripts", []) + ([bg["service_worker"]] if "service_worker" in bg else [])
    for p in paths:
        if not (root / p).is_file():
            missing.append(p)
    return missing


def store_problems(cfg: dict, target: str) -> list[str]:
    """What stops a store package: missing contact details, leftover files, a missing Firefox ID."""
    out = [f"{k} is not set (config.json, or --{k.replace('_', '-')})" for k in ("privacy_url", "contact_email") if not cfg[k]]
    out += [f"unexpected file: {f.relative_to(PROJECT_ROOT).as_posix()}" for f in sorted(SRC_DIR.rglob("*")) if f.is_file() and f.suffix.lower() not in SHIPPED]
    if target == "firefox" and not cfg["firefox_id"]:
        out.append("firefox_id is not set")
    return out


def zip_dir(folder: Path, dest: Path) -> None:
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(folder.rglob("*")):
            if f.is_file():
                info = zipfile.ZipInfo(f.relative_to(folder).as_posix(), ZIP_TIME)
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                z.writestr(info, f.read_bytes())


def main() -> None:
    p = argparse.ArgumentParser(description="Build noBookSlop for Chromium browsers and Firefox.")
    p.add_argument("--out", type=Path, default=DEFAULT_OUT, help="output folder (default: dist/ in the project)")
    p.add_argument("--config", type=Path, default=DEFAULT_CONFIG, help="config JSON (default: config.json in the project)")
    p.add_argument("--target", choices=TARGETS + ("all",), default="all", help="which build to write")
    p.add_argument("--zip", action="store_true", help="also write a .zip of each build for store upload; needs privacy_url and contact_email (and firefox_id for Firefox)")
    p.add_argument("--test-build", action="store_true", help="open Shadow DOM so automated tests can reach the in-page UI; never ship this build")
    p.add_argument("--repo-url", help="public repository URL, for 'Report a wrong flag'")
    p.add_argument("--privacy-url", help="hosted privacy policy URL")
    p.add_argument("--contact-email", help="address for wrong-flag reports, shown to users")
    p.add_argument("--firefox-id", help="Firefox add-on ID (required for an addons.mozilla.org upload)")
    p.add_argument("--known-authors-url", help="https URL of known-authors.json (default: the file in the GitHub repo_url)")
    args = p.parse_args()

    if not SRC_DIR.is_dir():
        sys.exit(f"source folder not found: {SRC_DIR}")
    if args.zip:
        found = scan(PROJECT_ROOT)
        if found:
            sys.exit("account identifiers found; nothing was built:\n  " + "\n  ".join(found))
    if args.zip and args.test_build:
        sys.exit("--zip and --test-build do not go together: a test build must never be uploaded")
    template = json.loads(MANIFEST_TEMPLATE.read_text(encoding="utf-8"))
    cfg = load_config(args.config, args)
    version = template["version"]
    targets = TARGETS if args.target == "all" else (args.target,)
    problems = [f"{t}: {x}" for t in targets for x in store_problems(cfg, t)] if args.zip else []
    if problems:
        sys.exit("no store package written:\n  " + "\n  ".join(problems))
    args.out.mkdir(parents=True, exist_ok=True)

    for target in targets:
        dest = args.out / target
        if dest.exists():
            shutil.rmtree(dest)
        shutil.copytree(SRC_DIR, dest)
        manifest = manifest_for(target, template, cfg)
        if target == "firefox":
            (dest / "background" / "sw.js").unlink(missing_ok=True)
        write(dest / "manifest.json", json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
        write(dest / "shared" / "build-config.js", build_config_js(target, cfg, args.test_build))
        write(dest / "data" / "known-authors.js", bundled_known_js(KNOWN_LIST_PATH))
        write_privacy_page(dest)
        missing = check_files_exist(dest, manifest)
        if missing:
            sys.exit(f"{target}: manifest refers to missing files: {', '.join(missing)}")
        print(f"built {target}{' (TEST BUILD)' if args.test_build else ''}: {dest}")
        if args.zip:
            z = args.out / f"noBookSlop-{version}-{target}.zip"
            zip_dir(dest, z)
            print(f"zipped {target}: {z}")

    if not cfg["repo_url"]:
        print("note: repo_url not set; wrong-flag reports go to the clipboard for contact_email, and no authors list is downloaded")
    if "firefox" in targets and not cfg["firefox_id"]:
        print(f"note: firefox_id not set; using {LOCAL_FIREFOX_ID} (about:debugging only)")


if __name__ == "__main__":
    main()
