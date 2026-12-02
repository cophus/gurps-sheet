"""Build the site's data files from the GCS master library.

Usage:
    python3 -I tools/build_data.py .cache/gcs_master_library data

The GCS master library (https://github.com/richardwilkes/gcs_master_library,
MPL-2.0) holds names, point costs, defaults, modifiers, features, weapon stats,
and page references for GURPS 4e content. It holds no rules text. This script
slims those entries down (dropping GCS-only display fields and cached `calc`
values that the site recomputes) and writes one JSON file per kind.
"""

import json
import os
import re
import sys

# (library path, source code shown in the UI)
SOURCES = {
    "traits": [
        ("Basic Set/Basic Set Traits.adq", "B"),
        ("Dungeon Fantasy/Dungeon Fantasy 1/Dungeon Fantasy 1 Traits.adq", "DF1"),
        ("Magic/Magic - Plant Spells/Magic - Plant Spells Traits.adq", "M"),
        ("Thaumatology/Thaumatology - Sorcery Traits.adq", "Sorcery"),
        ("Power Ups/Power Ups Traits.adq", "PU"),
    ],
    "skills": [
        ("Basic Set/Basic Set Skills.skl", "B"),
        ("Magic/Magic Skills.skl", "M"),
    ],
    "spells": [
        ("Magic/Magic Spells.spl", "M"),
    ],
    "equipment": [
        ("Basic Set/Basic Set Equipment.eqp", "B"),
        ("Dungeon Fantasy/Dungeon Fantasy 1/Dungeon Fantasy 1 Equipment.eqp", "DF1"),
        ("Magic/Magic Equipment.eqp", "M"),
    ],
    "modifiers": [
        ("Basic Set/Basic Set Enhancement Modifiers.adm", "B"),
        ("Basic Set/Basic Set Limitation Modifiers.adm", "B"),
        ("Power Ups/Power Ups 4 Enhancements Enhancement Modifiers.adm", "PU4"),
        ("Power Ups/Power Ups 8 Limitations Limitation Modifiers.adm", "PU8"),
    ],
}

# GCS fields the site never reads.
DROP = {"calc", "reference_highlight", "hide_notes", "third_party", "source"}

SCRIPT_RE = re.compile(r"<script>.*?</script>", re.S)


def clean_notes(entry):
    notes = entry.get("local_notes")
    if not notes:
        return
    if "<script>" in notes:
        resolved = (entry.get("calc") or {}).get("resolved_notes")
        notes = resolved if resolved else SCRIPT_RE.sub("…", notes)
    entry["local_notes"] = notes


def slim(entry):
    """Return a copy of a GCS row without display-only fields, recursively."""
    clean_notes(entry)
    out = {}
    for k, v in entry.items():
        if k in DROP:
            continue
        if k == "children":
            v = [slim(c) for c in v]
        elif k == "modifiers":
            v = [slim(m) for m in v]
        elif k == "weapons":
            v = [{kk: vv for kk, vv in w.items() if kk != "calc"} for w in v]
        out[k] = v
    return out


def flatten(rows, groups=()):
    """Yield leaf rows; container names become a `group` path on each leaf."""
    for r in rows:
        kids = r.get("children")
        is_container = r.get("id", "x")[0].isupper() or (kids and "container" in r.get("type", ""))
        if kids and is_container:
            name = r.get("name") or r.get("description") or ""
            yield from flatten(kids, groups + (name,))
        else:
            if groups:
                r = dict(r, group=" / ".join(groups))
            yield r


# Extra search terms for entries the library names differently from the book.
ALIASES = {
    "Airshipman": ["Crewman"], "Seamanship": ["Crewman"], "Spacer": ["Crewman"],
    "Parry Missile-Weapons": ["Parry Missile Weapons"],
}


def wildcard_rows(out_dir):
    """Wildcard skills from Power-Ups 7 (see tools/build_wildcards.py)."""
    path = os.path.join(out_dir, "wildcards.json")
    if not os.path.exists(path):
        return []
    with open(path, encoding="utf-8") as fh:
        wildcards = json.load(fh)
    rows = []
    for w in wildcards:
        slug = re.sub(r"[^A-Za-z]", "", w["name"])
        row = {
            "id": f"sPU7{slug}"[:17].ljust(17, "x"),
            "name": w["name"],
            "reference": w["reference"],
            "tags": ["Wildcard"],
            "difficulty": f"{w['attr']}/w",
            "points": 3,
            "wildcard_covers": w["covers"],
            "wildcard_situational": w.get("situational", []),
            "src": "PU7",
        }
        if w.get("note"):
            row["wildcard_note"] = w["note"]
        if w.get("spells"):
            row["wildcard_spells"] = True
        rows.append(row)
    return rows


def main(lib_root, out_dir):
    lib = os.path.join(lib_root, "Library")
    os.makedirs(out_dir, exist_ok=True)
    summary = {}
    for kind, files in SOURCES.items():
        rows_out = []
        for rel, src in files:
            with open(os.path.join(lib, rel), encoding="utf-8") as fh:
                data = json.load(fh)
            # Equipment kits keep their children (they are bought as a unit);
            # everything else is flattened so autocomplete sees every leaf.
            rows = data["rows"] if kind == "equipment" else list(flatten(data["rows"]))
            for r in rows:
                e = slim(r)
                e["src"] = src
                rows_out.append(e)
        if kind == "skills":
            rows_out.extend(wildcard_rows(out_dir))
            for e in rows_out:
                if e["name"] in ALIASES:
                    e["aka"] = ALIASES[e["name"]]
        path = os.path.join(out_dir, f"{kind}.json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(rows_out, fh, ensure_ascii=False, separators=(",", ":"))
        summary[kind] = (len(rows_out), os.path.getsize(path))
    for kind, (n, size) in summary.items():
        print(f"{kind:10s} {n:5d} entries  {size / 1024:7.0f} KB")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
