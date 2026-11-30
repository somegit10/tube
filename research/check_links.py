#!/usr/bin/env python3
"""Check that every Wikipedia article named in mathtube/uses.json and physicstube/uses.json exists and isn't a
disambiguation page. Prints problems; exits 1 if any article is missing."""
import json, os, sys, time, urllib.parse, urllib.request, urllib.error
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bad = 0; seen = set()
for site in ("mathtube", "physicstube"):
    for topic, uses in json.load(open(os.path.join(ROOT, site, "uses.json"), encoding="utf-8"))["topics"].items():
        for u in uses:
            w = u["w"]
            if w in seen: continue
            seen.add(w)
            url = "https://en.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(w.replace(" ", "_"), safe="")
            for attempt in range(5):
              try:
                with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "tube-link-check/1.0 (github.com/somegit10/tube)"}), timeout=30) as r:
                    j = json.load(r)
                if j.get("type") == "disambiguation": print(f"DISAMBIGUATION {site}/{topic}: {w}"); bad += 1
                elif j.get("title", "").replace("_", " ") != w: print(f"redirects {w!r} -> {j.get('title')!r}")
                break
              except urllib.error.HTTPError as e:
                if e.code == 429 and attempt < 4: time.sleep(5 * (attempt + 1)); continue
                print(f"MISSING ({e.code}) {site}/{topic}: {w}"); bad += 1; break
            time.sleep(1.0)
print(f"checked {len(seen)} articles, {bad} problems")
sys.exit(1 if bad else 0)
