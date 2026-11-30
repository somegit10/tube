"""Find the speaker's name in a research-talk title, e.g.
   "Simon Donaldson - Overview of gauge theory ...", "Invariant Gibbs measures ... - Bjoern Bringmann",
   "AR2W03 | Prof. Michal P. Heller | Resurgence ...", "Quantum charge pumping by Abhiram Soori",
   "How the stars made us - with Roberto Trotta", "Ruth Heller: Optimal control of ...".
Only a guess: link_papers.py accepts a name only if OpenAlex confirms it (exact name, right field, one person)."""
import re, unicodedata

TITLES = re.compile(r"^(prof\.?|professor|dr\.?|sir|dame|mr\.?|ms\.?|mrs\.?)\s+", re.I)
PARTICLE = {'de', 'da', 'del', 'della', 'der', 'den', 'di', 'du', 'van', 'von', 'la', 'le', 'dos', 'das', 'y', 'bin', 'ibn', 'al', 'el', 'ter', 'zu'}
NOT_NAME = re.compile(r"\d|[?!=+*/^_$\\{}<>\[\]#@&]|\b(part|lecture|lec|session|day|week|talk|course|panel|q&a|intro|introduction|"
                      r"workshop|seminar|colloquium|keynote|opening|closing|remarks|welcome|discussion|tutorial|conference|symposium|school|summer|winter|meeting|forum|prize|award|medal|news|podcast|special|episode|highlights|interview|review|exam|solution|problem|lesson|physics|math|maths|mathematics|ipam|ucla|kitp|ias|ihes|cirm)\b", re.I)

def norm(s):
    s = unicodedata.normalize('NFKD', s)
    s = ''.join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", re.sub(r"[^a-zA-Z\s'\-]", " ", s)).strip().lower()

class Vocab:
    """Words that appear in lower case in titles ("quantum", "groups") are ordinary words, not surnames."""
    def __init__(self, titles):
        self.low = {}
        for t in titles:
            for w in re.findall(r"\b[a-z][a-z'\-]+\b", t):
                self.low[w] = self.low.get(w, 0) + 1
    def is_word(self, tok):
        return self.low.get(tok.lower(), 0) >= 3

def looks_like_name(s, vocab):
    s = TITLES.sub('', s.strip().strip('"“”\'‘’()').strip())
    s = re.sub(r"\s*\((?:[^)]*)\)\s*$", "", s).strip()   # "William McDonald (Leiden U)"
    s = re.sub(r",.*$", "", s).strip()                     # "Karl Liechty, ..."
    if not s or NOT_NAME.search(s) or len(s) > 40: return None
    toks = s.split()
    if not 2 <= len(toks) <= 5: return None
    core = [t for t in toks if t.lower() not in PARTICLE]
    if len(core) < 2: return None
    for t in core:
        if not re.match(r"^([A-Z][a-z]?\.|[A-Z][\w'’\-]*[a-z\w]|[A-Z]{2,}[a-z]*)$", t, re.U) and not re.match(r"^[A-ZÀ-Þ]", t):
            return None
    if all(re.match(r"^[A-Z]\.?$", t) for t in core[:-1]) and len(core) == 2 and len(core[0]) <= 2:
        return None                                         # "J. Smith": too little to go on
    words = sum(1 for t in core if vocab.is_word(re.sub(r"[.'’\-]", "", t)))
    if words > max(0, len(core) - 2): return None           # at most one ordinary word, and only in 3+ part names
    if s.isupper() and len(core) > 1: s = s.title()         # "DANIEL TATARU"
    s = ' '.join(t if not t.isupper() or len(t) <= 2 else t.title() for t in s.split())
    if not re.search(r"[a-z]{2}", s.split()[-1]): return None   # surname must be a word, not an initial ("N J W")
    return s

SEPS = [r"\s+▸\s+by\s+", r"\s+by\s+", r"\s+-\s+with\s+", r"\s*\|\s*with\s+", r"\s+\|\s+", r"\s+[-–—]+\s+", r":\s+"]

def speaker_of(title, vocab, channel_name=''):
    t = re.sub(r"\s*[|\-–]\s*(IPAM at UCLA|Numberphile|Sixty Symbols|Deep Sky Videos|Doc Physics)\s*$", "", title.strip())
    t = re.sub(r"\s*\((?:[A-Z][a-z]+ \d{1,2}, \d{4})\)\s*$", "", t)   # "(September 6, 2023)"
    t = re.sub(r"\s*\((part|lecture|lec)\.? ?\d+[^)]*\)", "", t, flags=re.I)
    for sep in SEPS:
        parts = [p for p in re.split(sep, t) if p.strip()]
        if len(parts) < 2: continue
        # a name is usually first or last; "CODE | Prof. Name | Title" puts it second
        for cand in (parts[0], parts[-1], parts[1] if len(parts) > 2 else None):
            if cand is None: continue
            n = looks_like_name(cand, vocab)
            if n and norm(n) != norm(channel_name):
                return n
    return None
