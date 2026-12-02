"""Merge data/desc/*.json into data/descriptions.json and check them.

Usage:
    python3 -I tools/merge_descriptions.py data [BOOK_TEXT_DIR]

The descriptions are original short summaries written for this site. When a
directory of book text (pdftotext output of your own copies) is given, every
description is also checked for runs of 6+ consecutive words shared with the
books, so nothing copied slips into the public data. Book text never goes in
this repository.
"""

import glob
import json
import os
import re
import sys

BANNED = [
    "delve", "leverage", "utilize", "unlock", "harness", "seamless", "pivotal", "paramount", "crucial",
    "notably", "importantly", "moreover", "furthermore", "consequently", "thereby", "hence", "myriad",
    "plethora", "realm", "landscape", "tapestry", "testament", "foster", "elucidate", "facilitate",
]
N = 6


def words(s):
    return re.findall(r"[a-z0-9']+", s.lower().replace("’", "'"))


def main(data_dir, books_dir=None):
    merged = {}
    for path in sorted(glob.glob(os.path.join(data_dir, "desc", "*.json"))):
        stem = os.path.basename(path).split("-")[0].removesuffix(".json")
        kind = {"wildcards": "skill"}.get(stem, stem.rstrip("s"))  # skills-1 -> skill
        with open(path, encoding="utf-8") as fh:
            merged.setdefault(kind, {}).update(json.load(fh))

    problems = []
    for kind, d in merged.items():
        for name, text in d.items():
            if "—" in text or "–" in text:
                problems.append((kind, name, "dash"))
            low = text.lower()
            for b in BANNED:
                if re.search(rf"\b{b}", low):
                    problems.append((kind, name, f"banned word {b}"))
            n = len(text.split())
            if n < 8 or n > 50:
                problems.append((kind, name, f"{n} words"))

    if books_dir:
        grams = set()
        for p in glob.glob(os.path.join(books_dir, "*.txt")):
            with open(p, encoding="utf-8", errors="replace") as fh:
                w = words(fh.read())
            grams.update(tuple(w[i:i + N]) for i in range(len(w) - N + 1))
        for kind, d in merged.items():
            for name, text in d.items():
                if text.startswith("A wildcard skill that stands in for"):
                    continue  # generated lists of skill names, not prose
                w = words(text)
                hits = [" ".join(w[i:i + N]) for i in range(len(w) - N + 1) if tuple(w[i:i + N]) in grams]
                if hits:
                    problems.append((kind, name, f"shares 6-word run: {hits[0]!r}"))

    out = os.path.join(data_dir, "descriptions.json")
    with open(out, "w", encoding="utf-8") as fh:
        json.dump(merged, fh, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    print({k: len(v) for k, v in merged.items()}, f"{os.path.getsize(out) // 1024} KB")
    for p in problems:
        print("PROBLEM", *p)
    print(f"{len(problems)} problems")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
