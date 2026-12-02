"""Check the wildcard-skill catalog and write its descriptions.

data/wildcards.json is curated by hand from GURPS Power-Ups 7 (pp. 27-37).
For each example wildcard skill it records game data only:

    name, attr, reference   the skill, its controlling attribute, and its page
    covers                  skills it always replaces, as "Skill" or
                            "Skill (Specialization)"
    situational             skills it replaces only in some situations, in
                            groups, each with a short "when" note in our words
    note                    optional short note in our words (limits, extras)
    spells                  true for Magic!, which covers every spell

Usage:
    python3 -I tools/build_wildcards.py data [PU7.txt]

This checks every skill name against data/skills.json and writes a one-line
description per wildcard to data/desc/wildcards.json. Rerun
tools/build_data.py and tools/merge_descriptions.py afterward.

Given pdftotext output of your own copy of the book, it also prints each
wildcard's Skills entry next to the curated lists for review, and flags any
note that shares a 6-word run with the book. Extract one column at a time so
the two-column catalog reads in order:

    for p in $(seq 1 39); do
      pdftotext -f $p -l $p -x 0 -y 0 -W 306 -H 792 Wildcards.pdf - | tr -d '\\f'; echo
      pdftotext -f $p -l $p -x 306 -y 0 -W 306 -H 792 Wildcards.pdf - | tr -d '\\f'; printf '\\f'
    done > PU7.txt

The book text is only read locally. It never goes in this repository.
"""

import json
import os
import re
import sys

ATTRS = {"DX", "IQ", "HT", "Per", "Will", "ST"}
N = 6


def oxford(items):
    if len(items) <= 2:
        return " and ".join(items)
    return ", ".join(items[:-1]) + ", and " + items[-1]


def base(cover):
    return re.sub(r"\s*\([^()]*\)\s*$", "", cover)


def words(s):
    return re.findall(r"[a-z0-9']+", s.lower().replace("’", "'"))


def skills_paragraph(pages, name, page):
    for p in range(page - 1, min(page + 1, len(pages))):
        lines = pages[p].split("\n")
        for i, line in enumerate(lines):
            if line.strip() != name:
                continue
            nxt = next((x.strip() for x in lines[i + 1:i + 4] if x.strip()), "")
            if nxt in ATTRS:
                rest = "\n".join(lines[i:]) + "\n" + (pages[p + 1] if p + 1 < len(pages) else "")
                m = re.search(r"Skills:(.*?)(?:Suggested Benefits:|Sources?:)", rest, re.S)
                if m:
                    return re.sub(r"\s+", " ", re.sub(r"-\n", "-", m.group(1))).strip()
    return None


def main(data_dir, book_path=None):
    with open(os.path.join(data_dir, "wildcards.json"), encoding="utf-8") as fh:
        wildcards = json.load(fh)
    with open(os.path.join(data_dir, "skills.json"), encoding="utf-8") as fh:
        known = {s["name"] for s in json.load(fh) if s.get("src") != "PU7"}

    problems, descs = [], {}
    for w in wildcards:
        name = w["name"]
        groups = w.get("situational", [])
        for cover in w["covers"] + [c for g in groups for c in g["skills"]]:
            if base(cover) not in known:
                problems.append(f"{name}: unknown skill {cover!r}")
        dupes = {c for c in w["covers"] if w["covers"].count(c) > 1}
        if dupes:
            problems.append(f"{name}: listed twice {sorted(dupes)}")

        core = list(dict.fromkeys(base(c) for c in w["covers"]))
        if w.get("spells"):
            text = "A wildcard skill for all spellcasting. You can cast any spell at Magic! minus that spell's prerequisite count, and Magery is required."
        elif core:
            text = f"A wildcard skill that stands in for {oxford(core)}."
            if groups:
                text += " It covers more in the right situation."
        else:
            text = "A wildcard skill with no fixed list of skills. The GM decides case by case what it covers."
        descs[name] = text

    os.makedirs(os.path.join(data_dir, "desc"), exist_ok=True)
    with open(os.path.join(data_dir, "desc", "wildcards.json"), "w", encoding="utf-8") as fh:
        json.dump(descs, fh, ensure_ascii=False, indent=1)
        fh.write("\n")

    if book_path:
        with open(book_path, encoding="utf-8", errors="replace") as fh:
            text = fh.read()
        pages = text.split("\f")
        w_all = words(text)
        grams = {tuple(w_all[i:i + N]) for i in range(len(w_all) - N + 1)}
        for w in wildcards:
            para = skills_paragraph(pages, w["name"], int(w["reference"].split(":")[1]))
            print(f"=== {w['name']} ({w['attr']}, {w['reference']})")
            print("  BOOK:   ", para or "(not found)")
            print("  ALWAYS: ", ", ".join(w["covers"]))
            for g in w.get("situational", []):
                print(f"  {g['when']}: {', '.join(g['skills'])}")
            if w.get("note"):
                print("  NOTE:   ", w["note"])
            for t in [w.get("note", "")] + [g["when"] for g in w.get("situational", [])]:
                ws = words(t)
                hits = [" ".join(ws[i:i + N]) for i in range(len(ws) - N + 1) if tuple(ws[i:i + N]) in grams]
                if hits:
                    problems.append(f"{w['name']}: shares 6-word run with the book: {hits[0]!r}")

    n_cov = sum(len(w["covers"]) for w in wildcards)
    n_sit = sum(len(g["skills"]) for w in wildcards for g in w.get("situational", []))
    print(f"{len(wildcards)} wildcards, {n_cov} always-covered and {n_sit} situational skill entries")
    for p in problems:
        print("PROBLEM", p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None))
