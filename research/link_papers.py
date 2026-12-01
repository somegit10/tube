#!/usr/bin/env python3
"""Link research talks to the speaker's papers, using OpenAlex (https://openalex.org, CC0 data).

For each talk whose title names its speaker (see speakers.py), look the name up in OpenAlex and accept a
researcher only when we can be sure it is the speaker:
  * "paper"  - one of the researcher's papers has (nearly) the same title as the talk; or
  * "unique" - exactly one researcher in OpenAlex has this exact name and works mainly in the site's field
               (tiny duplicate profiles of one person, a known OpenAlex quirk, don't count as a second person).
Anything else (no match, several people with the name, wrong field) is left unlinked: no link beats a wrong one.

Results are remembered in research/openalex.json, so each name costs one lookup, ever (re-checked after 180 days).
OpenAlex bills by use: name searches $0.001, lists $0.0001, single records free; a free key gets $1 a day
(key: OPENALEX_API_KEY). The run stops at --budget dollars and carries on from there next time, busiest
speakers first.

Writes, per site:  <site>/research/index.json   speakers, which talks are theirs, papers matching a talk
                   <site>/research/works-N.json  each speaker's most-cited papers (8 parts, loaded on demand)
Usage: python research/link_papers.py [--budget=0.9] [--dry-run] [--max-names=N]
"""
import json, os, re, sys, time, datetime, urllib.request, urllib.parse, urllib.error, zlib
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, HERE)
from speakers import Vocab, speaker_of, norm

API = os.environ.get("OA_API","https://api.openalex.org")
KEY = os.environ.get("OPENALEX_API_KEY", "").strip()
MAILTO = os.environ.get("OPENALEX_MAILTO", "").strip()
CACHE = os.path.join(HERE, "openalex.json")
SHARDS = 8
RECHECK_DAYS = 180
FIELDS = {
    "math": {"Mathematics", "Computer Science", "Physics and Astronomy", "Decision Sciences"},
    "physics": {"Physics and Astronomy", "Materials Science", "Mathematics", "Earth and Planetary Sciences"},
}
SITES = [("math", "mathtube"), ("physics", "physicstube")]
COST = {"search": 0.001, "list": 0.0001, "single": 0.0}
TODAY = datetime.date.today().isoformat()

def log(*a): print(*a, flush=True)

# ---------------------------------------------------------------- OpenAlex client (counts what it spends)
spent = 0.0
calls = {"search": 0, "list": 0}
def get(path, params, kind):
    global spent
    q = dict(params)
    if KEY: q["api_key"] = KEY
    if MAILTO: q["mailto"] = MAILTO
    url = f"{API}{path}?{urllib.parse.urlencode(q)}"
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "tube-research-links/1.0"}), timeout=40) as r:
                j = json.load(r)
            c = (j.get("meta") or {}).get("cost_usd")
            spent += float(c) if isinstance(c, (int, float)) else COST[kind]
            if kind in calls: calls[kind] += 1
            time.sleep(0.12)                      # well under 10 requests a second
            return j
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt >= 2:
                raise RuntimeError("OpenAlex 429: today's allowance is used up")
            if e.code in (429, 500, 502, 503, 504):
                time.sleep(2 ** attempt * 2); continue
            body = e.read()[:300].decode("utf-8", "replace")
            raise RuntimeError(f"OpenAlex {e.code} for {path}: {body}")
        except (urllib.error.URLError, TimeoutError) as e:
            time.sleep(2 ** attempt * 2); last = e
    raise RuntimeError(f"OpenAlex unreachable (503/timeouts): {path}")

AUTHOR_FIELDS = "id,display_name,display_name_alternatives,works_count,cited_by_count,summary_stats,last_known_institutions,topics"
WORK_FIELDS = "id,display_name,publication_year,cited_by_count,doi,primary_location"

def short(oa_id): return (oa_id or "").rsplit("/", 1)[-1]

def work_row(w):
    url = f"https://doi.org/{w['doi'].split('doi.org/')[-1]}" if w.get("doi") else \
          ((w.get("primary_location") or {}).get("landing_page_url") or f"https://openalex.org/{short(w['id'])}")
    venue = (((w.get("primary_location") or {}).get("source") or {}).get("display_name")) or ""
    return [w.get("display_name") or "", w.get("publication_year"), w.get("cited_by_count") or 0, url, venue]

