#!/usr/bin/env python3
"""Build mathtube/mathlib.json: which famous theorems are machine-verified in Lean, from Mathlib's own tracking files.

Sources (in the leanprover-community/mathlib4 repository, docs/ folder):
  100.yaml      Freek Wiedijk's "Formalizing 100 Theorems" list, with the Lean declaration that proves each one
  1000.yaml     the "1000+ theorems" list (Wikidata ids); only entries with a declaration, an external proof or a
                formal statement are kept
  overview.yaml Mathlib's overview of what it covers, area by area, with a declaration for each concept
Mathlib's CI checks that every declaration named in these files exists, so a "decl" here is a real Lean theorem.

Usage: python research/mathlib.py [path/to/mathlib4/docs]   (without a path, downloads the files from GitHub)
"""
import json, os, re, sys, datetime, urllib.request
import yaml

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RAW = "https://raw.githubusercontent.com/leanprover-community/mathlib4/master/docs/"
DOCS = "https://leanprover-community.github.io/mathlib4_docs/find/?pattern={}#doc"
LIST = {"100": "https://leanprover-community.github.io/100.html#{}", "1000": "https://leanprover-community.github.io/1000.html#{}"}

def load(name, base):
    if base: return yaml.safe_load(open(os.path.join(base, name), encoding="utf-8"))
    with urllib.request.urlopen(urllib.request.Request(RAW + name, headers={"User-Agent": "tube-mathlib/1.0"}), timeout=60) as r:
        return yaml.safe_load(r.read().decode("utf-8"))

