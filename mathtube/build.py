#!/usr/bin/env python3
"""
build.py: turns seed.json (+ optionally whole YouTube channels) into data.js for the viewer.

  python3 build.py                 rebuild data.js from seed.json only (no network)
  python3 build.py --fetch         also list every regular upload of each channel in channels.json, and
                                   every lecture of each course playlist in it, with yt-dlp; and fill in
                                   missing durations/views/dates
  python3 build.py --fetch --refresh   same, but ignore the cache and ask YouTube again

Run it from inside the site folder (mathtube/ or physicstube/). --fetch needs yt-dlp:
  python3 -m pip install -U yt-dlp
Results are cached in ./cache so a second run is fast and an interrupted run can resume.
"""
import json, math, os, re, shutil, subprocess, sys, time, datetime

HERE = os.path.dirname(os.path.abspath(__file__))
SEED = os.path.join(HERE, 'seed.json')
CHANNELS = os.path.join(HERE, 'channels.json')
OUT = os.path.join(HERE, 'data.js')
CACHE = os.path.join(HERE, 'cache')

# --------------------------------------------------------------------------------------------
# Site config
# --------------------------------------------------------------------------------------------
SITES = {
    'math': dict(
        name='MathTube', word1='Math', word2='Tube', accent='#2f6fed', accentDark='#5b8cff',
        tagline='Math videos worth your time: the ones Hacker News keeps recommending, plus whole math channels.',
        subject='math',
        elsewhere=[dict(name='Vi Hart', url='https://vimeo.com/vihart',
                        note="Her math videos are no longer on YouTube, so they can't play here. They're free on Vimeo.")]),
    'physics': dict(
        name='PhysicsTube', word1='Physics', word2='Tube', accent='#7048e8', accentDark='#9775fa',
        tagline='Physics videos worth your time: the ones Hacker News keeps recommending, plus whole physics channels.',
        subject='physics'),
}

# --------------------------------------------------------------------------------------------
# Topics. A video gets every topic whose pattern matches its title (and, for videos Hacker News
# recommended, the topic and tags HackerTube's labels gave it). Keyword matching, so a few
# videos will land in a surprising topic; the About page says so.
# --------------------------------------------------------------------------------------------
def T(tid, name, pat):
    return (tid, name, re.compile(pat, re.I))

