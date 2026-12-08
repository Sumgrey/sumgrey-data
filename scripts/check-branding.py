#!/usr/bin/env python3
"""Brand guard: the original project's name must not appear anywhere users can see it.

Usage:
    python scripts/check-branding.py            # check, print a summary
    python scripts/check-branding.py --list     # also list every internal occurrence

How it works (on the files tracked by git):
  * VISIBLE areas must have zero matches; otherwise the script fails.
      - UI texts: the *values* of apps/web/src/i18n-keysets/*/{en,es}.json
      - product docs, deploy files, brand assets, public web files
      - user-facing constants in the UI code listed in VISIBLE_CODE_FILES
  * LEGAL files may mention the original authors (Apache-2.0 attribution).
  * Everything else is INTERNAL code (package names, identifiers, comments). It is counted
    and reported, not failed: renaming it is phase 7 of the roadmap.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PATTERN = re.compile(r"datalens|yandex|яндекс|\bya\.ru\b", re.IGNORECASE)

LEGAL = [
    "NOTICE",
    "LICENSE",
    "LICENSES/*",
    "**/LICENSE",
    "**/LICENSE.txt",
    "scripts/check-branding.py",
    "docs/i18n/glosario-es.md",
]

VISIBLE = [
    "README.md",
    "README.*.md",
    ".github/**",
    "CONTRIBUTING.md",
    "SECURITY.md",
    "CODE_OF_CONDUCT.md",
    "docs/*",
    "design/*",
    "deploy/compose/*",
    "deploy/*.sh",
    "apps/web/dist/public/*",
    "apps/web/README.md",
    "services/*/README.md",
]

# UI code files whose string constants are shown to users.
VISIBLE_CODE_FILES = [
    "apps/web/src/ui/constants/common.ts",
    "apps/web/src/server/constants/index.ts",
    "apps/web/src/ui/components/AsideHeaderAdapter/AsideHeaderAdapter.tsx",
    "apps/web/src/ui/components/AsideHeaderAdapter/LogoText/LogoText.tsx",
    "apps/web/src/server/components/public-api/utils/init-public-api-swagger.ts",
]
STRING_LITERAL = re.compile(r"(['\"`])(?:(?!\1).)*\1")

KEYSET = re.compile(r"^apps/web/src/i18n-keysets/[^/]+/(en|es)\.json$")


def glob_to_regex(pattern: str) -> re.Pattern[str]:
    """Like fnmatch, but `*` stays inside one folder and `**` crosses folders."""
    out = ""
    i = 0
    while i < len(pattern):
        if pattern.startswith("**", i):
            out += ".*"
            i += 2
        elif pattern[i] == "*":
            out += "[^/]*"
            i += 1
        elif pattern[i] == "?":
            out += "[^/]"
            i += 1
        else:
            out += re.escape(pattern[i])
            i += 1
    return re.compile(out + r"\Z")


def matches(path: str, patterns: list[str]) -> bool:
    return any(glob_to_regex(p).match(path) for p in patterns)


def tracked_files() -> list[str]:
    out = subprocess.run(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        cwd=ROOT,
        capture_output=True,
        check=True,
    ).stdout.decode("utf-8")
    # new files count too (they will be committed); deleted ones do not
    return sorted({f for f in out.split("\0") if f and (ROOT / f).is_file()})


def read_text(path: Path) -> str | None:
    try:
        data = path.read_bytes()
    except OSError:
        return None
    if b"\0" in data[:4096]:
        return None  # binary
    return data.decode("utf-8", errors="ignore")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--list", action="store_true", help="list internal occurrences too")
    args = parser.parse_args()

    visible_hits: list[str] = []
    internal = Counter()
    internal_lines: list[str] = []

    for rel in tracked_files():
        text = read_text(ROOT / rel)
        if text is None:
            continue

        if KEYSET.match(rel):
            try:
                values = json.loads(text)
            except json.JSONDecodeError:
                visible_hits.append(f"{rel}: invalid JSON")
                continue
            for key, value in values.items():
                if PATTERN.search(json.dumps(value, ensure_ascii=False)):
                    visible_hits.append(f"{rel}: {key}")
            continue

        if not PATTERN.search(text):
            continue
        if matches(rel, LEGAL):
            continue

        if rel in VISIBLE_CODE_FILES:
            for n, line in enumerate(text.splitlines(), 1):
                for lit in STRING_LITERAL.finditer(line):
                    if PATTERN.search(lit.group(0)):
                        visible_hits.append(f"{rel}:{n}: {line.strip()[:120]}")
            continue

        if matches(rel, VISIBLE):
            for n, line in enumerate(text.splitlines(), 1):
                if PATTERN.search(line):
                    visible_hits.append(f"{rel}:{n}: {line.strip()[:120]}")
            continue

        top = "/".join(rel.split("/")[:2])
        count = len(PATTERN.findall(text))
        internal[top] += count
        if args.list:
            internal_lines.append(f"{rel}: {count}")

    print("Brand check")
    print(f"  internal occurrences (pending phase 7): {sum(internal.values())}")
    for top, count in internal.most_common():
        print(f"    {top:<28} {count}")
    if args.list:
        for line in internal_lines:
            print(f"      {line}")

    if visible_hits:
        print(f"\nFAILED: {len(visible_hits)} visible occurrences")
        for hit in visible_hits:
            print(f"  - {hit}")
        return 1
    print("\nOK: no visible occurrences")
    return 0


if __name__ == "__main__":
    sys.exit(main())
