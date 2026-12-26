"use strict";
const $ = (s, el = document) => el.querySelector(s);
const view = $("#view");
if (!window.TUBE) {
  view.innerHTML = `<div class="status">Couldn't load <code>data.js</code>. Keep it in the same folder as this page.</div>`;
  throw new Error("data.js missing");
}
const D = window.TUBE, SITE = D.site, SID = D.siteId;

// ---------- storage (per site, so MathTube and PhysicsTube never mix lists on the same origin) ----------
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(SID + ":" + k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(SID + ":" + k, JSON.stringify(v)); } catch {} },
};
let likes = store.get("likes", []), dislikes = store.get("dislikes", []);
let seen = store.get("seen", []);              // videos opened, newest last; kept out of the Home feed
let watchLater = store.get("later", []);       // saved for later, newest last
let useFrames = store.get("frames", true);     // a mid-video frame instead of the uploader's thumbnail
let autoplayNext = store.get("autoplayNext", true);
let autoplayOpen = store.get("autoplayOpen", false);
// Playback speed: one remembered setting for the video page and TV mode alike.
const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
let speed = RATES.includes(store.get("speed", 1)) ? store.get("speed", 1) : 1;
const fmtRate = r => (r === 1 ? "Normal" : r + "×");
function rateList(p) {   // the rates YouTube offers for this video, falling back to the usual list
  try { const a = p && p.getAvailablePlaybackRates(); if (a && a.length) return a.slice().sort((x, y) => x - y); } catch {}
  return RATES;
}
function applySpeed(p) {   // set the remembered speed, or the nearest one this video allows
  if (!p) return speed;
  const list = rateList(p);
  const r = list.reduce((best, x) => Math.abs(x - speed) < Math.abs(best - speed) ? x : best, list[0]);
  try { if (p.getPlaybackRate() !== r) p.setPlaybackRate(r); } catch {}
  return r;
}
function setSpeed(r, p) {
  speed = r; store.set("speed", r);
  const got = applySpeed(p);
  document.querySelectorAll(".speed-sel").forEach(sel => { sel.value = String(r); });
  return got;
}
function stepSpeed(dir, p) {   // dir = +1 faster, -1 slower
  const list = rateList(p);
  let i = list.findIndex(x => x >= speed - 1e-9);
  if (i < 0) i = list.length - 1;
  if (list[i] !== speed && dir < 0) i++;   // speed sat between two steps
  const next = list[Math.max(0, Math.min(list.length - 1, i + dir))];
  return setSpeed(next, p);
}
const speedSelect = () => `<label class="pill" title="Playback speed (Shift+&lt; / Shift+&gt;)">Speed
  <select class="speed-sel" aria-label="Playback speed">${RATES.map(r => `<option value="${r}"${r === speed ? " selected" : ""}>${fmtRate(r)}</option>`).join("")}</select></label>`;

// ---------- data ----------
const CH = D.channels.map((c, i) => ({ ...c, i }));
const TOP = D.topics.map((t, i) => ({ ...t, i }));
const AREAS = D.areas;
const toVideo = r => ({ id: r[0], title: r[1], ch: r[2], dur: r[3], views: r[4], ord: r[5],
  hn: r[6] >= 0 ? D.hn[r[6]] : null, tp: r[7] || [], up: r[8] || null });
const V = D.videos.map(toVideo);
const TOTAL = D.total || V.length;
const byId = new Map(V.map(v => [v.id, v]));
const byChannel = CH.map(() => []);
for (const v of V) byChannel[v.ch].push(v);
for (const list of byChannel) list.sort((a, b) => (a.ord ?? 1e9) - (b.ord ?? 1e9));
const PL = D.playlists;
const inSeries = new Map();   // video id -> [playlist, index]
for (const p of PL) if (p.kind === "series" || p.kind === "course") p.ids.forEach((id, i) => { if (!inSeries.has(id)) inSeries.set(id, [p, i]); });
// Course lectures after the first only make sense in order, so the feed offers a course by its first lecture alone.
const courseStart = new Map(), midCourse = new Set();   // first lecture's id -> its course; ids of all later lectures
for (const p of PL) if (p.kind === "course") p.ids.forEach((id, i) => { if (i) midCourse.add(id); else if (!courseStart.has(id)) courseStart.set(id, p); });
for (const id of courseStart.keys()) midCourse.delete(id);
const HN_COUNT = V.filter(v => v.hn).length;
let GEMS = V.filter(v => v.hn && v.views != null && v.views < 1e5).length;   // HN picks with under 100K views

// ---------- the full catalog ----------
// data.js holds the core of the catalog (every Hacker News pick, every series, each channel's most popular videos).
// The rest lives in catalog/part-N.json files, fetched in the background after the first screen; pages that need
// every video (search, browse, topics, channels, courses) wait for them.
let FULL = !(D.parts && D.parts.length), fullPromise = null, fullLoaded = V.length, feedCache = null, viewRank = null;
function ensureFull(onProgress) {
  if (FULL) return Promise.resolve();
  if (!fullPromise) fullPromise = (async () => {
    for (const part of D.parts) {
      const r = await fetch(part.f, { credentials: "same-origin" });
      if (!r.ok) throw new Error(`couldn't load ${part.f.split("?")[0]} (${r.status})`);
      const rows = await r.json();
      for (const row of rows) {
        if (byId.has(row[0])) continue;
        const v = toVideo(row); V.push(v); byId.set(v.id, v); byChannel[v.ch].push(v);
      }
      fullLoaded = V.length;
      document.dispatchEvent(new CustomEvent("catalog-progress"));
    }
    for (const list of byChannel) list.sort((a, b) => (a.ord ?? 1e9) - (b.ord ?? 1e9));
    GEMS = V.filter(v => v.hn && v.views != null && v.views < 1e5).length;
    searchIndex = null; feedCache = null; viewRank = null; FULL = true;
  })().catch(e => { fullPromise = null; throw e; });
  return fullPromise;
}
const pct = () => Math.min(99, Math.round(fullLoaded / TOTAL * 100));

document.title = SITE.name;
document.documentElement.style.setProperty("--accent", SITE.accent);
const darkAccent = () => { const dark = document.documentElement.dataset.theme === "dark" ||
  (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.style.setProperty("--accent", dark ? SITE.accentDark : SITE.accent); };
darkAccent(); matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", darkAccent);
$("#brandWord").innerHTML = `${esc(SITE.word1)}<b>${esc(SITE.word2)}</b>`;
$("#q").placeholder = `Search ${TOTAL.toLocaleString("en-US")} videos`;
$('meta[name="description"]').content = SITE.tagline;
{ const fav = document.createElement("link"); fav.rel = "icon";
  fav.href = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><rect x='1' y='4' width='22' height='16' rx='5' fill='${SITE.accent}'/><path d='M10 8.5v7l6-3.5z' fill='white'/></svg>`)}`;
  document.head.append(fav); }

// ---------- formatting ----------
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
const dur = s => { if (!s) return ""; s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`; };
const views = n => n == null ? "" : n >= 1e9 ? `${(n / 1e9).toFixed(1).replace(/\.0$/, "")}B views`
  : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M views` : n >= 1e3 ? `${Math.round(n / 1e3)}K views` : `${n} view${n === 1 ? "" : "s"}`;
function ago(iso) {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso + "T12:00:00Z")) / 1000, units = [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400]];
  for (const [u, sec] of units) { const n = Math.floor(s / sec); if (n >= 1) return `${n} ${u}${n > 1 ? "s" : ""} ago`; }
  return "today";
}
const hours = m => m >= 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${m} min`;
const initials = n => n.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase() || "?";
function hue(s) { let h = 0; for (const c of s) h = (h * 31 + c.codePointAt(0)) % 360; return h; }
const av = c => `<span class="av" style="background:hsl(${hue(c.name)} 45% 42%)">${esc(initials(c.name))}</span>`;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pop = v => (v.hn ? v.hn.sc * 3 : 0) + Math.log10((v.views ?? 0) + 10);
const hnLine = h => h && h.h && h.h.r ? `Recommended by ${h.h.r} ${h.h.r === 1 ? "person" : "people"} on Hacker News` : "Mentioned on Hacker News";

// ---------- thumbnails ----------
// "Video frames" setting (on by default): YouTube's hq2.jpg is a frame from the middle of the video, instead of
// the uploader's attention-optimized thumbnail. A missing frame falls back to the regular thumbnail.
const frameSrc = id => `https://i.ytimg.com/vi/${id}/hq2.jpg`;
const thumbSrc = id => useFrames ? frameSrc(id) : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
function thumbFallback(img) {
  const id = img.dataset.vid;
  if (img.src.includes("/hq2.jpg")) img.src = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
  else if (img.src.includes("/hqdefault.jpg")) img.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  else { img.onerror = null; img.style.visibility = "hidden"; }
}
// Images never carry inline handlers (the Content-Security-Policy forbids them): one capturing listener handles every thumbnail.
document.addEventListener("error", e => { const t = e.target; if (t instanceof HTMLImageElement && t.dataset.vid) thumbFallback(t); }, true);
const CLOCK = '<svg viewBox="0 0 24 24"><path d="M14.97 16.95 10 13.87V7h2v5.76l4.03 2.49-1.06 1.7zM12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24"><path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>';
const laterBtn = id => { const on = watchLater.includes(id);
  return `<span class="later-btn ${on ? "on" : ""}" role="button" tabindex="0" data-later="${id}"
    title="${on ? "Remove from Watch later" : "Watch later"}" aria-label="${on ? "Remove from Watch later" : "Watch later"}">${on ? CHECK : CLOCK}</span>`; };
const thumb = (v, opts = {}) => `<div class="thumb"><img loading="lazy" src="${thumbSrc(v.id)}" data-vid="${v.id}" alt="">
  ${opts.noLater ? "" : laterBtn(v.id)}${v.hn && opts.pick !== false ? `<span class="pick">★ HN pick</span>` : ""}${v.dur ? `<span class="dur">${dur(v.dur)}</span>` : ""}</div>`;
const metaLine = v => [views(v.views), ago(v.up)].filter(Boolean).join(" • ") || (v.hn ? hnLine(v.hn) : "");

// ---------- components ----------
const card = (v, reason) => { const c = CH[v.ch];
  return `<a class="vcard" href="#/watch/${v.id}"${reason ? ` title="${esc(reason)}"` : ""}>${thumb(v)}
  <div class="info">${av(c)}<div style="min-width:0">
    <h3 class="vt">${esc(v.title)}</h3><div class="sub"><span data-href="#/c/${c.i}">${esc(c.name)}</span></div>
    <div class="sub">${esc(metaLine(v))}</div></div></div></a>`; };
const snippet = v => v.hn ? v.hn.s : (CH[v.ch].full ? `From the full ${CH[v.ch].name} archive.` : "");
const row = (v, via) => { const c = CH[v.ch];
  return `<a class="srow" href="#/watch/${v.id}">${thumb(v)}<div style="min-width:0">
    <h3 class="vt">${esc(v.title)}</h3><div class="sub">${esc(metaLine(v))}</div>
    <div class="chan">${av(c)}<span data-href="#/c/${c.i}">${esc(c.name)}</span></div>
    <div class="snip">${esc(snippet(v))}</div>
    ${via ? `<span class="via">${esc(via)}</span>` : ""}</div></a>`; };
const nextHTML = (v, cls = "") => { const c = CH[v.ch];
  return `<a class="next ${cls}" href="#/watch/${v.id}">${thumb(v, { pick: false })}<div style="min-width:0">
    <h3 class="vt">${esc(v.title)}</h3><div class="sub">${esc(c.name)}</div><div class="sub">${esc(metaLine(v))}</div></div></a>`; };
const commentHTML = t => esc(t).replace(/\[VIDEO\]/g, '<span class="mk v">▶ this video</span>').replace(/\[LINK\]/g, '<span class="mk">link</span>');
const STANCE = { strong_rec: "Strongly recommends", rec: "Recommends", reference: "Cites", joke: "Joke", critical: "Critical" };

// ---------- infinite scroll grid ----------
let pager = null;
function infinite(container, more, opts = {}) {
  if (pager) pager.disconnect();
  let done = false, shown = 0;
  const sentinel = document.createElement("div"); sentinel.className = "sentinel";
  container.after(sentinel);
  const load = () => {
    if (done) return;
    const batch = more(36);
    if (!batch.length) {
      done = true;
      if (!shown) container.outerHTML = `<div class="status">${opts.emptyText || "Nothing here yet."}</div>`;
      return;
    }
    shown += batch.length;
    container.insertAdjacentHTML("beforeend", batch.map(x => Array.isArray(x) ? (opts.row ? row(x[0], x[1]) : card(x[0], x[1])) : (opts.row ? row(x) : card(x))).join(""));
    if (sentinel.getBoundingClientRect().top < innerHeight + 800) requestAnimationFrame(load);
  };
  pager = new IntersectionObserver(e => e[0].isIntersecting && load(), { rootMargin: "800px" });
  pager.observe(sentinel);
  load();
}
const pageOf = list => { let pos = 0; return n => list.slice(pos, pos += n); };

// ---------- the For You feed ----------
// Each video gets a weight; a weighted random order (Efraimidis–Spirakis keys) is drawn once per feed, so
// scrolling never repeats and Back restores the same feed. Big channels get no extra share: each video's base
// weight is divided by the square root of its channel's size. Hacker News picks count more. Likes steer it.
// Other videos are ranked by views against their own channel, so a specialist channel's best talks compete with a
// popular channel's best, and videos almost nobody watched come up less, unless you like that channel.
function viewRanks() {   // video id -> 0..1, its place by views within its channel (near 1 = most viewed, 0.5 = middle or only one)
  if (viewRank) return viewRank;
  viewRank = new Map();
  for (const list of byChannel) {
    const known = list.filter(v => v.views != null).sort((a, b) => a.views - b.views);
    known.forEach((v, i) => viewRank.set(v.id, (i + 0.5) / known.length));
  }
  return viewRank;
}
function tasteProfile() {
  const tw = new Map(), cw = new Map(), bad = new Map();
  for (const id of likes) { const v = byId.get(id); if (!v) continue;
    cw.set(v.ch, (cw.get(v.ch) || 0) + 1); for (const t of v.tp) tw.set(t, (tw.get(t) || 0) + 1); }
  for (const id of dislikes) { const v = byId.get(id); if (v) bad.set(v.ch, (bad.get(v.ch) || 0) + 1); }
  const weak = new Map(), strong = new Set();   // topics you said you couldn't explain yet; topics you know
  for (const [id, s] of Object.entries(selfcheck)) { const v = byId.get(id); if (v && s === 0) for (const t of v.tp) weak.set(t, id); }
  for (const id of Object.keys(known)) { const t = TOP.findIndex(x => x.id === id); if (t >= 0) strong.add(t); }
  for (const t of weak.keys()) strong.delete(t);
  return { tw, cw, bad, n: likes.length, weak, strong, stick: stickiness() };
}
function feedWeight(v, prof) {
  const size = byChannel[v.ch].length;
  let w = (v.hn ? 3 + Math.min(v.hn.sc, 30) / 6 : 1) / Math.sqrt(size);
  w *= 1 + Math.log10((v.views ?? 1e4) + 10) / 8;
  if (!v.hn) {
    const rank = viewRanks().get(v.id) ?? 0.5;
    w *= 3 * rank * rank;   // averages about 1 over a channel, so channels keep their share
    if (!prof.cw.get(v.ch)) w *= Math.min(1, Math.sqrt((v.views ?? 1000) / 1000));
  }
  const course = courseStart.get(v.id);
  let reason = v.hn ? hnLine(v.hn) : course ? `First lecture of ${course.title}` : CH[v.ch].full ? `From the ${CH[v.ch].name} archive` : "";
  if (prof.n) {
    const lc = prof.cw.get(v.ch) || 0;
    let lt = 0, best = -1;
    for (const t of v.tp) { const k = prof.tw.get(t) || 0; if (k > lt) { lt = k; best = t; } }
    if (lc) { w *= 1 + Math.min(lc, 5) * 0.6; reason = `Because you liked videos from ${CH[v.ch].name}`; }
    if (lt) { w *= 1 + Math.min(lt, 6) * 0.35; if (!lc) reason = `Because you liked videos about ${TOP[best].name.toLowerCase()}`; }
  }
  if (prof.bad.get(v.ch)) w *= 0.3;
  const sk = prof.stick && prof.stick.get(v.ch);
  if (sk) { w *= Math.max(0.6, Math.min(1.8, 1 + 1.5 * (sk.rate - sk.base))); if (sk.rate - sk.base > 0.1) reason = `Explanations from ${CH[v.ch].name} stick for you (${Math.round(sk.rate * 100)}% recalled)`; }
  const wt = v.tp.find(t => prof.weak && prof.weak.has(t) && prof.weak.get(t) !== v.id);
  if (wt != null) { w *= 2.5; reason = `Another take on ${TOP[wt].name.toLowerCase()}, which you marked “not yet”`; }
  else if (v.tp.length && prof.strong && v.tp.every(t => prof.strong.has(t))) w *= 0.6;
  if (!v.hn && v.views != null && v.views < 1e5 && !prof.cw.get(v.ch)) reason ||= "A less-watched pick";
  return [w, reason];
}
function okLen(v, len) {
  if (!len) return true;
  if (!v.dur) return false;
  return len === "short" ? v.dur < 600 : v.dur >= 1800;
}
function buildFeed(f) {
  const prof = tasteProfile(), seenSet = new Set(seen), badSet = new Set(dislikes), out = [];
  const areaTopics = f.area ? new Set(AREAS.find(a => a.id === f.area).topics) : null;
  for (const v of V) {
    if (badSet.has(v.id)) continue;
    if (!f.keepSeen && seenSet.has(v.id)) continue;
    if (f.hn && !v.hn) continue;
    if (!v.hn && midCourse.has(v.id)) continue;
    if (!okLen(v, f.len)) continue;
    if (areaTopics && !v.tp.some(t => areaTopics.has(t))) continue;
    const [w, reason] = feedWeight(v, prof);
    out.push([Math.pow(Math.random(), 1 / w), v, reason]);
  }
  out.sort((a, b) => b[0] - a[0]);
  return out.map(x => [x[1], x[2]]);
}
function cachedFeed() { if (!feedCache) feedCache = buildFeed({ keepSeen: true }); return feedCache; }
function feedPicks(n, skip = new Set()) {   // n weighted-random, unseen videos, starting at a random point of the cached order
  const f = cachedFeed(), seenSet = new Set(seen), out = [];
  if (!f.length) return out;
  let i = Math.random() * Math.min(f.length, 2000) | 0;
  for (let k = 0; k < f.length && out.length < n; k++, i = (i + 1) % f.length) {
    const v = f[i][0];
    if (!seenSet.has(v.id) && !skip.has(v.id)) { out.push(v); skip.add(v.id); }
  }
  return out;
}
function randomVideo(exclude) {
  return feedPicks(1, new Set(exclude ? [exclude] : []))[0] || V[Math.random() * V.length | 0];
}