TAXONOMY = {
 'math': [
  ('foundations', 'Foundations & logic', [
    T('logic-proof', 'Logic, proof & computability', r"\b(logic|proofs?|prove|g[öo]del|incompleteness|axiom\w*|lambda calculus|type theory|lean|propositions as types|foundations|constructive|halting|computab\w*|turing|busy beaver|decidab\w*)\b"),
    T('infinity-sets', 'Infinity & set theory', r"\b(infinit\w*|cantor|countabl\w*|transfinite|aleph|banach|set theory|hilbert'?s hotel|surreal|ordinal\w*)\b"),
    T('category-theory', 'Category theory', r"\b(category theory|monads?|functors?)\b"),
  ]),
  ('algebra-numbers', 'Numbers & algebra', [
    T('number-theory', 'Number theory & primes', r"\b(primes?|prime numbers?|riemann|zeta|number theory|divisib\w*|modular|fermat|diophant\w*|pythagorean triples?|collatz|three cubes|ramanujan|1/12|integers?|digits|anti-prime|perfect numbers?|sloane|sequences?|p-adic|highly composite)\b"),
    T('linear-algebra', 'Linear algebra', r"\b(linear algebra|matri(x|ces)|vectors?|eigen\w*|determinant|basis|span|cross products?|dot products?|linear transformations?|cramer|vector spaces?|geometric algebra|tensor\w*)\b"),
    T('abstract-algebra', 'Groups, rings & symmetry', r"\b(group theory|groups?|rings?|galois|finite fields?|monster|symmetr\w*|quaternions?|abstract algebra|rubik'?s?)\b"),
    T('complex-numbers', 'Complex numbers', r"(\bcomplex numbers?\b|\bimaginary\b|euler'?s (formula|identity)|e\^\(?i\s*π|\be to the pi i\b|\bquaternions?\b|\bholomorphic\b|\bdomain coloring\b)"),
    T('numbers-arithmetic', 'Numbers & arithmetic', r"\b(pi|π|e|golden ratio|irrational|continued fractions?|bases?|base \d+|counting|arithmetic|order of operations|fractions?|decimal|number systems?|binary|logarithms?)\b"),
  ]),
  ('analysis', 'Calculus & analysis', [
    T('calculus', 'Calculus', r"\b(calculus|derivatives?|integrals?|integration|limits?|taylor|chain rule|l'?h[ôo]pital|epsilon|infinite sums?|series|wallis|basel problem|brachistochrone)\b"),
    T('differential-equations', 'Differential equations & dynamics', r"\b(differential equations?|DE\d|heat equation|laplace|pdes?|dynamical|dynamics|chaos|chaotic|logistic map|pendulums?|exponential growth|epidemics?)\b"),
    T('fourier', 'Fourier analysis & signals', r"\b(fourier|convolutions?|uncertainty principle|wavelets?|epicycles?|signals?|fft)\b"),
    T('real-analysis', 'Real & complex analysis', r"\b(real analysis|analytic continuation|holomorphic|winding numbers?|measure theory|analysis|borwein)\b"),
  ]),
  ('geometry', 'Geometry & topology', [
    T('geometry', 'Geometry', r"\b(geometry|geometric\w*|triangles?|circles?|ellipses?|conic|cones?|polygons?|pentagons?|hexagons?|tiling|tiles|euclid\w*|spheres?|area|volume|curves?|b[ée]zier|splines?|hyperbolic|non-euclidean|angles?|shapes?|penrose|quasicrystals?|platonic|polyhedr\w*)\b"),
    T('topology', 'Topology', r"\b(topolog\w*|klein bottles?|m[öo]bius|knots?|hairy ball|borsuk|manifolds?|sphere eversion|holes?|homotop\w*|stolen necklaces?)\b"),
    T('dimensions', 'Higher dimensions', r"(\b(dimensions?|dimensional|4d|fourth dimension|hypercubes?|tesseract|n-dimensional)\b)"),
    T('fractals', 'Fractals & space-filling curves', r"\b(fractals?|mandelbrot|julia sets?|sierpinski|space.filling|hilbert'?s curve|self-similar)\b"),
  ]),
  ('chance', 'Probability, statistics & information', [
    T('probability', 'Probability', r"\b(probabilit\w*|random\w*|bayes\w*|chance|odds|dice|coins?|expected value|gaussian|normal distribution|central limit|binomial|markov|shuffl\w*|lucky|luck|paradox(es)?|monty hall)\b"),
    T('statistics', 'Statistics & data', r"\b(statistic\w*|correlation|causation|simpson'?s paradox|benford|regression|data|false positives?|sampl\w*|tests?|risk|wisdom of (the )?crowds?|zipf|census|privacy)\b"),
    T('information', 'Information, codes & cryptography', r"\b(information theory|entropy|hamming|error.correct\w*|cryptograph\w*|encrypt\w*|bitcoin|qr codes?|compression|wordle|enigma|256.bit|security|codes?|homomorphic|cross-entropy)\b"),
    T('game-theory-voting', 'Game theory & voting', r"\b(game theory|prisoner'?s dilemma|nim|voting|votes?|elections?|electoral|arrow'?s|hackenbush|democracy|competitors?)\b"),
  ]),
  ('applied', 'Applied & computational', [
    T('machine-learning', 'Math of machine learning', r"\b(neural networks?|deep learning|backpropagation|gradient descent|transformers?|attention|llms?|language models?|diffusion|machine learning|ai|automatic differentiation)\b"),
    T('algorithms', 'Algorithms & computation', r"\b(algorithms?|cellular automat\w*|game of life|conway|fft|computation\w*|computers?|code|p vs\.? np|complexity)\b"),
    T('applied-math', 'Applied math & modelling', r"\b(optimi[sz]ation|control|kalman|model\w*|simulat\w*|physics|light|turbulence|cosmic distance|population|energy|engineering)\b"),
  ]),
  ('culture', 'Puzzles, people & learning', [
    T('puzzles', 'Puzzles & problem solving', r"\b(puzzles?|problems?|olympiad|imo|putnam|riddles?|tricks?|chessboard|rubik'?s?|josephus|counting|impossible|unexpected|bet)\b"),
    T('big-numbers', 'Really big numbers', r"\b(graham'?s number|tree\(3\)|large numbers?|googol\w*|billion|big numbers?|extremely large|busy beaver)\b"),
    T('history-people', 'History & mathematicians', r"\b(history|historical|mathematicians?|invented|interview|jim simons|conway|erd[őo]s|knuth|ramanujan|euler|gauss|chalk|life|biography|podcast)\b"),
    T('lectures-learning', 'Lectures, courses & learning', r"\b(lectures?|lec \d+|course|chapter|class|tutorial|exam|education|teaching|learn\w*|mit|stanford|harvard|seminar|explanations?|maturity)\b"),
    T('fun', 'Math for fun', r"\b(songs?|parody|comedy|stand-up|tattoos?|poem|magic|juggling|music|art|animation|manim|montage|game)\b"),
  ]),
 ],
 'physics': [
  ('quantum', 'Quantum physics', [
    T('quantum-mechanics', 'Quantum mechanics', r"\b(quantum|wave ?functions?|schr[öo]dinger\w*|uncertainty principle|superposition|double.slit|entangle\w*|bell'?s theorem|tunnel\w*|pilot.wave|many worlds|parallel universes?|decoherence|measurement problem|wave/particle|photons?|bohm|superdeterminism|hardy'?s paradox|no.cloning|quasiparticles?)\b"),
    T('particles-fields', 'Particles & quantum fields', r"\b(particles?|higgs|quarks?|neutrinos?|muons?|bosons?|fermions?|standard model|qft|quantum fields?|feynman diagrams?|antimatter|cern|lhc|collider|electrons?|g-2|cp violation|accelerators?|string theory|gauge)\b"),
    T('quantum-information', 'Quantum computing & information', r"\b(quantum comput\w*|qubits?|shor'?s|grover'?s?|teleport\w*|quantum information|quantum eraser|no.cloning)\b"),
  ]),
  ('relativity', 'Relativity & gravity', [
    T('special-relativity', 'Special relativity', r"\b(special relativity|speed of light|time dilation|lorentz|twins? paradox|simultaneity|e ?= ?mc|spacetime diagrams?|faster than light|superluminal|length contraction|relativistic|one-way speed)\b"),
    T('general-relativity', 'General relativity & gravity', r"\b(general relativity|gravity|gravitation\w*|curved|spacetime|space-time|einstein|geodesics?|gravitational waves?|warp|wormholes?|space and time|holographic|frame dragging|artificial gravity)\b"),
    T('black-holes', 'Black holes', r"\b(black holes?|event horizons?|hawking|singularit\w*|white holes?|information paradox|firewalls?|fuzzballs?)\b"),
  ]),
  ('cosmos', 'Cosmos', [
    T('cosmology', 'Cosmology', r"\b(cosmolog\w*|big bang|universe|inflation|dark energy|expansion|expanding|cmb|cosmic microwave|hubble|multiverse|end of time|heat death|galaxy formation|laniakea|accelerating)\b"),
    T('astrophysics', 'Stars, galaxies & dark matter', r"\b(stars?|sun|solar|galax\w*|neutron stars?|supernovae?|white dwarfs?|brown dwarfs?|pulsars?|dark matter|astro\w*|exoplanets?|telescopes?|jwst|nebula|quasars?|milky way|stellar)\b"),
    T('planets-orbits', 'Planets, moons & orbits', r"\b(orbits?|orbital|moons?|planets?|eclipses?|tides?|asteroids?|kepler|solar system|earth|mars|venus|jupiter|europa|lagrange|trojans?|satellites?|geosynchronous|day on|seasons?|sea level|north pole)\b"),
  ]),
  ('classical', 'Classical physics', [
    T('mechanics', 'Mechanics & motion', r"\b(mechanics|newton\w*|momentum|angular|forces?|motion|inertia|friction|collisions?|pendulums?|spin\w*|rotat\w*|gyro\w*|bikes?|bicycles?|projectiles?|lagrangian|hamiltonian|noether|conservation|torque|falling|fall|balanc\w*|car crash\w*|cats?|whip|levitat\w*|immovable|unstoppable)\b"),
    T('electromagnetism', 'Electricity & magnetism', r"\b(electric\w*|magnet\w*|maxwell|charges?|currents?|voltage|circuits?|electromagnet\w*|lightning|plasma|superconduct\w*|wires?|induction|power line|mri)\b"),
    T('waves-sound', 'Waves, sound & oscillation', r"\b(waves?|sound|acoustic\w*|resonance|vibrat\w*|frequenc\w*|music|strings?|guitar|piano|interference|doppler|shock ?waves?|sonic|dissonance|synchroni[sz]\w*|metronomes?|oscillat\w*)\b"),
    T('fluids', 'Fluids & aerodynamics', r"\b(fluids?|water|air|aerodynamic\w*|turbulen\w*|vortex|vortices|viscos\w*|pressure|buoyan\w*|bubbles?|flow|lift|wings?|reynolds|surface tension|boil\w*|freez\w*|ice|liquid|airplanes?|boats?|ocean|windmills?|wind turbines?|raindrops?|tesla valve|vacuum|magnetohydrodynamics|droplets?)\b"),
  ]),
  ('light-matter', 'Light, heat & matter', [
    T('optics', 'Light & optics', r"\b(light|optic\w*|lens\w*|mirrors?|lasers?|colou?rs?|rainbows?|refract\w*|reflect\w*|diffract\w*|polari[sz]\w*|camera|holo\w*|interferom\w*|sky|prism|leds?|coherence|photon sieves?|fresnel|uv|infrared|night vision|white balance|lens flare|glasses|twinkl\w*)\b"),
    T('thermo', 'Heat, entropy & thermodynamics', r"\b(thermodynam\w*|entropy|heat|temperature|cold|hot|hotter|arrow of time|statistical mechanics|phase|boltzmann|absolute zero|negative temperature|evaporat\w*|supercool\w*|superheat\w*|fire|first and second law|time flow|power is not energy)\b"),
    T('matter', 'Atoms, nuclei & materials', r"\b(atoms?|atomic|nucle\w*|fusion|fission|radioact\w*|radiation|solids?|crystals?|materials?|glass\w*|semiconductors?|metals?|periodic table|molecules?|thorium|uranium|mass|kg|kilogram|snowflakes?|prince rupert'?s drops?|spectrometer|electron microscope)\b"),
  ]),
  ('about', 'People, ideas & lectures', [
    T('history-people', 'History & physicists', r"\b(feynman|einstein|history|bohr|newton|physicists?|nobel|interview|podcast|los alamos|dyson|gell-mann|fermi|penrose|wolfram|susskind|carroll|hossenfelder|legacy)\b"),
    T('lectures', 'Lectures & courses', r"\b(lectures?|course|lec \d+|theoretical minimum|chapter|ch\. ?\d|ep\. ?\d|episode|class|messenger|mechanical universe|character of physical law|seminar|talk)\b"),
    T('foundations', 'Philosophy & big questions', r"\b(philosoph\w*|interpretations?|reality|free will|determinism|from nothing|meaning|consciousness|simulation|purpose|perfect prediction|cause and effect|complexity|knowing versus understanding|existence|mathematical universe|entirely mathematical)\b"),
    T('everyday', 'Everyday physics & demos', r"\b(everyday|slow motion|fps|frames per second|experiment\w*|demo\w*|diy|kitchen|smarter every day|busted|myth\w*|rain|walk|run|cars?|trains?|engines?|portal|paradox(es)?)\b"),
  ]),
 ],
}