def field_share(author, site):
    tops = author.get("topics") or []
    tot = sum(t.get("count") or 0 for t in tops[:10])
    ok = sum(t.get("count") or 0 for t in tops[:10] if ((t.get("field") or {}).get("display_name")) in FIELDS[site])
    return ok / tot if tot else 0.0

def same_name(author, n):
    names = [author.get("display_name") or ""] + list(author.get("display_name_alternatives") or [])
    k = norm(n).replace("-", " ")
    return any(norm(x).replace("-", " ") == k for x in names)

STOP = set("a an the of and or in on for to with by at from via is are its their our we as into".split())
def tokens(t):
    t = re.sub(r"\b(lecture|lec|part|talk|session|day|week|course)\s*[ivx\d]+\b", " ", t, flags=re.I)
    t = re.sub(r"\$[^$]*\$", " ", t)
    return {w for w in norm(t).replace("-", " ").split() if w not in STOP and len(w) > 1}

def talk_topic(title, speaker):
    """The talk's own title, without the speaker's name and series codes."""
    s = norm(speaker)
    parts = re.split(r"\s+▸\s+by\s+|\s+by\s+|\s+-\s+with\s+|\s+\|\s+|\s+[-–—]+\s+|:\s+", title)
    rest = [p for p in parts if norm(p).strip() and s not in norm(p) and not re.fullmatch(r"[A-Z0-9]{4,8}", p.strip())]
    return max(rest, key=len) if rest else ""

def title_match(talk, works):
    a = tokens(talk)
    if len(a) < 4: return None
    best = None
    for w in works:
        b = tokens(w[0])
        if len(b) < 3: continue
        j = len(a & b) / len(a | b)
        if j >= 0.85 and (best is None or j > best[0]): best = (j, w)
    return best[1] if best else None

# ---------------------------------------------------------------- catalog
def load_site(folder):
    d = os.path.join(ROOT, folder)
    t = open(os.path.join(d, "data.js"), encoding="utf-8").read()
    D = json.loads(t[t.index("=") + 1:].rstrip().rstrip(";"))
    rows = list(D["videos"])
    for p in D.get("parts") or []:
        rows += json.load(open(os.path.join(d, p["f"].split("?")[0]), encoding="utf-8"))
    return D, rows

DF = {}   # site -> (number of titles, {token: number of titles containing it})
def build_df(site, rows):
    df = {}
    for r in rows:
        for w in tokens(r[1]): df[w] = df.get(w, 0) + 1
    DF[site] = (len(rows), df)

GENERIC = set("""about above across after again against almost along also although always among another answer answers anything approach
around back based became because become becomes been before behind being below best better between beyond biggest both bring
build called came can cannot case cases change changes come comes could days does doing done down during each early either
else ends enough even ever every everything example explained explain explains fact facts find first from future gets give
given going good great happen happens have here high history how however idea ideas important inside into introduction just
know known large last later least less life like little live long look looking made make makes making many matter maybe mean
meaning means might more most much must nature need needs never next nothing open other others over part past people perhaps
place point possible power problem problems question questions quite rather real really right same seen should show shows side
simple since small some something sometimes still story such take talk tell than that their them then there these they thing
things think this those though through time times today together toward towards true under understand understanding until upon
used using very want ways well were what when where whether which while whole will with within without work works world would
year years your""".split())

def distinctive(site, text_tokens):
    n, df = DF[site]
    return {w for w in text_tokens if len(w) >= 4 and w not in GENERIC and df.get(w, 0) < 0.02 * n}

def shared_subjects(site, talks, speaker, works):
    """Distinctive words that the talks' titles and the researcher's paper titles have in common."""
    t = set().union(*[distinctive(site, tokens(talk_topic(title, speaker))) for _, title, _ in talks]) if talks else set()
    p = set().union(*[tokens(w[0]) for w in works]) if works else set()
    return sorted(t & p)

def talks_by_speaker(site, D, rows):
    """{normalized name: {'name': as written, 'talks': [(video id, title, views)]}} from channels that title talks by speaker."""
    vocab = Vocab([r[1] for r in rows])
    by_ch = {}
    for r in rows: by_ch.setdefault(r[2], []).append(r)
    out = {}
    for ci, rs in by_ch.items():
        cname = D["channels"][ci]["name"]
        hits = [(r, speaker_of(r[1], vocab, cname)) for r in rs]
        hits = [(r, n) for r, n in hits if n]
        if len(hits) < 10 or len(hits) < 0.10 * len(rs): continue    # not a channel of talks
        for r, n in hits:
            e = out.setdefault(norm(n), {"name": n, "talks": []})
            e["talks"].append((r[0], r[1], r[4] or 0))
    return out

