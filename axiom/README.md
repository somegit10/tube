# AXIOM

A personal research radar that runs entirely in the browser: it gathers new papers (OpenAlex, Semantic Scholar,
and arXiv via an optional helper), talks, podcasts, Stack Exchange Q&A and GitHub code for your projects, and ranks
them by relevance first, then quality.

- Open `index.html` from GitHub Pages, then add a free OpenAlex API key in **Signal Lab → Data sources**.
- Keys, projects and cached data are stored only in the visitor's own browser; nothing is stored in this repository.
- `axiom-helper.js` is an optional Cloudflare Worker (setup steps in Signal Lab) that fetches sources which block
  browser requests, such as arXiv, YouTube channel feeds and podcast RSS.