# --------------------------------------------------------------------------------------------
# Playlists: real multi-part series, detected from titles and put in the order the parts are numbered
# --------------------------------------------------------------------------------------------
ROMAN = {'i': 1, 'ii': 2, 'iii': 3, 'iv': 4, 'v': 5, 'vi': 6, 'vii': 7, 'viii': 8}

def S(slug, title, intro, pat, order, channel=None):
    return dict(slug=slug, title=title, intro=intro, pat=re.compile(pat, re.I), order=order, channel=channel)

def num(pat, default=0):
    rx = re.compile(pat, re.I)
    def f(title):
        m = rx.search(title)
        if not m: return default
        g = m.group(1).lower()
        return ROMAN[g] if g in ROMAN else float(g)
    return f

def by_list(*pats):
    rxs = [re.compile(p, re.I) for p in pats]
    def f(title):
        for i, rx in enumerate(rxs):
            if rx.search(title): return i
        return len(rxs)
    return f

SERIES = {
 'math': [
  S('essence-of-linear-algebra', 'Essence of linear algebra',
    "3Blue1Brown's visual course on linear algebra, from vectors to abstract vector spaces, in chapter order.",
    r"essence of linear algebra", lambda t: 0 if re.search('preview', t, re.I) else num(r"chapter (\d+)")(t), '3Blue1Brown'),
  S('essence-of-calculus', 'Essence of calculus',
    "3Blue1Brown's series that rebuilds calculus from the ground up, in chapter order.",
    r"essence of calculus|^the essence of calculus$", lambda t: 1 if re.match(r"the essence of calculus$", t, re.I) else num(r"chapter (\d+)")(t), '3Blue1Brown'),
  S('differential-equations', 'Differential equations',
    "3Blue1Brown's differential equations series (DE1 to DE6), from a tourist's guide to matrix exponentials.",
    r"\|\s*DE\d", num(r"DE(\d)"), '3Blue1Brown'),
  S('neural-networks', 'Neural networks & deep learning',
    "3Blue1Brown's deep learning chapters, from what a neural network is to how LLMs might store facts.",
    r"deep learning chapter \d", num(r"chapter (\d)"), '3Blue1Brown'),
  S('laplace-transform', 'The Laplace transform',
    "A three-part 3Blue1Brown sequence: the physics of Euler's formula, then what the Laplace transform is and why it helps.",
    r"laplace", by_list(r"prelude", r"but what is a laplace", r"why laplace"), '3Blue1Brown'),
  S('compression-is-intelligence', 'Compression is intelligence',
    "3Blue1Brown's two-part series on entropy and cross-entropy.",
    r"compression is intelligence part \d", num(r"part (\d)"), '3Blue1Brown'),
  S('probabilities-of-probabilities', 'Probabilities of probabilities',
    "A short 3Blue1Brown series on binomial distributions and why probability 0 is not impossible.",
    r"probabilities of probabilities, part \d", num(r"part (\d)"), '3Blue1Brown'),
  S('hamming-codes', 'Hamming codes', "Error correction from first principles, then the one-line implementation.",
    r"hamming codes", by_list(r"but what are hamming", r"part 2"), '3Blue1Brown'),
  S('binary-hanoi-sierpinski', 'Binary, Hanoi and Sierpinski', "Two 3Blue1Brown videos connecting counting in binary, the Towers of Hanoi and the Sierpinski triangle.",
    r"binary, hanoi,? and sierpinski", num(r"part (\d)"), '3Blue1Brown'),
  S('colliding-blocks', 'Colliding blocks compute pi', "Why counting collisions between two blocks produces the digits of pi.",
    r"colliding blocks", by_list(r"why colliding", r"beam of light"), '3Blue1Brown'),
  S('cosmic-distance-ladder', 'The cosmic distance ladder', "Terence Tao and Grant Sanderson on history's cleverest astronomical measurements.",
    r"cosmic distance ladder|cleverest cosmological", by_list(r"terence tao on the cosmic", r"continuing")),
  S('100-prisoners', 'The 100 prisoners problem', "The puzzle, then the solution.",
    r"100 prisoners", by_list(r"an impossible bet", r"solution"), 'minutephysics'),
  S('simpsons-paradox', "Simpson's paradox", "The paradox, then a real case: university admissions.",
    r"simpson'?s paradox", by_list(r"^simpson", r"part 2"), 'minutephysics'),
 ],
 'physics': [
  S('special-relativity', 'Special relativity, chapter by chapter',
    "minutephysics' eight-chapter course on special relativity, from spacetime diagrams to the twin paradox.",
    r"special relativity ch(apter|\.)\s*\d", num(r"ch(?:apter|\.)\s*(\d)"), 'minutephysics'),
  S('big-picture', 'The Big Picture (with Sean Carroll)', "minutephysics' adaptation of Sean Carroll's book: time, cause and effect, complexity and entropy.",
    r"big picture ep\. \d", num(r"ep\. (\d)"), 'minutephysics'),
  S('higgs-boson', 'The Higgs boson, parts I-III', "What the Higgs is, what mass is, and how you discover a particle.",
    r"higgs boson,? part", num(r"part (i+|\d)"), 'minutephysics'),
  S('theory-of-everything', 'Theory of Everything', "minutephysics' early series on matter and the forces of nature.",
    r"theory of everything", by_list(r"\(intro\)", r"what is matter", r"part iii"), 'minutephysics'),
  S('wave-particle-duality', 'Wave/particle duality', "Two short minutephysics explainers.",
    r"wave/particle duality", by_list(r"part 1", r"part 2"), 'minutephysics'),
  S('twins-paradox', 'The twins paradox', "The primer, the complete solution, then the hands-on chapter from the relativity course.",
    r"twins paradox", by_list(r"primer", r"complete solution", r"hands-on"), 'minutephysics'),
  S('portal-paradoxes', 'Portal paradoxes', "minutephysics' three thought experiments about portals and conservation of momentum.",
    r"portal paradox|portal through itself", by_list(r"^the portal paradox", r"another portal", r"passing a portal"), 'minutephysics'),
  S('ten-seconds', 'Physics in ten seconds', "Tiny minutephysics explainers, each about ten seconds long.",
    r"explained in ten seconds|illustrated within ten seconds|ten-second physics", lambda t: 0, 'minutephysics'),
  S('light-and-coherence', 'Light & coherence', "Huygens Optics on temporal coherence, spatial coherence and the double slit, and what a wave is not.",
    r"coherence part \d", num(r"coherence part (\d)"), 'Huygens Optics'),
  S('single-photons', 'Detecting single photons', "Photomultiplier experiments: single photons, then photon bunching (Hanbury Brown & Twiss).",
    r"^PMT\d", num(r"PMT(\d)"), 'Huygens Optics'),
  S('monolithic-telescope', 'Making a monolithic telescope', "Optical design, machining glass, then figuring and testing.",
    r"monolithic telescope part \d", num(r"part (\d)"), 'Huygens Optics'),
  S('optical-interferometry', 'Optical interferometry', "How an interferometer measures optics, with a Zygo GPI.",
    r"optical interferometry part \d", num(r"part (\d)"), 'Huygens Optics'),
  S('glass-ceramics', 'Glass-ceramics', "The properties of glass-ceramics, then making zero-expansion glass-ceramic at home.",
    r"\(GC Part \d\)", num(r"GC Part (\d)"), 'Huygens Optics'),
  S('mirror-lenses', 'Camera mirror lenses', "Testing catadioptric lenses visually, by interferometry and by MTF.",
    r"mirror lenses part \d", num(r"part (\d)"), 'Huygens Optics'),
  S('s-planar', 'Carl Zeiss S-Planar lens', "A three-part look at one lens: overview, resolution and collimation.",
    r"s-planar lens pt\.\d", num(r"pt\.(\d)"), 'Huygens Optics'),
  S('fun-to-imagine', 'Feynman: Fun to Imagine', "Richard Feynman's 1983 BBC series, as uploaded by viewers: the complete film and individual parts.",
    r"fun to imagine", lambda t: 0 if re.search('complete', t, re.I) else num(r"imagine\s+(\d)")(t)),
  S('character-of-physical-law', 'The Character of Physical Law', "Feynman's 1964 Messenger Lectures at Cornell.",
    r"character.of.physical.law", by_list(r"messenger", r"part 1", r"part 2")),
 ],
}

