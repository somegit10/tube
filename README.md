# MathTube & PhysicsTube

Two YouTube-style video sites, one for math only and one for physics only, in the spirit of
[HackerTube](https://hackertube.org/) and [TristanTube](https://karpathy.ai/tristan-tube/).

- [`mathtube/`](mathtube/): math
- [`physicstube/`](physicstube/): physics

Both are static sites (HTML, CSS and JavaScript, no server code, no build step to view them), published with GitHub Pages.

## Security

- Every page sets a strict Content-Security-Policy: scripts only from this site and YouTube's player, frames only from
  youtube-nocookie.com / youtube.com, images only from this site and YouTube's thumbnail server, no `eval`, no inline
  scripts or inline event handlers, no form submissions, no plugins.
- No accounts, cookies, analytics or API keys. Likes, history and Watch later stay in the visitor's own browser.
- Videos play through YouTube's privacy-enhanced (youtube-nocookie.com) player.
- GitHub Pages serves everything over HTTPS.

## Growing the catalog

In `mathtube/` or `physicstube/`:

```
python3 -m pip install -U yt-dlp
python3 build.py --fetch
```

then commit the new `data.js`. See each folder's README for details.

## Data and credits

Hacker News picks, summaries and comments: HackerTube's data export (ODC-By 1.0) and the open-index/hacker-news dataset;
comments remain their authors'. Channel video lists: TristanTube's published `videos.json` and yt-dlp.
Not affiliated with YouTube, Google, Hacker News, HackerTube or TristanTube.
