"""Extract the wildcard-skill catalog from your copy of GURPS Power-Ups 7.

Usage:
    # one column at a time, so the two-column catalog reads in order
    for p in $(seq 1 39); do
      pdftotext -f $p -l $p -x 0 -y 0 -W 306 -H 792 Wildcards.pdf - | tr -d '\f'; echo
      pdftotext -f $p -l $p -x 306 -y 0 -W 306 -H 792 Wildcards.pdf - | tr -d '\f'; printf '\f'
    done > PU7.txt
    python3 -I tools/build_wildcards.py PU7.txt data

For each example wildcard skill (pp. 27-37) this records only game data: its
name, controlling attribute, page, and which standard skills its "Skills:"
entry names (matched against data/skills.json). No prose from the book is
kept. Writes data/wildcards.json and a generated one-line description per
wildcard in data/desc/wildcards.json.
"""

import json
import os
import re
import sys

ATTRS = {"DX": "dx", "IQ": "iq", "HT": "ht", "Per": "per", "Will": "will", "ST": "st"}


def oxford(items):
    if len(items) <= 2:
        return " and ".join(items)
    return ", ".join(items[:-1]) + ", and " + items[-1]


def main(text_path, data_dir):
    with open(text_path, encoding="utf-8", errors="replace") as fh:
        pages = fh.read().split("\f")
    toc = "\n".join(pages[:4])
    names = [n for n in re.findall(r"^([A-Z][A-Za-z' -]+!)\s*\.", toc, re.M) if not n.isupper()]

    with open(os.path.join(data_dir, "skills.json"), encoding="utf-8") as fh:
        skills = json.load(fh)
    skill_names = sorted({s["name"] for s in skills if s.get("src") != "PU7" and s["id"][0] == "s"}, key=len, reverse=True)

    out, descs, problems = [], {}, []
    for name in names:
        # Find the catalog heading: the name on its own line, then the attribute.
        found = None
        for pi in range(26, min(len(pages), 40)):
            lines = pages[pi].split("\n")
            for li, line in enumerate(lines):
                if line.strip() == name:
                    nxt = next((l.strip() for l in lines[li + 1:li + 4] if l.strip()), "")
                    if nxt in ATTRS:
                        found = (pi, li, nxt)
                        break
            if found:
                break
        if not found:
            problems.append(f"{name}: heading not found")
            continue
        pi, li, attr = found
        rest = "\n".join(pages[pi].split("\n")[li:]) + "\n" + (pages[pi + 1] if pi + 1 < len(pages) else "")
        m = re.search(r"Skills:(.*?)(?:Suggested Benefits:|Sources?:)", rest, re.S)
        if not m:
            problems.append(f"{name}: no Skills paragraph")
            continue
        body = re.sub(r"-\n", "-", m.group(1))
        body = re.sub(r"\s+", " ", body).strip()
        # Keep the first sentence (the core list) and any later sentences
        # that add coverage; drop ones that say what the wildcard does NOT do.
        sentences = re.split(r"(?<=[.;])\s+(?=[A-Z])", body)
        body = " ".join([sentences[0]] + [x for x in sentences[1:] if not re.search(r"\bnot\b|n't|\bnever\b|\bexcept\b", x)])
        covers = []
        masked = body
        for sn in skill_names:
            pat = re.compile(r"(?<![A-Za-z-])" + re.escape(sn) + r"(?![a-z])")
            if pat.search(masked):
                covers.append(sn)
                masked = pat.sub(" ", masked)
        covers.sort()
        page = int(pi + 1)  # this PDF's page numbers match the printed ones
        if name == "Magic!":
            entry_extra = {"spells": True}
            descs[name] = "A wildcard skill for all spellcasting. You can cast any spell at Magic! minus that spell's prerequisite count, and Magery is required."
        else:
            entry_extra = {}
            descs[name] = (
                f"A wildcard skill that stands in for {oxford(covers)}." if covers
                else "A wildcard skill with no fixed list of skills. The GM decides case by case what it covers."
            )
        out.append({
            "name": name, "attr": ATTRS[attr], "reference": f"PU7:{page}", "covers": covers, **entry_extra,
        })
    with open(os.path.join(data_dir, "wildcards.json"), "w", encoding="utf-8") as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    os.makedirs(os.path.join(data_dir, "desc"), exist_ok=True)
    with open(os.path.join(data_dir, "desc", "wildcards.json"), "w", encoding="utf-8") as fh:
        json.dump(descs, fh, ensure_ascii=False, indent=1)
    print(f"{len(out)} of {len(names)} wildcards parsed")
    for p in problems:
        print("PROBLEM", p)
    for w in out:
        print(f"{w['name']:18s} {w['attr']:4s} {w['reference']:7s} {len(w['covers']):2d}  {', '.join(w['covers'])[:140]}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