# --------------------------------------------------------------------------------------------
def log(*a):
    print(*a, flush=True)

def norm_title(t):
    return re.sub(r"\s+", " ", t or "").strip()

def topics_for(site, title, hn):
    hay = title
    if hn:
        hay += ' | ' + (hn.get('pt') or '') + ' | ' + ' '.join(hn.get('tg') or [])
    out = []
    i = 0
    for _, _, topics in TAXONOMY[site]:
        for tid, name, rx in topics:
            if rx.search(hay): out.append(i)
            i += 1
    return out

# ---------------------------------------------------------------- yt-dlp
def ytdlp_cmd():
    exe = shutil.which('yt-dlp')
    if exe: return [exe]
    try:
        import yt_dlp  # noqa: F401
        return [sys.executable, '-m', 'yt_dlp']
    except Exception:
        return None

def run_json(cmd, timeout=900):
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    if p.returncode != 0 and not p.stdout.strip():
        raise RuntimeError((p.stderr or '').strip().splitlines()[-1] if p.stderr.strip() else f'exit {p.returncode}')
    return p.stdout

def fetch_channel(ytdlp, ch, refresh):
    """Every regular upload of a channel, or every video of a course playlist, newest/first-listed first."""
    os.makedirs(CACHE, exist_ok=True)
    key = f"playlist-{ch['playlist']}" if ch.get('playlist') else f"channel-{ch['id']}"
    path = os.path.join(CACHE, key + '.json')
    if os.path.exists(path) and not refresh:
        return json.load(open(path))
    url = (f"https://www.youtube.com/playlist?list={ch['playlist']}" if ch.get('playlist')
           else f"https://www.youtube.com/channel/{ch['id']}/videos")
    base = ytdlp + ['--flat-playlist', '--dump-single-json', '--no-warnings', '--ignore-errors']
    try:
        out = run_json(base + ['--extractor-args', 'youtubetab:approximate_date', url])
    except Exception as e:
        log(f"   (retrying without approximate dates: {e})")
        out = run_json(base + [url])
    data = json.loads(out)
    vids = []
    for e in data.get('entries') or []:
        if not e or not e.get('id'): continue
        title = e.get('title') or ''
        if title in ('[Private video]', '[Deleted video]'): continue
        up = None
        if e.get('upload_date'):
            d = str(e['upload_date']); up = f"{d[:4]}-{d[4:6]}-{d[6:8]}"
        elif e.get('timestamp'):
            up = datetime.datetime.fromtimestamp(e['timestamp'], datetime.timezone.utc).strftime('%Y-%m-%d')
        vids.append(dict(id=e['id'], title=norm_title(title), dur=e.get('duration'), views=e.get('view_count'), up=up))
    res = dict(name=data.get('channel') or data.get('uploader') or ch['name'], id=ch.get('id') or ch.get('playlist'), videos=vids,
               fetched=datetime.date.today().isoformat())
    json.dump(res, open(path, 'w'))
    return res