# Freek's 100 theorems -> MathTube topics, by hand.
T100 = {
 1: "numbers-arithmetic", 2: "complex-numbers", 3: "infinity-sets", 4: "geometry", 5: "number-theory", 6: "logic-proof",
 7: "number-theory", 8: "abstract-algebra geometry", 9: "geometry", 10: "number-theory", 11: "number-theory", 12: "geometry",
 13: "topology geometry", 14: "calculus", 15: "calculus", 16: "abstract-algebra", 17: "complex-numbers", 18: "number-theory",
 19: "number-theory", 20: "number-theory", 21: "calculus", 22: "infinity-sets", 23: "number-theory", 24: "infinity-sets logic-proof",
 25: "infinity-sets", 26: "calculus", 27: "geometry", 28: "geometry", 29: "geometry", 30: "probability", 31: "puzzles",
 32: "topology puzzles", 33: "number-theory", 34: "calculus", 35: "calculus", 36: "topology", 37: "abstract-algebra",
 38: "numbers-arithmetic", 39: "number-theory", 40: "number-theory geometry", 41: "abstract-algebra", 42: "calculus", 43: "geometry",
 44: "numbers-arithmetic probability", 45: "number-theory", 46: "abstract-algebra", 47: "probability", 48: "number-theory",
 49: "linear-algebra", 50: "geometry", 51: "number-theory", 52: "infinity-sets", 53: "number-theory", 54: "algorithms puzzles",
 55: "geometry", 56: "number-theory", 57: "geometry", 58: "probability", 59: "probability", 60: "number-theory", 61: "geometry",
 62: "probability", 63: "infinity-sets", 64: "calculus", 65: "geometry", 66: "calculus", 67: "number-theory", 68: "numbers-arithmetic",
 69: "algorithms number-theory", 70: "number-theory", 71: "abstract-algebra", 72: "abstract-algebra", 73: "puzzles", 74: "logic-proof",
 75: "calculus", 76: "fourier", 77: "numbers-arithmetic", 78: "linear-algebra", 79: "real-analysis", 80: "number-theory",
 81: "number-theory", 82: "geometry puzzles", 83: "puzzles", 84: "geometry", 85: "numbers-arithmetic", 86: "real-analysis",
 87: "geometry", 88: "probability", 89: "abstract-algebra", 90: "calculus", 91: "geometry", 92: "geometry", 93: "probability",
 94: "geometry", 95: "geometry", 96: "probability", 97: "linear-algebra", 98: "number-theory", 99: "probability", 100: "abstract-algebra",
}
# How video titles usually name these results (a title must contain one of these, case-insensitive).
ALIAS = {
 1: r"(square root of 2|√2|sqrt\(?2\)?|root 2) is irrational|irrationality of (the )?(square root of 2|√2|root 2)",
 2: r"fundamental theorem of algebra", 4: r"pythagorean theorem|pythagoras'?s? theorem", 5: r"(?<!a )prime number theorem",
 6: r"incompleteness theorem", 7: r"quadratic reciprocity", 11: r"infinitely many primes|infinitude of (the )?primes",
 13: r"polyhedr(on|al) formula|euler'?s polyhedr|v\s*[-−]\s*e\s*\+\s*f", 14: r"basel problem", 15: r"fundamental theorem of calculus",
 16: r"abel.ruffini|insolvability of the quintic|no (general )?quintic formula|unsolvability of the quintic", 17: r"de moivre",
 19: r"four.squares? theorem|lagrange'?s four", 20: r"sum of two squares", 21: r"green'?s theorem", 22: r"cantor'?s diagonal|uncountability of (the )?(reals|real numbers|continuum)|(reals|real numbers) are uncountable",
 24: r"continuum hypothesis", 25: r"schr[oö]der.bernstein|cantor.bernstein", 26: r"leibniz (series|formula) for (pi|π)",
 31: r"ramsey'?s theorem", 32: r"four.colou?r (theorem|problem|map)", 33: r"fermat'?s last theorem", 34: r"harmonic series", 35: r"taylor'?s theorem",
 36: r"brouwer'?s? fixed.point", 37: r"cubic formula|solving (the )?cubic", 38: r"\bam.gm\b|arithmetic mean.geometric mean", 39: r"pell'?s equation",
 43: r"isoperimetric (theorem|problem)\b", 44: r"binomial theorem", 46: r"quartic formula", 47: r"central limit theorem", 48: r"dirichlet'?s theorem on (arithmetic )?progressions|primes in arithmetic progressions",
 49: r"cayley.hamilton", 50: r"platonic solids", 51: r"wilson'?s theorem", 53: r"(pi|π) is transcendental|transcendence of (pi|π)",
 54: r"k[oö]nigsberg", 57: r"heron'?s formula", 59: r"law of large numbers", 60: r"b[eé]zout'?s (identity|lemma)", 61: r"\bceva", 63: r"cantor'?s theorem",
 64: r"l'?h[oô]s?pital", 66: r"geometric series", 67: r"\be is transcendental|transcendence of e\b", 69: r"euclidean algorithm|euclid'?s algorithm",
 70: r"\bperfect numbers?\b", 71: r"lagrange'?s theorem.*group|group.*lagrange'?s theorem|order of a subgroup", 72: r"sylow", 73: r"erd[oő]s.szekeres", 74: r"mathematical induction|proof by induction",
 75: r"mean value theorem", 76: r"fourier series", 78: r"cauchy.schwarz", 79: r"intermediate value theorem", 80: r"fundamental theorem of arithmetic",
 81: r"sum of (the )?reciprocals of (the )?primes", 83: r"friendship theorem", 84: r"morley'?s", 86: r"lebesgue (integra|measure)",
 87: r"desargues", 88: r"derangements?", 90: r"stirling'?s (formula|approximation)", 92: r"pick'?s theorem", 93: r"birthday paradox|\bthe birthday problem",
 94: r"law of cosines", 95: r"ptolemy'?s theorem", 96: r"inclusion.exclusion", 97: r"cramer'?s rule", 98: r"bertrand'?s postulate",
 99: r"buffon", 100: r"descartes'?s? rule of signs",
}
# Mathlib overview areas -> topics
AREA = [
 (("General algebra", "Category theory"), "category-theory"), (("General algebra", "Numbers"), "numbers-arithmetic"),
 (("General algebra", "Number theory"), "number-theory"), (("General algebra", "Transcendental numbers"), "number-theory"),
 (("General algebra",), "abstract-algebra"), (("Linear algebra",), "linear-algebra"), (("Topology",), "topology"),
 (("Analysis", "Complex analysis"), "complex-numbers"), (("Analysis", "Fourier analysis"), "fourier"),
 (("Analysis", "Differentiability"), "calculus"), (("Analysis", "Special functions"), "calculus"), (("Analysis",), "real-analysis"),
 (("Probability Theory",), "probability"), (("Geometry",), "geometry"), (("Dynamics",), "differential-equations"),
 (("Logic and computation", "Set theory"), "infinity-sets"), (("Logic and computation", "Computability"), "logic-proof"),
 (("Logic and computation", "Complexity"), "algorithms"), (("Logic and computation", "Formal languages"), "algorithms"),
 (("Logic and computation", "Model theory"), "logic-proof"), (("Combinatorics", "Graph theory"), "algorithms"),
]