// ---------- filters (Browse, topics, channels, search) ----------
const FILTERS = [
  ["Duration", [["dur", "short", "Under 4 minutes"], ["dur", "medium", "4–20 minutes"], ["dur", "long", "20–60 minutes"], ["dur", "xlong", "Over 1 hour"]]],
  ["Type", [["type", "explainer", "Explainer"], ["type", "lecture", "Lecture"], ["type", "talk", "Talk"], ["type", "course", "Course"],
            ["type", "demo", "Demo"], ["type", "interview", "Interview"], ["type", "documentary", "Documentary"], ["type", "tutorial", "Tutorial"]]],
  ["Level", [["level", "intro", "Intro"], ["level", "intermediate", "Intermediate"], ["level", "advanced", "Advanced"], ["level", "general", "General audience"]]],
  ["Features", [["hn", "1", "Hacker News picks"], ["gems", "1", "Hidden gems"], ["evergreen", "1", "Evergreen only"]]],
  ["Sort by", [["sort", "", "Best first"], ["sort", "views", "View count"], ["sort", "hn", "Most recommended on HN"],
               ["sort", "new", "Newest"], ["sort", "long", "Longest"], ["sort", "short", "Shortest"], ["sort", "az", "Title A–Z"]]],
];
const FILTER_KEYS = [...new Set(FILTERS.flatMap(([, opts]) => opts.map(([k]) => k)))];
let filtersOpen = false;
const hashParts = () => { const h = location.hash.replace(/^#\/?/, ""); const i = h.indexOf("?");
  return [i < 0 ? h : h.slice(0, i), new URLSearchParams(i < 0 ? "" : h.slice(i + 1))]; };
const filterParams = () => { const [, q] = hashParts(); return Object.fromEntries(FILTER_KEYS.map(k => [k, q.get(k) || ""])); };
const withParams = (path, params) => { const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  return path + (qs ? `?${qs}` : ""); };
const filtering = p => FILTER_KEYS.some(k => k !== "sort" && p[k]);
function passes(v, p) {
  if (p.dur) {
    if (!v.dur) return false;
    const m = v.dur / 60;
    if (p.dur === "short" && !(m < 4)) return false;
    if (p.dur === "medium" && !(m >= 4 && m < 20)) return false;
    if (p.dur === "long" && !(m >= 20 && m < 60)) return false;
    if (p.dur === "xlong" && !(m >= 60)) return false;
  }
  if (p.type && (!v.hn || v.hn.ct !== p.type)) return false;
  if (p.level && (!v.hn || v.hn.lv !== p.level)) return false;
  if (p.hn && !v.hn) return false;
  if (p.gems && !(v.hn && v.views != null && v.views < 1e5)) return false;
  if (p.evergreen && v.hn && v.hn.sl !== "evergreen") return false;
  return true;
}
function sorter(sort) {
  switch (sort) {
    case "views": return (a, b) => (b.views ?? -1) - (a.views ?? -1);
    case "hn": return (a, b) => (b.hn?.sc ?? -1) - (a.hn?.sc ?? -1) || pop(b) - pop(a);
    case "new": return (a, b) => (b.up || "").localeCompare(a.up || "") || (a.ord ?? 1e9) - (b.ord ?? 1e9);
    case "long": return (a, b) => (b.dur ?? -1) - (a.dur ?? -1);
    case "short": return (a, b) => (a.dur ?? 1e9) - (b.dur ?? 1e9);
    case "az": return (a, b) => a.title.localeCompare(b.title);
    default: return (a, b) => pop(b) - pop(a);
  }
}
const applyFilters = (list, p, defaultSort) => list.filter(v => passes(v, p)).sort(sorter(p.sort || defaultSort || ""));
function filterBar(path, params, playable = true) {
  const link = (k, v) => "#/" + withParams(path, { ...params, [k]: params[k] === v ? "" : v });
  const active = FILTERS.flatMap(([, opts]) => opts.filter(([k, v]) => v && params[k] === v)
    .map(([k, v, label]) => `<a class="chip on" href="${link(k, v)}" title="Remove filter">${label}<span>×</span></a>`));
  return `<div class="filterbar">
      <button class="pill${filtersOpen ? " on" : ""}" id="filters-btn" aria-expanded="${filtersOpen}">
        <svg viewBox="0 0 24 24"><path d="M15 17h6v1h-6v-1zm-4 0H3v1h8v2h1v-5h-1v2zm3-9h1V3h-1v2H3v1h11v2zm4-3v1h3V5h-3zM6 14h1V9H6v2H3v1h3v2zm4-2h11v-1H10v1z"/></svg>
        Filters</button>${active.join("")}<span class="grow"></span>${playable ? playAll() : ""}</div>
    <div class="filters"${filtersOpen ? "" : " hidden"}>${FILTERS.map(([title, opts]) => `<div><h4>${title}</h4>
      ${opts.map(([k, v, label]) => `<a href="${link(k, v)}" class="${(params[k] || "") === v ? "on" : ""}">${label}</a>`).join("")}
    </div>`).join("")}</div>
    ${params.type || params.level ? `<div class="note">Type and level come from Hacker News labels, so these filters only show Hacker News picks.</div>` : ""}
    ${params.dur || params.sort === "long" || params.sort === "short" ? `<div class="note">${unknownDurNote()}</div>` : ""}`;
}
function unknownDurNote() {
  const n = V.filter(v => !v.dur).length;
  return n ? `${n.toLocaleString("en-US")} videos have no known length yet, so length filters leave them out. Running <code>python3 build.py --fetch</code> fills them in.` : "";
}
function wireFilterBar() {
  wirePlayAll();
  const b = $("#filters-btn"); if (!b) return;
  b.onclick = () => { filtersOpen = !filtersOpen; $(".filters").hidden = !filtersOpen; b.classList.toggle("on", filtersOpen); b.setAttribute("aria-expanded", filtersOpen); };
  for (const a of view.querySelectorAll(".filters a")) a.addEventListener("click", () => { filtersOpen = false; });
}
// "Play all on YouTube": YouTube's watch_videos link turns up to 50 video ids into a temporary playlist.
const playAll = () => `<a class="pill playall" href="https://www.youtube.com/" target="_blank" rel="noopener"
    title="Open the videos on this page as a playlist on YouTube"><svg viewBox="0 0 24 24"><path d="M3 5h12v2H3zm0 4h12v2H3zm0 4h8v2H3zm12 0v8l6-4z"/></svg>Play all on YouTube</a>`;
function wirePlayAll(ids) {
  const a = $(".playall"); if (!a) return;
  a.onclick = () => {
    const list = ids || [...new Set([...view.querySelectorAll(".thumb img[data-vid]")].map(i => i.dataset.vid))];
    if (!list.length) return false;
    a.href = `https://www.youtube.com/watch_videos?video_ids=${list.slice(0, 50).join(",")}`;
  };
}

// ---------- sidebar ----------
const ICON = {
  home: '<path d="M4 21V10.08l8-6.96 8 6.96V21h-6v-6h-4v6H4z"/>',
  longs: '<path d="M3 6h18v12H3zm2 2v8h14V8zm4 1.5v5l4.5-2.5z"/>',
  liked: '<path d="M18.77 11h-4.23l1.52-4.94C16.38 5.03 15.54 4 14.38 4c-.58 0-1.14.24-1.52.65L7 11H3v10h4h1h9.43c1.06 0 1.98-.67 2.19-1.61l1.34-6c.27-1.24-.78-2.39-2.19-2.39zM7 20H4v-8h3v8z"/>',
  history: '<path d="M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7c-1.93 0-3.68-.79-4.94-2.06l-1.42 1.42A8.954 8.954 0 0 0 13 21a9 9 0 0 0 0-18zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z"/>',
  later: '<path d="M14.97 16.95 10 13.87V7h2v5.76l4.03 2.49-1.06 1.7zM12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z"/>',
  categories: '<path d="M4 4h7v7H4zm2 2v3h3V6zm7-2h7v7h-7zm2 2v3h3V6zM4 13h7v7H4zm2 2v3h3v-3zm7-2h7v7h-7zm2 2v3h3v-3z"/>',
  playlists: '<path d="M3 6h12v2H3zm0 4h12v2H3zm0 4h8v2H3zm12 0v6l5-3z"/>',
  channels: '<path d="M4 6h16v2H4zm0 5h16v2H4zm0 5h10v2H4z"/>',
  uses: '<path d="M22.7 19 13.6 9.9c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z"/>',
  paths: '<path d="M7 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm10 12a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM8 10v3a3 3 0 0 0 3 3h3v-2h-3a1 1 0 0 1-1-1v-3zm5-5h3a3 3 0 0 1 3 3v5h-2V8a1 1 0 0 0-1-1h-3z"/>',
  classics: '<path d="M12 3 2 8l10 5 8-4v6h2V8zM6 12.2V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-3.8l-6 3z"/>',
  breakthroughs: '<path d="M12 2l2.6 6.3L21 9l-5 4.3L17.5 20 12 16.6 6.5 20 8 13.3 3 9l6.4-.7z"/>',
  verified: '<path d="M12 2 4 5v6c0 5 3.4 9.7 8 11 4.6-1.3 8-6 8-11V5zm-1.2 14.2-3.5-3.5 1.4-1.4 2.1 2.1 4.8-4.8 1.4 1.4z"/>',
  research: '<path d="M6 2h9l5 5v15H6zm8 1.5V8h4.5zM8 12h10v1.5H8zm0 3h10v1.5H8zm0 3h7v1.5H8z"/>',
  hn: '<path d="M4 4h16v16H4zm2 2v12h12V6zm3.2 2h1.8l1 2.3L13 8h1.8l-2 4v3.5h-1.6V12z"/>',
  settings: '<path d="M19.14 12.94c.04-.31.06-.62.06-.94s-.02-.63-.06-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 0 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32a.49.49 0 0 0-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z"/>',
};
ICON.review = '<path d="M4 4h12v3H7v9H4zm5 5h11v11H9zm2.5 2.5v6h6v-6zm1.4 3 .9.9 2-2 .8.8-2.8 2.8-1.7-1.7z"/>';
const NAV = [["#/", "home", "Home"], ["#/longs", "longs", "Longs"], ["#/liked", "liked", "Liked"], ["#/history", "history", "History"],
  ["#/later", "later", "Watch later"], ["#/review", "review", "Review"], ["#/categories", "categories", "Categories"], ["#/playlists", "playlists", "Playlists"],
  ["#/paths", "paths", "Learning paths"], ["#/classics", "classics", "Classic results"], ["#/breakthroughs", "breakthroughs", "Breakthroughs"],
  ...(SID === "math" ? [["#/verified", "verified", "Machine-checked"]] : []),
  ["#/uses", "uses", "Real-world uses"], ["#/researchers", "research", "Researchers"],
  ["#/hn", "hn", "HN picks"], ["#/channels", "channels", "Channels"], ["#/settings", "settings", "Settings"]];
function renderSide() {
  const full = CH.filter(c => c.full).sort((a, b) => b.n - a.n);
  $("#side").innerHTML = NAV.map(([href, ic, label]) =>
    `<a href="${href}" data-nav="${href}"><svg viewBox="0 0 24 24">${ICON[ic]}</svg><span>${label}</span></a>`).join("")
    + `<div class="hide-collapsed"><hr><h4>Channels</h4>${full.map(c =>
      `<a class="ch" href="#/c/${c.i}" data-nav="#/c/${c.i}">${av(c)}<span class="name">${esc(c.name)}</span></a>`).join("")}
      <a class="ch" href="#/channels" data-nav="#/channels"><span style="width:24px;text-align:center">⋯</span><span class="name">All ${CH.length} channels</span></a>
      <hr><div class="fineprint">${esc(SITE.name)}: ${TOTAL.toLocaleString("en-US")} videos. Inspired by
      <a href="https://hackertube.org/" target="_blank" rel="noopener">HackerTube</a> and
      <a href="https://karpathy.ai/tristan-tube/" target="_blank" rel="noopener">TristanTube</a>. <a href="#/about">About</a></div></div>`;
}
function markSide(path) {
  updateReviewBadge();
  for (const a of document.querySelectorAll(".side a")) a.classList.toggle("on", a.dataset.nav === "#/" + path);
}

// ---------- pages ----------
let homeState = null;   // keep the home feed around so Back doesn't reshuffle it
function home() {
  document.title = SITE.name;
  if (homeState) {    // coming back: restore the same feed & scroll
    view.replaceChildren(homeState.el);
    fillGoal(homeState.el);   // the feed stays as it was; the goal and "pick up where you left off" are always current
    homeState.resume();
    requestAnimationFrame(() => window.scrollTo(0, homeState.scroll));
    cleanup = () => { homeState.scroll = window.scrollY; homeState.stop(); };
    return true;
  }
  const el = document.createElement("div");
  const f = { area: null, hn: false, len: null };
  const chips = [["All", () => { f.area = null; f.hn = false; }, "all"], ["★ HN picks", () => { f.hn = !f.hn; }, "hn"],
    ...AREAS.map(a => [a.name, () => { f.area = f.area === a.id ? null : a.id; }, "area:" + a.id]),
    ["Under 10 min", () => { f.len = f.len === "short" ? null : "short"; }, "short"],
    ["30+ min", () => { f.len = f.len === "long" ? null : "long"; }, "long"]];
  el.innerHTML = `${location.protocol === "file:" ? fileBanner() : ""}${dueBanner()}<div id="goalBox"></div>
    <div class="chips">${chips.map(([label], i) => `<button class="chip" data-i="${i}">${esc(label)}</button>`).join("")}
    <button class="chip" id="reshuffle" title="Reshuffle the feed">⟳ Reshuffle</button>
    <a class="chip" href="#/browse" title="Every video, with filters and sorting">Filters…</a></div><div class="grid" id="feed"></div>`;
  const sync = () => el.querySelectorAll(".chip[data-i]").forEach(b => { const k = chips[b.dataset.i][2];
    b.classList.toggle("on", k === "all" ? !f.area && !f.hn : k === "hn" ? f.hn : k.startsWith("area:") ? f.area === k.slice(5) : f.len === k); });
  let io = null, sentinel = null, list = [], pos = 0;
  const grid = $("#feed", el);
  const load = () => { const b = list.slice(pos, pos += 36);
    if (!b.length) { if (!grid.children.length) grid.innerHTML = `<div class="status">No videos match these filters.</div>`; return; }
    grid.insertAdjacentHTML("beforeend", b.map(([v, r]) => card(v, r)).join(""));
    if (sentinel.getBoundingClientRect().top < innerHeight + 800) requestAnimationFrame(load); };
  const rebuild = () => { grid.replaceChildren(); list = buildFeed(f); pos = 0; sync(); load(); };
  sentinel = document.createElement("div"); sentinel.className = "sentinel"; el.append(sentinel);
  const resume = () => { io = new IntersectionObserver(e => e[0].isIntersecting && load(), { rootMargin: "1200px" }); io.observe(sentinel); };
  const stop = () => { io && io.disconnect(); io = null; };
  el.querySelectorAll(".chip[data-i]").forEach(b => b.onclick = () => { chips[b.dataset.i][1](); rebuild(); window.scrollTo(0, 0); });
  $("#reshuffle", el).onclick = () => { rebuild(); window.scrollTo(0, 0); };
  const fb = $(".banner button", el); if (fb) fb.onclick = () => fb.parentElement.remove();
  fillGoal(el);
  view.replaceChildren(el);
  homeState = { el, scroll: 0, resume, stop };
  rebuild(); resume();
  cleanup = () => { homeState.scroll = window.scrollY; stop(); };
  return false;
}
function continueSeries() {   // the newest video you opened that is part of a series, and its next part if you haven't opened it
  const opened = new Set(seen);
  for (let i = seen.length - 1; i >= Math.max(0, seen.length - 60); i--) {
    const s = inSeries.get(seen[i]); if (!s) continue;
    const [p, k] = s, nx = p.ids.slice(k + 1).find(id => !opened.has(id) && byId.has(id));
    if (nx) return { p, v: byId.get(nx), k: p.ids.indexOf(nx) };
  }
  return null;
}
function fillGoal(el) {
  const box = $("#goalBox", el); if (!box) return;
  const cont = continueSeries();
  const contHTML = cont ? `<div class="gitem"><div class="sub">Pick up where you left off</div>
    <a href="#/watch/${esc(cont.v.id)}?list=${esc(cont.p.slug)}"><b>${esc(cont.v.title)}</b></a>
    <div class="sub">${{ series: "Part", course: "Lecture" }[cont.p.kind] || "Video"} ${cont.k + 1} of ${cont.p.ids.length} in ${esc(cont.p.title)}</div></div>` : "";
  if (!goal) { box.innerHTML = contHTML ? `<div class="goalbox">${contHTML}</div>` : ""; return; }
  loadJSON("paths.json").then(P => {
    const g = topicById(goal); if (!g) { box.innerHTML = contHTML ? `<div class="goalbox">${contHTML}</div>` : ""; return; }
    const steps = ancestors(P, goal).map(topicById).filter(Boolean), done = steps.filter(s => known[s.id]).length;
    const nx = steps.find(s => !known[s.id]), opened = new Set(seen);
    const vid = nx ? introVideos(nx.id, 12).find(v => !opened.has(v.id)) || introVideos(nx.id, 1)[0] : null;
    box.innerHTML = `<div class="goalbox"><div class="gitem"><div class="sub">Your goal: <a href="#/path/${esc(g.id)}">${esc(g.name)}</a> · ${done} of ${steps.length} steps known</div>
      <div class="bar"><i style="width:${Math.round(100 * done / steps.length)}%"></i></div>
      ${nx ? `<div class="sub">Next step: <a href="#/path/${esc(goal)}#step-${esc(nx.id)}">${esc(nx.name)}</a></div>
        ${vid ? `<a href="#/watch/${esc(vid.id)}"><b>${esc(vid.title)}</b></a><div class="sub">${esc(CH[vid.ch].name)}${vid.dur ? " · " + dur(vid.dur) : ""}</div>` : ""}`
        : `<b>Every step is marked known.</b> <a href="#/paths">Pick a new goal →</a>`}</div>${contHTML}</div>`;
  }).catch(() => {});
}
function fileBanner() {
  return `<div class="banner"><div><b>Videos won't play from a file:// page.</b> YouTube's player needs the page to come from a web
    address. Close this tab and double-click <code>Start ${esc(SITE.name)}.command</code> in this folder (or run
    <code>python3 -m http.server 8000</code> here and open <code>http://localhost:8000</code>). Browsing works either way, and every
    video page links to YouTube.</div><button aria-label="Dismiss">✕</button></div>`;
}

function browsePage() {
  const p = filterParams();
  document.title = `All videos - ${SITE.name}`;
  view.innerHTML = `<div class="pagehead"><h2>All videos</h2><p class="sub">Every video on ${esc(SITE.name)}, filtered and sorted your way.</p></div>
    ${filterBar("browse", p)}<div class="grid" id="grid"></div>`;
  wireFilterBar();
  infinite($("#grid"), pageOf(applyFilters(V, p)), { emptyText: emptyFor(p) });
}
const emptyFor = p => p.gems && !GEMS ? "Hidden gems are Hacker News picks with under 100K views, and view counts for those picks aren't loaded yet. Run <code>python3 build.py --fetch</code> (see About) to add them."
  : "No videos match these filters.";
const isLong = v => v.dur ? v.dur >= 1200 : !!(v.hn && ["lecture", "talk", "course", "interview", "podcast", "documentary"].includes(v.hn.ct));
function longsPage() {
  const p = filterParams();
  document.title = `Longs - ${SITE.name}`;
  view.innerHTML = `<div class="pagehead"><h2>Longs</h2><p class="sub">The opposite of Shorts: every video over 20 minutes, plus lectures,
    talks, courses and documentaries whose length isn't known yet.</p></div>${filterBar("longs", p)}<div class="grid" id="grid"></div>`;
  wireFilterBar();
  infinite($("#grid"), pageOf(applyFilters(V.filter(isLong), p)), { emptyText: emptyFor(p) });
}
function hnPage() {
  const p = filterParams();
  document.title = `HN picks - ${SITE.name}`;
  view.innerHTML = `<div class="pagehead"><h2>★ Hacker News picks</h2><p class="sub">${HN_COUNT} videos that Hacker News commenters
    recommended to each other, with what they said. Most recommended first.</p></div>${filterBar("hn", p)}<div class="grid" id="grid"></div>`;
  wireFilterBar();
  infinite($("#grid"), pageOf(applyFilters(V.filter(v => v.hn), p, "hn")), { emptyText: emptyFor(p) });
}

function categoriesPage() {
  document.title = `Categories - ${SITE.name}`;
  const cnt = TOP.map(() => 0), acnt = {};
  for (const v of V) { for (const t of v.tp) cnt[t]++; }
  for (const a of AREAS) { const s = new Set(a.topics); acnt[a.id] = V.filter(v => v.tp.some(t => s.has(t))).length; }
  const other = V.filter(v => !v.tp.length).length;
  view.innerHTML = `<div class="explore">
    <div class="pagehead"><h2>Categories</h2><p class="sub">Topics are matched from each video's title (and, for Hacker News picks, the
      topic and tags it was labelled with), so a video can sit in several topics and a few will be in a surprising one.</p></div>
    <div class="quick">
      <a class="pill" href="#/hn">★ Hacker News picks</a>
      <a class="pill" href="#/longs">Longs</a>
      ${GEMS ? `<a class="pill" href="#/browse?gems=1">Hidden gems</a>` : ""}
      <a class="pill" href="#/playlists">Playlists</a>
      <a class="pill" href="#/browse">All videos</a>
    </div>
    <div class="areas">${AREAS.map(a => `<section class="areacard">
      <a class="areaname" href="#/a/${a.id}">${esc(a.name)}<span class="count">${acnt[a.id]}</span></a>
      <div class="cats">${a.topics.map(t => `<a href="#/t/${TOP[t].id}">${esc(TOP[t].name)}<span class="count">${cnt[t]}</span></a>`).join("")}</div>
    </section>`).join("")}
    ${other ? `<section class="areacard"><a class="areaname" href="#/t/other">Everything else<span class="count">${other}</span></a>
      <div class="cats"><a href="#/t/other">Videos no topic matched<span class="count">${other}</span></a></div></section>` : ""}</div>
  </div>`;
}
function areaPage(id) {
  const a = AREAS.find(x => x.id === id); if (!a) return notFound();
  const p = filterParams(), s = new Set(a.topics);
  document.title = `${a.name} - ${SITE.name}`;
  view.innerHTML = `<div class="pagehead"><a class="crumb" href="#/categories">Categories</a><h2>${esc(a.name)}</h2></div>
    <div class="catwrap">${a.topics.map(t => `<a class="chip" href="#/t/${TOP[t].id}">${esc(TOP[t].name)}</a>`).join("")}</div>
    ${filterBar("a/" + id, p)}<div class="grid" id="grid"></div>`;
  wireFilterBar();
  infinite($("#grid"), pageOf(applyFilters(V.filter(v => v.tp.some(t => s.has(t))), p)), { emptyText: emptyFor(p) });
}
function topicPage(id) {
  const p = filterParams();
  let list, name, crumb;
  if (id === "other") { list = V.filter(v => !v.tp.length); name = "Everything else"; crumb = ["#/categories", "Categories"]; }
  else { const t = TOP.find(x => x.id === id); if (!t) return notFound();
    const a = AREAS.find(x => x.id === t.area); list = V.filter(v => v.tp.includes(t.i)); name = t.name; crumb = [`#/a/${a.id}`, a.name]; }
  document.title = `${name} - ${SITE.name}`;
  view.innerHTML = `<div class="pagehead"><a class="crumb" href="${crumb[0]}">${esc(crumb[1])}</a><h2>${esc(name)}</h2>
    <p class="sub">${list.length} videos, best first.</p></div><div id="usesBox"></div><div id="mlBox"></div>${filterBar("t/" + id, p)}<div class="grid" id="grid"></div>`;
  wireFilterBar();
  if (id !== "other") { fillUses("#usesBox", [id], 6); fillTopicMathlib(id);
    loadJSON("paths.json").then(P => { const h = $(".pagehead"); if (h && (P.needs[id] || []).length)
      h.insertAdjacentHTML("beforeend", `<p class="sub"><a href="#/path/${id}" style="text-decoration:underline">Learning path to ${esc(name)}</a> (what to learn first)</p>`); }).catch(() => {}); }
  infinite($("#grid"), pageOf(applyFilters(list, p)), { emptyText: emptyFor(p) });
}

// ---------- real-world uses (uses.json, written by hand and checked) ----------
let USES = null, usesPromise = null;
function loadUses() {
  if (USES) return Promise.resolve(USES);
  if (!usesPromise) usesPromise = fetch("uses.json", { credentials: "same-origin" })
    .then(r => { if (!r.ok) throw new Error(`uses.json: ${r.status}`); return r.json(); })
    .then(j => (USES = j)).catch(e => { usesPromise = null; throw e; });
  return usesPromise;
}
const wikiURL = w => `https://en.wikipedia.org/wiki/${encodeURIComponent(w.replace(/ /g, "_")).replace(/%2F/g, "/")}`;
function useItemHTML(u, onUsesPage) {
  const ts = onUsesPage ? (u.topics || []).map(id => TOP.find(x => x.id === id)).filter(Boolean) : [];
  return `<li><b>${esc(u.n)}</b>${onUsesPage ? "" : ` <span class="sector">${esc(u.s)}</span>`}
    <div class="how">${esc(u.h)}</div>
    <div class="links"><a href="${wikiURL(u.w)}" target="_blank" rel="noopener">Wikipedia ↗</a>
      ${u.q ? `<a href="#/search/${encodeURIComponent(u.q)}">Videos on “${esc(u.q)}”</a>` : ""}
      ${ts.map(t => `<a href="#/t/${t.id}">${esc(t.name)}</a>`).join("")}</div></li>`;
}
function usesBox(topicIds, max = 4) {   // "Where this is used" for a video or topic page
  if (!USES) return "";
  const seen = new Set(), items = [];
  for (const id of topicIds) for (const u of (USES.topics[id] || [])) if (!seen.has(u.n)) { seen.add(u.n); items.push(u); }
  if (!items.length) return "";
  return `<div class="usebox"><h3>Where this is used</h3><ul class="uselist">${items.slice(0, max).map(u => useItemHTML(u, false)).join("")}</ul>
    ${items.length > max ? `<a class="more" href="#/uses">More real-world uses →</a>` : ""}</div>`;
}
function fillUses(sel, topicIds, max) {
  loadUses().then(() => { const el = $(sel); if (el) el.innerHTML = usesBox(topicIds, max); }).catch(() => {});
}
function usesPage() {
  document.title = `Real-world uses - ${SITE.name}`;
  view.innerHTML = `<div class="status">Loading…</div>`;
  const hash = location.hash;
  loadUses().then(() => {
    if (location.hash !== hash) return;
    const all = [], byName = new Map();   // the same use can serve several topics: list it once, with each topic
    for (const [topic, list] of Object.entries(USES.topics)) if (TOP.some(t => t.id === topic)) for (const u of list) {
      if (byName.has(u.n)) { byName.get(u.n).topics.push(topic); continue; }
      const x = { ...u, topics: [topic] }; byName.set(u.n, x); all.push(x); }
    const sectors = [...new Set(all.map(u => u.s))].sort();
    const [, qs] = hashParts(); const pick = qs.get("s") || "";
    const shown = pick ? all.filter(u => u.s === pick) : all;
    view.innerHTML = `<div class="explore"><div class="pagehead"><h2>Real-world uses</h2>
      <p class="sub">${esc(USES.intro)}</p></div>
      <div class="chips"><a class="chip${pick ? "" : " on"}" href="#/uses">All (${all.length})</a>${sectors.map(s =>
        `<a class="chip${s === pick ? " on" : ""}" href="#/uses?s=${encodeURIComponent(s)}">${esc(s)} (${all.filter(u => u.s === s).length})</a>`).join("")}</div>
      ${(pick ? [pick] : sectors).map(s => `<h3 class="sechead">${esc(s)}</h3>
        <ul class="uselist wide">${shown.filter(u => u.s === s).map(u => useItemHTML(u, true)).join("")}</ul>`).join("")}
      ${USES.none ? `<p class="sub" style="margin-top:28px">${esc(USES.none)}</p>` : ""}</div>`;
  }).catch(e => { view.innerHTML = `<div class="status">Couldn't load the list of uses (${esc(e.message)}).</div>`; });
}

// ---------- researchers and their papers (research/*.json, from OpenAlex) ----------
let RES = null, resPromise = null;
const worksCache = new Map();
function loadResearch() {
  if (RES) return Promise.resolve(RES);
  if (!resPromise) resPromise = fetch("research/index.json", { credentials: "same-origin" })
    .then(r => { if (!r.ok) throw new Error(`research/index.json: ${r.status}`); return r.json(); })
    .then(j => {
      j.byId = new Map(j.A.map((a, i) => [a[0], i]));
      j.talks = j.A.map(() => []);
      for (const [vid, list] of Object.entries(j.v)) for (const ai of list) j.talks[ai].push(vid);
      return (RES = j);
    }).catch(e => { resPromise = null; throw e; });
  return resPromise;
}
function crc32(str) {
  let c, crc = 0xFFFFFFFF;
  for (let n = 0; n < str.length; n++) { c = (crc ^ str.charCodeAt(n)) & 0xFF;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function worksOf(aid) {
  const shard = crc32(aid) % (RES.shards || 8);
  if (!worksCache.has(shard)) worksCache.set(shard, fetch(`research/works-${shard}.json`, { credentials: "same-origin" })
    .then(r => r.ok ? r.json() : {}).catch(() => ({})));
  return worksCache.get(shard).then(m => m[aid] || []);
}
const HOW = { paper: "matched in OpenAlex by name and by a paper with the same title as one of the talks",
              unique: "matched in OpenAlex by exact name: the only researcher with this name in the field" };
const fmtN = n => (n ?? 0).toLocaleString("en-US");
function paperHTML(p) {   // [title, year, citations, url, venue]
  return `<li><a href="${esc(p[3])}" target="_blank" rel="noopener">${esc(p[0])}</a>
    <span class="sub">${[p[1], p[4], `${fmtN(p[2])} citation${p[2] === 1 ? "" : "s"}`].filter(Boolean).map(esc).join(" · ")}</span></li>`;
}
function researcherHead(a, big) {   // a = [id, name, institution, h, citations, works, how]
  return `<div class="rhead">${big ? `<h1>${esc(a[1])}</h1>` : `<a class="rname" href="#/r/${esc(a[0])}">${esc(a[1])}</a>`}
    <div class="sub">${[a[2], a[3] != null ? `h-index ${a[3]}` : "", `${fmtN(a[4])} citations`, `${fmtN(a[5])} works`].filter(Boolean).map(esc).join(" · ")}
      · <a href="https://openalex.org/${esc(a[0])}" target="_blank" rel="noopener">OpenAlex profile ↗</a></div></div>`;
}
function fillResearch(v) {
  loadResearch().then(R => {
    const el = $("#researchBox"); if (!el || !location.hash.startsWith(`#/watch/${v.id}`)) return;
    const who = R.v[v.id] || [], m = R.m[v.id];
    if (!who.length) return;
    el.innerHTML = `<div class="resbox"><h3>The research behind this talk</h3>
      ${m ? `<div class="match"><div class="sub">Paper with this talk's title</div><ul class="papers">${paperHTML(m)}</ul></div>` : ""}
      ${who.map(ai => `<div class="rblock" data-aid="${esc(R.A[ai][0])}">${researcherHead(R.A[ai])}
        <div class="sub">Most-cited papers</div><ul class="papers"><li class="sub">Loading…</li></ul>
        <div class="fineprint">Speaker ${esc(HOW[R.A[ai][6]] || "matched in OpenAlex")}. Citation counts from OpenAlex (${esc(R.built)}).</div></div>`).join("")}</div>`;
    for (const b of el.querySelectorAll(".rblock")) worksOf(b.dataset.aid).then(ws => {
      b.querySelector(".papers").innerHTML = ws.length ? ws.map(paperHTML).join("") : `<li class="sub">None listed.</li>`; });
  }).catch(() => {});
}
function researchersPage() {
  document.title = `Researchers - ${SITE.name}`;
  view.innerHTML = `<div class="status">Loading…</div>`;
  const hash = location.hash;
  loadResearch().then(R => {
    if (location.hash !== hash) return;
    const [, qs] = hashParts(); const sort = qs.get("o") || "cited";
    const live = R.A.map((a, i) => ({ a, n: R.talks[i].filter(id => byId.has(id)).length })).filter(x => x.n);
    const key = { cited: x => -x.a[4], h: x => -(x.a[3] || 0), talks: x => -x.n, name: x => x.a[1] }[sort] || (x => -x.a[4]);
    live.sort((x, y) => { const p = key(x), q = key(y); return typeof p === "string" ? p.localeCompare(q) : p - q; });
    const talks = live.reduce((s, x) => s + x.n, 0);
    view.innerHTML = `<div class="explore"><div class="pagehead"><h2>Researchers</h2>
      <p class="sub">${fmtN(live.length)} researchers giving ${fmtN(talks)} talks here, with their citation records from
        <a href="https://openalex.org/" target="_blank" rel="noopener" style="text-decoration:underline">OpenAlex</a> (${esc(R.built)}).
        A speaker is listed only when OpenAlex has exactly one researcher in the field with that name, or one whose paper matches the talk's title;
        names we can't pin down are left out rather than guessed. Still being filled in: a few hundred names are looked up each day.</p></div>
      <div class="chips">${[["cited", "Most cited"], ["h", "Highest h-index"], ["talks", "Most talks"], ["name", "A–Z"]].map(([o, l]) =>
        `<a class="chip${o === sort ? " on" : ""}" href="#/researchers${o === "cited" ? "" : "?o=" + o}">${l}</a>`).join("")}</div>
      <div class="rlist" id="rlist"></div></div>`;
    $("#rlist").innerHTML = live.map(x => `<a class="ritem" href="#/r/${esc(x.a[0])}">
      <b>${esc(x.a[1])}</b><span class="sub">${[x.a[2], `${fmtN(x.a[4])} citations`, x.a[3] != null ? `h ${x.a[3]}` : "", `${x.n} talk${x.n === 1 ? "" : "s"}`].filter(Boolean).map(esc).join(" · ")}</span></a>`).join("")
      || `<div class="status">No researchers linked yet.</div>`;
  }).catch(e => { view.innerHTML = `<div class="status">The researcher links aren't available yet (${esc(e.message)}).</div>`; });
}
function researcherPage(aid) {
  view.innerHTML = `<div class="status">Loading…</div>`;
  const hash = location.hash;
  loadResearch().then(R => {
    if (location.hash !== hash) return;
    const ai = R.byId.get(aid); if (ai == null) return notFound();
    const a = R.A[ai], list = R.talks[ai].map(id => byId.get(id)).filter(Boolean).sort((x, y) => (y.views || 0) - (x.views || 0));
    document.title = `${a[1]} - ${SITE.name}`;
    view.innerHTML = `<div class="explore"><div class="pagehead"><a class="crumb" href="#/researchers">Researchers</a></div>
      ${researcherHead(a, true)}
      <h3 class="sechead">Most-cited papers</h3><ul class="papers" id="rpapers"><li class="sub">Loading…</li></ul>
      <p class="fineprint">Speaker ${esc(HOW[a[6]] || "matched in OpenAlex")}. Figures from OpenAlex (${esc(R.built)}).</p>
      <h3 class="sechead">Talks here (${list.length})</h3><div class="grid" id="grid"></div></div>`;
    worksOf(aid).then(ws => { const el = $("#rpapers"); if (el) el.innerHTML = ws.length ? ws.map(paperHTML).join("") : `<li class="sub">None listed.</li>`; });
    infinite($("#grid"), pageOf(list), { emptyText: "No talks." });
  }).catch(e => { view.innerHTML = `<div class="status">The researcher links aren't available yet (${esc(e.message)}).</div>`; });
}

// ---------- small JSON files loaded on demand (paths, classics, breakthroughs, Mathlib) ----------
const jsonCache = new Map(), JSONV = {};
function loadJSON(name) {
  if (!jsonCache.has(name)) jsonCache.set(name, fetch(name, { credentials: "same-origin" })
    .then(r => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json(); })
    .then(j => (JSONV[name] = j))
    .catch(e => { jsonCache.delete(name); throw e; }));
  return jsonCache.get(name);
}
const OTHER_SITE = SID === "physics" ? "../mathtube/" : "../physicstube/";
// Research archives (institutes, labs, societies): their videos are talks rather than explainers.
const RESEARCH_CH = /institut|institute|centre|center|\bias\b|ihes|cirm|cmsa|ictp|icts|ipam|kitp|perimeter|seminar room|simons|hausdorff|newton|max planck|pcmi|london mathematical|oxford mathematics|berkeley lab|cern|fermilab|royal institution|fields institute|mathematical sciences|nptel|opencourseware|stanford|yale/i;
const isResearchCh = c => RESEARCH_CH.test(c.name);
const isTalk = v => isResearchCh(CH[v.ch]) && (v.dur || 0) >= 20 * 60;
const topicById = id => TOP.find(t => t.id === id);
const compactList = list => `<div class="minilist">${list.map(v => nextHTML(v)).join("")}</div>`;

// ---------- prerequisite paths ----------
// Explainers for a topic: not research talks or lecture series, 3–45 minutes, popular, with a bonus for Hacker News
// picks and for titles that say they're an introduction. Computed from the catalog, so it updates with it.
const introCache = new Map();
let PATH_KEYS = {};
loadJSON("paths.json").then(P => { PATH_KEYS = P.key || {}; introCache.clear(); }).catch(() => {});
function introVideos(topicId, n = 3, exclude = new Set()) {
  const t = topicById(topicId); if (!t) return [];
  if (!introCache.has(topicId)) {
    const rx = /\b(intro|introduction|what is|what are|explained|basics|visual|essence|beginners?|crash course|for everyone|simple|understanding)\b/i;
    // words that show a video is squarely about the topic ("calculus", "Newton", "entropy"): paths.json "key"
    const nameRx = PATH_KEYS[topicId] ? new RegExp(PATH_KEYS[topicId], "i") : null;
    const late = /\b(lecture|lec|part|week|chapter|episode|ep)\.?\s*([2-9]|\d{2,})\b|\(\s*\d+ of \d+\)/i;
    const scored = V.filter(v => v.tp.includes(t.i) && !isResearchCh(CH[v.ch]) && v.dur >= 180 && v.dur <= 45 * 60 && !late.test(v.title))
      .map(v => ({ v, s: Math.log10((v.views || 0) + 10) + (v.hn ? 1.5 : 0) + (rx.test(v.title) ? 1 : 0)
        + (nameRx && nameRx.test(v.title) ? 2.5 : 0) + (v.tp.length === 1 ? 1 : -0.4 * (v.tp.length - 1)) }))
      .sort((a, b) => b.s - a.s);
    if (nameRx) {   // videos whose titles name the topic come first; the rest only fill gaps
      const on = scored.filter(x => nameRx.test(x.v.title)), off = scored.filter(x => !nameRx.test(x.v.title));
      scored.splice(0, scored.length, ...on, ...off);
    }
    const out = [], perCh = new Map();
    for (const { v } of scored) {   // at most two from one channel, so the list isn't one creator's
      const k = perCh.get(v.ch) || 0; if (k >= 2) continue;
      perCh.set(v.ch, k + 1); out.push(v); if (out.length >= 12) break;
    }
    introCache.set(topicId, out);
  }
  return introCache.get(topicId).filter(v => !exclude.has(v.id)).slice(0, n);
}
function ancestors(P, topicId) {   // every topic to learn first, prerequisites before what needs them
  const out = [], seen = new Set();
  const visit = t => { if (seen.has(t)) return; seen.add(t); for (const p of (P.needs[t] || [])) visit(p); out.push(t); };
  visit(topicId); return out;
}
function fillPrereqs(v) {
  loadJSON("paths.json").then(P => {
    const el = $("#prereqBox"); if (!el || !location.hash.startsWith(`#/watch/${v.id}`)) return;
    const own = v.tp.map(t => TOP[t].id), parts = [];
    const ser = currentList, i = ser ? ser.ids.indexOf(v.id) : -1;
    if (ser && i > 0) {
      const first = byId.get(ser.ids[0]), prev = byId.get(ser.ids[i - 1]);
      parts.push(`<div class="pq"><div class="sub">${{ series: "Part", course: "Lecture" }[ser.kind] || "Video"} ${i + 1} of ${ser.ids.length} in
        <a href="#/p/${ser.slug}">${esc(ser.title)}</a>. Earlier parts first:</div>
        ${compactList([first, i > 1 ? prev : null].filter(Boolean))}</div>`);
    }
    const needs = [...new Set(own.flatMap(t => P.needs[t] || []))].filter(t => !own.includes(t)).slice(0, 3);
    if (needs.length) parts.push(`<div class="pq"><div class="sub">Topics to know first, with a good place to start:</div>
      ${needs.map(t => { const tt = topicById(t), iv = introVideos(t, 1, new Set([v.id]));
        return tt ? `<div class="pqt"><a class="chip" href="#/path/${t}">${esc(tt.name)}</a>${iv.length ? compactList(iv) : ""}</div>` : ""; }).join("")}</div>`);
    const math = [...new Set(own.flatMap(t => (P.math || {})[t] || []))];
    if (math.length) parts.push(`<div class="pq"><div class="sub">Math you'll need, on MathTube:</div><div class="chips wrap">${math.map(m =>
      `<a class="chip" href="${OTHER_SITE}#/path/${m}">${esc((P.mathNames || {})[m] || m)} ↗</a>`).join("")}</div></div>`);
    if (!parts.length) return;
    const main = own.find(t => (P.needs[t] || []).length);
    el.innerHTML = `<div class="resbox"><h3>Before you watch</h3>${parts.join("")}
      ${main ? `<a class="more" href="#/path/${main}">Full learning path to ${esc(topicById(main).name)} →</a>` : ""}</div>`;
  }).catch(() => {});
}
function pathsPage() {
  document.title = `Learning paths - ${SITE.name}`;
  loadJSON("paths.json").then(P => {
    const ts = Object.keys(P.needs).map(topicById).filter(Boolean);
    const depth = t => ancestors(P, t.id).length;
    ts.sort((a, b) => depth(a) - depth(b) || a.name.localeCompare(b.name));
    view.innerHTML = `<div class="explore"><div class="pagehead"><h2>Learning paths</h2>
      <p class="sub">Pick where you want to get to; each path lists the topics to learn first, in order, with good explainers for each.
      The order comes from a hand-made map of which topics build on which${SID === "physics" ? "; the math you'll need links to MathTube" : ""}.</p></div>
      ${knowledgeMap(ts)}
      <div class="pathlist">${ts.map(t => { const chain = ancestors(P, t.id).slice(0, -1).map(topicById).filter(Boolean);
        return `<a class="ritem" href="#/path/${t.id}"><b>${esc(t.name)}</b><span class="sub">${chain.length ? "after " + chain.map(x => esc(x.name)).join(" → ") : "a starting point"}</span></a>`; }).join("")}</div></div>`;
  }).catch(e => { view.innerHTML = `<div class="status">Couldn't load the learning paths (${esc(e.message)}).</div>`; });
}
function topicMemory() {   // topic id -> {cards, recall} from the cards made on its videos
  const now = Date.now(), m = new Map();
  for (const c of cards) { const v = byId.get(c.v); if (!v) continue;
    const r = c.n ? 1 / (1 + Math.max(0, now - (c.due - c.s * DAY)) / DAY / (9 * c.s)) : 0;
    for (const t of v.tp) { const id = TOP[t].id, e = m.get(id) || { cards: 0, sum: 0 }; e.cards++; e.sum += r; m.set(id, e); } }
  for (const e of m.values()) e.recall = e.sum / e.cards;
  return m;
}
function knowledgeMap(ts) {
  const mem = topicMemory(), anyData = mem.size || Object.keys(known).length;
  if (!anyData) return `<div class="resbox kmap"><h3>What you know</h3><p class="sub">Mark steps "I know this" on a path, or make recall cards on videos, and this map fills in: every topic, how well you know it, and what to learn next.</p></div>`;
  const rows = ts.map(t => { const e = mem.get(t.id), k = !!known[t.id], r = e ? e.recall : 0;
    const lvl = k && (!e || r >= 0.7) ? 1 : e ? r : 0;
    return `<a class="krow" href="#/path/${t.id}"><span class="kname">${k ? "✓ " : ""}${esc(t.name)}</span>
      <span class="kbar"><i style="width:${Math.round(lvl * 100)}%"></i></span>
      <span class="kstat">${e ? `${e.cards} card${e.cards === 1 ? "" : "s"} · ${Math.round(r * 100)}%` : k ? "marked known" : "—"}</span></a>`; }).join("");
  const due = dueCards().length;
  return `<div class="resbox kmap"><h3>What you know</h3><p class="sub">Bars show your estimated recall from your cards (a forgetting-curve model, not a test), or full if you marked the topic known.
    ${due ? `<a href="#/review">${due} card${due === 1 ? "" : "s"} due now →</a>` : ""}</p><div class="kgrid">${rows}</div></div>`;
}
function pathPage(id) {
  loadJSON("paths.json").then(P => {
    const goal = topicById(id); if (!goal) return notFound();
    document.title = `Path to ${goal.name} - ${SITE.name}`;
    const steps = ancestors(P, id).map(topicById).filter(Boolean);
    const math = [...new Set(steps.flatMap(s => (P.math || {})[s.id] || []))];
    view.innerHTML = `<div class="explore"><div class="pagehead"><a class="crumb" href="#/paths">Learning paths</a><h2>Path to ${esc(goal.name)}</h2>
      <p class="sub">${steps.length} step${steps.length === 1 ? "" : "s"}, in order. Each shows a few well-liked explainers to start with; the topic page has everything.</p>
      <div class="pathprog" id="pathProg"></div><div class="row"><button class="pill" id="goalBtn"></button></div></div>
      ${math.length ? `<div class="resbox"><h3>Math to have first (on MathTube)</h3><div class="chips wrap">${math.map(m =>
        `<a class="chip" href="${OTHER_SITE}#/path/${m}">${esc((P.mathNames || {})[m] || m)} ↗</a>`).join("")}</div></div>` : ""}
      ${steps.map((s, i) => `<h3 class="sechead" id="step-${esc(s.id)}">${i + 1}. <a href="#/t/${s.id}">${esc(s.name)}</a>
          <label class="knowit"><input type="checkbox" data-know="${esc(s.id)}" ${known[s.id] ? "checked" : ""}> I know this</label></h3>
        <div class="grid">${introVideos(s.id, 3).map(v => card(v)).join("") || `<div class="sub">No explainers found for this topic yet.</div>`}</div>`).join("")}</div>`;
    const prog = () => { const done = steps.filter(s => known[s.id]).length, nx = steps.find(s => !known[s.id]);
      $("#pathProg").innerHTML = `<div class="bar"><i style="width:${Math.round(100 * done / steps.length)}%"></i></div>
        <span>${done} of ${steps.length} steps known.</span> ${nx ? `<a class="chip" href="#/t/${nx.id}">Next: ${esc(nx.name)}</a>` : "<b>Path complete.</b>"}`; };
    view.querySelectorAll("[data-know]").forEach(b => b.onchange = () => {
      if (b.checked) known[b.dataset.know] = Date.now(); else delete known[b.dataset.know];
      store.set("known", known); homeState = null; feedCache = null; prog(); });
    prog();
    const gb = $("#goalBtn"), syncGoal = () => { const on = myGoal() === id; gb.textContent = on ? "✓ Your goal (click to clear)" : "Make this my goal"; gb.classList.toggle("on", on); };
    gb.onclick = () => { setGoal(myGoal() === id ? null : id); syncGoal();
      toast(myGoal() ? "Goal set: it shows on Home with your next step" : "Goal cleared"); };
    syncGoal();
    if (location.hash.includes("#step-")) { const t = document.getElementById(location.hash.split("#").pop()); if (t) t.scrollIntoView(); }
  }).catch(e => { view.innerHTML = `<div class="status">Couldn't load the learning paths (${esc(e.message)}).</div>`; });
}

// ---------- classic results and yearly breakthroughs ----------
const reCache = new Map();
const rxOf = s => { if (!reCache.has(s)) reCache.set(s, new RegExp(s, "i")); return reCache.get(s); };
const matching = (rx, filter = () => true) => { const r = rxOf(rx); return V.filter(v => r.test(v.title) && filter(v)); };
const byViews = (a, b) => (b.views || 0) - (a.views || 0);
function paperList(papers) {
  return papers.length ? `<ul class="papers">${papers.map(p => `<li><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.label)}</a></li>`).join("")}</ul>` : "";
}
function classicsPage() {
  document.title = `Classic results - ${SITE.name}`;
  loadJSON("classics.json").then(C => {
    view.innerHTML = `<div class="explore"><div class="pagehead"><h2>Classic results</h2><p class="sub">${esc(C.intro)}</p></div>
      <div class="classics">${C.items.map(it => { const n = matching(it.re).length;
        return `<a class="classic" href="#/classic/${it.slug}"><b>${esc(it.title)}</b><span class="sub">${esc(it.when)} · ${esc(it.status)}</span>
          <span class="sub">${n} video${n === 1 ? "" : "s"} here</span></a>`; }).join("")}</div></div>`;
  }).catch(e => { view.innerHTML = `<div class="status">Couldn't load the classic results (${esc(e.message)}).</div>`; });
}
function classicPage(slug) {
  Promise.all([loadJSON("classics.json"), SID === "math" ? loadJSON("mathlib.json").catch(() => null) : null]).then(([C, ML]) => {
    const it = C.items.find(x => x.slug === slug); if (!it) return notFound();
    document.title = `${it.title} - ${SITE.name}`;
    const ex = it.explainers.map(id => byId.get(id)).filter(Boolean), exIds = new Set(ex.map(v => v.id));
    const all = matching(it.re, v => !exIds.has(v.id));
    const talks = all.filter(isTalk).sort(byViews), other = all.filter(v => !isTalk(v)).sort(byViews);
    const ml = ML && it.mathlib ? ML.theorems.find(t => t.id === it.mathlib) : null;
    view.innerHTML = `<div class="explore"><div class="pagehead"><a class="crumb" href="#/classics">Classic results</a><h2>${esc(it.title)}</h2>
      <p class="sub">${esc(it.when)} · <b>${esc(it.status)}</b></p></div>
      <div class="desc"><p>${esc(it.summary)}</p><p class="sub">${esc(it.people)}</p>
        <div class="tags">${it.topics.map(t => topicById(t)).filter(Boolean).map(t => `<a class="tag cat" href="#/t/${t.id}">${esc(t.name)}</a>`).join("")}</div></div>
      <div class="resbox"><h3>Original papers</h3>${paperList(it.papers)}</div>
      ${SID === "math" ? `<div class="resbox"><h3>Machine-checked in Lean?</h3>${ml ? mathlibItem(ml) :
        `<p class="sub">Not on Mathlib's lists of formalized theorems (checked against Mathlib's tracking files, ${esc(ML ? ML.built : "unknown date")}).</p>`}</div>` : ""}
      <h3 class="sechead">Best explainers</h3><div class="grid">${ex.map(v => card(v)).join("")}</div>
      <h3 class="sechead">Research talks (${talks.length})</h3><p class="sub">Talks from institutes and university channels whose titles mention ${esc(it.kw)}.</p>
      <div class="grid" id="talks"></div>
      ${other.length ? `<h3 class="sechead">More videos (${other.length})</h3><div class="grid" id="more"></div>` : ""}</div>`;
    $("#talks").innerHTML = talks.slice(0, 24).map(v => card(v)).join("") || `<div class="sub">None found yet.</div>`;
    if (other.length) infinite($("#more"), pageOf(other));
  }).catch(e => { view.innerHTML = `<div class="status">Couldn't load this page (${esc(e.message)}).</div>`; });
}
function breakthroughsPage() {
  document.title = `Breakthroughs by year - ${SITE.name}`;
  loadJSON("breakthroughs.json").then(B => {
    view.innerHTML = `<div class="explore"><div class="pagehead"><h2>What changed each year</h2><p class="sub">${esc(B.intro)}
      Summaries are ours; follow the links for Quanta's articles and the papers. (Quanta usually publishes the new year's list in mid-December.)</p></div>
      <div class="chips">${B.years.map(y => `<a class="chip" href="#/breakthroughs" data-jump="y${y.year}">${y.year}</a>`).join("")}</div>
      ${B.years.map(y => { const vid = byId.get(y.video);
        return `<section id="y${y.year}"><h3 class="sechead">${y.year}</h3>
        <p class="sub">Quanta's video and <a href="${esc(y.review)}" target="_blank" rel="noopener" style="text-decoration:underline">year-in-review article</a>.</p>
        ${vid ? `<div class="grid" style="max-width:360px">${card(vid)}</div>` : ""}
        <div class="bklist">${y.items.map(it => { const n = matching(it.re).length;
          return `<div class="bk"><a href="#/b/${it.slug}"><b>${esc(it.title)}</b></a>
            <div class="sub">${esc(it.who)}</div><p>${esc(it.summary)}</p>
            <div class="links"><a href="${esc(it.quanta)}" target="_blank" rel="noopener">Quanta ↗</a>${it.papers.map(p =>
              `<a href="${esc(p.url)}" target="_blank" rel="noopener">Paper: ${esc(p.label)} ↗</a>`).join("")}
              <a href="#/b/${it.slug}">${n} related video${n === 1 ? "" : "s"} here</a></div></div>`; }).join("")}</div></section>`; }).join("")}</div>`;
    for (const a of view.querySelectorAll("[data-jump]")) a.onclick = e => { e.preventDefault(); document.getElementById(a.dataset.jump)?.scrollIntoView({ behavior: "smooth" }); };
  }).catch(e => { view.innerHTML = `<div class="status">Couldn't load the breakthroughs (${esc(e.message)}).</div>`; });
}
function breakthroughPage(slug) {
  loadJSON("breakthroughs.json").then(B => {
    let it = null, year = null;
    for (const y of B.years) for (const x of y.items) if (x.slug === slug) { it = x; year = y; }
    if (!it) return notFound();
    document.title = `${it.title} - ${SITE.name}`;
    const all = matching(it.re), talks = all.filter(isTalk).sort(byViews), other = all.filter(v => !isTalk(v)).sort(byViews);
    const vid = byId.get(year.video);
    view.innerHTML = `<div class="explore"><div class="pagehead"><a class="crumb" href="#/breakthroughs">Breakthroughs</a><h2>${esc(it.title)}</h2>
      <p class="sub">One of Quanta Magazine's biggest breakthroughs of ${year.year}${it.who ? " · " + esc(it.who) : ""}</p></div>
      <div class="desc"><p>${esc(it.summary)}</p><div class="links"><a href="${esc(it.quanta)}" target="_blank" rel="noopener">Read Quanta's article ↗</a></div></div>
      ${it.papers.length ? `<div class="resbox"><h3>Papers</h3>${paperList(it.papers)}</div>` : ""}
      ${vid ? `<h3 class="sechead">Quanta's video for ${year.year}</h3><div class="grid" style="max-width:360px">${card(vid)}</div>` : ""}
      <h3 class="sechead">Related talks (${talks.length})</h3><p class="sub">Titles mention ${esc(it.kw)}. Matching is by title, so some talks are about the wider area rather than this result.</p>
      <div class="grid" id="talks"></div>
      ${other.length ? `<h3 class="sechead">Explainers and other videos (${other.length})</h3><div class="grid" id="more"></div>` : ""}</div>`;
    $("#talks").innerHTML = talks.slice(0, 30).map(v => card(v)).join("") || `<div class="sub">None found yet.</div>`;
    if (other.length) infinite($("#more"), pageOf(other.filter(v => v.id !== year.video)));
  }).catch(e => { view.innerHTML = `<div class="status">Couldn't load this page (${esc(e.message)}).</div>`; });
}

// ---------- Lean / Mathlib (MathTube) ----------
const ML_STATUS = { mathlib: ["Proved in Mathlib", "ok"], lean: ["Formalized in Lean, outside Mathlib", "ok2"], statement: ["Statement formalized in Mathlib", "st"] };
function mathlibItem(t) {
  const [label, cls] = ML_STATUS[t.s] || ["", ""];
  return `<div class="mlitem"><b>${esc(t.t)}</b> <span class="mlbadge ${cls}">${esc(label)}</span>
    <div class="links">${(t.d || []).slice(0, 2).map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener"><code>${esc(n)}</code> ↗</a>`).join("")}
      ${t.st ? `<a href="${esc(t.st[1])}" target="_blank" rel="noopener">statement <code>${esc(t.st[0])}</code> ↗</a>` : ""}
      ${(t.u || []).slice(0, 2).map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)} ↗</a>`).join("")}
      <a href="${esc(t.page)}" target="_blank" rel="noopener">on Mathlib's ${t.list === "100" ? "100 theorems" : "1000+ theorems"} list ↗</a></div>
    ${t.note ? `<div class="sub">${esc(t.note)}</div>` : ""}${t.by ? `<div class="sub">Formalized by ${esc(t.by)}</div>` : ""}</div>`;
}
const mlMatches = (ML, v) => ML.theorems.filter(t => t.re && rxOf(t.re).test(v.title));
function fillContext(v) {   // classic result, breakthrough, or machine-checked theorem this video is about
  const jobs = [loadJSON("classics.json").catch(() => null), loadJSON("breakthroughs.json").catch(() => null),
    SID === "math" ? loadJSON("mathlib.json").catch(() => null) : null];
  Promise.all(jobs).then(([C, B, ML]) => {
    const el = $("#contextBox"); if (!el || !location.hash.startsWith(`#/watch/${v.id}`)) return;
    const parts = [];
    const cl = C ? C.items.filter(it => it.explainers.includes(v.id) || rxOf(it.re).test(v.title)) : [];
    if (cl.length) parts.push(`<div class="pq"><div class="sub">Classic result</div><div class="chips wrap">${cl.map(it =>
      `<a class="chip" href="#/classic/${it.slug}">${esc(it.title)}</a>`).join("")}</div></div>`);
    const bk = [];
    if (B) for (const y of B.years) for (const it of y.items) if (y.video === v.id || rxOf(it.re).test(v.title)) bk.push([y.year, it]);
    if (bk.length) parts.push(`<div class="pq"><div class="sub">Among Quanta's breakthroughs of the year</div><div class="chips wrap">${bk.slice(0, 4).map(([yr, it]) =>
      `<a class="chip" href="#/b/${it.slug}">${yr}: ${esc(it.title)}</a>`).join("")}</div></div>`);
    const ml = ML ? mlMatches(ML, v) : [];
    if (ml.length) parts.push(`<div class="pq"><div class="sub">Machine-checked in Lean (this title mentions it)</div>${ml.slice(0, 2).map(mathlibItem).join("")}</div>`);
    if (parts.length) el.innerHTML = `<div class="resbox"><h3>Context</h3>${parts.join("")}</div>`;
  });
}
function fillTopicMathlib(id) {
  if (SID !== "math") return;
  loadJSON("mathlib.json").then(ML => {
    const el = $("#mlBox"); if (!el) return;
    const ths = ML.theorems.filter(t => (t.topics || []).includes(id)), concepts = ML.areas[id] || [];
    if (!ths.length && !concepts.length) return;
    el.innerHTML = `<div class="resbox"><h3>In Lean's Mathlib</h3>
      ${ths.length ? `<div class="sub">Famous theorems in this area that are machine-checked:</div>${ths.slice(0, 6).map(mathlibItem).join("")}
        ${ths.length > 6 ? `<a class="more" href="#/verified?t=${id}">All ${ths.length} →</a>` : ""}` : ""}
      ${concepts.length ? `<div class="sub" style="margin-top:8px">${concepts.length} concepts of this area are defined in Mathlib, for example:
        ${concepts.slice(0, 8).map(([n, d, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a>`).join(", ")}.
        <a href="${esc(ML.pages.overview)}" target="_blank" rel="noopener">Mathlib overview ↗</a></div>` : ""}</div>`;
  }).catch(() => {});
}
function verifiedPage() {
  document.title = `Machine-checked theorems - ${SITE.name}`;
  loadJSON("mathlib.json").then(ML => {
    const [, qs] = hashParts(); const tf = qs.get("t") || "", show = qs.get("s") || "";
    let list = ML.theorems.filter(t => t.list === "100" || t.re);
    if (tf) list = list.filter(t => (t.topics || []).includes(tf));
    if (show) list = list.filter(t => t.s === show);
    const withN = list.map(t => ({ t, n: t.re ? matching(t.re).length : 0 })).sort((a, b) =>
      (a.t.list === "100") === (b.t.list === "100") ? b.n - a.n : (a.t.list === "100" ? -1 : 1));
    const n100 = ML.theorems.filter(t => t.list === "100").length;
    view.innerHTML = `<div class="explore"><div class="pagehead"><h2>Machine-checked theorems</h2>
      <p class="sub">Which famous theorems have proofs checked line by line by the Lean proof assistant, from Mathlib's own tracking lists
      (${n100} of Freek Wiedijk's "100 theorems", plus formalized entries from the 1000+ theorems list), updated daily (last: ${esc(ML.built)}).
      "Proved in Mathlib" links to the Lean theorem; "outside Mathlib" links to the separate Lean project. Video counts are titles that name the theorem.</p></div>
      <div class="chips">${[["", "All"], ["mathlib", "Proved in Mathlib"], ["lean", "Lean, outside Mathlib"]].map(([s, l]) =>
        `<a class="chip${s === show ? " on" : ""}" href="#/verified${s || tf ? "?" : ""}${[s ? "s=" + s : "", tf ? "t=" + tf : ""].filter(Boolean).join("&")}">${l}</a>`).join("")}
        ${tf && topicById(tf) ? `<a class="chip on" href="#/verified${show ? "?s=" + show : ""}">${esc(topicById(tf).name)} ✕</a>` : ""}</div>
      <div class="mllist">${withN.map(({ t, n }) => `<div class="mlrow">${mathlibItem(t)}
        ${n ? `<a class="more" href="#/vt/${encodeURIComponent(t.id)}">${n} video${n === 1 ? "" : "s"} here →</a>` : ""}</div>`).join("")}</div></div>`;
  }).catch(e => { view.innerHTML = `<div class="status">Couldn't load the Mathlib list (${esc(e.message)}).</div>`; });
}
function verifiedTheoremPage(id) {
  loadJSON("mathlib.json").then(ML => {
    const t = ML.theorems.find(x => x.id === id); if (!t || !t.re) return notFound();
    document.title = `${t.t} - ${SITE.name}`;
    const list = matching(t.re).sort(byViews);
    view.innerHTML = `<div class="explore"><div class="pagehead"><a class="crumb" href="#/verified">Machine-checked theorems</a><h2>${esc(t.t)}</h2></div>
      <div class="resbox">${mathlibItem(t)}</div><h3 class="sechead">Videos whose titles name it (${list.length})</h3><div class="grid" id="grid"></div></div>`;
    infinite($("#grid"), pageOf(list));
  }).catch(e => { view.innerHTML = `<div class="status">Couldn't load the Mathlib list (${esc(e.message)}).</div>`; });
}

// ---------- "Explain with Claude": opens Claude with a prompt about this video ----------
let claudeTarget = store.get("claudeTarget", "web");   // "web" (claude.ai) or "app" (Claude desktop app)
const claudeURL = q => (claudeTarget === "app" ? "claude://claude.ai/new?q=" : "https://claude.ai/new?q=") + encodeURIComponent(q);
function claudePrompt(v) {
  const c = CH[v.ch], P = JSONV["paths.json"], C = JSONV["classics.json"], B = JSONV["breakthroughs.json"];
  const own = v.tp.map(t => TOP[t]), ownIds = own.map(t => t.id);
  const L = [], cap = (arr, n) => arr.slice(0, n);
  L.push(`I'm watching this video on ${SITE.name} and I want to understand it properly.`, "");
  L.push(`Video: "${v.title}"`, `Channel: ${c.name}`);
  if (RES && RES.v[v.id]) for (const ai of RES.v[v.id].slice(0, 2)) { const a = RES.A[ai]; L.push(`Speaker: ${a[1]}${a[2] ? " (" + a[2] + ")" : ""}`); }
  L.push(`Link: https://www.youtube.com/watch?v=${v.id}`);
  L.push(`Length: ${dur(v.dur) || "unknown"}${v.up ? ", published " + v.up.slice(0, 4) : ""}`);
  if (own.length) L.push(`Subject area: ${own.map(t => t.name).join("; ")} (${SID === "math" ? "mathematics" : "physics"})`);
  const ser = currentList && currentList.ids.includes(v.id) ? currentList : null;
  if (ser) {
    const i = ser.ids.indexOf(v.id), before = ser.ids.slice(Math.max(0, i - 6), i).map(id => byId.get(id)).filter(Boolean);
    const after = ser.ids.slice(i + 1, i + 4).map(id => byId.get(id)).filter(Boolean);
    L.push(`It is part ${i + 1} of ${ser.ids.length} in "${ser.title}".`);
    if (before.length) L.push(`Earlier parts: ${before.map(x => `"${x.title}"`).join("; ")}`);
    if (after.length) L.push(`Next parts: ${after.map(x => `"${x.title}"`).join("; ")}`);
  }
  if (P) {
    const needs = [...new Set(ownIds.flatMap(t => ancestors(P, t).filter(x => !ownIds.includes(x))))].map(topicById).filter(Boolean);
    const leads = Object.keys(P.needs).filter(t => !ownIds.includes(t) && (P.needs[t] || []).some(x => ownIds.includes(x))).map(topicById).filter(Boolean);
    const math = [...new Set(ownIds.flatMap(t => (P.math || {})[t] || []))].map(m => (P.mathNames || {})[m] || m);
    if (needs.length) L.push(`Topics usually learned before this: ${cap(needs, 8).map(t => t.name).join("; ")}`);
    if (math.length) L.push(`Math it relies on: ${math.join("; ")}`);
    if (leads.length) L.push(`Topics that build on it: ${cap(leads, 8).map(t => t.name).join("; ")}`);
  }
  if (C) for (const it of C.items) if (it.explainers.includes(v.id) || rxOf(it.re).test(v.title)) L.push(`Related landmark result: ${it.title} (${it.when})`);
  if (B) for (const y of B.years) for (const it of y.items) if (y.video === v.id || rxOf(it.re).test(v.title)) L.push(`Related recent breakthrough: ${it.title} (Quanta Magazine, ${y.year})`);
  if (RES && RES.m[v.id]) { const m = RES.m[v.id]; L.push(`Paper with the same title as this talk: "${m[0]}" (${m[1]})${m[3] ? " " + m[3] : ""}`); }
  L.push("", "Please:",
    "1. Work out which concepts this video covers. If you can open the link or find its transcript or description, use that; otherwise infer from the title and the context above, and say plainly which parts are inferred.",
    "2. Build up to those concepts from the absolute simplest starting point (everyday intuition, counting, a picture), step by step, as one connected story. Each step should use only what the earlier steps established, say what question or problem makes the next step necessary, and include one small concrete example. Plain words first, then the precise statement or notation.",
    "3. Show where this video sits on that ladder, and the one or two key ideas to watch for while I watch it.",
    "4. Then give me foresight: what comes after this — the next concepts in order, where the subject goes from here, the open questions at its frontier, and where it is used in the real world — and what I should learn next.",
    "5. Finish with three short questions to check my understanding, with answers hidden at the end.",
    "", "Keep it connected: every new idea should visibly grow out of the previous one.",
    "", "Transcript of the video (if I've pasted it below, rely on it over your guesses):", "");
  return L.join("\n");
}
function openClaude(v, how = "open") {
  const q = claudePrompt(v);
  if (how === "copy") {
    const done = () => toast("Prompt copied — paste it into Claude");
    if (navigator.clipboard) navigator.clipboard.writeText(q).then(done, () => fallbackCopy(q, done)); else fallbackCopy(q, done);
    return;
  }
  return claudeURL(q);
}
// One click: copy the YouTube link, open youtubetotranscript.com for this video, and open Claude with the prompt.
// Claude opens first and the transcript site second, so the transcript tab is in front: grab it, then paste it into Claude.
const transcriptURL = v => `https://youtubetotranscript.com/transcript?v=${encodeURIComponent(v.id)}&current_language_code=en`;
const ytURL = v => `https://www.youtube.com/watch?v=${v.id}`;
function copyText(text, done, fail) {
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done, fail));
  else fallbackCopy(text, done, fail);
}
function openTab(url) {   // returns false if the browser blocked it
  const w = window.open(url, "_blank");
  if (!w) return false;
  try { w.opener = null; } catch {}
  return true;
}
function launchClaude(v) {
  copyText(ytURL(v), () => toast("YouTube link copied"), () => {});
  const okClaude = openTab(openClaude(v));
  const okTranscript = openTab(transcriptURL(v));
  showClaudeHelp(v, okClaude && okTranscript);
}
function showClaudeHelp(v, opened) {
  const el = $("#claudeHelp"); if (!el || !location.hash.startsWith(`#/watch/${v.id}`)) return;
  el.innerHTML = `<div class="resbox"><h3>Explain with Claude</h3>
    <p class="sub">${opened ? "Opened Claude and the transcript site in new tabs." :
      "Your browser blocked a new tab; use the buttons below (and allow pop-ups for this site to open both at once next time)."}
      Copy the transcript there, then paste it at the end of the prompt in Claude and send.</p>
    <div class="ytlink"><input readonly value="${esc(ytURL(v))}" aria-label="YouTube link" id="ytLinkBox"><button class="pill" id="ytCopy">Copy link</button></div>
    <div class="links" style="margin-top:8px"><a href="${esc(transcriptURL(v))}" target="_blank" rel="noopener">Open the transcript ↗</a>
      <a href="https://youtubetotranscript.com/" target="_blank" rel="noopener">youtubetotranscript.com ↗</a>
      <a href="${esc(openClaude(v))}" target="_blank" rel="noopener">Open Claude with the prompt ↗</a>
      <a href="#" id="promptCopy2">Copy the prompt</a></div></div>`;
  $("#ytLinkBox").onclick = e => e.target.select();
  $("#ytCopy").onclick = () => copyText(ytURL(v), () => toast("YouTube link copied"), () => { $("#ytLinkBox").select(); toast("Press Ctrl/⌘+C to copy"); });
  $("#promptCopy2").onclick = e => { e.preventDefault(); openClaude(v, "copy"); };
}
function fallbackCopy(text, done, fail) {
  const t = document.createElement("textarea"); t.value = text; t.style.position = "fixed"; t.style.opacity = "0";
  document.body.appendChild(t); t.select();
  let ok = false; try { ok = document.execCommand("copy"); } catch {}
  t.remove(); ok ? done() : (fail ? fail() : toast("Couldn't copy"));
}
const ICON_CLAUDE = '<svg viewBox="0 0 24 24"><path d="M12 2l1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8zM19 15l.9 2.6 2.6.9-2.6.9L19 22l-.9-2.6-2.6-.9 2.6-.9z"/></svg>';

function channelsPage() {
  document.title = `Channels - ${SITE.name}`;
  const full = CH.filter(c => c.full).sort((a, b) => b.n - a.n), picks = CH.filter(c => !c.full).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  const li = c => `<a href="#/c/${c.i}">${av(c)}<div style="min-width:0"><div>${esc(c.name)}</div><div class="sub">${c.n} video${c.n === 1 ? "" : "s"}</div></div></a>`;
  view.innerHTML = `<div class="explore"><div class="pagehead"><h2>Channels</h2></div>
    <h3 class="sechead">Full channels</h3><p class="sub">Every regular upload (no Shorts or livestreams), minus a few clearly off-topic videos.</p>
    <div class="chlist">${full.map(li).join("")}</div>
    <h3 class="sechead">Hacker News picks from other channels</h3><p class="sub">Channels with one or more videos Hacker News recommended.</p>
    <div class="chlist">${picks.map(li).join("")}</div></div>`;
}
function channelPage(i) {
  const c = CH[i]; if (!c) return notFound();
  document.title = `${c.name} - ${SITE.name}`;
  const [, qs] = hashParts();
  const hasOrder = byChannel[i].some(v => v.ord != null || v.up);
  const tabs = [["", "Popular"], ...(hasOrder ? [["latest", "Latest"]] : []), ["shuffle", "Shuffled"], ...(byChannel[i].some(v => v.hn) ? [["hn", "★ HN picks"]] : [])];
  const order = qs.get("o") || "";
  const ytLink = c.url || `https://www.youtube.com/results?search_query=${encodeURIComponent(c.name)}&sp=EgIQAg%253D%253D`;
  view.innerHTML = `<div class="chhead">${av(c)}<div style="min-width:0">
      <h1>${esc(c.name)}</h1>
      <div class="sub">${c.n} video${c.n === 1 ? "" : "s"} here · ${c.full ? "full channel" : "Hacker News picks only"}</div>
      <div class="actions"><a class="pill" href="${esc(ytLink)}" target="_blank" rel="noopener">${c.url ? "Channel on YouTube ↗" : "Find on YouTube ↗"}</a>
        <button class="pill" id="chTv">▶ Play in TV mode</button></div>
    </div></div>
    <div class="chips">${tabs.map(([o, label]) => `<a class="chip${o === order ? " on" : ""}" href="#/c/${i}${o ? "?o=" + o : ""}">${label}</a>`).join("")}</div>
    <div class="grid" id="grid"></div>`;
  let list = byChannel[i].slice();
  if (order === "shuffle") shuffle(list);
  else if (order === "latest") list.sort((a, b) => (b.up || "").localeCompare(a.up || "") || (a.ord ?? 1e9) - (b.ord ?? 1e9));
  else if (order === "hn") list = list.filter(v => v.hn).sort(sorter("hn"));
  else list.sort(sorter(""));
  $("#chTv").onclick = () => tvOpen(list);
  infinite($("#grid"), pageOf(list));
}

function playlistsPage() {
  document.title = `Playlists - ${SITE.name}`;
  const sections = [["course", "Courses", "Complete university courses, lecture by lecture, as the university published them."],
    ["series", "Series", "Multi-part series, found from the video titles and played in the order the parts are numbered."],
    ["collection", "Collections", "Picked automatically: the most-recommended videos in each area."]];
  const courses = PL.filter(p => p.kind === "course"), groups = new Map();
  for (const p of courses) { const k = p.by || "Other"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
  const order = [...groups].sort((a, b) => b[1].length - a[1].length);
  view.innerHTML = `<div class="explore"><div class="pagehead"><h2>Playlists</h2>
      ${courses.length ? `<p class="sub">${courses.length} complete courses from ${groups.size} publishers, plus series and collections.</p>` : ""}</div>
    ${courses.length ? `<div class="catwrap">${order.map(([k, ps]) => `<a class="chip" href="#pl-${encodeURIComponent(k)}" data-jump="pl-${esc(k)}">${esc(k)} · ${ps.length}</a>`).join("")}</div>` : ""}
    ${sections.map(([kind, title, blurb]) => {
      if (kind === "course") return order.map(([k, ps]) => `<h3 class="sechead" id="pl-${esc(k)}">${esc(k)}: courses</h3>
        <p class="sub">${ps.length} complete course${ps.length === 1 ? "" : "s"}, lecture by lecture, as ${esc(k)} published them.</p>
        <div class="pgrid">${ps.map(plCard).join("")}</div>`).join("");
      const ps = PL.filter(p => p.kind === kind);
      return ps.length ? `<h3 class="sechead">${title}</h3><p class="sub">${blurb}</p><div class="pgrid">${ps.map(plCard).join("")}</div>` : ""; }).join("")}</div>`;
  view.querySelectorAll("[data-jump]").forEach(a => a.onclick = e => { e.preventDefault(); document.getElementById(a.dataset.jump)?.scrollIntoView({ behavior: "smooth" }); });
}
const plMinutes = p => Math.round(p.ids.reduce((s, id) => s + (byId.get(id)?.dur || 0), 0) / 60);
const plCard = p => { const m = plMinutes(p);
  return `<a class="plcard" href="#/p/${p.slug}">
    <div class="mosaic">${p.ids.slice(0, 4).map(id => `<img loading="lazy" src="${thumbSrc(id)}" data-vid="${id}" alt="">`).join("")}
      <span class="plcount">${p.ids.length} videos${m ? " · " + hours(m) : ""}</span></div>
    <h3 class="vt">${esc(p.title)}</h3><p class="sub" style="margin:0">${esc(p.intro)}</p></a>`; };
function playlistPage(slug) {
  const p = PL.find(x => x.slug === slug); if (!p) return notFound();
  const vids = p.ids.map(id => byId.get(id)).filter(Boolean);
  document.title = `${p.title} - ${SITE.name}`;
  const m = plMinutes(p);
  view.innerHTML = `<div class="plpage">
    <div class="plhead">
      <div class="mosaic">${vids.slice(0, 4).map(v => `<img src="${thumbSrc(v.id)}" data-vid="${v.id}" alt="">`).join("")}</div>
      <div class="plinfo">
        <a class="crumb" href="#/playlists">Playlists</a>
        <h2>${esc(p.title)}</h2>
        <div class="sub">${{ series: "Series", course: "Course", collection: "Collection" }[p.kind]} · ${vids.length} ${p.kind === "course" ? "lectures" : "videos"}${m ? " · " + hours(m) : ""}</div>
        <p class="intro">${esc(p.intro)}</p>
        <div class="filterbar"><a class="pill primary" href="#/watch/${vids[0].id}?list=${p.slug}">▶ Play</a>
          <button class="pill" id="plTv">TV mode</button>${p.yt ? `<a class="pill" href="${esc(p.yt)}" target="_blank" rel="noopener">Playlist on YouTube ↗</a>` : playAll()}</div>
      </div>
    </div>
    <ol class="plrows">${vids.map((v, i) => `<li><span class="num">${i + 1}</span>
      <a class="srow" href="#/watch/${v.id}?list=${p.slug}">${thumb(v)}<div style="min-width:0">
        <h3 class="vt">${esc(v.title)}</h3><div class="sub">${esc(CH[v.ch].name)}${metaLine(v) ? " · " + esc(metaLine(v)) : ""}</div>
        ${v.hn ? `<p class="plnote">${esc(v.hn.s)}</p>` : ""}</div></a></li>`).join("")}</ol>
  </div>`;
  wirePlayAll(p.ids);
  $("#plTv").onclick = () => tvOpen(vids);
}

function savedPage(path, title, ids, empty, extra = "") {
  document.title = `${title} - ${SITE.name}`;
  const vids = ids.slice().reverse().map(id => byId.get(id)).filter(Boolean);
  view.innerHTML = `<div class="pagehead"><h2>${title}</h2>${extra}</div>
    ${vids.length ? `<div class="filterbar">${playAll()}<button class="pill" id="savedTv">TV mode</button></div><div class="grid">${vids.map(v => card(v)).join("")}</div>`
      : `<div class="status">${empty}</div>`}`;
  if (vids.length) { wirePlayAll(); $("#savedTv").onclick = () => tvOpen(vids); }
}
const liked = () => savedPage("liked", "Liked videos", likes, "Videos you like will show up here, and shape your Home feed.");
const later = () => savedPage("later", "Watch later", watchLater, "Save videos to watch later with the clock button on a thumbnail or on a video's page.");
function historyPage() {
  savedPage("history", "History", seen, "Videos you open will show up here.",
    seen.length ? `<p class="sub">Videos you've opened are kept out of your Home feed.</p><div class="filterbar"><button class="pill" id="clear-history">Clear all watch history</button></div>` : "");
  const btn = $("#clear-history");
  if (btn) btn.onclick = () => { seen = []; store.set("seen", seen); homeState = null; historyPage(); toast("History cleared"); };
}

// ---------- search ----------
function tokenize(q) { return q.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").split(/[^\p{L}\p{N}+#^]+/u).filter(Boolean); }
const fold = s => (s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
let searchIndex = null;
function buildIndex() {
  searchIndex = V.map(v => ({
    title: fold(v.title), ch: fold(CH[v.ch].name),
    tags: fold(v.hn ? [v.hn.pt, ...(v.hn.tg || [])].join(" | ") : ""),
    body: fold(v.hn ? v.hn.s + " " + v.hn.w : ""),
    topics: fold(v.tp.map(t => TOP[t].name).join(" | ")),
  }));
}
function search(q) {
  $("#q").value = q;
  if (!searchIndex) buildIndex();
  const terms = tokenize(q), p = filterParams();
  document.title = `${q} - ${SITE.name}`;
  const hits = [];
  const res = terms.map(t => new RegExp("(^|[^\\p{L}\\p{N}])" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u"));
  if (terms.length) V.forEach((v, i) => {
    const ix = searchIndex[i]; let score = 0, via = null;
    for (const re of res) {
      let s = 0;
      if (re.test(ix.title)) s += 6;
      if (re.test(ix.tags)) s += 3;
      if (re.test(ix.ch)) s += 2;
      if (re.test(ix.topics)) { s += 2; if (!re.test(ix.title)) via = v.tp.map(x => TOP[x].name).find(n => re.test(fold(n))); }
      if (re.test(ix.body)) s += 1;
      if (!s) return;
      score += s;
    }
    if (passes(v, p)) hits.push([v, score + pop(v) * 0.15, via ? `Topic match · ${via}` : null]);
  });
  if (p.sort) { const srt = sorter(p.sort); hits.sort((a, b) => srt(a[0], b[0])); } else hits.sort((a, b) => b[1] - a[1]);
  view.innerHTML = filterBar(`search/${encodeURIComponent(q)}`, p)
    + `<div class="note">${hits.length.toLocaleString("en-US")} result${hits.length === 1 ? "" : "s"} for “${esc(q)}”</div><div class="results" id="results"></div>`;
  wireFilterBar();
  infinite($("#results"), pageOf(hits.map(h => [h[0], h[2]])), { row: true, emptyText: `No videos match “${esc(q)}”. Try fewer or simpler words.` });
}

// ---------- watch page ----------
let ytReady = null, player = null, upNext = [], currentList = null;
function loadYT() {
  if (!ytReady) ytReady = new Promise((res, rej) => {
    window.onYouTubeIframeAPIReady = res;
    const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => rej(new Error("Couldn't load YouTube's player (are you offline?)"));
    document.head.append(s);
  });
  return ytReady;
}
const ytVars = extra => ({ rel: 0, playsinline: 1, modestbranding: 1, ...(location.protocol.startsWith("http") ? { origin: location.origin } : {}), ...extra });
const YT_ERR = { 2: "This video id isn't valid.", 5: "This video can't play in an HTML5 player.", 100: "This video was removed or made private.",
  101: "The uploader doesn't allow this video to play on other sites.", 150: "The uploader doesn't allow this video to play on other sites.",
  153: "YouTube refused to play it here because the page has no web address. Open the site through the Start script (see the banner on Home)." };
function relatedFor(v) {
  const out = [], used = new Set([v.id]);
  const push = x => { if (x && !used.has(x.id)) { used.add(x.id); out.push(x); } };
  const tps = new Set(v.tp), seenSet = new Set(seen), best = [];   // best: the top 16 [score, video], kept sorted
  for (const x of V) {
    if (x.id === v.id) continue;
    let s = 0; for (const t of x.tp) if (tps.has(t)) s += 1;
    s = s / Math.sqrt(1 + x.tp.length) * 2;
    if (x.ch === v.ch) s += 0.8;
    s += pop(x) * 0.12 + Math.random() * 0.9;
    if (seenSet.has(x.id)) s -= 1.5;
    if (best.length < 16 || s > best[best.length - 1][0]) {
      let j = best.length; best.push([s, x]);
      while (j > 0 && best[j - 1][0] < s) { best[j] = best[j - 1]; j--; }
      best[j] = [s, x]; if (best.length > 16) best.pop();
    }
  }
  for (const [, x] of best) push(x);
  for (const x of feedPicks(12, new Set(used))) { if (out.length >= 20) break; push(x); }
  return out.slice(0, 20);
}
function watch(id) {
  const v = byId.get(id); if (!v) return notFound();
  const [, qs] = hashParts();
  const listSlug = qs.get("list");
  const pl = listSlug ? PL.find(p => p.slug === listSlug) : null;
  const ser = inSeries.get(id);
  currentList = pl || (ser ? ser[0] : null);
  const c = CH[v.ch], h = v.hn;
  document.title = `${v.title} - ${SITE.name}`;
  markSeen(v.id);
  // Up next: the next part of the playlist/series first, then related videos.
  upNext = [];
  let seriesNext = null;
  if (currentList) { const i = currentList.ids.indexOf(id); const nx = byId.get(currentList.ids[i + 1]); if (nx) seriesNext = nx; }
  const rel = relatedFor(v);
  upNext = seriesNext ? [seriesNext, ...rel.filter(x => x.id !== seriesNext.id)] : rel;
  const top = [views(v.views), v.dur ? dur(v.dur) : "", v.up ? ago(v.up) : "", h ? h.ct : "", h && h.lv !== "general" ? h.lv : "", h && h.sl !== "evergreen" ? h.sl : ""].filter(Boolean);
  const tpLinks = v.tp.map(t => `<a class="tag cat" href="#/t/${TOP[t].id}">${esc(TOP[t].name)}</a>`).join("");
  const tags = h ? (h.tg || []).map(t => `<a class="tag" href="#/search/${encodeURIComponent(t)}">#${esc(t.replace(/\s+/g, ""))}</a>`).join("") : "";
  const listInfo = currentList ? `<div class="sub" style="margin-top:4px">${{ series: "Part", course: "Lecture" }[currentList.kind] || "Video"} ${currentList.ids.indexOf(id) + 1} of ${currentList.ids.length} in
      <a href="#/p/${currentList.slug}" style="text-decoration:underline">${esc(currentList.title)}</a></div>` : "";
  view.innerHTML = `<div class="watch">
    <div class="primary">
      <div class="player" id="player">${location.protocol === "file:" ? `<div class="perr"><div>${YT_ERR[153]}<br><br>
          <a href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener">Watch on YouTube ↗</a></div></div>`
        : `<button class="poster" id="poster" aria-label="Play ${esc(v.title)}">
             <img src="${thumbSrc(v.id)}" data-vid="${v.id}" alt="">
             <span class="play"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span></button>`}</div>
      <h1>${esc(v.title)}</h1>
      <div class="owner">
        <div class="who">${av(c)}<div style="min-width:0"><a href="#/c/${c.i}"><b>${esc(c.name)}</b></a>
          <span class="sub">${h ? esc(h.h && h.h.r ? `${h.h.r} HN recommender${h.h.r === 1 ? "" : "s"} · recommended in ${h.h.rm} month${h.h.rm === 1 ? "" : "s"}, ${h.h.fy}–${h.h.ly}` : `Cited ${h.h.m}× on HN, ${h.h.fy}–${h.h.ly}`)
            : `${c.n} video${c.n === 1 ? "" : "s"} here`}</span></div></div>
        <div class="actions">
          <div class="seg">
            <button id="like" class="${likes.includes(v.id) ? "on" : ""}" aria-label="Like" title="Like (L)">${ICON_LIKE}<span>Like</span></button>
            <button id="dislike" class="${dislikes.includes(v.id) ? "on" : ""}" aria-label="Dislike" title="Show fewer like this">${ICON_DISLIKE}</button>
          </div>
          <button class="pill" id="save-later" title="Watch later (W)">${watchLater.includes(v.id) ? CHECK + "Saved" : CLOCK + "Watch later"}</button>
          <a class="pill claude" id="askClaude" href="https://claude.ai/new" target="_blank" rel="noopener"
             title="Copies the YouTube link, opens the transcript site and a Claude chat with a prompt to explain this video from the very basics, then what comes next (E)">${ICON_CLAUDE}Explain with Claude</a>
          <button class="pill icon" id="copyPrompt" title="Copy the prompt instead" aria-label="Copy the Claude prompt"><svg viewBox="0 0 24 24"><path d="M16 1H4a2 2 0 0 0-2 2v14h2V3h12zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11z"/></svg></button>
          <button class="pill" id="nextBtn" title="Shift+N">Next ⏭</button>
          <label class="pill" title="Play the next video when this one ends"><input type="checkbox" id="autoNext" ${autoplayNext ? "checked" : ""}> Autoplay</label>
          ${speedSelect()}
          <a class="pill" href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24"><path d="M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/></svg>YouTube</a>
        </div>
      </div>
      ${listInfo}
      <div class="desc">
        ${top.length ? `<div class="top-line">${top.map(esc).join(" · ")}</div>` : ""}
        ${h ? `<p>${esc(h.s)}</p><p class="why">${esc(h.w)}</p>
          ${h.q && h.q.text ? `<blockquote>“${esc(h.q.text)}” <a href="https://news.ycombinator.com/item?id=${h.q.hn_comment_id}" target="_blank" rel="noopener">HN, ${esc(h.q.year)}</a></blockquote>` : ""}`
          : `<p class="why">${c.full ? `From the full ${esc(c.name)} archive. Hacker News hasn't labelled this one, so there's no summary.` : ""}
             Open it on YouTube for the uploader's description.</p>`}
        <div class="tags">${tpLinks}${tags}</div>
      </div>
      <div id="claudeHelp"></div>
      <div id="warmupBox"></div>
      <div id="prereqBox"></div>
      <div id="rememberBox"></div>
      <div id="contextBox"></div>
      <div id="researchBox"></div>
      <div id="usesBox"></div>
      ${h && h.cm && h.cm.length ? `<div class="comments"><h2>${h.cm.length} comment${h.cm.length === 1 ? "" : "s"} from Hacker News</h2>
        ${h.cm.map(m => `<div class="cmt"><div class="body" style="min-width:0">
          <div class="meta"><b>@${esc(m.author)}</b>${esc(String(m.ym).slice(0, 4))} · in “${esc(m.story)}”</div>
          <p>${commentHTML(m.text)}</p>
          <div class="foot"><span class="stance ${m.stance}">${STANCE[m.stance] || ""}</span>
            <a href="https://news.ycombinator.com/item?id=${m.id}" target="_blank" rel="noopener">View on HN</a></div>
        </div></div>`).join("")}
        ${h.h && h.h.m > h.cm.length ? `<p class="sub">Showing ${h.cm.length} of ${h.h.m} mentions.</p>` : ""}</div>` : ""}
    </div>
    <div class="secondary">
      <div class="upnext-h"><h3>${seriesNext ? "Next in " + esc(currentList.title) : "Up next"}</h3></div>
      ${upNext.map((x, i) => nextHTML(x, i === 0 && seriesNext ? "series-next" : "")).join("")}
    </div></div>`;
  $("#like").onclick = () => vote(v.id, likes, dislikes, "#like", "#dislike");
  $("#dislike").onclick = () => vote(v.id, dislikes, likes, "#dislike", "#like");
  $("#save-later").onclick = () => { $("#save-later").innerHTML = toggleLater(v.id) ? CHECK + "Saved" : CLOCK + "Watch later"; };
  $("#nextBtn").onclick = playNext;
  $("#autoNext").onchange = e => { autoplayNext = e.target.checked; store.set("autoplayNext", autoplayNext); };
  view.querySelector(".speed-sel").onchange = e => { const got = setSpeed(+e.target.value, player); if (player && got !== +e.target.value) toast(`This video goes up to ${fmtRate(got)}`); };
  const poster = $("#poster");
  const start = () => {
    $("#player").innerHTML = `<div id="ytplayer"></div>`;
    loadYT().then(() => {
      if (!location.hash.startsWith(`#/watch/${id}`)) return;
      player = new YT.Player("ytplayer", {
        host: "https://www.youtube-nocookie.com", videoId: id, playerVars: ytVars({ autoplay: 1 }),
        events: {
          onReady: e => applySpeed(e.target),
          onPlaybackRateChange: e => {   // the speed was changed in YouTube's own menu: remember it here too
            if (e.data && e.data !== speed) { speed = e.data; store.set("speed", speed); document.querySelectorAll(".speed-sel").forEach(s => { s.value = String(speed); }); } },
          onStateChange: e => { if (e.data === YT.PlayerState.PLAYING) applySpeed(e.target);
            if (e.data === YT.PlayerState.ENDED && autoplayNext) playNext(); },
          onError: e => { $("#player").insertAdjacentHTML("beforeend", `<div class="perr" style="background:#000"><div>${esc(YT_ERR[e.data] || "YouTube couldn't play this video here.")}<br><br>
            <a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">Watch on YouTube ↗</a></div></div>`); },
        },
      });
    }).catch(err => { $("#player").innerHTML = `<div class="perr"><div>${esc(err.message)}<br><br><a href="https://www.youtube.com/watch?v=${id}" target="_blank" rel="noopener">Watch on YouTube ↗</a></div></div>`; });
  };
  const ask = $("#askClaude");   // the prompt is built at click time, from whatever context has loaded by then
  ask.onclick = e => { e.preventDefault(); launchClaude(v); };
  ask.oncontextmenu = () => { ask.href = openClaude(v); };
  $("#copyPrompt").onclick = () => openClaude(v, "copy");
  fillPrereqs(v);
  fillRemember(v);
  fillWarmup(v);
  fillContext(v);
  fillResearch(v);
  fillUses("#usesBox", v.tp.map(t => TOP[t].id), 3);
  if (poster) { poster.onclick = start; if (autoplayOpen || autoStartNext) start(); }
  autoStartNext = false;
  window.scrollTo(0, 0);
  cleanup = () => { try { player && player.destroy(); } catch {} player = null; };
}
let autoStartNext = false;
function playNext() {
  const v = upNext[0] || randomVideo();
  if (!v) return;
  autoStartNext = true;
  const listQ = currentList && currentList.ids.includes(v.id) ? `?list=${currentList.slug}` : "";
  location.hash = `#/watch/${v.id}${listQ}`;
}
const ICON_LIKE = '<svg viewBox="0 0 24 24"><path d="M18.77 11h-4.23l1.52-4.94C16.38 5.03 15.54 4 14.38 4c-.58 0-1.14.24-1.52.65L7 11H3v10h14.43c1.06 0 1.98-.67 2.19-1.61l1.34-6c.27-1.24-.78-2.39-2.19-2.39zM7 20H4v-8h3v8z"/></svg>';
const ICON_DISLIKE = '<svg viewBox="0 0 24 24"><path d="M17 4h-1H6.57c-1.07 0-1.98.67-2.19 1.61l-1.34 6C2.77 12.85 3.82 14 5.23 14h4.23l-1.52 4.94C7.62 19.97 8.46 21 9.62 21c.58 0 1.14-.24 1.52-.65L17 14h4V4h-4zm-6.6 15.67c-.19.21-.48.33-.78.33-.26 0-.5-.11-.63-.3-.07-.1-.15-.26-.09-.47l1.52-4.94.4-1.29H5.23c-.41 0-.8-.17-1.03-.46-.12-.15-.25-.4-.18-.72l1.34-6c.1-.47.61-.82 1.21-.82H16v8.61l-5.6 6.06zM20 13h-3V5h3v8z"/></svg>';
function vote(id, list, other, me, them) {
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1); else { list.push(id); const j = other.indexOf(id); if (j >= 0) other.splice(j, 1); }
  store.set("likes", likes); store.set("dislikes", dislikes); homeState = null;
  $(me).classList.toggle("on", list.includes(id)); $(them).classList.remove("on");
}
function toggleLater(id) {
  watchLater = watchLater.includes(id) ? watchLater.filter(x => x !== id) : watchLater.concat(id);
  store.set("later", watchLater);
  return watchLater.includes(id);
}
function markSeen(id) {
  seen = seen.filter(x => x !== id).concat(id).slice(-500);
  store.set("seen", seen);
}

// ---------- remember: recall cards, notes, "could you explain it?", path progress ----------
// All of it lives in this browser, under the same per-site keys as likes and history.
let cards = store.get("cards", []);          // [{id, v, q, a, s, d, due, n, lapses}]
let notes = store.get("notes", {});          // videoId -> {t, at: [[sec, label]], u}
let known = store.get("known", {});          // topicId -> time marked known
let selfcheck = store.get("selfcheck", {});  // videoId -> 0 lost, 1 partly, 2 could explain it
let goal = store.get("goal", null);          // topic id you're working towards
const myGoal = () => goal;                    // pathPage has its own local "goal", so it reads and writes through these
function setGoal(id) { goal = id; store.set("goal", goal); homeState = null; }
let rlog = store.get("rlog", []);            // review log: [time, cardId, grade, channel], newest last, capped
let backup = store.get("backup", { at: 0, changes: 0 });
function touch(n = 1) {   // count changes since the last export, and ask the browser not to evict this site's storage
  backup.changes += n; store.set("backup", backup);
  try { if (navigator.storage && navigator.storage.persist && !touch.asked) { touch.asked = true; navigator.storage.persist(); } } catch {}
}
const DAY = 864e5;
const saveCards = () => store.set("cards", cards);
const dueCards = () => { const now = Date.now(); return cards.filter(c => c.due <= now).sort((a, b) => a.due - b.due); };
// FSRS-style forgetting curve R(t) = (1 + t/(9S))^-1, so recall is 90% after S days: the next review is due then.
function schedule(c, g) {   // g: 1 again, 2 hard, 3 good, 4 easy
  const first = !c.n;
  if (first) c.s = [0, 0.5, 1.5, 3, 6][g];
  else if (g === 1) { c.s = Math.max(0.5, c.s * 0.4); c.lapses = (c.lapses || 0) + 1; }
  else c.s = c.s * [0, 0, 1.2, 1.5 + (11 - c.d) * 0.1, 2.2 + (11 - c.d) * 0.15][g];
  c.d = Math.min(10, Math.max(1, c.d + [0, 1.5, 0.5, -0.1, -0.8][g]));
  c.s = Math.min(c.s, 3650); c.n = (c.n || 0) + 1;
  c.due = Date.now() + (g === 1 ? 10 * 60e3 : c.s * DAY);
}
const fmtDays = s => s < 1 ? "later today" : s < 1.5 ? "tomorrow" : s < 45 ? `in ${Math.round(s)} days` : s < 600 ? `in ${Math.round(s / 30)} months` : `in ${(s / 365).toFixed(1)} years`;
const fmtT = sec => { sec = Math.floor(sec); const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0"); };
function updateReviewBadge() {
  const a = document.querySelector('.side a[data-nav="#/review"] span'); if (!a) return;
  const n = dueCards().length; a.textContent = n ? `Review (${n})` : "Review";
}
function dueBanner() {
  const n = dueCards().length;
  return n ? `<a class="duebanner" href="#/review"><b>${n} recall card${n === 1 ? "" : "s"} due</b><span>About ${Math.max(1, Math.round(n * 0.4))} min. Reviewing now keeps what you watched.</span></a>` : "";
}
function fillRemember(v) {
  const el = $("#rememberBox"); if (!el) return;
  const nt = notes[v.id] || { t: "", at: [] }, mine = cards.filter(c => c.v === v.id), sc = selfcheck[v.id];
  el.innerHTML = `<div class="resbox remember"><h3>Remember this</h3>
    <div class="sub">Could you explain the main idea to someone, without the video?</div>
    <div class="row sc">${["Not yet", "Partly", "Yes"].map((l, i) => `<button class="pill${sc === i ? " on" : ""}" data-sc="${i}">${l}</button>`).join("")}</div>
    ${sc === 0 ? `<div class="sub">Try another explanation of the same idea: ${v.tp.length ? `<a href="#/t/${TOP[v.tp[0]].id}">more on ${esc(TOP[v.tp[0]].name)}</a>` : "see Up next"}.</div>` : ""}
    <label class="sub" for="noteText">Your notes (kept in this browser)</label>
    <textarea id="noteText" rows="3" placeholder="The key idea in your own words…">${esc(nt.t)}</textarea>
    <div class="row"><button class="pill" id="explainBack" title="Write the idea in your own words above, then let Claude find the gaps">Check my explanation with Claude ↗</button></div>
    <div class="row"><button class="pill" id="addStamp">+ Timestamp</button>${nt.at.map(([s, l], i) =>
      `<button class="chip stamp" data-sec="${s}" title="Jump to ${fmtT(s)}">${fmtT(s)}${l ? " " + esc(l) : ""}</button><button class="x" data-rm="${i}" aria-label="Remove timestamp">×</button>`).join("")}</div>
    <details${mine.length ? "" : " open"}><summary>Make a recall card${mine.length ? ` (${mine.length} for this video)` : ""}</summary>
      <input id="cardQ" class="inp" maxlength="300" placeholder="Question, e.g. Why do rotations have no real eigenvectors?">
      <textarea id="cardA" rows="2" maxlength="1000" placeholder="Answer, in your words"></textarea>
      <button class="pill" id="addCard">Add card</button>
      <div class="claudecards"><div class="sub"><b>Or let Claude draft them.</b> It writes five cards that test understanding; you paste its reply here and keep the ones you like.
        Paste the transcript under the prompt for better questions.</div>
        <div class="row"><button class="pill" id="cardsClaude">Draft cards with Claude ↗</button><button class="pill" id="cardsCopy">Copy the prompt</button></div>
        <textarea id="cardsPaste" rows="3" placeholder="Paste Claude's reply here (lines like  Q: … || A: …)"></textarea>
        <div class="row"><button class="pill" id="cardsImport">Add these cards</button><span class="sub" id="cardsFound"></span></div></div>
      <div class="sub">Cards come back on the <a href="#/review">Review</a> page, at widening gaps: a few half-minute reviews keep an idea for years.</div>
      ${mine.map(c => `<div class="mycard"><b>${esc(c.q)}</b><span class="sub">next ${c.n ? fmtDays((c.due - Date.now()) / DAY) : "review: today"}</span></div>`).join("")}
    </details></div>`;
  const ta = $("#noteText");
  const saveNote = () => { const t = ta.value.slice(0, 20000);
    if (t || nt.at.length) notes[v.id] = { t, at: nt.at, u: Date.now() }; else delete notes[v.id];
    store.set("notes", notes); };
  let timer = null;
  ta.oninput = () => { clearTimeout(timer); timer = setTimeout(saveNote, 400); };
  ta.onblur = () => { clearTimeout(timer); saveNote(); };
  el.querySelectorAll("[data-sc]").forEach(b => b.onclick = () => {
    const i = +b.dataset.sc; if (selfcheck[v.id] === i) delete selfcheck[v.id]; else selfcheck[v.id] = i;
    store.set("selfcheck", selfcheck); homeState = null; feedCache = null; fillRemember(v); });
  $("#addStamp").onclick = () => {
    let t = null; try { t = player && player.getCurrentTime ? player.getCurrentTime() : null; } catch {}
    if (t == null) return toast("Start the video first");
    nt.at = nt.at.concat([[Math.floor(t), ""]]).sort((a, b) => a[0] - b[0]); saveNote(); fillRemember(v); toast("Timestamp " + fmtT(t));
  };
  el.querySelectorAll(".stamp").forEach(b => b.onclick = () => {
    try { if (player && player.seekTo) { player.seekTo(+b.dataset.sec, true); return; } } catch {}
    toast("Start the video first"); });
  el.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { nt.at.splice(+b.dataset.rm, 1); saveNote(); fillRemember(v); });
  $("#explainBack").onclick = () => {
    const mine = ta.value.trim(); saveNote();
    if (mine.length < 40) { ta.focus(); return toast("First write the main idea in your notes, in your own words (a few sentences)"); }
    const q = explainPrompt(v, mine), det = el.querySelector("details"); if (det) det.open = true;
    const go = () => toast("Paste Claude's reply into “Paste Claude's reply” below: its gap cards and grade are added");
    if (q.length > 6000 || !openTab(claudeURL(q))) copyText(q, () => toast("Prompt copied — paste it into Claude, then paste the reply below"), () => toast("Couldn't copy"));
    else go();
  };
  const pasted = () => parseCards($("#cardsPaste").value);
  $("#cardsPaste").oninput = () => { const n = pasted().length; $("#cardsFound").textContent = n ? `${n} card${n === 1 ? "" : "s"} found` : ""; };
  $("#cardsClaude").onclick = () => { if (!openTab(claudeURL(cardsPrompt(v)))) copyText(cardsPrompt(v), () => toast("Pop-up blocked: prompt copied, paste it into Claude"), () => {}); };
  $("#cardsCopy").onclick = () => copyText(cardsPrompt(v), () => toast("Prompt copied — paste it into Claude"), () => toast("Couldn't copy"));
  $("#cardsImport").onclick = () => {
    const got = pasted(); if (!got.length) return toast("No cards found. Each needs a Q: and an A:");
    const have = new Set(cards.filter(c => c.v === v.id).map(c => c.q));
    let added = 0;
    for (const { q, a } of got) if (!have.has(q)) { have.add(q); added++;
      cards.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), v: v.id, q, a, s: 0, d: 5, due: Date.now(), n: 0, lapses: 0, t: Date.now() }); }
    if (added) touch(added);
    const gm = $("#cardsPaste").value.match(/\bgrade\s*[:=]\s*([012])\b/i);   // from "Explain it back"
    if (gm) { selfcheck[v.id] = +gm[1]; store.set("selfcheck", selfcheck); feedCache = null; }
    saveCards(); updateReviewBadge(); homeState = null; toast(`${added} card${added === 1 ? "" : "s"} added`); fillRemember(v);
  };
  $("#addCard").onclick = () => {
    const q = $("#cardQ").value.trim(), a = $("#cardA").value.trim();
    if (!q) return toast("Write a question first");
    cards.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), v: v.id, q, a, s: 0, d: 5, due: Date.now(), n: 0, lapses: 0, t: Date.now() });
    saveCards(); touch(); updateReviewBadge(); homeState = null; toast("Card added"); fillRemember(v);
  };
}
function gradeCard(c, g) {
  const ok = c.n > 0;   // first sight isn't a recall test
  schedule(c, g); saveCards(); homeState = null; updateReviewBadge(); touch();
  if (ok) { const v = byId.get(c.v); rlog.push([Date.now(), c.id, g, v ? v.ch : -1]); if (rlog.length > 5000) rlog = rlog.slice(-5000); store.set("rlog", rlog); }
}
function stickiness() {   // channel -> share of reviews you recalled (Good/Easy), only with enough reviews to mean something
  const m = new Map();
  for (const [, , g, ch] of rlog) { if (ch < 0) continue; const e = m.get(ch) || { n: 0, ok: 0 }; e.n++; if (g >= 3) e.ok++; m.set(ch, e); }
  const all = rlog.filter(r => r[3] >= 0), base = all.length ? all.filter(r => r[2] >= 3).length / all.length : 0;
  const out = new Map(); for (const [ch, e] of m) if (e.n >= 6) out.set(ch, { rate: e.ok / e.n, n: e.n, base });
  return out;
}
function cardsPrompt(v) {
  const c = CH[v.ch], own = v.tp.map(t => TOP[t].name);
  return [`I just watched this video on ${SITE.name} and want to remember it with spaced repetition.`, "",
    `Video: "${v.title}"`, `Channel: ${c.name}`, `Link: https://www.youtube.com/watch?v=${v.id}`,
    ...(own.length ? [`Subject: ${own.join("; ")} (${SID === "math" ? "mathematics" : "physics"})`] : []), "",
    "Write 5 recall cards that test understanding, not trivia: why something is true, how ideas connect, what would change if an assumption changed, one small worked example.",
    "Answers under 40 words, in plain words first, then notation if needed. No card should be answerable from the question alone.",
    "If you can't see the transcript, base the cards on what this video is very likely to cover, and add one line saying so before the cards.",
    "", "Write each card on its own line, exactly like this, and nothing else after the cards:",
    "Q: <question> || A: <answer>", "", "Transcript (if I've pasted it below, use it over your guesses):", ""].join("\n");
}
function parseCards(text) {   // "Q: … || A: …" on one line, or "Q: …" then "A: …" on the next; markdown bold and numbering tolerated
  const out = [], clean = s => s.replace(/\*\*/g, "").replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim();
  let q = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = clean(raw); if (!line) continue;
    const one = line.match(/^Q\s*[:.]\s*(.+?)\s*(?:\|\||\s[|–—]\s)\s*A\s*[:.]\s*(.+)$/i);
    if (one) { out.push({ q: one[1].slice(0, 300), a: one[2].slice(0, 1000) }); q = null; continue; }
    const mq = line.match(/^(?:Q|Question)\s*\d*\s*[:.]\s*(.+)$/i), ma = line.match(/^(?:A|Answer)\s*\d*\s*[:.]\s*(.+)$/i);
    if (mq) q = mq[1]; else if (ma && q) { out.push({ q: q.slice(0, 300), a: ma[1].slice(0, 1000) }); q = null; }
  }
  return out;
}
function fillWarmup(v, done = 0) {   // due cards on this video's topics, answered here before watching: retrieval primes new learning
  const el = $("#warmupBox"); if (!el) return;
  const tps = new Set(v.tp), due = dueCards().filter(c => c.n > 0 && (c.v === v.id || (byId.get(c.v) || { tp: [] }).tp.some(t => tps.has(t))));
  const c = done < 3 ? due[0] : null;
  if (!c) { el.innerHTML = done ? `<div class="resbox warm"><h3>Warm-up done</h3><p class="sub">${done} card${done === 1 ? "" : "s"} reviewed. Recalling first makes what follows stick better.</p></div>` : ""; return; }
  const src = byId.get(c.v);
  el.innerHTML = `<div class="resbox warm"><h3>Warm-up: ${Math.min(due.length, 3 - done)} card${Math.min(due.length, 3 - done) === 1 ? "" : "s"} due on this topic</h3>
    <div class="q">${esc(c.q)}</div><div class="a" id="wAns" hidden>${esc(c.a)}${src && src.id !== v.id ? `<div class="sub">From ${esc(src.title)}</div>` : ""}</div>
    <div class="row" id="wShow"><button class="pill">Show answer</button><button class="x" id="wSkip">Skip warm-up</button></div>
    <div class="row" id="wGrades" hidden>${[["Again", 1], ["Hard", 2], ["Good", 3], ["Easy", 4]].map(([l, g]) => `<button class="pill" data-wg="${g}">${l}</button>`).join("")}</div></div>`;
  $("#wShow .pill").onclick = () => { $("#wAns").hidden = false; $("#wGrades").hidden = false; $("#wShow").hidden = true; };
  $("#wSkip").onclick = () => { el.innerHTML = ""; };
  el.querySelectorAll("[data-wg]").forEach(b => b.onclick = () => { gradeCard(c, +b.dataset.wg); fillWarmup(v, done + 1); });
}
function explainPrompt(v, mine) {
  const c = CH[v.ch], own = v.tp.map(t => TOP[t].name);
  return [`I watched "${v.title}" (${c.name}, https://www.youtube.com/watch?v=${v.id})${own.length ? `, on ${own.join("; ")}` : ""}.`,
    "Here is my explanation of its main idea, in my own words, without looking back at the video:", "", "<<<", mine.slice(0, 4000), ">>>", "",
    "Be a strict, kind examiner:",
    "1. Say what I got right, briefly.",
    "2. List every gap, vague step or misconception, precisely, with the correct version in one or two sentences each.",
    "3. Give me one short question that would show whether I really understand it, with its answer.",
    "4. On its own line write  Grade: 0  (I couldn't explain it yet),  Grade: 1  (partly) or  Grade: 2  (I could teach it).",
    "5. Finally, one recall card per gap, each on its own line exactly like this:  Q: <question> || A: <answer under 40 words>",
    "", "If you can't see the video, judge against the standard understanding of this topic, and say so."].join("\n");
}
function reviewPage() {
  try { cleanup(); } catch {} cleanup = () => {};   // re-rendered after each grade: drop the previous key listener first
  document.title = `Review - ${SITE.name}`;
  const due = dueCards(), c = due[0];
  const nudge = backupNudge();
  const total = cards.length, next = cards.filter(x => x.due > Date.now()).sort((a, b) => a.due - b.due)[0];
  if (!c) {
    view.innerHTML = `<div class="explore review"><div class="pagehead"><h2>Review</h2>
      <p class="sub">${total ? `Nothing due. ${total} card${total === 1 ? "" : "s"} in total; the next comes back ${fmtDays((next.due - Date.now()) / DAY)}.`
        : `No cards yet. On any video page, open <b>Remember this</b> and write a question you want to be able to answer later.`}</p></div>
      <div class="resbox"><h3>Why review?</h3><p class="sub">Watching makes an idea feel familiar; answering from memory is what makes it stay.
      With reviews at widening gaps (about 3 days, a week, three weeks, two months, four months…), six half-minute reviews keep an idea at roughly 90% recall for two years.
      Without them, most of it is gone within a few months.</p></div>${reviewStats()}${nudge}</div>`;
    wireBackup(); updateReviewBadge(); return;
  }
  const v = byId.get(c.v);
  view.innerHTML = `<div class="explore review"><div class="pagehead"><h2>Review</h2><p class="sub">${due.length} due now · ${total} card${total === 1 ? "" : "s"}</p></div>
    <div class="rcard"><div class="q">${esc(c.q)}</div>
      <div class="a" id="ans" hidden>${esc(c.a) || '<span class="sub">(no answer written)</span>'}
        ${v ? `<div class="sub from">From <a href="#/watch/${esc(v.id)}">${esc(v.title)}</a></div>` : ""}</div>
      <div class="row" id="showRow"><button class="pill big" id="show">Show answer <kbd>Space</kbd></button></div>
      <div class="row grades" id="grades" hidden>${[["Again", 1], ["Hard", 2], ["Good", 3], ["Easy", 4]].map(([l, g]) => {
        const t = { ...c }; schedule(t, g); return `<button class="pill g${g}" data-g="${g}">${l}<small>${g === 1 ? "10 min" : fmtDays(t.s)}</small> <kbd>${g}</kbd></button>`; }).join("")}</div>
      <div class="row"><button class="x" id="delCard">Delete this card</button></div></div>${reviewStats()}${nudge}</div>`;
  wireBackup();
  const show = () => { $("#ans").hidden = false; $("#grades").hidden = false; $("#showRow").hidden = true; };
  const grade = g => { gradeCard(c, g); reviewPage(); };
  $("#show").onclick = show;
  view.querySelectorAll("[data-g]").forEach(b => b.onclick = () => grade(+b.dataset.g));
  let armed = false;
  $("#delCard").onclick = e => { if (!armed) { armed = true; e.target.textContent = "Click again to delete"; return; }
    cards = cards.filter(x => x !== c); saveCards(); updateReviewBadge(); reviewPage(); };
  const key = e => { const el = document.activeElement;
    if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    if (!$("#ans") ) return;
    if ($("#ans").hidden && (e.key === " " || e.key === "Enter")) { e.preventDefault(); show(); }
    else if (!$("#ans").hidden && /^[1-4]$/.test(e.key)) { e.preventDefault(); grade(+e.key); } };
  document.addEventListener("keydown", key);
  cleanup = () => document.removeEventListener("keydown", key);
}
function reviewStats() {
  if (!cards.some(c => c.n)) return "";
  const now = Date.now(), r = c => c.n ? 1 / (1 + Math.max(0, now - (c.due - c.s * DAY)) / DAY / (9 * c.s)) : 0;
  const reviewed = cards.filter(c => c.n), avg = reviewed.length ? reviewed.reduce((s, c) => s + r(c), 0) / reviewed.length : 0;
  const strong = cards.filter(c => c.s >= 21).length;
  const wk = now - 7 * DAY, lw = rlog.filter(r => r[0] >= wk), lwOk = lw.filter(r => r[2] >= 3).length;
  const added = cards.filter(c => (c.t || parseInt(c.id.slice(0, 8), 36) || 0) >= wk).length;
  const st = [...stickiness()].sort((a, b) => b[1].rate - a[1].rate);
  const stick = st.length ? `<p class="sub"><b>What sticks for you</b> (channels with 6+ reviews; small samples, so read loosely):</p><div class="kgrid">${st.slice(0, 8).map(([ch, e]) =>
    `<a class="krow" href="#/c/${ch}"><span class="kname">${esc(CH[ch].name)}</span><span class="kbar"><i style="width:${Math.round(e.rate * 100)}%"></i></span><span class="kstat">${Math.round(e.rate * 100)}% of ${e.n}</span></a>`).join("")}</div>` : "";
  return `<div class="resbox kmap"><h3>This week</h3><p class="sub">${lw.length} review${lw.length === 1 ? "" : "s"}${lw.length ? `, ${Math.round(100 * lwOk / lw.length)}% recalled` : ""} · ${added} card${added === 1 ? "" : "s"} added.</p>${stick}</div>
    <div class="resbox"><h3>Your memory, estimated</h3><p class="sub">${reviewed.length} card${reviewed.length === 1 ? "" : "s"} reviewed at least once;
    estimated recall right now ${Math.round(avg * 100)}%. ${strong} card${strong === 1 ? "" : "s"} last three weeks or more between reviews.
    (A model, not a test: it assumes the usual forgetting curve.)</p></div>`;
}
function backupNudge() {
  const old = !backup.at || Date.now() - backup.at > 14 * DAY;
  return backup.changes >= 30 && old ? `<div class="resbox nudge"><h3>Back up your cards</h3><p class="sub">${backup.changes} changes since your last backup${backup.at ? "" : " (you haven't made one yet)"}.
    Everything lives in this browser only; clearing site data or switching browsers loses it. A backup is one small file you can import anywhere.</p>
    <div class="row"><button class="pill" id="doBackup">Download backup</button></div></div>` : "";
}
function exportAll() {
  download(`${SITE.name.toLowerCase()}-my-lists.json`, JSON.stringify({ site: SID, likes, dislikes, seen, later: watchLater, cards, notes, known, selfcheck, goal, rlog }, null, 1), "application/json");
  backup = { at: Date.now(), changes: 0 }; store.set("backup", backup);
}
function wireBackup() { const b = $("#doBackup"); if (b) b.onclick = () => { exportAll(); b.closest(".nudge").remove(); toast("Backup downloaded"); }; }
function notesMarkdown() {
  const ids = [...new Set([...Object.keys(notes), ...cards.map(c => c.v)])];
  return `# ${SITE.name} notes\n\n` + ids.map(id => {
    const v = byId.get(id), n = notes[id], cs = cards.filter(c => c.v === id);
    return `## ${v ? v.title : id}\nhttps://www.youtube.com/watch?v=${id}\n\n` + (n && n.t ? n.t + "\n\n" : "")
      + (n && n.at.length ? n.at.map(([s, l]) => `- [${fmtT(s)}](https://www.youtube.com/watch?v=${id}&t=${s}s) ${l || ""}`).join("\n") + "\n\n" : "")
      + cs.map(c => `**Q:** ${c.q}  \n**A:** ${c.a}`).join("\n\n") + (cs.length ? "\n\n" : "");
  }).join("");
}
function download(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- settings ----------
function settings() {
  document.title = `Settings - ${SITE.name}`;
  const theme = document.documentElement.dataset.theme || "system";
  view.innerHTML = `<div class="settings">
    <div class="pagehead"><h2>Settings</h2></div>
    <label class="setting"><div><b>Show video frames instead of thumbnails</b>
        <p>YouTube thumbnails are designed by uploaders to grab your attention: big faces, arrows, shouting text.
          With this on, every video is shown with a frame from the middle of the video instead, so you see
          what it actually looks like. Turn it off to see the original thumbnails.</p></div>
      <span class="switch"><input type="checkbox" id="frames-toggle" ${useFrames ? "checked" : ""}><span class="knob"></span></span></label>
    <label class="setting"><div><b>Start playing when a video page opens</b>
        <p>Off: a video page shows a still frame and waits for you to press play. On: it starts right away.</p></div>
      <span class="switch"><input type="checkbox" id="autoopen-toggle" ${autoplayOpen ? "checked" : ""}><span class="knob"></span></span></label>
    <label class="setting"><div><b>Autoplay the next video</b>
        <p>When a video ends, play the next one: the next part of a series or playlist, otherwise the first video in Up next.</p></div>
      <span class="switch"><input type="checkbox" id="autonext-toggle" ${autoplayNext ? "checked" : ""}><span class="knob"></span></span></label>
    <div class="setting plain"><b>Playback speed</b><p>Used for every video, here and in TV mode. Also changeable while watching with
        <kbd>&lt;</kbd> and <kbd>&gt;</kbd>.</p><div class="row">${speedSelect()}</div></div>
    <div class="setting plain"><b>"Explain with Claude" opens in</b><p>The button on each video (<kbd>E</kbd>, or <kbd>C</kbd> in TV mode) copies the YouTube link, opens the video's
        transcript on youtubetotranscript.com, and opens a new Claude chat with a prompt about the video: paste the transcript at the end and send.
        Allow pop-ups for this site so both tabs can open at once. Choose the website or the Claude desktop app.</p>
      <div class="row"><select class="sel" id="claude-sel"><option value="web">claude.ai in the browser</option><option value="app">Claude desktop app</option></select></div></div>
    <div class="setting plain"><b>Theme</b><p>Follow your system, or pick one.</p>
      <div class="row"><select class="sel" id="theme-sel"><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></div></div>
    <div class="setting plain"><b>Your data</b>
      <p>Likes, history, Watch later, notes, recall cards and path progress live only in this browser (${likes.length} liked, ${seen.length} in history, ${watchLater.length} saved,
        ${Object.keys(notes).length} with notes, ${cards.length} cards). <span id="persistNote"></span>
        ${backup.at ? `Last backup ${ago(new Date(backup.at).toISOString())}.` : "No backup yet."}
        Export them to move to another browser, or import a file you exported.</p>
      <div class="row"><button class="pill" id="export">Export my lists</button>
        <label class="pill" style="cursor:pointer">Import…<input type="file" id="import" accept="application/json" hidden></label>
        <button class="pill" id="notesMd">Export notes as Markdown</button>
        <button class="pill" id="wipe">Clear everything</button></div></div>
  </div>`;
  $("#theme-sel").value = theme;
  $("#claude-sel").value = claudeTarget;
  $("#claude-sel").onchange = e => { claudeTarget = e.target.value; store.set("claudeTarget", claudeTarget); };
  view.querySelector(".speed-sel").onchange = e => { setSpeed(+e.target.value); toast("Speed: " + fmtRate(speed)); };
  $("#frames-toggle").onchange = e => { useFrames = e.target.checked; store.set("frames", useFrames); homeState = null; };
  $("#autoopen-toggle").onchange = e => { autoplayOpen = e.target.checked; store.set("autoplayOpen", autoplayOpen); };
  $("#autonext-toggle").onchange = e => { autoplayNext = e.target.checked; store.set("autoplayNext", autoplayNext); };
  $("#theme-sel").onchange = e => setTheme(e.target.value);
  $("#export").onclick = () => {
    exportAll(); settings();
  };
  try { navigator.storage && navigator.storage.persisted && navigator.storage.persisted().then(p => { const n = $("#persistNote");
    if (n) n.textContent = p ? "This browser has agreed to keep it (persistent storage)." : "The browser may clear it under storage pressure, so keep a backup."; }); } catch {}
  $("#notesMd").onclick = () => download(`${SITE.name.toLowerCase()}-notes.md`, notesMarkdown(), "text/markdown");
  $("#import").onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text()), ok = x => Array.isArray(x) ? x.filter(id => typeof id === "string" && byId.has(id)) : [];
      likes = [...new Set([...likes, ...ok(d.likes)])]; dislikes = [...new Set([...dislikes, ...ok(d.dislikes)])];
      seen = [...new Set([...seen, ...ok(d.seen)])]; watchLater = [...new Set([...watchLater, ...ok(d.later)])];
      store.set("likes", likes); store.set("dislikes", dislikes); store.set("seen", seen); store.set("later", watchLater);
      const isObj = x => x && typeof x === "object" && !Array.isArray(x);
      if (Array.isArray(d.cards)) { const have = new Set(cards.map(c => c.id));
        cards = cards.concat(d.cards.filter(c => isObj(c) && typeof c.id === "string" && typeof c.q === "string" && typeof c.v === "string"
          && !have.has(c.id)).map(c => ({ id: c.id, v: c.v, q: String(c.q), a: String(c.a ?? ""), s: +c.s || 0, d: +c.d || 5,
          due: +c.due || Date.now(), n: +c.n || 0, lapses: +c.lapses || 0 }))); saveCards(); }
      if (isObj(d.notes)) { for (const [k, n] of Object.entries(d.notes)) if (!notes[k] && isObj(n))
        notes[k] = { t: String(n.t ?? "").slice(0, 20000), at: Array.isArray(n.at) ? n.at.filter(x => Array.isArray(x) && Number.isFinite(+x[0])).map(x => [+x[0], String(x[1] ?? "")]) : [], u: +n.u || Date.now() };
        store.set("notes", notes); }
      if (isObj(d.known)) { for (const [k, t] of Object.entries(d.known)) if (!known[k]) known[k] = +t || Date.now(); store.set("known", known); }
      if (typeof d.goal === "string" && !goal && topicById(d.goal)) { goal = d.goal; store.set("goal", goal); }
      if (Array.isArray(d.rlog)) { const have = new Set(rlog.map(r => r[0] + ":" + r[1]));
        rlog = rlog.concat(d.rlog.filter(r => Array.isArray(r) && r.length === 4 && Number.isFinite(+r[0]) && typeof r[1] === "string" && [1, 2, 3, 4].includes(r[2]) && Number.isInteger(r[3])
          && r[3] < CH.length && !have.has(r[0] + ":" + r[1]))).sort((a, b) => a[0] - b[0]).slice(-5000); store.set("rlog", rlog); }
      if (isObj(d.selfcheck)) { for (const [k, t] of Object.entries(d.selfcheck)) if (selfcheck[k] == null && [0, 1, 2].includes(t)) selfcheck[k] = t; store.set("selfcheck", selfcheck); }
      homeState = null; updateReviewBadge(); toast("Imported"); settings();
    } catch { toast("That file isn't an export from this site"); }
  };
  let armed = false;
  $("#wipe").onclick = e => {
    if (!armed) { armed = true; e.target.textContent = "Click again to clear"; setTimeout(() => { armed = false; e.target.textContent = "Clear everything"; }, 3000); return; }
    likes = []; dislikes = []; seen = []; watchLater = []; cards = []; notes = {}; known = {}; selfcheck = {}; goal = null; rlog = [];
    for (const k of ["likes", "dislikes", "seen", "later", "cards", "rlog"]) store.set(k, []);
    store.set("goal", null); backup = { at: 0, changes: 0 }; store.set("backup", backup);
    for (const k of ["notes", "known", "selfcheck"]) store.set(k, {});
    updateReviewBadge();
    homeState = null; toast("Cleared"); settings();
  };
}
function setTheme(t) {
  if (t === "system") { delete document.documentElement.dataset.theme; store.set("theme", null); }
  else { document.documentElement.dataset.theme = t; store.set("theme", t); }
  darkAccent();
}

