# MathTube & PhysicsTube

Two YouTube-style video sites, one for math only and one for physics only, in the spirit of
[HackerTube](https://hackertube.org/) and [TristanTube](https://karpathy.ai/tristan-tube/).

- [`mathtube/`](mathtube/): math
- [`physicstube/`](physicstube/): physics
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