# ---------------------------------------------------------------- the lookup
def lookup(name, site, talks):
    j = get("/authors", {"search": name, "per_page": 50, "select": AUTHOR_FIELDS}, "search")
    exact = [a for a in j.get("results") or [] if same_name(a, name)]
    if not exact: return {"r": "none"}
    infield = [a for a in exact if field_share(a, site) >= 0.4 and (a.get("works_count") or 0) >= 3]
    if not infield: return {"r": "field", "n": len(exact)}
    infield.sort(key=lambda a: -(a.get("cited_by_count") or 0))
    # Papers of each plausible person: most-cited (to show) and most recent (to recognise the talk's paper).
    works = {}
    for a in infield[:4]:
        aid = short(a["id"])
        top = get("/works", {"filter": f"authorships.author.id:{aid}", "sort": "cited_by_count:desc", "per_page": 5, "select": WORK_FIELDS}, "list")
        rec = get("/works", {"filter": f"authorships.author.id:{aid}", "sort": "publication_date:desc", "per_page": 100, "select": WORK_FIELDS}, "list")
        works[aid] = ([work_row(w) for w in top.get("results") or []], [work_row(w) for w in rec.get("results") or []])
    matches = {}
    for vid, title, _ in talks:
        topic = talk_topic(title, name)
        for a in infield[:4]:
            aid = short(a["id"]); m = title_match(topic, works[aid][1] + works[aid][0])
            if m: matches.setdefault(aid, {})[vid] = m; break
    # Without a paper that matches a talk, a single name match isn't enough: the speaker may not be in OpenAlex at all
    # while a namesake is. Also require that the researcher's papers and the talks share at least two uncommon words.
    chosen, how, common = None, None, []
    if len(matches) == 1:
        chosen, how = next(iter(matches)), "paper"
    else:
        cand = None
        if len(infield) == 1: cand = infield[0]
        else:
            big, rest = infield[0], infield[1:]
            if (big.get("works_count") or 0) >= 20 and all((a.get("works_count") or 0) <= 3 for a in rest) and \
               sum(a.get("cited_by_count") or 0 for a in rest) <= 0.05 * max(1, big.get("cited_by_count") or 0):
                cand = big                                   # one person plus fragments of the same profile
        if cand:
            aid = short(cand["id"]); common = shared_subjects(site, talks, name, works[aid][0] + works[aid][1])
            if len(common) >= 2: chosen, how = aid, "unique"
            else: return {"r": "unconfirmed", "n": len(infield), "why": f"papers and talks share {common or 'no'} uncommon words"}
    if not chosen: return {"r": "ambiguous", "n": len(infield)}
    a = next(x for x in infield if short(x["id"]) == chosen)
    inst = ((a.get("last_known_institutions") or [{}])[0] or {}).get("display_name") or ""
    return {"r": "ok", "how": how, "author": {
        "id": chosen, "name": a.get("display_name") or name, "inst": inst,
        "h": (a.get("summary_stats") or {}).get("h_index"), "cited": a.get("cited_by_count") or 0,
        "wc": a.get("works_count") or 0, "top": works[chosen][0][:3],
        "fields": sorted({(t.get("field") or {}).get("display_name") for t in (a.get("topics") or [])[:5]} - {None}),
    }, "matches": matches.get(chosen, {}), "common": common}

