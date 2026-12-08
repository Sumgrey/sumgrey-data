#!/usr/bin/env python3
"""Check that every UI keyset has a complete Spanish translation and no Russian file.

Usage:
    python scripts/check-i18n.py                 # check all keysets
    python scripts/check-i18n.py --only a b c    # check only these keyset folders
    python scripts/check-i18n.py --allow-ru      # do not fail on leftover ru.json files

Checks per keyset folder in apps/web/src/i18n-keysets:
  - en.json and es.json exist and are valid JSON objects
  - both have exactly the same keys
  - every {{placeholder}} of the English value is present in the Spanish value
  - plural arrays have the same length
  - no ru.json is present (unless --allow-ru)
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KEYSETS = ROOT / "apps" / "web" / "src" / "i18n-keysets"
PLACEHOLDER = re.compile(r"\{\{\s*[\w.-]+\s*\}\}")


def placeholders(value: object) -> set[str]:
    if isinstance(value, str):
        return {re.sub(r"\s+", "", p) for p in PLACEHOLDER.findall(value)}
    if isinstance(value, list):
        out: set[str] = set()
        for item in value:
            out |= placeholders(item)
        return out
    return set()


def load(path: Path, errors: list[str]) -> dict | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        errors.append(f"{path.parent.name}: missing {path.name}")
        return None
    except json.JSONDecodeError as exc:
        errors.append(f"{path.parent.name}: invalid JSON in {path.name}: {exc}")
        return None
    if not isinstance(data, dict):
        errors.append(f"{path.parent.name}: {path.name} is not an object")
        return None
    return data


def check_keyset(folder: Path, allow_ru: bool, errors: list[str]) -> None:
    name = folder.name
    if not allow_ru and (folder / "ru.json").exists():
        errors.append(f"{name}: ru.json must be removed")
    en = load(folder / "en.json", errors)
    es = load(folder / "es.json", errors)
    if en is None or es is None:
        return
    missing = sorted(set(en) - set(es))
    extra = sorted(set(es) - set(en))
    if missing:
        errors.append(f"{name}: missing Spanish keys: {', '.join(missing)}")
    if extra:
        errors.append(f"{name}: keys not in English: {', '.join(extra)}")
    for key in set(en) & set(es):
        src, dst = en[key], es[key]
        if type(src) is not type(dst):
            errors.append(f"{name}.{key}: type differs ({type(src).__name__} vs {type(dst).__name__})")
            continue
        if isinstance(src, list) and len(src) != len(dst):
            errors.append(f"{name}.{key}: plural array length {len(dst)} != {len(src)}")
        lost = placeholders(src) - placeholders(dst)
        if lost:
            errors.append(f"{name}.{key}: placeholders lost: {', '.join(sorted(lost))}")
        if isinstance(src, str) and src.strip() and not dst.strip():
            errors.append(f"{name}.{key}: empty translation")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", nargs="*", help="keyset folder names to check")
    parser.add_argument("--allow-ru", action="store_true")
    args = parser.parse_args()

    folders = sorted(p for p in KEYSETS.iterdir() if p.is_dir() and not p.name.startswith("."))
    if args.only:
        wanted = set(args.only)
        folders = [p for p in folders if p.name in wanted]
        unknown = wanted - {p.name for p in folders}
        if unknown:
            print(f"Unknown keysets: {', '.join(sorted(unknown))}")
            return 2

    errors: list[str] = []
    for folder in folders:
        check_keyset(folder, args.allow_ru, errors)

    if errors:
        print(f"i18n check FAILED ({len(errors)} problems in {len(folders)} keysets):")
        for err in errors:
            print(f"  - {err}")
        return 1
    print(f"i18n check OK: {len(folders)} keysets complete in en/es")
    return 0


if __name__ == "__main__":
    sys.exit(main())
