#!/usr/bin/env python3
"""Check every outside link in classics.json, breakthroughs.json and mathtube/mathlib.json.

  arXiv ids  -> the arXiv API: the paper exists and its title contains the expected words
  DOIs       -> Crossref: the DOI exists and its title contains the expected words (falls back to doi.org)
  other URLs -> fetched: must answer 200 (after redirects)
  Mathlib    -> the 100/1000 theorem pages contain each theorem's anchor; a sample of declaration links resolve

Prints one line per problem and a summary; exits 1 if anything failed. Run on GitHub (Actions) where the web is reachable.
"""
import json, os, re, sys, time, urllib.parse, urllib.request, urllib.error, xml.etree.ElementTree as ET
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = {"User-Agent": "tube-reference-check/1.0 (github.com/somegit10/tube; mailto:none)"}
bad, ok = [], 0

def fetch(url, timeout=40, tries=4):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return r.status, r.read(), r.geturl()
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and i < tries - 1: time.sleep(4 * (i + 1)); continue
            return e.code, b"", url
        except Exception as e:
            if i < tries - 1: time.sleep(4 * (i + 1)); continue
            return 0, str(e).encode(), url

def norm(s): return re.sub(r"\s+", " ", re.sub(r"[^\w\s\-*]", " ", s.lower())).strip()
def has(title, words): return all(norm(w) in norm(title) for w in words)

def check_arxiv(refs):
    global ok
    ids = sorted({r[0] for r in refs})
    titles = {}
    for i in range(0, len(ids), 20):
        st, body, _ = fetch("https://export.arxiv.org/api/query?max_results=50&id_list=" + ",".join(ids[i:i + 20]))
        if st != 200: bad.append(f"arXiv API {st} for {ids[i:i+20]}"); continue
        root = ET.fromstring(body); ns = {"a": "http://www.w3.org/2005/Atom"}
        for e in root.findall("a:entry", ns):
            aid = e.find("a:id", ns).text.rsplit("/abs/", 1)[-1]
            aid = re.sub(r"v\d+$", "", aid)
            titles[aid] = re.sub(r"\s+", " ", e.find("a:title", ns).text or "")
        time.sleep(3)
    for aid, words, where in refs:
        t = titles.get(aid)
        if not t or t.lower() == "error": bad.append(f"arXiv {aid} not found ({where})")
        elif not has(t, words): bad.append(f"arXiv {aid} title '{t}' lacks {words} ({where})")
        else: ok += 1; print(f"ok  arXiv {aid}: {t}")

def check_doi(doi, words, where):
    global ok
    st, body, _ = fetch("https://api.crossref.org/works/" + urllib.parse.quote(doi, safe="/"))
    if st == 200:
        m = json.loads(body)["message"]; t = " ".join(m.get("title") or [])
        yr = ((m.get("issued") or {}).get("date-parts") or [[None]])[0][0]
        if words and not has(t, words): bad.append(f"DOI {doi}: Crossref title '{t}' lacks {words} ({where})")
        else: ok += 1; print(f"ok  DOI {doi} ({yr}): {t}")
        return
    st2, _, final = fetch("https://doi.org/" + doi)
    if st2 == 200: ok += 1; print(f"ok  DOI {doi} resolves to {final} (not in Crossref, title not checked)")
    else: bad.append(f"DOI {doi}: Crossref {st}, doi.org {st2} ({where})")

def check_url(url, where):
    global ok
    st, _, final = fetch(url)
    if st == 200: ok += 1; print(f"ok  {url}" + (f" -> {final}" if final != url else ""))
    else: bad.append(f"URL {st}: {url} ({where})")

def main():
    global ok
    arxiv, dois, urls = [], [], {}
    for site in ("mathtube", "physicstube"):
        for name in ("classics.json", "breakthroughs.json"):
            d = json.load(open(os.path.join(ROOT, site, name), encoding="utf-8"))
            items = d.get("items") or [it for y in d["years"] for it in y["items"]]
            for y in d.get("years", []): urls[y["review"]] = f"{site}/{name} {y['year']}"
            for it in items:
                where = f"{site}/{name}:{it['slug']}"
                if it.get("quanta"): urls[it["quanta"]] = where
                for p in it["papers"]:
                    u = p["url"]
                    m = re.match(r"https://arxiv\.org/abs/(.+)$", u)
                    if m: arxiv.append((m.group(1), p["expect"], where)); continue
                    m = re.match(r"https://doi\.org/(.+)$", u)
                    if m: dois.append((m.group(1), p["expect"], where)); continue
                    urls[u] = where
    check_arxiv(arxiv)
    for doi, words, where in dois: check_doi(doi, words, where); time.sleep(0.5)
    for u, where in urls.items(): check_url(u, where); time.sleep(0.5)
    # Mathlib: every theorem's anchor on the list pages, and a sample of declaration links
    ml = json.load(open(os.path.join(ROOT, "mathtube", "mathlib.json"), encoding="utf-8"))
    pages = {}
    for e in ml["theorems"]:
        if "#" not in e["page"]: continue      # mathlib.py already dropped an anchor the page lacks
        base, anchor = e["page"].split("#")
        if base not in pages:
            st, body, _ = fetch(base); pages[base] = body.decode("utf-8", "replace") if st == 200 else None
            if st != 200: bad.append(f"Mathlib page {st}: {base}")
        html = pages[base]
        if html is not None and not re.search(r'id="%s"' % re.escape(anchor), html): bad.append(f"Mathlib anchor #{anchor} missing on {base} ({e['t']})")
        elif html is not None: ok += 1
    st, body, _ = fetch("https://leanprover-community.github.io/mathlib4_docs/find/?pattern=irrational_sqrt_two")
    if st != 200: bad.append(f"Mathlib docs find page answered {st}")
    else: ok += 1; print("ok  mathlib4_docs find page")
    for u in ml["pages"].values(): check_url(u, "mathlib pages")
    print(f"\nchecked: {ok} fine, {len(bad)} problems")
    for b in bad: print("PROBLEM", b)
    sys.exit(1 if bad else 0)

if __name__ == "__main__":
    main()