// ---------- about ----------
function about() {
  document.title = `About - ${SITE.name}`;
  const fmt = n => Number(n).toLocaleString("en-US");
  const full = CH.filter(c => c.full);
  const withDur = V.filter(v => v.dur).length;
  const totalMin = Math.round(V.reduce((s, v) => s + (v.dur || 0), 0) / 60);
  const fetchedNote = D.fetched && D.fetched.length
    ? `<p>The last catalog refresh listed ${D.fetched.length.toLocaleString("en-US")} channels and courses.</p>` : "";
  view.innerHTML = `<article class="about">
    <h1>${esc(SITE.word1)}<span style="color:var(--accent)">${esc(SITE.word2)}</span></h1>
    <p class="lede">${esc(SITE.tagline)}</p>
    <div class="stats">
      <div class="stat"><b>${fmt(TOTAL)}</b><span>videos</span></div>
      <div class="stat"><b>${fmt(HN_COUNT)}</b><span>recommended on Hacker News</span></div>
      <div class="stat"><b>${fmt(CH.length)}</b><span>channels (${full.length} in full)</span></div>
      <div class="stat"><b>${fmt(Math.round(totalMin / 60))}+</b><span>hours of video${withDur < V.length ? ` (${fmt(withDur)} with known length)` : ""}</span></div>
    </div>

    <h2>What this is</h2>
    <p>A YouTube-style viewer for ${esc(SITE.subject)} videos only, modelled on two sites by Andrej Karpathy:
      <a href="https://hackertube.org/" target="_blank" rel="noopener">HackerTube</a> (the YouTube videos Hacker News keeps telling each
      other to watch) and <a href="https://karpathy.ai/tristan-tube/" target="_blank" rel="noopener">TristanTube</a> (every video from a list of
      favourite channels, with a TV mode). It has no algorithm tuned for watch time, no accounts and no ads.</p>

    <h2>Where the videos come from</h2>
    <ol class="steps">
      <li><b>Hacker News picks (${fmt(HN_COUNT)}).</b> From <a href="https://hackertube.org/data" target="_blank" rel="noopener">HackerTube's
        public data export</a> (ODC-By 1.0): YouTube videos that at least three different Hacker News commenters linked with some real
        commentary, in at least three different months, between 2007 and 2026. Every ${esc(SITE.subject)}-related video in that set was then checked by hand from its title and
        summary, and the off-topic ones (audio codecs, rockets, voting politics, chemistry and so on) were left out. Their summaries,
        "why HN likes it" notes, quotes and the Hacker News comments shown on each video page are HackerTube's, written by Claude
        from real comments; the comments themselves belong to their authors and link back to Hacker News.</li>
      <li><b>Whole channels (${full.map(c => esc(c.name)).join(", ")}).</b> Every regular upload of these channels, taken from the
        <a href="https://karpathy.ai/tristan-tube/videos.json" target="_blank" rel="noopener">video list TristanTube publishes</a> (listed
        with yt-dlp, no Shorts or livestreams), with the few clearly off-topic videos removed by hand.</li>
      <li><b>Researchers and their papers.</b> When a talk's title names its speaker, a daily job looks the name up in
        <a href="https://openalex.org/" target="_blank" rel="noopener">OpenAlex</a>, the open catalogue of research papers, and links the
        speaker's profile and most-cited papers, plus the paper behind the talk when one has the same title. A name is linked only when
        OpenAlex has exactly one researcher in the field with it, or one whose paper matches the talk; otherwise it's left unlinked.</li>
      <li><b>Learning paths.</b> A hand-made map of which topics build on which${SID === "physics" ? " (including the math each physics topic needs, on MathTube)" : ""};
        each video page lists what to know first, and the earlier parts of its course or series.</li>
      <li><b>Classic results and yearly breakthroughs.</b> Landmark results with their original papers, and Quanta Magazine's yearly
        "Biggest Breakthroughs" picks with the papers behind them. Every DOI and arXiv link is checked daily against Crossref and arXiv;
        related videos are found by their titles.</li>
      ${SID === "math" ? `<li><b>Machine-checked theorems.</b> Which famous theorems are proved in the Lean proof assistant, from Mathlib's own
        tracking lists, refreshed daily.</li>` : ""}
      <li><b>Real-world uses.</b> A hand-written list of products and industries that rely on each topic, with Wikipedia links.</li>
      <li><b>More channels, research institutes and course libraries.</b> <code>channels.json</code> lists ${esc(SITE.subject)}
        channels, research-institute talk archives (${SID === "physics" ? "KITP, Stanford ITP, IAS, IHES, ICTP, ICTS and more" : "IAS, IHES, Isaac Newton Institute, IPAM, CIRM, Hausdorff Center, Fields and more"}) and whole course
        libraries (MIT OpenCourseWare, NPTEL and the IITs, Stanford, Yale), each checked by its permanent YouTube channel id. A weekly job
        lists their uploads and applies quality rules: no Shorts, livestreams, trailers or announcements; research talks only if 10 minutes
        or longer, and from institutes that cover several subjects only talks whose titles are about ${esc(SITE.subject)}; library courses
        only when the playlist title is a ${esc(SITE.subject)} course; for very prolific channels only their most-watched videos. These
        videos are filtered by rule, not checked one by one the way the Hacker News picks were.</li>
    </ol>
    ${fetchedNote}

    <h2>What you can do</h2>
    <ul>
      <li><b>Home</b> is a "For You" feed: a weighted shuffle where Hacker News picks count more, big channels don't drown out small
        ones, each channel's more-watched videos come first, and courses show up by their first lecture only. Once you like a few videos, their channels and topics come up more. Videos you've opened stay out of it.
        <b>⟳ Reshuffle</b> starts a fresh feed. Hover a video to see why it's there.</li>
      <li><b>Search</b> looks at titles, channels, topics and, for Hacker News picks, their summaries and tags. <b>Filters</b> narrow by
        length, type, level and more.</li>
      <li><b>Categories</b> groups videos into ${TOP.length} topics in ${AREAS.length} areas. Topics are matched from titles and Hacker News
        keywords, so a few videos will be in a surprising topic.</li>
      <li><b>Playlists</b> collects full university courses (after <code>build.py --fetch</code>), multi-part series in the right
        order, and the best of each area.</li>
      <li><b>Longs</b> is everything over 20 minutes, plus lectures and talks of unknown length.</li>
      <li><b>Like</b>, <b>Watch later</b> and <b>History</b> work like you'd expect, and likes steer Home.</li>
      <li><b>TV mode</b> (<kbd>T</kbd>) plays one video after another, fullscreen. From a playlist, channel or saved list it plays that list in order.</li>
      <li><b>Surprise me</b> (<kbd>Shift</kbd>+<kbd>N</kbd>) opens a random video.</li>
    </ul>

    <h2>Keyboard</h2>
    <ul>
      <li><kbd>/</kbd> search · <kbd>j</kbd>/<kbd>k</kbd> move through videos · <kbd>Enter</kbd> open · <kbd>l</kbd> like · <kbd>w</kbd> watch later
        · <kbd>p</kbd> play · <kbd>h</kbd> home · <kbd>?</kbd> all shortcuts</li>
      <li>TV mode: <kbd>1</kbd>–<kbd>9</kbd> jump to 10–90%, <kbd>0</kbd> restart, <kbd>N</kbd>/<kbd>P</kbd> next/previous,
        <kbd>Space</kbd> pause, <kbd>←</kbd>/<kbd>→</kbd> ±10 s, <kbd>&lt;</kbd>/<kbd>&gt;</kbd> slower/faster, <kbd>M</kbd> mute, <kbd>Esc</kbd> exit</li>
      <li>Playback speed (0.25× to 2×) is remembered: set it with <kbd>&lt;</kbd>/<kbd>&gt;</kbd>, the Speed menu on a video page, YouTube's own
        settings menu, or Settings.</li>
    </ul>

    <h2>Make it bigger</h2>
    <p>In a terminal, in this folder:</p>
    <pre>python3 -m pip install -U yt-dlp
python3 build.py --fetch</pre>
    <p>That lists every regular upload of every channel and every lecture of every course in <code>channels.json</code> (no API key
      needed; courses then appear under Playlists), looks up the length, views and
      date of the Hacker News picks, and rewrites <code>data.js</code> and <code>catalog/</code>. Reload the page to see the result. It takes a few minutes and caches
      what it fetched in <code>cache/</code>, so run it again any time to pick up new uploads. Add or remove channels by editing
      <code>channels.json</code>. Videos added this way come from the whole channel, so they are not checked one by one the way the
      Hacker News picks were.</p>

    ${SITE.elsewhere && SITE.elsewhere.length ? `<h2>Elsewhere</h2><ul>${SITE.elsewhere.map(e =>
      `<li><a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.name)}</a>: ${esc(e.note)}</li>`).join("")}</ul>` : ""}

    <h2>Privacy</h2>
    <p>No accounts and no tracking. Likes, history, Watch later, notes, recall cards, your goal and path progress are stored only in this browser
      (Settings exports them to a file). "Draft cards" and "Check my explanation" only open Claude with a prompt you can read first; nothing is sent from this site. Videos play through YouTube's
      privacy-enhanced (youtube-nocookie.com) player, and thumbnails load from YouTube's image servers.</p>

    <h2>Credits</h2>
    <p>Built by Claude, Anthropic's AI model. The interface follows HackerTube and TristanTube closely. Hacker News data:
      <a href="https://hackertube.org/data" target="_blank" rel="noopener">HackerTube</a> (ODC-By 1.0) and the
      <a href="https://huggingface.co/datasets/open-index/hacker-news" target="_blank" rel="noopener">open-index/hacker-news</a> dataset.
      Channel video lists: <a href="https://karpathy.ai/tristan-tube/" target="_blank" rel="noopener">TristanTube</a>.</p>
    <p class="fine">${esc(SITE.name)} is an independent project, not affiliated with YouTube, Google, Hacker News, Y Combinator,
      HackerTube or TristanTube. View counts are rounded and were current when the lists were made. Data built ${esc(D.built)}.</p>
  </article>`;
}

