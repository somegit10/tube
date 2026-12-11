# MathTube & PhysicsTube

Two YouTube-style video sites, one for math only and one for physics only, in the spirit of
[HackerTube](https://hackertube.org/) and [TristanTube](https://karpathy.ai/tristan-tube/).

- [`mathtube/`](mathtube/): math
- [`physicstube/`](physicstube/): physics
- [`classic/`](classic/): the original MathTube and PhysicsTube (before notes, recall cards and goals), kept live at `/tube/classic/mathtube/` and `/tube/classic/physicstube/`. Only `index.html` and `app.js` live there; a `<base>` tag loads data, catalog and paths from the live site folders, so the classic versions get every catalog refresh.
- [`axiom/`](axiom/): AXIOM research radar (papers, talks, podcasts, Q&A and code per topic; see its README — unlike the two video sites it calls public APIs and stores your own API keys in your browser)

Both are static sites (HTML, CSS and JavaScript, no server code, no build step to view them), published with GitHub Pages.

## Security

- Every page sets a strict Content-Security-Policy: scripts only from this site and YouTube's player, frames only from
  youtube-nocookie.com / youtube.com, images only from this site and YouTube's thumbnail server, no `eval`, no inline
  scripts or inline event handlers, no form submissions, no plugins.
- No accounts, cookies, analytics or API keys. Likes, history and Watch later stay in the visitor's own browser.
- Videos play through YouTube's privacy-enhanced (youtube-nocookie.com) player.
- GitHub Pages serves everything over HTTPS.

## Growing the catalog

**Automatically:** the *Refresh video catalog* workflow (`.github/workflows/refresh-catalog.yml`) runs every Monday,
and any time from the **Actions** tab → *Refresh video catalog* → **Run workflow**. It lists every upload of the
channels and courses in each `channels.json`, applies the quality rules below, commits the new `data.js`, and GitHub
Pages republishes the site.

**Reliable fetching:** add a free YouTube Data API key as the repository secret `YOUTUBE_API_KEY`
(Settings → Secrets and variables → Actions → New repository secret). The workflow then uses YouTube's official
API, which isn't blocked on GitHub's servers the way yt-dlp can be. Without the secret it falls back to yt-dlp.
Either way, a channel that fails keeps its last good list, and a run that would shrink the catalog by more than
20% is refused, so a bad run can't empty the site. The key lives only in GitHub's encrypted secrets; it is never
written to any file.

**Quality rules** (in `build.py`, applied only to fetched videos, never to the hand-checked starting set): no Shorts,
livestreams, trailers, announcements or merch videos; nothing under 2 minutes except inside complete courses; and for
high-volume homework or research-talk channels, only their most-watched videos (the `top` value in `channels.json`).
Summer of Math Exposition entries are limited to the 120 most-watched per year, each over 4 minutes.

**Sources beyond single channels:**
- *Research institutes* (IAS, IHES, Isaac Newton Institute, IPAM, CIRM, Hausdorff Center, Fields, ICTP, ICTS, KITP,
  Stanford ITP, Perimeter-style talk archives and others): talks of 10 minutes or more. Institutes that cover both
  subjects carry a `subject_filter`, so each site keeps only talks whose titles are about its own subject.
- *Course libraries* (MIT OpenCourseWare, NPTEL and the IITs, Stanford, Yale): an entry with `playlists_from` lists
  every playlist the channel publishes and keeps the ones whose titles match the subject (for MIT, course numbers
  18.xxx for math and 8.xxx for physics). Each becomes a complete course on the Playlists page.

**Big catalogs load in pieces:** `data.js` holds the core (every Hacker News pick, every series, the first lecture of
every course and each channel's top videos), so the home page opens at once; the rest sits in `catalog/part-N.json`
and loads in the background. Search, Browse and channel pages wait for it with a progress note.

**Researchers and papers:** `research/link_papers.py` (daily, workflow "Link talks to papers") finds the speaker named
in a talk's title, looks the name up in [OpenAlex](https://openalex.org), and links the speaker's most-cited papers and
the paper behind the talk. It links a name only when OpenAlex has exactly one researcher in the site's field with it, or
one whose paper has the talk's title; everything else stays unlinked. Results are kept in `research/openalex.json`, so
each name is looked up once (re-checked after 180 days). Add a free key from openalex.org/settings/api as the
`OPENALEX_API_KEY` repository secret for about 700 names a day; without it, about 60.

**Learning paths:** `paths.json` in each site is a hand-made map of which topics build on which (PhysicsTube's also
lists the MathTube topics each physics topic needs). Path pages and each video's "Before you watch" box pick explainers
for each step from the catalog, and show the earlier parts of a course or series.

**Classic results and breakthroughs:** `classics.json` (landmark results: original papers, best explainers, research
talks) and `breakthroughs.json` (Quanta Magazine's yearly "Biggest Breakthroughs" videos, with the papers behind each
result). Summaries are written for this site; `research/verify_refs.py` checks every DOI and arXiv id against Crossref
and arXiv (title must match) and every other link, daily.

**Machine-checked theorems (MathTube):** `research/mathlib.py` rebuilds `mathtube/mathlib.json` daily from Mathlib's own
tracking files (`docs/100.yaml`, `docs/1000.yaml`, `docs/overview.yaml`), so the site shows which famous theorems are
proved in Lean, with links to the Lean declarations.

**Real-world uses:** `uses.json` in each site lists, per topic, products and industries that rely on it, with a
Wikipedia link (checked on each run by `research/check_links.py`) and a search for related videos.

**New channels by handle:** an entry with a `handle` and no `id` is looked up on the next run and used only if the
channel's name matches its `expect` pattern; the run log prints the permanent channel id to pin in `channels.json`.

**Long first runs:** each site gets a 140-minute budget per run (`--time-budget`). Lists it doesn't reach in time are
fetched on the next run, so a run that adds many new sources can take a run or two to fill in completely.

**By hand**, in `mathtube/` or `physicstube/`:

```
python3 -m pip install -U yt-dlp
python3 build.py --fetch
```

then commit the new `data.js`. See each folder's README for details.

## Data and credits

Hacker News picks, summaries and comments: HackerTube's data export (ODC-By 1.0) and the open-index/hacker-news dataset;
comments remain their authors'. Channel video lists: TristanTube's published `videos.json` and yt-dlp.
Not affiliated with YouTube, Google, Hacker News, HackerTube or TristanTube.

## Remembering what you watch

Watching makes an idea feel familiar; recalling it later is what makes it stay. Both sites add, all stored only in the
visitor's browser (no accounts, nothing sent anywhere; Settings exports and imports it as one file):

- **Remember this** box on every video: "Could you explain it?" (Not yet / Partly / Yes), notes with clickable timestamps,
  and recall cards you write yourself or have Claude draft (it opens Claude with a prompt; you paste its reply back).
- **Check my explanation with Claude**: write the idea in your own words; Claude grades it and writes a card for each gap.
- **Review** (`#/review`, shortcut `r`): spaced repetition on an FSRS-style forgetting curve, R(t) = (1 + t/(9S))⁻¹,
  with a weekly summary and which channels' explanations stick for you.
- **Warm-up** on video pages: up to three due cards on the same topic, answered before watching.
- **Learning paths**: "I know this" per step, a goal shown on Home with the next step and video, and a "What you know" map.
- **Home** also offers the next part of the last series you watched, gives more weight to other explanations of topics you
  marked "Not yet", and less to topics you know.
- **Offline and installable**: `sw.js` and `manifest.webmanifest` in each site. Pages, code and data are fetched network-first,
  so catalog refreshes show at once; hashed catalog parts are cached once fetched. YouTube's player is never cached.

`app.js` and `index.html` stay identical in both sites (the Start scripts serve one folder, so they can't share a parent
folder). `tests/remember_smoke.py` checks the features in headless Chrome.