# ---------------------------------------------------------------- main
def main():
    args = dict(a.lstrip("-").split("=", 1) if "=" in a else (a.lstrip("-"), True) for a in sys.argv[1:])
    budget = float(args.get("budget", 0.9 if KEY else 0.08))
    max_names = int(args.get("max-names", 10 ** 9))
    dry = bool(args.get("dry-run"))
    cache = json.load(open(CACHE)) if os.path.exists(CACHE) else {"speakers": {}, "authors": {}, "matches": {}}
    log(f"OpenAlex key: {'yes' if KEY else 'no (small keyless allowance)'}; budget ${budget:.2f}; dry run: {dry}")
    if KEY:
        try: log("rate limit:", json.dumps(get("/rate-limit", {}, "single").get("rate_limit")))
        except Exception as e: log("(couldn't read the rate limit:", e, ")")

    sites = {}
    for site, folder in SITES:
        D, rows = load_site(folder)
        build_df(site, rows)
        sp = talks_by_speaker(site, D, rows)
        sites[site] = (folder, D, rows, sp)
        log(f"{folder}: {sum(len(e['talks']) for e in sp.values())} talks name their speaker; {len(sp)} speakers")

    # Work list: names never checked (or due a re-check), busiest first; a name is checked once per site's field.
    todo = []
    for site, (folder, D, rows, sp) in sites.items():
        for k, e in sp.items():
            c = cache["speakers"].get(f"{site}:{k}")
            if c and (datetime.date.fromisoformat(TODAY) - datetime.date.fromisoformat(c["t"])).days < RECHECK_DAYS:
                new = [t for t in e["talks"] if t[0] not in cache["matches"]] if c.get("a") else []
                if not new: continue
            todo.append((sum(v for _, _, v in e["talks"]) + 1e6 * (c is None), site, k, e))
    todo.sort(key=lambda x: -x[0])
    log(f"{len(todo)} names to look up")
    done = 0
    for _, site, k, e in todo[:max_names]:
        if spent + 0.0015 > budget: log(f"budget reached after {done} names"); break
        try:
            res = lookup(e["name"], site, e["talks"])
        except Exception as err:
            log(f"  ! {e['name']}: {err}");
            failures = locals().get("failures", 0) + 1
            if any(c in str(err) for c in ("401", "403", "429", "unreachable")) or failures >= 5:
                log("stopping: OpenAlex isn't answering normally; the rest waits for the next run"); break
            continue
        done += 1
        rec = {"t": TODAY, "r": res["r"]}
        if res["r"] == "ok":
            a = res["author"]; rec["a"] = a["id"]; rec["how"] = res["how"]
            cache["authors"][a["id"]] = dict(a, t=TODAY)
        if "n" in res: rec["n"] = res["n"]
        cache["speakers"][f"{site}:{k}"] = rec
        for vid, *_ in e["talks"]:
            cache["matches"][vid] = res.get("matches", {}).get(vid) or 0
        if done <= 40 or res["r"] == "ok" and done % 25 == 0:
            extra = (f"-> {res['author']['name']} ({res['author']['inst']}; {res['how']}; h={res['author']['h']}; {len(res.get('matches', {}))} talk papers; shared: {', '.join(res.get('common', [])[:6])})"
                     if res["r"] == "ok" else res.get("why", ""))
            log(f"  {e['name']} [{site}, {len(e['talks'])} talks]: {res['r']} {extra}")
    log(f"looked up {done} names; spent about ${spent:.3f} ({calls['search']} searches, {calls['list']} lists)")
    tally = {}
    for v in cache["speakers"].values(): tally[v["r"]] = tally.get(v["r"], 0) + 1
    log("all names so far:", tally)
    if dry:
        log("dry run: nothing written"); return
    json.dump(cache, open(CACHE, "w"), separators=(",", ":"), sort_keys=True)
    for site, (folder, D, rows, sp) in sites.items():
        write_site(site, folder, sp, cache)

def write_site(site, folder, sp, cache):
    out_dir = os.path.join(ROOT, folder, "research"); os.makedirs(out_dir, exist_ok=True)
    A, idx, V, M = [], {}, {}, {}
    for k, e in sp.items():
        c = cache["speakers"].get(f"{site}:{k}")
        if not c or c.get("r") != "ok" or c["a"] not in cache["authors"]: continue
        if c["a"] not in idx:
            a = cache["authors"][c["a"]]
            idx[c["a"]] = len(A)
            A.append([a["id"], a["name"], a["inst"], a["h"], a["cited"], a["wc"], c["how"]])
        ai = idx[c["a"]]
        for vid, *_ in e["talks"]:
            V.setdefault(vid, [])
            if ai not in V[vid]: V[vid].append(ai)
            m = cache["matches"].get(vid)
            if m: M[vid] = m
    works = [dict() for _ in range(SHARDS)]
    for a in A:
        works[zlib.crc32(a[0].encode()) % SHARDS][a[0]] = cache["authors"][a[0]]["top"]
    for i, w in enumerate(works):
        json.dump(w, open(os.path.join(out_dir, f"works-{i}.json"), "w"), separators=(",", ":"), ensure_ascii=False)
    json.dump({"src": "OpenAlex", "built": TODAY, "shards": SHARDS, "A": A, "v": V, "m": M},
              open(os.path.join(out_dir, "index.json"), "w"), separators=(",", ":"), ensure_ascii=False)
    log(f"{folder}/research: {len(A)} researchers, {len(V)} talks linked, {len(M)} talks with their own paper")

if __name__ == "__main__":
    main()