function notFound() { view.innerHTML = `<div class="status">Not found. <a href="#/" style="text-decoration:underline">Go home</a></div>`; }

// ---------- router ----------
let cleanup = () => {};
let selected = -1;
function route() {
  try { cleanup(); } catch {} cleanup = () => {};
  if (pager) { pager.disconnect(); pager = null; }
  const [path, qs] = hashParts();
  const [page, ...rest] = path.split("/");
  const arg = decodeURIComponent(rest.join("/"));
  document.body.classList.remove("drawer");
  selected = -1;
  markSide(page === "c" ? path : page);
  $("#aboutBtn").classList.toggle("on", page === "about");
  if (page !== "search") $("#q").value = "";
  const needsFull = ["search", "browse", "longs", "categories", "a", "t", "c", "p", "about", "uses", "researchers", "r",
    "paths", "path", "classics", "classic", "breakthroughs", "b", "verified", "vt"].includes(page)
    || (page === "watch" && !byId.has(arg)) || (["liked", "history", "later", "review"].includes(page));
  if (needsFull && !FULL) {
    const hash = location.hash;
    const show = () => { if (location.hash === hash) view.innerHTML = `<div class="status">Loading the full catalog… ${pct()}%
      (${fullLoaded.toLocaleString("en-US")} of ${TOTAL.toLocaleString("en-US")} videos)</div>`; };
    show(); document.addEventListener("catalog-progress", show);
    ensureFull().then(() => { document.removeEventListener("catalog-progress", show); if (location.hash === hash) route(); })
      .catch(e => { document.removeEventListener("catalog-progress", show);
        view.innerHTML = `<div class="status">Couldn't load the full catalog: ${esc(e.message)}.
          ${location.protocol === "file:" ? "Open the site through the Start script (see Home)." : "Reload to try again."}</div>`; });
    return;
  }
  let keepScroll = false;
  try {
    if (!page) keepScroll = home();
    else if (page === "watch") watch(arg);
    else if (page === "search") search(arg);
    else if (page === "browse") browsePage();
    else if (page === "longs") longsPage();
    else if (page === "hn") hnPage();
    else if (page === "categories") categoriesPage();
    else if (page === "a") areaPage(arg);
    else if (page === "t") topicPage(arg);
    else if (page === "channels") channelsPage();
    else if (page === "c") channelPage(+arg);
    else if (page === "playlists") playlistsPage();
    else if (page === "p") playlistPage(arg);
    else if (page === "liked") liked();
    else if (page === "history") historyPage();
    else if (page === "later") later();
    else if (page === "review") reviewPage();
    else if (page === "uses") usesPage();
    else if (page === "paths") pathsPage();
    else if (page === "path") pathPage(arg);
    else if (page === "classics") classicsPage();
    else if (page === "classic") classicPage(arg);
    else if (page === "breakthroughs") breakthroughsPage();
    else if (page === "b") breakthroughPage(arg);
    else if (page === "verified" && SID === "math") verifiedPage();
    else if (page === "vt" && SID === "math") verifiedTheoremPage(arg);
    else if (page === "researchers") researchersPage();
    else if (page === "r") researcherPage(arg);
    else if (page === "settings") settings();
    else if (page === "about") about();
    else notFound();
  } catch (e) { console.error(e); view.innerHTML = `<div class="status">Something went wrong (${esc(e.message)}).</div>`; }
  if (!keepScroll && page !== "watch") window.scrollTo(0, 0);
}
addEventListener("hashchange", route);