# Names shared by several different results: never matched against video titles.
AMBIGUOUS = {"euler's theorem", "abel's theorem", "identity theorem", "steinhaus theorem", "isomorphism theorem", "lattice theorem",
             "multiplication theorem", "fourier theorem", "cantor's theorem", "minkowski's theorem", "euclid's theorem"}

def clean(t): return re.sub(r"&ndash;", "–", re.sub(r"\s+", " ", str(t))).strip()

def entry(listname, key, v):
    decls = v.get("decls") or ([v["decl"]] if v.get("decl") else [])
    links = v.get("links") or ({"proof": v["url"]} if v.get("url") else {})
    if decls: status = "mathlib"
    elif links: status = "lean"
    elif v.get("statement"): status = "statement"
    else: return None
    e = {"id": f"{listname}:{key}", "t": clean(v["title"]), "s": status, "list": listname, "page": LIST[listname].format(key)}
    if decls: e["d"] = [[d, DOCS.format(d)] for d in decls]
    if links: e["u"] = [[clean(k), u] for k, u in links.items()]
    if v.get("statement"): e["st"] = [v["statement"], DOCS.format(v["statement"])]
    note = v.get("note") or v.get("comment")
    if note: e["note"] = clean(note)
    if v.get("authors"): e["by"] = clean(v["authors"])
    return e

def main():
    base = sys.argv[1] if len(sys.argv) > 1 else None
    t100, t1000, ov = load("100.yaml", base), load("1000.yaml", base), load("overview.yaml", base)
    out, seen_titles = [], set()
    for k, v in t100.items():
        e = entry("100", k, v)
        if not e: continue
        e["topics"] = T100.get(int(k), "").split()
        if int(k) in ALIAS: e["re"] = ALIAS[int(k)]
        out.append(e); seen_titles.add(re.sub(r"\W", "", e["t"].lower().replace("the", "")))
    for k, v in t1000.items():
        e = entry("1000", k, v)
        if not e: continue
        key = re.sub(r"\W", "", e["t"].lower().replace("the", ""))
        if key in seen_titles: continue
        # Titles from the 1000+ list are matched in video titles as an exact phrase, and only when specific enough.
        phrase = e["t"]
        ambiguous = "(" in phrase or phrase.lower() in AMBIGUOUS     # e.g. "Liouville's theorem (complex analysis)"
        if not ambiguous and len(phrase.split()) >= 2 and re.search(r"theorem|lemma|formula|inequality|conjecture|identity|principle|postulate|problem|law", phrase, re.I):
            e["re"] = r"\b" + re.escape(phrase.lower()).replace("\\ ", r"\s+").replace("'", "'?") + r"\b"
        e["topics"] = []
        out.append(e)
    areas = {}
    for area, subs in ov.items():
        for sub, items in subs.items():
            topic = next((t for path, t in AREA if path == (area, sub) or path == (area,)), None)
            if not topic or not isinstance(items, dict): continue
            for name, decl in items.items():
                if isinstance(decl, str) and decl:
                    areas.setdefault(topic, []).append([clean(name).replace("$", ""), decl, DOCS.format(decl), f"{area} › {sub}"])
    # The website's list pages can lag the YAML files by a few days: link a theorem's anchor only if the page has it.
    if not base:
        for lst, url in (("100", LIST["100"]), ("1000", LIST["1000"])):
            try:
                with urllib.request.urlopen(urllib.request.Request(url.split("#")[0], headers={"User-Agent": "tube-mathlib/1.0"}), timeout=60) as r:
                    html = r.read().decode("utf-8", "replace")
            except Exception as e:
                print("couldn't read", url, e); continue
            for e in out:
                if e["list"] == lst and f'id="{e["page"].split("#")[1]}"' not in html: e["page"] = e["page"].split("#")[0]
    data = {"source": "leanprover-community/mathlib4 docs/100.yaml, 1000.yaml, overview.yaml",
            "built": datetime.date.today().isoformat(),
            "pages": {"100": "https://leanprover-community.github.io/100.html", "1000": "https://leanprover-community.github.io/1000.html",
                      "overview": "https://leanprover-community.github.io/mathlib-overview.html"},
            "theorems": out, "areas": areas}
    path = os.path.join(ROOT, "mathtube", "mathlib.json")
    json.dump(data, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    by = {}
    for e in out: by[e["s"]] = by.get(e["s"], 0) + 1
    print(f"mathtube/mathlib.json: {len(out)} theorems {by}; {sum(len(v) for v in areas.values())} overview concepts in {len(areas)} topics")

if __name__ == "__main__":
    main()