def fetch_details(ytdlp, ids, refresh):
    """Duration / views / upload date for single videos (used for Hacker News picks from other channels)."""
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, 'videos.json')
    cache = {} if refresh or not os.path.exists(path) else json.load(open(path))
    todo = [i for i in ids if i not in cache]
    for k in range(0, len(todo), 20):
        batch = todo[k:k + 20]
        log(f"   details {k + len(batch)}/{len(todo)}")
        cmd = ytdlp + ['-j', '--skip-download', '--no-warnings', '--ignore-errors', '--no-playlist'] + \
              [f"https://www.youtube.com/watch?v={i}" for i in batch]
        try:
            out = subprocess.run(cmd, capture_output=True, text=True, timeout=900).stdout
        except Exception as e:
            log('   ', e); out = ''
        for line in out.splitlines():
            try: j = json.loads(line)
            except Exception: continue
            d = str(j.get('upload_date') or '')
            cache[j['id']] = dict(dur=j.get('duration'), views=j.get('view_count'),
                                  up=f"{d[:4]}-{d[4:6]}-{d[6:8]}" if len(d) == 8 else None)
        for i in batch:
            cache.setdefault(i, None)   # unavailable (private, removed, region-locked)
        json.dump(cache, open(path, 'w'))
    return cache

# ---------------------------------------------------------------- assemble
def main():
    args = set(sys.argv[1:])
    seed = json.load(open(SEED))
    site = seed['site']
    cfg = SITES[site]
    chans = {c['name']: dict(c) for c in seed['channels']}
    videos = {v['id']: dict(v) for v in seed['videos']}
    fetched, courses = [], []

    if '--fetch' in args:
        ytdlp = ytdlp_cmd()
        if not ytdlp:
            sys.exit("yt-dlp is not installed. Run:  python3 -m pip install -U yt-dlp   and try again.")
        clist = json.load(open(CHANNELS))
        for n, ch in enumerate(clist, 1):
            log(f"[{n}/{len(clist)}] {ch.get('course') or ch['name']}")
            try:
                res = fetch_channel(ytdlp, ch, '--refresh' in args)
            except Exception as e:
                log(f"   skipped: {e}"); continue
            name = ch['name']
            c = chans.setdefault(name, dict(name=name, url=None, full=False))
            if ch.get('playlist'):
                courses.append(dict(title=ch['course'], channel=name, playlist=ch['playlist'], kind=ch.get('kind', 'course'),
                                    ids=[v['id'] for v in res['videos'] if v['id'] not in set(ch.get('exclude') or [])]))
            else:
                c['url'] = f"https://www.youtube.com/channel/{ch['id']}"
                c['full'] = True
            exclude = set(ch.get('exclude') or [])
            for o, v in enumerate(res['videos']):
                if v['id'] in exclude: continue
                if v['id'] in videos:
                    old = videos[v['id']]
                    for k in ('dur', 'views', 'up'):
                        if v.get(k) is not None: old[k] = v[k]
                    if old.get('ord') is None and old['channel'] == name and not ch.get('playlist'): old['ord'] = o
                    if 'yt' not in old['src']: old['src'].append('yt')
                else:
                    videos[v['id']] = dict(id=v['id'], title=v['title'], channel=name, dur=v['dur'],
                                           views=v['views'], up=v['up'], ord=None if ch.get('playlist') else o, src=['yt'])
            fetched.append(dict(name=ch.get('course') or name, count=len(res['videos']), date=res['fetched']))
            log(f"   {len(res['videos'])} videos")
        # Single-video details for seed videos still missing a duration (the HN picks from other channels).
        # Whole-channel videos are left as listed: looking each one up would take hours.
        missing = [i for i, v in videos.items() if not v.get('dur') and (v.get('hn') or 'yt' not in v['src'])]
        if missing:
            log(f"Looking up {len(missing)} single videos for duration, views and date...")
            det = fetch_details(ytdlp, missing, '--refresh' in args)
            for i in missing:
                d = det.get(i)
                if d:
                    for k in ('dur', 'views', 'up'):
                        if d.get(k) is not None and videos[i].get(k) is None: videos[i][k] = d[k]

    # ---- pack
    ch_list = sorted(chans.values(), key=lambda c: c['name'].lower())
    ch_index = {c['name']: i for i, c in enumerate(ch_list)}
    hn_list, rows = [], []
    for v in videos.values():
        hn = v.get('hn')
        hi = -1
        if hn:
            hi = len(hn_list); hn_list.append(hn)
        rows.append([v['id'], v['title'], ch_index[v['channel']], v.get('dur'), v.get('views'),
                     v.get('ord'), hi, topics_for(site, v['title'], hn), v.get('up')])
    for c in ch_list:
        c['n'] = sum(1 for r in rows if r[2] == ch_index[c['name']])

    areas, topics = [], []
    for aid, aname, tl in TAXONOMY[site]:
        a = dict(id=aid, name=aname, topics=[])
        for tid, tname, _ in tl:
            a['topics'].append(len(topics)); topics.append(dict(id=tid, name=tname, area=aid))
        areas.append(a)

    # playlists
    title_of = {r[0]: r for r in rows}
    playlists = []
    for i, c in enumerate(courses):
        ids = [x for x in c['ids'] if x in title_of]
        if len(ids) >= 2:
            playlists.append(dict(slug=f"course-{c['playlist']}", title=c['title'], kind=c['kind'], ids=ids,
                intro=(f"The full course as {c['channel']} published it on YouTube, lecture by lecture." if c['kind'] == 'course'
                       else f"The whole playlist as {c['channel']} published it on YouTube, in its order."),
                yt=f"https://www.youtube.com/playlist?list={c['playlist']}"))
    for s in SERIES[site]:
        items = [r for r in rows if s['pat'].search(r[1]) and (not s['channel'] or ch_list[r[2]]['name'] == s['channel'])]
        if len(items) < 2: continue
        items.sort(key=lambda r: (s['order'](r[1]), r[1]))
        playlists.append(dict(slug=s['slug'], title=s['title'], intro=s['intro'], kind='series', ids=[r[0] for r in items]))
    def pop(r):
        h = hn_list[r[6]] if r[6] >= 0 else None
        return (h['sc'] * 3 if h else 0) + math.log10((r[4] or 0) + 10)
    hn_rows = sorted([r for r in rows if r[6] >= 0], key=lambda r: -hn_list[r[6]]['sc'])
    if hn_rows:
        playlists.append(dict(slug='start-here', title='Start here: most recommended on Hacker News',
            intro='The videos Hacker News commenters recommended in the most separate months, best first.',
            kind='collection', ids=[r[0] for r in hn_rows[:30]]))
    for a in areas:
        tset = set(a['topics'])
        cand = sorted([r for r in rows if tset & set(r[7]) and r[6] >= 0], key=lambda r: -pop(r))[:15]
        if len(cand) >= 6:
            playlists.append(dict(slug='best-' + a['id'], title=f"Best of {a['name'].lower()}",
                intro=f"The most-recommended videos tagged {a['name'].lower()}, ranked by Hacker News recommendations, then views.",
                kind='collection', ids=[r[0] for r in cand]))

    data = dict(
        site=cfg, siteId=site, built=datetime.date.today().isoformat(),
        channels=[dict(name=c['name'], url=c.get('url'), full=bool(c.get('full')), n=c['n']) for c in ch_list],
        videos=rows, hn=hn_list, areas=areas, topics=topics, playlists=playlists, fetched=fetched,
    )
    js = "// Generated by build.py. Do not edit by hand.\nwindow.TUBE = " + json.dumps(data, ensure_ascii=False, separators=(',', ':')) + ";\n"
    open(OUT, 'w', encoding='utf-8').write(js)
    with_dur = sum(1 for r in rows if r[3])
    log(f"Wrote {os.path.basename(OUT)}: {len(rows)} videos ({with_dur} with duration), {len(ch_list)} channels, "
        f"{len(hn_list)} with Hacker News notes, {len(playlists)} playlists, {len(topics)} topics.")

if __name__ == '__main__':
    main()