// channel links inside cards (can't nest <a> in <a>)
document.addEventListener("click", e => {
  const t = e.target instanceof Element && e.target.closest("[data-href]");
  if (t) { e.preventDefault(); e.stopPropagation(); location.hash = t.dataset.href; }
}, true);
// the thumbnail clock button sits inside a link: toggle Watch later without following the link
function onLaterButton(e) {
  const b = e.target instanceof Element && e.target.closest("[data-later]");
  if (!b || (e.type === "keydown" && e.key !== "Enter" && e.key !== " ")) return;
  e.preventDefault(); e.stopPropagation();
  const id = b.dataset.later, on = toggleLater(id);
  b.outerHTML = laterBtn(id);
  toast(on ? "Saved to Watch later" : "Removed from Watch later");
  if (!on && location.hash.startsWith("#/later")) later();
}
document.addEventListener("click", onLaterButton, true);
document.addEventListener("keydown", onLaterButton, true);
$("#search").addEventListener("submit", e => {
  e.preventDefault(); const q = $("#q").value.trim(); $("#q").blur();
  const p = filterParams();   // filters chosen on this page carry over into the search
  location.hash = q ? "#/" + withParams(`search/${encodeURIComponent(q)}`, p) : "#/";
});
$("#menu").onclick = () => {
  if (matchMedia("(max-width: 800px)").matches) document.body.classList.toggle("drawer");
  else { document.body.classList.toggle("collapsed"); store.set("collapsed", document.body.classList.contains("collapsed")); }
};
$("#scrim").onclick = () => document.body.classList.remove("drawer");
$("#theme").onclick = () => {
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const cur = document.documentElement.dataset.theme || (dark ? "dark" : "light");
  setTheme(cur === "dark" ? "light" : "dark");
};
$("#luckyBtn").onclick = () => { const v = randomVideo(); if (v) location.hash = `#/watch/${v.id}`; };
$("#tvBtn").onclick = () => tvOpen();
{ const t = store.get("theme"); if (t === "light" || t === "dark") document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; darkAccent(); }
if (store.get("collapsed", false)) document.body.classList.add("collapsed");

// ---------- keyboard shortcuts ----------
const listItems = () => [...view.querySelectorAll(".vcard, .srow, .next")];
const vidOf = el => (el?.getAttribute("href") || "").match(/#\/watch\/([\w-]{11})/)?.[1];
function select(i) {
  const list = listItems(); if (!list.length) return;
  selected = Math.max(0, Math.min(i, list.length - 1));
  list.forEach((el, j) => el.classList.toggle("kbd", j === selected));
  list[selected].scrollIntoView({ block: "nearest" });
}
let toastTimer;
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 1800);
}
function keyLike(id) {
  const i = likes.indexOf(id);
  if (i >= 0) likes.splice(i, 1); else { likes.push(id); dislikes = dislikes.filter(x => x !== id); }
  store.set("likes", likes); store.set("dislikes", dislikes); homeState = null;
  if (location.hash.startsWith(`#/watch/${id}`)) { $("#like")?.classList.toggle("on", likes.includes(id)); $("#dislike")?.classList.remove("on"); }
  toast(likes.includes(id) ? "Added to Liked" : "Removed from Liked");
}
function keyLater(id) {
  const on = toggleLater(id);
  document.querySelectorAll(`[data-later="${id}"]`).forEach(b => { b.outerHTML = laterBtn(id); });
  if (location.hash.startsWith(`#/watch/${id}`) && $("#save-later")) $("#save-later").innerHTML = on ? CHECK + "Saved" : CLOCK + "Watch later";
  toast(on ? "Saved to Watch later" : "Removed from Watch later");
}
const SHORTCUTS = [["/", "Search"], ["j / k", "Next / previous video"], ["Enter", "Open the selected video"],
  ["l", "Like the selected or current video"], ["w", "Watch later for the selected or current video"],
  ["p", "Play (on a video page)"], ["e", "Explain the selected or current video with Claude"], ["< / >", "Slower / faster playback (Shift+, and Shift+.)"],
  ["Shift+N", "Random video, or the next one while watching"], ["t", "TV mode"],
  ["h", "Home"], ["r", "Review your recall cards"], ["?", "Show these shortcuts"], ["Esc", "Close / leave the search box"]];
function toggleHelp(force) {
  const h = $("#help");
  const show = force ?? !h.classList.contains("on");
  h.innerHTML = `<div class="help-card" role="dialog" aria-label="Keyboard shortcuts"><h3>Keyboard shortcuts</h3>
    <table>${SHORTCUTS.map(([k, d]) => `<tr><td>${k.split(" / ").map(x => `<kbd>${esc(x)}</kbd>`).join(" / ")}</td><td>${esc(d)}</td></tr>`).join("")}</table>
    <p class="sub" style="margin:12px 0 0">In TV mode: 1–9 jump to 10–90%, 0 restart, N/P next/previous, Space pause, ←/→ ±10s, &lt;/&gt; speed, M mute, C explain with Claude, Esc exit.</p></div>`;
  h.classList.toggle("on", show);
}
$("#help").onclick = e => { if (e.target.id === "help") toggleHelp(false); };
document.addEventListener("keydown", e => {
  if (tv.open) { tvKey(e); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const el = document.activeElement;
  const typing = el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
  if (e.key === "Escape") { if (typing) el.blur(); toggleHelp(false); document.body.classList.remove("drawer"); return; }
  if (typing) return;
  const sel = listItems()[selected];
  const watching = (location.hash.match(/^#\/watch\/([\w-]{11})/) || [])[1];
  const target = vidOf(sel) || watching;
  const key = e.code === "Slash" && e.shiftKey ? "?" : e.key;
  switch (key) {
    case "/": e.preventDefault(); $("#q").focus(); $("#q").select(); break;
    case "j": select(selected + 1); break;
    case "k": select(selected - 1); break;
    case "Enter": if (sel) { e.preventDefault(); location.hash = sel.getAttribute("href"); } break;
    case "l": if (target) keyLike(target); break;
    case "w": if (target) keyLater(target); break;
    case "p": $("#poster")?.click(); break;
    case "e": if (target && byId.get(target)) launchClaude(byId.get(target)); break;
    case "h": location.hash = "#/"; break;
    case "r": location.hash = "#/review"; break;
    case "t": case "T": e.preventDefault(); tvOpen(); break;
    case "N": if (e.shiftKey) { e.preventDefault(); watching ? playNext() : $("#luckyBtn").click(); } break;
    case ">": e.preventDefault(); toast("Speed: " + fmtRate(stepSpeed(+1, player))); break;
    case "<": e.preventDefault(); toast("Speed: " + fmtRate(stepSpeed(-1, player))); break;
    case "?": toggleHelp(); break;
    default: return;
  }
});

// ---------- TV mode ----------
// One persistent fullscreen player. History lets P go back; N goes forward, through a given list if there is one,
// otherwise to a new random video.
const tv = { open: false, player: null, ready: false, hist: [], pos: -1, queue: null, uiTimer: 0, toastTimer: 0, tick: 0, wentFull: false };
function tvPick() {
  if (tv.queue && tv.queue.length) return tv.queue.shift();
  return feedPicks(1, new Set(tv.hist.map(v => v.id)))[0] || V[Math.random() * V.length | 0];
}
const tvCurrent = () => tv.hist[tv.pos];
function tvOpen(list) {
  if (tv.open || !V.length) return;
  if (location.protocol === "file:") { toast("TV mode needs the site opened through the Start script (see Home)"); return; }
  const el = $("#tv");
  if (el.requestFullscreen) el.requestFullscreen().then(() => { tv.wentFull = true; }).catch(() => {});
  let first = null, startAt = 0;
  tv.queue = list && list.length ? list.slice() : null;
  const m = location.hash.match(/^#\/watch\/([\w-]{11})/);
  if (!tv.queue && m && byId.has(m[1])) {
    first = byId.get(m[1]);
    try { startAt = Math.floor(player.getCurrentTime() || 0); player.pauseVideo(); } catch {}
  }
  first = first || tvPick();
  tv.open = true; tv.ready = false; tv.hist = [first]; tv.pos = 0; tv.wentFull = false;
  if (document.activeElement) document.activeElement.blur();
  el.classList.add("open");
  document.body.style.overflow = "hidden";
  tvRenderInfo(); tvShowUI(6000);
  $("#tvBar").insertAdjacentHTML("beforeend", [1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => `<b style="left:${d * 10}%"></b>`).join(""));
  loadYT().then(() => {
    if (!tv.open) return;
    tv.player = new YT.Player("tvplayer", {
      host: "https://www.youtube-nocookie.com", videoId: first.id,
      playerVars: ytVars({ autoplay: 1, controls: 0, disablekb: 1, iv_load_policy: 3, fs: 0, start: startAt }),
      events: {
        onReady: e => { tv.ready = true; applySpeed(e.target); e.target.playVideo(); },
        onStateChange: e => { if (e.data === YT.PlayerState.PLAYING) applySpeed(e.target); if (e.data === YT.PlayerState.ENDED) tvNext(); },
        onError: () => { tvToast("Can't play this one, skipping…"); setTimeout(() => tv.open && tvNext(), 1500); },
      },
    });
  }).catch(err => { tvToast(err.message); });
  tv.tick = setInterval(tvUpdateBar, 250);
}
function tvClose() {
  if (!tv.open) return;
  tv.open = false;
  clearInterval(tv.tick); clearTimeout(tv.uiTimer); clearTimeout(tv.toastTimer);
  try { tv.player && tv.player.destroy(); } catch {}
  tv.player = null; tv.ready = false;
  const el = $("#tv");
  el.classList.remove("open", "show-ui");
  $(".tvplayer", el).innerHTML = `<div id="tvplayer"></div>`;
  $("#tvBar").innerHTML = "<i></i>";
  document.body.style.overflow = "";
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
}
function tvLoad() { const v = tvCurrent(); markSeen(v.id); if (tv.ready) tv.player.loadVideoById(v.id); tvRenderInfo(); tvShowUI(4000); }
function tvNext() {
  if (tv.pos < tv.hist.length - 1) tv.pos++;
  else { tv.hist.push(tvPick()); tv.pos = tv.hist.length - 1; }
  tvLoad();
}
function tvPrev() { if (tv.pos > 0) { tv.pos--; tvLoad(); } else tvToast("That's the first one"); }
function tvRenderInfo(speedOnly) {
  const v = tvCurrent(), c = CH[v.ch];
  $("#tvChan").textContent = [c.name, views(v.views), v.hn ? "★ HN pick" : "", tv.queue ? `${tv.queue.length} more in this list` : "",
    speed !== 1 ? `Speed ${fmtRate(speed)}` : ""].filter(Boolean).join(" · ");
  if (speedOnly) { tvShowUI(2500); return; }
  $("#tvTitle").textContent = v.title;
  $("#tvDur").textContent = dur(v.dur) || "0:00";
  $("#tvCur").textContent = "0:00";
  $("#tvBar i").style.width = "0";
}
function tvUpdateBar() {
  if (!tv.ready || !$("#tv").classList.contains("show-ui")) return;
  try {
    const cur = tv.player.getCurrentTime() || 0, d = tv.player.getDuration() || tvCurrent().dur || 0;
    $("#tvCur").textContent = dur(cur) || "0:00";
    if (d) { $("#tvDur").textContent = dur(d); $("#tvBar i").style.width = Math.min(100, cur / d * 100) + "%"; }
  } catch {}
}
function tvShowUI(ms = 3000) {
  const el = $("#tv"); el.classList.add("show-ui"); tvUpdateBar();
  clearTimeout(tv.uiTimer); tv.uiTimer = setTimeout(() => el.classList.remove("show-ui"), ms);
}
function tvToast(msg) {
  const t = $("#tvToast"); t.textContent = msg; t.classList.add("on");
  clearTimeout(tv.toastTimer); tv.toastTimer = setTimeout(() => t.classList.remove("on"), 900);
}
function tvTogglePause() {
  if (!tv.ready) return;
  const playing = tv.player.getPlayerState() === YT.PlayerState.PLAYING;
  playing ? tv.player.pauseVideo() : tv.player.playVideo();
  tvToast(playing ? "❚❚" : "▶");
  tvShowUI(playing ? 600000 : 2500);   // keep the info up while paused
}
function tvSeek(seconds, label) {
  if (!tv.ready) return;
  const d = tv.player.getDuration() || 0;
  tv.player.seekTo(Math.max(0, Math.min(d ? d - 1 : seconds, seconds)), true);
  if (tv.player.getPlayerState() !== YT.PlayerState.PLAYING) tv.player.playVideo();
  tvToast(label); tvShowUI(2500);
}
function tvKey(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key; let handled = true;
  if (/^[0-9]$/.test(k)) { const d = +k, total = tv.ready ? tv.player.getDuration() : 0; tvSeek(total * d / 10, d === 0 ? "⏮ Start" : `${d * 10}%`); }
  else if (k === "n" || k === "N" || k === "PageDown" || k === "MediaTrackNext") tvNext();
  else if (k === "p" || k === "P" || k === "PageUp" || k === "MediaTrackPrevious") tvPrev();
  else if (k === " " || k === "k" || k === "K" || k === "MediaPlayPause") tvTogglePause();
  else if (k === "ArrowRight" || k === "l") tv.ready && tvSeek(tv.player.getCurrentTime() + 10, "+10s");
  else if (k === "ArrowLeft" || k === "j") tv.ready && tvSeek(tv.player.getCurrentTime() - 10, "−10s");
  else if (k === ">" || k === "." && e.shiftKey || k === "]") { if (tv.ready) { tvToast(fmtRate(stepSpeed(+1, tv.player))); tvRenderInfo(true); } }
  else if (k === "<" || k === "," && e.shiftKey || k === "[") { if (tv.ready) { tvToast(fmtRate(stepSpeed(-1, tv.player))); tvRenderInfo(true); } }
  else if (k === "m" || k === "M") { if (tv.ready) { const was = tv.player.isMuted(); was ? tv.player.unMute() : tv.player.mute(); tvToast(was ? "🔊" : "🔇"); } }
  else if (k === "c" || k === "C") { if (tv.ready && tv.player.getPlayerState() === 1) tvTogglePause();
    launchClaude(tvCurrent()); }
  else if (k === "Escape" || k === "t" || k === "T") tvClose();
  else { handled = false; tvShowUI(); }
  if (handled) e.preventDefault();
}
$("#tvExit").onclick = tvClose;
$("#tv .tvcatch").onclick = tvTogglePause;
$("#tv").addEventListener("mousemove", () => tv.open && tvShowUI(2500));
// Leaving browser fullscreen (Esc is eaten by the browser there) also leaves TV mode.
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && tv.open && tv.wentFull) tvClose(); });

renderSide();
route();
// fetch the rest of the catalog once the first screen is up (works only over http(s), like the YouTube player)
if (!FULL && location.protocol !== "file:") setTimeout(() => ensureFull().catch(() => {}), 1200);

// ---------- offline and installable: a service worker keeps the site and the parts of the catalog you've loaded ----------
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost"))
  (document.readyState === "complete" ? f => f() : f => addEventListener("load", f))(() => navigator.serviceWorker.register("sw.js").catch(() => {}));
