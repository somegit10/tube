"use strict";
/* MathTok and PhysicsTok: swipeable feeds over the MathTube and PhysicsTube catalogs. This file and style.css serve both pages,
   ../math/ and ../physics/, whose <body> names the site. There is no catalog of their own: each refresh of the originals shows up
   here too. The page grew out of SkillTok's (cld-source). */

const SITE = document.body.dataset.site, NAME = document.body.dataset.name;      // "math", "MathTok"
const CATALOG = document.querySelector("meta[name=catalog]").content;             // "../mathtube/"
const SECTIONS = { any: ["Everything", () => true] };    // both filled from the catalog
const TOPICS = { any: ["All topics", () => true] };
const LENGTHS = {
  any: ["Any length", () => true], u5: ["Under 5 min", d => d > 0 && d < 300], u15: ["5–15 min", d => d >= 300 && d < 900],
  u45: ["15–45 min", d => d >= 900 && d < 2700], long: ["45 min or more", d => d >= 2700],
};

// ---------- helpers ----------
const $ = s => document.querySelector(s);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat().filter(x => x != null && x !== false));
  return el;
}
function icon(name) {
  const ns = "http://www.w3.org/2000/svg", s = document.createElementNS(ns, "svg"), u = document.createElementNS(ns, "use");
  s.setAttribute("aria-hidden", "true"); u.setAttribute("href", "#i-" + name); s.append(u); return s;
}
const setIcon = (btn, name) => btn.querySelector("use").setAttribute("href", "#i-" + name);
const fold = t => t.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'");
const TONES = ["C", "D", "A", "S"], tone = f => TONES[f.s % 4];
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(SITE + "tok:" + k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(SITE + "tok:" + k, JSON.stringify(v)); } catch {} },
};
const fmtTime = s => {
  s = Math.max(0, Math.floor(s || 0));
  const p = n => String(n).padStart(2, "0"), H = Math.floor(s / 3600), M = Math.floor(s / 60) % 60;
  return H ? `${H}:${p(M)}:${p(s % 60)}` : `${M}:${p(s % 60)}`;
};
const short = (n, d) => String(+n.toFixed(d));
const fmtViews = n => n >= 1e9 ? short(n / 1e9, 1) + "B" : n >= 1e6 ? short(n / 1e6, n < 1e7 ? 1 : 0) + "M"
  : n >= 1e3 ? short(n / 1e3, n < 1e4 ? 1 : 0) + "K" : String(n);
const viewsText = v => v.views > 0 ? `${fmtViews(v.views)} ${v.views === 1 ? "view" : "views"}` : "";
const initials = name => (name.match(/[\p{L}\p{N}]+/gu) || ["?"]).slice(0, 2).map(w => w[0].toUpperCase()).join("");
const plural = (n, w) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;
const thumb = id => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
const outLink = (v, t) => v.short ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}` + (t > 5 ? `&t=${Math.floor(t)}s` : "");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
let toastTimer;
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 2200);
}

// ---------- your lists, kept in this browser ----------
const strings = k => { const a = store.get(k, []); return Array.isArray(a) ? a.filter(x => typeof x === "string") : []; };
const likes = new Set(strings("likes")), saves = new Set(strings("saves")),
      follows = new Set(strings("follows")), hiddenCh = new Set(strings("hidden"));
let hist = store.get("history", []);   // [id, when, seconds in, finished]
 if (!Array.isArray(hist)) hist = [];
hist = hist.filter(x => Array.isArray(x) && typeof x[0] === "string");
const FILTERS = { section: ["Section", SECTIONS], topic: ["Topic", TOPICS], len: ["Length", LENGTHS] };
const filt = {};
function loadFilters() { const old = store.get("filter", {}) || {}; for (const [k, [, opts]] of Object.entries(FILTERS)) filt[k] = Object.hasOwn(opts, old[k]) ? old[k] : "any"; if (filt.topic !== "any" && filt.section !== "any" && !topicIn(filt.topic, filt.section)) filt.topic = "any"; }
const topicIn = (t, s) => S.some(x => x.id === s && x.topics.some(f => f.id === t));
let subs = store.get("subs", false) === true;
const filtered = () => Object.keys(FILTERS).some(k => filt[k] !== "any");
const fits = v => SECTIONS[filt.section][1](v) && TOPICS[filt.topic][1](v) && LENGTHS[filt.len][1](v.dur);
const RATES = [.5, .75, 1, 1.25, 1.5, 1.75, 2];
let autoNext = store.get("autoNext", true) !== false;
let plays = [1, 2, 3].includes(store.get("plays", 1)) ? store.get("plays", 1) : 1;   // times each video plays before the feed moves on
let played = 0;                  // full plays of the current video so far
let rate = RATES.includes(store.get("rate", 1)) ? store.get("rate", 1) : 1;
function toggleIn(set, key, name) {
  const on = !set.has(key); on ? set.add(key) : set.delete(key);
  store.set(name, [...set]); return on;
}

// ---------- catalog ----------
let CH = [], V = [], F = [], S = [], TOTAL = 0, FULL = false, byId = new Map(), full = null;
let chans = [], hn = [];                       // as the catalog lists them
const courseOf = new Map(), midCourse = new Set();      // video -> [course title, its video ids]; every lecture after the first
const get = async f => { const r = await fetch(CATALOG + f); if (!r.ok) throw new Error("HTTP " + r.status); return r; };
const numbered = t => { const k = t.toLowerCase().match(/[a-z]+|\d+/g) || []; return k.some(x => /\d/.test(x)) && k.every(x => /\d/.test(x) || NUMBER_WORDS.has(x)); };
const NUMBER_WORDS = new Set("week w lec lecture mod module part unit tutorial session problem day class chapter ch l contd".split(" "));
/* Channels that let almost none of their videos play outside YouTube. The original still lists them, with a link to YouTube. */
const BLOCKED = new Set(["UCdwo4k1RQHTcq_-WS7Cazqg"]);      // The Bright Side of Mathematics: 76 of 81 tried, December 2026
const blocked = url => BLOCKED.has(String(url).split("/channel/")[1]);
function add(rows) {                           // [id, title, channel, seconds, views, order, Hacker News entry, [topics], uploaded]
  const other = F_ALL[F_ALL.length - 1];
  for (const x of rows) {
    const c = chans[x[2]]; if (!c || blocked(c.url) || !/^[\w-]{11}$/.test(x[0]) || byId.has(x[0])) continue;
    const f = (x[7] || []).map(i => F_ALL[i]).filter(Boolean); if (!f.length) f.push(other);
    const v = { id: x[0], title: String(x[1] || "Untitled"), dur: +x[3] || 0, views: +x[4] || 0, known: x[4] != null, c, f, year: +String(x[8] || "").slice(0, 4) || 0, hn: hn[x[6]] || null, short: false };
    v.ok = !!v.hn || (!midCourse.has(v.id) && !numbered(v.title));      // may come up in the mixed feeds
    byId.set(v.id, v); V.push(v); c.vids.push(v); f.forEach(y => y.vids.push(v));
  }
}
let F_ALL = [];
const keyOf = v => v.key ??= fold([v.title, v.c.name, ...v.f.map(y => y.name), v.hn ? (v.hn.tg || []).join(" ") : "", v.year || ""].join(" "));
/* How often a video comes up, as on the original's Home page: Hacker News picks more, the rest by their place by views within their own
   channel, so a specialist channel's best talks can appear, and big channels get no extra share for size. Very long ones come up half as often. */
function weigh() {
  for (const c of chans) {
    const by = c.vids.filter(v => v.known).sort((a, b) => a.views - b.views), place = new Map(by.map((v, i) => [v, (i + .5) / by.length]));
    for (const v of c.vids) {
      const p = place.get(v) ?? .5, views = v.known ? v.views : 1e3;
      v.w = (v.hn ? 3 + Math.min(v.hn.sc || 0, 30) / 6 : 3 * p * p * Math.min(1, Math.sqrt((views + 1) / 1000)) * (v.dur > 2700 ? .5 : 1)) / Math.sqrt(c.vids.length) * (1 + Math.log10(views + 10) / 8);
    }
  }
  CH = chans.filter(c => c.vids.length).sort((a, b) => b.vids.length - a.vids.length);
  for (const c of CH) { const n = new Map(); for (const v of c.vids) n.set(v.f[0], (n.get(v.f[0]) || 0) + 1); c.f = [...n].sort((a, b) => b[1] - a[1])[0][0]; }
  F = F_ALL.filter(f => f.vids.length); S = S_ALL.map(s => ({ ...s, topics: s.topics.filter(f => f.vids.length) })).filter(s => s.topics.length);
}
let S_ALL = [];
async function loadCatalog() {
  let d;                                       // published: the locked data.json, opened by lock.js. In the source folder: data.js
  try { d = await (await get("data.json")).json(); } catch { const s = await (await get("data.js")).text(); d = JSON.parse(s.slice(s.indexOf("=", s.indexOf("window.TUBE")) + 1).trim().replace(/;$/, "")); }
  if (!d || ![d.topics, d.areas, d.channels, d.videos].every(Array.isArray)) throw new Error("bad catalog");
  CH = []; V = []; byId = new Map(); hn = d.hn || []; courseOf.clear(); midCourse.clear();
  F_ALL = d.topics.map((x, i) => ({ i, id: String(x.id), name: String(x.name), s: d.areas.findIndex(a => a.topics.includes(i)), vids: [] }));
  F_ALL.push({ i: F_ALL.length, id: "other", name: "Other topics", s: d.areas.length, vids: [] });
  S_ALL = [...d.areas, { id: "other", name: "Everything else" }].map((a, i) => ({ i, id: String(a.id), name: String(a.name), topics: F_ALL.filter(f => f.s === i) }));
  chans = d.channels.map((c, i) => ({ i, name: String(c.name || "Unknown"), url: /^https:\/\/www\.youtube\.com\//.test(c.url) ? c.url : "", vids: [], f: null }));
  const firsts = new Set();
  for (const p of d.playlists || []) if (p.kind === "course") p.ids.forEach((id, i) => { i ? midCourse.add(id) : firsts.add(id); if (!courseOf.has(id)) courseOf.set(id, [p.title, p.ids]); });
  for (const id of firsts) midCourse.delete(id);
  add(d.videos); if (!V.length) throw new Error("empty catalog");
  TOTAL = d.total ? d.total - d.channels.reduce((n, c) => n + (blocked(c.url) ? +c.n || 0 : 0), 0) : V.length; weigh();
  for (const f of F_ALL) TOPICS[f.id] = [f.name, v => v.f.includes(f)];
  for (const s of S_ALL) SECTIONS[s.id] = [s.name, v => v.f.some(f => f.s === s.i)];
  loadFilters();
  const parts = d.parts || []; FULL = !parts.length;
  full = (async () => {                        // the page opens with the best-known videos; the rest follows
    for (const p of parts) {
      let rows; for (let k = 0; !rows; k++) try { rows = await (await get(p.f)).json(); } catch (e) { if (k > 2) throw e; await new Promise(r => setTimeout(r, 1500 * (k + 1))); }
      add(rows);
    }
    weigh(); FULL = true;
  })();
}

// ---------- choosing videos ----------
const pick = a => a[Math.floor(Math.random() * a.length)];
const seen = new Set();          // never repeat within a session
/* What you skip and what you finish slowly shift how often a channel comes up. Kept in this browser. */
const taste = (() => { const o = store.get("taste", {}), t = new Map(); if (o && typeof o === "object") for (const [k, x] of Object.entries(o)) if (x >= .25 && x <= 2.5) t.set(k, x); return t; })();
function learn(c, by) { taste.set(c.name, clamp((taste.get(c.name) || 1) * by, .25, 2.5)); store.set("taste", Object.fromEntries(taste)); }
const watchedLately = () => new Set(hist.filter(x => x[1] > Date.now() - 60 * 864e5 && x[3]).map(x => x[0]));   // finished in the last 60 days
/* Sections take turns, and so do the topics inside one, tilted by what you finish and skip. Within a topic, a weighted random order (see
   weigh), stepping past a channel you have just seen. */
function weightedGen(ok, one) {
  const done = watchedLately(), pools = new Map(), recent = [];
  for (const v of V) {
    if (!v.ok || hiddenCh.has(v.c.name) || seen.has(v.id) || done.has(v.id) || !ok(v) || (!one && !fits(v))) continue;
    v.luck = Math.log(Math.random()) / v.w;
    for (const f of one || v.f) { if (!v.f.includes(f)) continue; if (!pools.has(f)) pools.set(f, []); pools.get(f).push(v); }
  }
  for (const vs of pools.values()) vs.sort((a, b) => a.luck - b.luck);      // the next one is last
  let last = null;
  return n => {
    const out = [];
    while (out.length < n && pools.size) {
      let fs = [...pools.keys()];
      const ss = [...new Set(fs.map(f => f.s))], other = ss.length > 1 && last ? ss.filter(s => s !== last.s) : ss, s = pick(other);   // sections take turns
      fs = fs.filter(f => f.s === s);
      const ws = fs.map(f => (taste.get(f.name) || 1) * (fs.length > 3 && last ? (f === last ? 0 : 1) : 1));
      let x = Math.random() * ws.reduce((a, b) => a + b, 0), k = 0;
      while (k < fs.length - 1 && (x -= ws[k]) >= 0) k++;
      const vs = pools.get(fs[k]); let j = vs.length - 1;
      for (let i = j; i >= 0 && i > j - 12; i--) if (!recent.includes(vs[i].c)) { j = i; break; }
      const [v] = vs.splice(j, 1);
      if (!vs.length) pools.delete(fs[k]);
      if (seen.has(v.id)) continue;
      seen.add(v.id); v.from = fs[k]; out.push(v); last = fs[k]; recent.push(v.c); if (recent.length > 3) recent.shift();
    }
    return out;
  };
}
const GENS = { foryou: () => weightedGen(() => true), following: () => weightedGen(v => follows.has(v.c.name)) };
function listGen(list) { let at = 0; return n => list.slice(at, at += n); }
function shuffled(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---------- feed ----------
const feedEl = $("#feed"), playerEl = $("#player");
const feeds = {};                // feeds you can return to, each with its own place
let feed = null, slides = [], H = 1, activeVid = null;
const makeFeed = (kind, gen, extra) => ({ kind, gen, items: [], active: 0, done: false, ...extra });
function baseFeed(kind) {
  if (feeds[kind]) return feeds[kind];
  return feeds[kind] = makeFeed(kind, GENS[kind]());
}
function extend() {
  while (!feed.done && feed.items.length < feed.active + 8) {
    const more = feed.gen(10);
    if (more.length) feed.items.push(...more); else { feed.done = true; feed.items.push(null); }
  }
  while (slides.length < feed.items.length) {
    const s = h("section", { class: "slide" }); slides.push(s); feedEl.append(s);
  }
}
function showFeed(f) {
  leaveVideo();
  feed = f; slides.forEach(s => s.remove()); slides = []; activeVid = null;
  extend(); syncTabs(); layout();
  setActive(f.active, true);
}
function rebuildFeeds() {        // videos that were lined up but never reached may come up again
  for (const k in GENS) { if (feeds[k]) feeds[k].items.slice(feeds[k].active + 1).forEach(v => v && seen.delete(v.id)); delete feeds[k]; }
}

const room = {};
function dress(s, v) {           // how much space this slide has under and beside its video
  const vert = !!v && v.short;
  s.classList.toggle("vert", vert); s.classList.toggle("tight", vert ? !!room.vtight : !!room.tight); s.classList.toggle("tiny", !vert && !!room.tiny);
}
function layout() {
  const W0 = innerWidth, H0 = innerHeight, theater = document.body.classList.contains("theater");
  const mode = H0 < 480 && W0 > H0 ? "short" : W0 >= 900 ? "wide" : "portrait";
  if (document.body.dataset.layout !== mode) document.body.dataset.layout = mode;
  const W = feedEl.clientWidth, HH = feedEl.clientHeight;
  if (!W || !HH) return;
  let x = 0, y, w, t;
  if (mode === "wide") { w = Math.min(W - 230, (HH - 64 - 206) * 16 / 9); w = Math.max(w, 320); x = (W - w) / 2 - 20; y = 64; t = w * 9 / 16; y += Math.max(0, (HH - 64 - 206 - t) / 2); }
  else if (mode === "short") { w = Math.min(HH * 16 / 9, W - 76); t = w * 9 / 16; x = 0; y = (HH - t) / 2; }
  else { w = Math.min(W, (HH - 280) * 16 / 9); w = Math.max(w, Math.min(W, 260)); x = (W - w) / 2; t = w * 9 / 16; y = clamp((HH - t) * .36, 60, Math.max(60, HH - t - 358)); }
  const st = feedEl.style, set = (p, ...a) => a.forEach((n, i) => st.setProperty(p + "xywh"[i], n + "px"));
  set("--f", x, y, w, t);
  // upright videos: as tall as fits between the tabs and the text, centred with room for the buttons beside them
  let vh, vy;
  if (mode === "short") { vh = HH; vy = 0; } else { vy = mode === "wide" ? 64 : 56; vh = HH - vy - (mode === "wide" ? 176 : 172); }
  const vw = Math.min(vh * 9 / 16, W - 132), vt = vw * 16 / 9;
  set("--v", (W - vw) / 2 - (mode === "wide" ? 20 : 0), vy + Math.max(0, (vh - vt) / 2), vw, vt);
  st.setProperty("--mw", Math.max(vw, mode === "wide" ? 440 : 0) + "px");
  room.tight = mode === "short" ? HH < 420 : mode === "portrait" && HH - y - t < 356;
  room.tiny = mode === "portrait" && HH - y - t < 270;
  room.vtight = mode !== "wide" && HH < 560;
  slides.forEach((s, k) => dress(s, feed.items[k]));
  if (HH !== H || theater !== layout.t) { H = HH; layout.t = theater; if (feed) feedEl.scrollTo({ top: feed.active * H, behavior: "instant" }); }
}
new ResizeObserver(layout).observe(feedEl);
addEventListener("resize", layout);

function img(cls, v, wide) {
  const id = v.id, el = h("img", { class: cls, src: thumb(id), alt: "", decoding: "async", draggable: "false" });
  if (wide && !v.short) {                    // sharper still on big screens, when YouTube has one
    const big = new Image(); big.onload = () => { if (big.naturalWidth > 200) el.src = big.src; };
    big.src = `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`;
  }
  return el;
}
const badge = f => h("a", { class: "badge t-" + tone(f), href: "#/f/" + f.id, title: "Open the " + f.name + " feed" }, f.name);
const disc = c => h("span", { class: "disc t-" + tone(c.f), "aria-hidden": "true" }, initials(c.name));
function act(name, ic, label, on, aria) {
  return h("button", { type: "button", "data-act": name, "aria-pressed": on == null ? null : String(on), "aria-label": aria }, icon(ic), h("span", {}, label));
}
function followBtn(c) {
  const on = follows.has(c.name);
  return h("button", { type: "button", class: "follow", "data-act": "follow", "aria-pressed": String(on), "aria-label": (on ? "Unfollow " : "Follow ") + c.name }, on ? "✓" : "+");
}
function fillSlide(k) {
  const s = slides[k], v = feed.items[k];
  if (s.firstChild) return;
  if (!v) return s.append(endCard());
  const c = v.c, stats = [v.year ? "Uploaded " + v.year : "", v.dur ? fmtTime(v.dur) : "", viewsText(v)].filter(Boolean).join(" · ");
  dress(s, v);
  const wide = document.body.dataset.layout === "wide";
  s.append(
    img("bg", v),
    h("div", { class: "frame" }, img("", v, wide), v.dur ? h("span", { class: "len" }, fmtTime(v.dur)) : null),
    h("div", { class: "meta" },
      h("div", { class: "who" }, h("a", { href: "#/c/" + c.i }, c.name), null),
      h("h2", {}, v.title), v.hn && v.hn.s ? h("p", { class: "guest" }, v.hn.s) : courseOf.has(v.id) ? h("p", { class: "guest" }, `${courseAt(v)} of ${courseOf.get(v.id)[0]}`) : null, h("p", { class: "tags" }, v.f.slice(0, 3).map(badge)), h("p", { class: "stats" }, stats),
      h("div", { class: "quick" }, h("button", { type: "button", "data-act": "again", "aria-label": "Back 10 seconds" }, "↺ 10 s"), h("button", { type: "button", "data-act": "morefield" }, "More of this topic"), h("button", { type: "button", "data-act": "less" }, "Less of this"))),
    h("div", { class: "rail" },
      h("div", { class: "avwrap" }, h("a", { class: "av", href: "#/c/" + c.i, "aria-label": c.name + " channel" }, disc(c)), followBtn(c)),
      act("like", "heart", "Like", likes.has(v.id)), act("save", "save", "Save", saves.has(v.id)),
      act("subs", "cc", "Subs", subs, "Subtitles"), act("theater", "full", "Full", null, "Full screen"), act("more", "more", "More")));
}
const courseAt = v => `Lecture ${courseOf.get(v.id)[1].indexOf(v.id) + 1}`;
function endCard() {
  const box = (title, text, ...btns) => h("div", { class: "endcard" }, h("h2", {}, title), h("p", {}, text), h("div", { class: "row" }, btns));
  const shuffle = h("button", { type: "button", class: "cta", "data-act": "surprise" }, "Surprise me");
  const filters = h("button", { type: "button", class: "cta ghost", "data-act": "filters" }, "Change filters");
  if (feed.items.length > 1) return box("That’s the end of this feed", "You’ve reached the last video in it.", shuffle, GENS[feed.kind] ? filters : null);
  if (feed.kind === "following" && !follows.size) return box("Follow a channel to fill this feed", "Tap the + on any channel’s picture, or choose from the channel list.", h("a", { class: "cta", href: "#/explore" }, "Browse channels"));
  return box("No videos match", filtered() ? "Your filters leave nothing to show here." : "There’s nothing left to show here.", filtered() ? filters : shuffle);
}
function setActive(k, jump) {
  k = clamp(k, 0, feed.items.length - 1);
  if (jump) feedEl.scrollTo({ top: k * H, behavior: "instant" });
  if (!jump && k === feed.active) return;
  leaveVideo();
  feed.active = k; extend();
  slides.forEach((s, j) => { if (Math.abs(j - k) <= 2) fillSlide(j); else if (s.firstChild) s.replaceChildren(); s.inert = j !== k; });
  playerEl.style.setProperty("--i", k);
  const v = activeVid = feed.items[k];
  $("#scrub").hidden = !v;
  $("#box").classList.toggle("off", !v);    // nothing to play on the end card, so nothing may cover it
  if (!v) theater(false);
  document.title = v ? `${v.title} · ${NAME}` : NAME;
  if (v) { $("#stage").className = "t-" + tone(v.f[0]); playerEl.classList.toggle("vert", v.short); document.body.classList.toggle("vertnow", v.short); paintTime(posOf(v), v.dur); enterVideo(v, jump ? 0 : 140); }
}
feedEl.addEventListener("scroll", () => {
  if (!feed || !H) return;
  const k = clamp(Math.round(feedEl.scrollTop / H), 0, feed.items.length - 1);
  if (k !== feed.active && !layoutPending()) setActive(k);
}, { passive: true });
const layoutPending = () => feedEl.clientHeight !== H;   // a resize scrolls too; the observer re-seats the feed first
function step(d) {
  if (!feed) return;
  const k = clamp(feed.active + d, 0, feed.items.length - 1);
  if (k === feed.active) return;
  if (document.hidden) return setActive(k, true);     // background tabs do not animate scrolling
  feedEl.scrollTo({ top: k * H, behavior: calm.matches || document.body.classList.contains("theater") ? "instant" : "smooth" });
}

// one wheel flick = one video, for mice and trackpads alike
let wAcc = 0, wLast = 0, wLock = 0, wLocked = false, wPrev = 0;
feedEl.addEventListener("wheel", e => {
  if (e.ctrlKey) return;
  e.preventDefault();
  const now = e.timeStamp, d = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1), a = Math.abs(d);
  const tail = wLocked && a < wPrev && a < 80 && now - wLock < 1200;   // a stutter mid-flick is not a new flick
  if (now - wLast > 160 && !tail) { wAcc = 0; wLocked = false; }
  wLast = now;
  if (wLocked) {
    const again = now - wLock > 600 && (a > wPrev + 12 || (a >= 80 && now - wLock > 900));
    wPrev = a; if (!again) return; wLocked = false; wAcc = 0;
  }
  wPrev = a; wAcc += d;
  if (Math.abs(wAcc) >= 30) { step(Math.sign(wAcc)); wAcc = 0; wLocked = true; wLock = now; }
}, { passive: false });

// ---------- player: one YouTube player, reused for every video so sound permission carries over ----------
let yt = null, ytReady = false, ytFailed = false, want = false, muted = true, soundChosen = false;
let cmdAt = 0, loadTimer, progress = 0, progressAt = 0, live = false, drag = false, suspended = false, errorRun = 0, errTimer, unmuteAt = 0, watched = 0;
const positions = new Map(hist.map(x => [x[0], +x[2] || 0]));
function posOf(v) { const p = positions.get(v.id) || 0; return v.dur && p > v.dur - 15 ? 0 : p; }
const call = (fn, ...a) => { try { return ytReady ? yt[fn](...a) : undefined; } catch { return undefined; } };

function loadApi() {
  window.onYouTubeIframeAPIReady = () => { if (activeVid && !yt && !suspended) startPlayer(activeVid); };
  const s = h("script", { src: "../yt.js?v=1" });
  s.onerror = () => { ytFailed = true; help("YouTube’s player couldn’t load. Check your connection or content blocker.", true); };
  document.head.append(s);
}
function startPlayer(v) {
  progressAt = cmdAt = performance.now();
  yt = new YT.Player("yt", {
    host: "https://www.youtube-nocookie.com", width: "100%", height: "100%", videoId: v.id,
    playerVars: { autoplay: 1, mute: 1, controls: 0, disablekb: 1, fs: 0, playsinline: 1, rel: 0, iv_load_policy: 3, hl: "en", cc_lang_pref: "en", cc_load_policy: subs ? 1 : 0, start: Math.floor(posOf(v)), origin: location.origin },
    events: {
      onReady() {
        ytReady = true; progressAt = cmdAt = performance.now();
        muted ? call("mute") : call("unMute");
        if (activeVid && activeVid.id !== v.id) play(activeVid); else if (!want || suspended) call("pauseVideo"); else call("playVideo");
      },
      onStateChange: e => onState(e.data),
      onAutoplayBlocked() { if (want) help("Tap the video to start it."); },
      onError: e => onError(e.data),
    },
  });
}
function play(v) {
  want = true; cmdAt = progressAt = performance.now(); progress = posOf(v); watched = 0;
  if (ytFailed) return help("YouTube’s player couldn’t load. Check your connection or content blocker.", true);
  if (!yt) { if (window.YT && YT.Player) startPlayer(v); return; }
  if (ytReady) call("loadVideoById", { videoId: v.id, startSeconds: Math.floor(posOf(v)) });
}
function enterVideo(v, wait) {
  want = true; clearTimeout(loadTimer);
  if (suspended) return;
  loadTimer = setTimeout(() => { if (activeVid === v && !suspended) play(v); }, wait);
  progressAt = performance.now();
}
function leaveVideo() {
  clearTimeout(loadTimer); clearTimeout(errTimer);
  if (activeVid) {
    remember(activeVid);
    if (live && feed && GENS[feed.kind]) {     // judged once per showing, and only in the mixed feeds
      const len = activeVid.dur || call("getDuration") || 60;
      if (!played && watched < Math.min(6, len * .2)) learn(activeVid.from || activeVid.f[0], .9); else if (played || watched > Math.min(90, len * .6)) learn(activeVid.from || activeVid.f[0], 1.12);
    }
  }
  want = false; live = false; played = 0; cmdAt = performance.now();
  playerEl.classList.remove("live"); $("#paused").hidden = true; unhelp(); endFast();
  call("pauseVideo");
}
function applySubs() {           // the subtitle switch lives in YouTube's player
  if (!ytReady) return;
  if (subs) { call("loadModule", "captions"); call("setOption", "captions", "track", { languageCode: "en" }); }
  else { call("setOption", "captions", "track", {}); call("unloadModule", "captions"); }
}
function setSubs(on) {
  subs = on; store.set("subs", on); applySubs();
  document.querySelectorAll("[data-act=subs]").forEach(b => b.setAttribute("aria-pressed", String(on)));
  toast(on ? "Subtitles on, where the video has them" : "Subtitles off");
}
function remember(v) {
  if (watched < 5 && !played) return;       // the count restarts when a video ends, so a finished one is kept too
  positions.set(v.id, progress);
  const old = hist.find(x => x[0] === v.id), done = played > 0 || (old && old[3]) || (v.dur > 0 && progress > v.dur * .8) ? 1 : 0;
  hist = [[v.id, Date.now(), Math.floor(progress), done], ...hist.filter(x => x[0] !== v.id)].slice(0, 2000);
  store.set("history", hist);
}
addEventListener("pagehide", () => activeVid && remember(activeVid));

const isCurrent = () => {        // ignore late events that belong to the previous video
  const u = call("getVideoUrl"), m = u && /[?&]v=([\w-]{11})/.exec(u);
  return !m || !activeVid || m[1] === activeVid.id;
};
function onState(s) {
  if (!activeVid || !isCurrent()) return;
  if (s === 1) {
    if (!want || suspended) return call("pauseVideo");
    if (!live) applySubs();
    live = true; errorRun = 0; playerEl.classList.add("live"); $("#paused").hidden = true;
    if (call("getPlaybackRate") !== rate && !fast) call("setPlaybackRate", rate);
    paintSound();
  } else if (s === 2 && want && !suspended && !document.hidden) {
    const now = performance.now();
    if (now - unmuteAt < 1500) help(`Tap the video once more for sound.`);    // iOS wants the tap inside YouTube's frame
    else if (now - cmdAt > 1500 && live) { want = false; $("#paused").hidden = false; }
  } else if (s === 0 && live) {
    positions.set(activeVid.id, 0); progress = 0; watched = 0; played++;
    if (autoNext && played >= plays && !document.querySelector("dialog[open]")) step(1);
    else { cmdAt = progressAt = performance.now(); call("seekTo", 0, true); call("playVideo"); }
  }
}
function onError(code) {
  if (!activeVid || !want) return;
  const v = activeVid; live = false; playerEl.classList.remove("live");
  const why = code === 100 ? "This video is no longer on YouTube." : code === 101 || code === 150 ? "This video can’t be played outside YouTube." : "YouTube couldn’t play this video.";
  help(++errorRun > 4 ? `YouTube keeps refusing videos on this connection. Try another network or turn off your VPN.` : why, true); progressAt = Infinity;
  if (errorRun <= 4 && (code === 100 || code === 101 || code === 150)) errTimer = setTimeout(() => { if (activeVid === v && !suspended) step(1); }, 2600);
}
/* If playback stalls, YouTube may be showing something that needs a click (an ad's Skip button,
   a consent or sign-in check). Hand the frame over until the video moves again. */
function help(msg, link) {
  const b = $("#help"); b.replaceChildren(h("span", {}, msg));
  if (link && activeVid) b.append(h("a", { href: outLink(activeVid), target: "_blank", rel: "noopener" }, "Watch on YouTube"));
  b.hidden = false; $("#soundpill").hidden = true;
  if (yt && !link) playerEl.classList.add("open");
}
function unhelp() { playerEl.classList.remove("open"); $("#help").hidden = true; paintSound(); }

function toggle() {
  if (!activeVid) return;
  cmdAt = progressAt = performance.now();
  want = !want; $("#paused").hidden = want;
  call(want ? "playVideo" : "pauseVideo");
}
function setMuted(m) {
  muted = m; soundChosen = true;
  if (m) call("mute"); else { unmuteAt = performance.now(); call("unMute"); if ((call("getVolume") ?? 100) < 5) call("setVolume", 100); if (want) call("playVideo"); }
  paintSound();
}
function paintSound() {
  $("#soundpill").hidden = !muted || soundChosen || !activeVid || !$("#help").hidden;
  const b = $("#mutebtn"); setIcon(b, muted ? "muted" : "sound"); b.setAttribute("aria-label", muted ? "Turn sound on" : "Mute");
}
function seekTo(t) {
  if (!activeVid) return;
  const d = call("getDuration") || activeVid.dur; if (!d) return;
  progress = clamp(t, 0, d - 1); progressAt = performance.now(); positions.set(activeVid.id, progress);
  call("seekTo", progress, true); paintTime(progress, d); wake();
}
function paintTime(t, d) {
  const s = $("#seek"), f = d ? clamp(t / d, 0, 1) : 0;
  if (!drag) s.value = Math.round(f * 1000);
  s.style.setProperty("--p", (drag ? s.value / 10 : f * 100) + "%");
  const text = `${fmtTime(drag ? s.value / 1000 * d : t)} / ${fmtTime(d)}`;
  $("#time").textContent = text; s.setAttribute("aria-valuetext", text);
}
let tickAt = performance.now(), adT = 0, adAt = -1e9;
setInterval(() => {
  const now = performance.now(), dt = (now - tickAt) / 1000; tickAt = now;
  if (!activeVid || !ytReady || suspended) return;
  const t = call("getCurrentTime"), d = call("getDuration") || activeVid.dur;
  // during an ad YouTube reports "not started" while its clock runs: hand the frame over so Skip works, and keep the ad's time out of yours
  const idle = call("getPlayerState") === -1;
  if (idle && t > adT) adAt = now;
  adT = t;
  if (idle && now - adAt < 1500) {
    if (want && !playerEl.classList.contains("open")) help("YouTube ad. Tap Skip when it appears.");
    progressAt = now; return;
  }
  if (live && !idle && isCurrent() && typeof t === "number") {
    if (t > progress + .05 || t < progress - 1) {
      if (call("getPlayerState") === 1) { watched += Math.min(dt, 1); if (playerEl.classList.contains("open")) { unhelp(); window.focus(); } }
      progress = t; progressAt = now;
    }
    paintTime(progress, d);
  }
  if (want && !document.hidden && now - progressAt > 6000 && $("#help").hidden && !drag) help(`Waiting on YouTube. If it shows a button or an ad, tap it.`);
}, 250);
document.addEventListener("visibilitychange", () => {
  progressAt = performance.now();
  if (document.hidden) { if (activeVid) remember(activeVid); }
  else if (want && !suspended) { cmdAt = performance.now(); call("playVideo"); }
});
const seek = $("#seek");
seek.addEventListener("input", () => { drag = true; $("#scrub").classList.add("drag"); paintTime(progress, call("getDuration") || (activeVid ? activeVid.dur : 0)); });
const drop = () => { if (!drag) return; drag = false; $("#scrub").classList.remove("drag"); seekTo(seek.value / 1000 * (call("getDuration") || activeVid.dur)); seek.blur(); };
seek.addEventListener("change", drop);
seek.addEventListener("pointercancel", () => { drag = false; $("#scrub").classList.remove("drag"); });

// ---------- gestures: tap = pause, double tap = like, hold = 2x ----------
let tapTimer, holdTimer, fast = false, swallow = false, downAt = null;
function endFast() { clearTimeout(holdTimer); if (fast) { fast = false; $("#fast").hidden = true; call("setPlaybackRate", rate); } }
const onControl = t => t.closest("button,a,input,.blurb,.endcard,#help,#top,#scrub");
feedEl.addEventListener("pointerdown", e => {
  swallow = false; downAt = [e.clientX, e.clientY]; clearTimeout(holdTimer);
  if (e.button || onControl(e.target) || !activeVid) return;
  holdTimer = setTimeout(() => { if (want && live) { fast = swallow = true; $("#fast").hidden = false; call("setPlaybackRate", 2); } }, 450);
});
feedEl.addEventListener("pointermove", e => { if (downAt && !fast && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 10) clearTimeout(holdTimer); });
for (const t of ["pointerup", "pointercancel", "pointerleave"]) feedEl.addEventListener(t, endFast);
feedEl.addEventListener("scroll", () => clearTimeout(holdTimer), { passive: true });
feedEl.addEventListener("contextmenu", e => { if (!onControl(e.target)) e.preventDefault(); });
feedEl.addEventListener("click", e => {
  if (onControl(e.target) || !activeVid) return;
  if (swallow) { swallow = false; return; }
  if (tapTimer) {
    clearTimeout(tapTimer); tapTimer = null;
    if (!likes.has(activeVid.id)) setMark("like");
    const b = h("div", { class: "burst" }, icon("heart")); b.style.left = e.clientX + "px"; b.style.top = e.clientY + "px";
    document.body.append(b); setTimeout(() => b.remove(), 800);
    return;
  }
  if (muted && !soundChosen && want) { setMuted(false); tapTimer = setTimeout(() => { tapTimer = null; }, 260); return; }
  tapTimer = setTimeout(() => { tapTimer = null; toggle(); }, 260);
});

// ---------- actions ----------
function setMark(kind, v = activeVid) {
  if (!v) return;
  const on = kind === "like" ? toggleIn(likes, v.id, "likes") : toggleIn(saves, v.id, "saves");
  const b = slides[feed.active]?.querySelector(`[data-act=${kind}]`); if (b) b.setAttribute("aria-pressed", String(on));
  if (on) learn(v.from || v.f[0], 1.15);
  if (kind === "save") toast(on ? "Saved to your library" : "Removed from your library");
}
function toggleFollow(c) {
  const on = toggleIn(follows, c.name, "follows");
  delete feeds.following;
  slides.forEach((s, k) => { const b = s.querySelector(".follow"); if (b && feed.items[k]?.c === c) b.replaceWith(followBtn(c)); });
  toast(on ? `Following ${c.name}` : `Unfollowed ${c.name}`); paintNavChans();
  return on;
}
async function share(v) {
  const url = location.origin + location.pathname + "#/v/" + v.id;
  if (navigator.share && matchMedia("(pointer:coarse)").matches) { try { await navigator.share({ title: v.title, url }); return; } catch (e) { if (e.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { prompt("Copy this link:", url); }
}
let idleTimer;
function wake() { document.body.classList.remove("idle"); clearTimeout(idleTimer); if (document.body.classList.contains("theater")) idleTimer = setTimeout(() => document.body.classList.add("idle"), 2600); }
addEventListener("pointermove", wake); addEventListener("pointerdown", wake);
async function theater(on = !document.body.classList.contains("theater")) {
  if (on === document.body.classList.contains("theater") || (on && !activeVid)) return;
  document.body.classList.toggle("theater", on); layout(); wake();
  try {
    if (on) { await document.documentElement.requestFullscreen({ navigationUI: "hide" }); if (!activeVid.short) await screen.orientation.lock("landscape"); }
    else if (document.fullscreenElement) await document.exitFullscreen();
  } catch {}
}
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) theater(false); });
function surprise() {
  rebuildFeeds();
  if (route().name === "foryou") render(); else location.hash = "#/";
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const v = activeVid;
  switch (b.dataset.act) {
    case "like": case "save": setMark(b.dataset.act); break;
    case "share": if (v) share(v); break;
    case "more": if (v) moreSheet(v); break;
    case "follow": if (v) toggleFollow(v.c); break;
    case "theater": theater(); break;
    case "mute": setMuted(!muted); break;
    case "next": step(1); break;
    case "prev": step(-1); break;
    case "filters": filterSheet(); break;
    case "surprise": surprise(); break;
    case "back": navs ? history.back() : location.hash = "#/"; break;
    case "subs": setSubs(!subs); break;
    case "again": seekTo(progress - 10); break;
    case "morefield": if (v) location.hash = "#/f/" + (v.from || v.f[0]).id; break;
    case "less": if (v) { const f = v.from || v.f[0]; learn(f, .5); toast(`Less ${f.name} from now on`); if (GENS[feed.kind]) refreshUpcoming(); step(1); } break;
  }
});

// ---------- sheets ----------
const sheet = $("#sheet");
sheet.addEventListener("click", e => { if (e.target === sheet) sheet.close(); });
sheet.addEventListener("close", () => { sheet.replaceChildren(); feedEl.focus({ preventScroll: true }); });
function openSheet(title, ...body) {
  sheet.replaceChildren(h("header", {}, h("h2", {}, title), h("button", { type: "button", class: "ico", "aria-label": "Close", onclick: () => sheet.close() }, icon("close"))), ...body.flat().filter(Boolean));
  if (!sheet.open) sheet.showModal();
}
const chip = (label, on, fn, extra) => h("button", { type: "button", class: "chip", "aria-pressed": String(on), onclick: fn }, extra, label);
function filterSheet() {
  const set = (k, x) => { filt[k] = x; if (k === "section" && x !== "any" && filt.topic !== "any" && !topicIn(filt.topic, x)) filt.topic = "any"; applyFilters(); filterSheet(); };
  const shown = (k, x) => k !== "topic" || x === "any" || filt.section === "any" || topicIn(x, filt.section);
  openSheet("Choose what you see",
    Object.entries(FILTERS).flatMap(([k, [title, opts]]) => [h("h3", {}, title), h("div", { class: "chips" }, Object.entries(opts).filter(([x]) => shown(k, x)).map(([x, [label]]) => chip(label, filt[k] === x, () => set(k, x))))]),
    taste.size ? h("button", { type: "button", class: "opt", onclick: () => { const wipe = () => { taste.clear(); store.set("taste", {}); }; wipe(); applyFilters(); wipe(); filterSheet(); toast("Forgotten. Every topic starts equal again"); } }, "Forget what the feed learned from my skips") : null,
    hiddenCh.size ? h("button", { type: "button", class: "opt", onclick: () => { hiddenCh.clear(); store.set("hidden", []); applyFilters(); filterSheet(); toast("All channels are back in your feed"); } }, `Bring back ${plural(hiddenCh.size, "hidden channel")}`) : null,
    h("p", { class: "row end" }, filtered() ? h("button", { type: "button", class: "cta ghost", onclick: () => { for (const k in filt) filt[k] = "any"; applyFilters(); filterSheet(); } }, "Clear all") : null, h("button", { type: "button", class: "cta", onclick: () => sheet.close() }, "Done")));
}
function applyFilters() {
  store.set("filter", filt); paintDot(); rebuildFeeds(); seen.clear();      // a narrow filter must not come up empty
  const r = route().name;
  if (GENS[r]) render(); else location.hash = "#/";
}
function paintDot() { $("#fdot").hidden = !filtered(); }
function moreSheet(v) {
  const again = () => moreSheet(v);
  openSheet(v.title,
    h("h3", {}, "Speed"),
    h("div", { class: "chips" }, RATES.map(r => chip(r === 1 ? "Normal" : r + "×", rate === r, () => { rate = r; store.set("rate", r); call("setPlaybackRate", r); again(); }))),
    h("h3", {}, "Play each video"),
    h("div", { class: "chips" }, [[1, "Once"], [2, "Twice"], [3, "3 times"]].map(([n, label]) => chip(label, plays === n, () => { plays = n; store.set("plays", n); again(); }))),
    h("button", { type: "button", class: "opt", role: "switch", "aria-checked": String(autoNext), onclick: () => { autoNext = !autoNext; store.set("autoNext", autoNext); again(); } }, "Then go to the next video", h("em", {}, autoNext ? "On" : "Off")),
    courseOf.has(v.id) ? h("button", { type: "button", class: "opt", onclick: async () => {
      sheet.close(); if (!FULL) { toast("Loading the course…"); try { await full; } catch { return toast("Couldn’t load the course. Reload to try again."); } }
      const [label, ids] = courseOf.get(v.id), list = ids.map(id => byId.get(id)).filter(Boolean);
      pendingList = { list, at: list.indexOf(v), label }; const to = "#/v/" + v.id; if (location.hash === to) render(); else location.hash = to;
    } }, "Play the course in order", h("em", {}, plural(courseOf.get(v.id)[1].length, "lecture"))) : null,
    h("button", { type: "button", class: "opt", onclick: () => { sheet.close(); setMark("save", v); } }, saves.has(v.id) ? "Remove from library" : "Save to library"),
    h("button", { type: "button", class: "opt", onclick: () => { sheet.close(); share(v); } }, "Share"),
    h("a", { class: "opt", href: outLink(v, progress), target: "_blank", rel: "noopener", onclick: () => { sheet.close(); if (want) toggle(); } }, "Open on YouTube"),
    h("a", { class: "opt", href: "#/c/" + v.c.i, onclick: () => sheet.close() }, `Go to ${v.c.name}`),
    h("button", { type: "button", class: "opt", onclick: () => {
      hiddenCh.add(v.c.name); store.set("hidden", [...hiddenCh]); sheet.close();
      if (GENS[feed.kind] || feed.mix) refreshUpcoming(); else rebuildFeeds();
      toast(`${v.c.name} is hidden from your feed`); step(1);
    } }, `Hide ${v.c.name} from my feed`));
}
function refreshUpcoming() {     // rebuild what comes after the current video
  const k = feed.active; feed.items.slice(k + 1).forEach(v => v && seen.delete(v.id));
  feed.items.length = k + 1; feed.done = false;
  slides.splice(k + 1).forEach(s => s.remove());
  feed.gen = (GENS[feed.kind] || feed.regen || GENS.foryou)();
  for (const k in GENS) if (feeds[k] !== feed) delete feeds[k];
  extend(); for (let j = k + 1; j <= k + 2 && j < slides.length; j++) { fillSlide(j); slides[j].inert = true; }
}

// ---------- pages ----------
const page = $("#page"), chanSort = new Map();
let restoreCount = 0, shownCount = 0;   // how much of a grid was open, so Back returns to the same spot
let pageFull = null;               // what to redraw once the whole catalog is in
let pageCleanup = null, pendingList = null;
function chanRow(c) {
  return h("a", { class: "chan", href: "#/c/" + c.i }, disc(c), h("span", {}, h("b", {}, c.name), h("small", {}, plural(c.vids.length, "video") + "")));
}
function grid(list, label) {     // thumbnails, 48 at a time; tapping one opens the whole list as a feed
  const g = h("div", { class: "grid" }), more = h("div"), wrap = h("div", {}, g, more); let at = 0;
  const add = () => {
    list.slice(at, at + 48).forEach((v, j) => { const n = at + j; g.append(h("a", { class: "vid", href: "#/v/" + v.id, onclick: () => { pendingList = { list, at: n, label }; } },
      h("span", { class: "th" }, h("img", { src: thumb(v.id), alt: "", loading: "lazy", decoding: "async" }), h("span", { class: "badge t-" + tone(v.f[0]) }, v.f[0].name), v.dur ? h("span", { class: "len" }, fmtTime(v.dur)) : null),
      h("span", { class: "ti" }, v.title), h("span", { class: "su" }, [v.c.name, v.year, viewsText(v)].filter(Boolean).join(" · ")))); });
    at += 48; shownCount = at; if (at >= list.length) io.disconnect();
  };
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) add(); }, { root: page, rootMargin: "900px" });
  do add(); while (at < restoreCount && at < list.length);
  if (at < list.length) io.observe(more);
  wrap.stop = () => io.disconnect();
  return wrap;
}
const backBtn = () => h("button", { type: "button", class: "ico", "data-act": "back", "aria-label": "Back" }, icon("back"));
const topicRow = f => h("a", { class: "chan", href: "#/f/" + f.id }, h("span", { class: "disc t-" + tone(f), "aria-hidden": "true" }, initials(f.name)), h("span", {}, h("b", {}, f.name), h("small", {}, plural(f.vids.length, "video"))));
function pageExplore(q) {
  const input = h("input", { type: "search", placeholder: `Search ${TOTAL.toLocaleString("en-US")} videos`, "aria-label": "Search videos, topics and channels", value: q, enterkeyhint: "search", autocomplete: "off" });
  const out = h("div"); let g, t;
  const draw = () => {
    if (g) { g.stop(); g = null; }
    const s = input.value.trim(), words = fold(s).split(/\s+/).filter(Boolean);
    history.replaceState(null, "", s ? "#/search?q=" + encodeURIComponent(s) : "#/explore"); if (shownHash != null) shownHash = location.hash;
    if (!words.length) return out.replaceChildren(h("h2", { class: "sec" }, "Channels", h("small", {}, plural(CH.length, "channel"))), h("div", { class: "chans" }, CH.slice(0, 60).map(chanRow)));
    const has = x => words.every(w => x.includes(w));
    const cs = CH.filter(c => has(fold(c.name))).slice(0, 24), fs = F.filter(f => has(fold(f.name))), vs = V.filter(v => has(keyOf(v))).sort((a, b) => b.views - a.views);
    if (!vs.length && !cs.length && !fs.length) return out.replaceChildren(h("p", { class: "none" }, `Nothing matches “${s}”. Try fewer or shorter words.`));
    if (vs.length) g = grid(vs, `“${s}”`);
    out.replaceChildren(...[fs.length && h("h2", { class: "sec" }, "Topics"), fs.length && h("div", { class: "chans" }, fs.map(topicRow)), cs.length && h("h2", { class: "sec" }, "Channels"), cs.length && h("div", { class: "chans" }, cs.map(chanRow)), vs.length && h("h2", { class: "sec" }, "Videos", h("small", {}, vs.length.toLocaleString("en-US"))), g].filter(Boolean));
  };
  input.addEventListener("input", () => { clearTimeout(t); t = setTimeout(draw, 140); });
  input.addEventListener("keydown", e => { if (e.key === "Enter") input.blur(); });
  draw(); pageFull = draw;
  pageCleanup = () => { clearTimeout(t); if (g) g.stop(); };
  return [h("div", { class: "bar" }, input), out];
}
function pageChannel(c) {
  const sorts = { "Most viewed": (a, b) => b.views - a.views, "Shortest": (a, b) => (a.dur || 1e9) - (b.dur || 1e9), "Longest": (a, b) => b.dur - a.dur };
  let by = chanSort.get(c.i) || "Most viewed", g; const tools = h("div", { class: "chips" }), out = h("div");
  const list = () => c.vids.slice().sort(sorts[by]);
  const draw = () => {
    if (g) g.stop();
    tools.replaceChildren(...Object.keys(sorts).map(k => chip(k, by === k, () => { by = k; chanSort.set(c.i, k); draw(); })));
    g = grid(list(), c.name); out.replaceChildren(g);
  };
  const fol = h("button", { type: "button", class: "cta", onclick: () => { toggleFollow(c); lab(); } }), hid = h("button", { type: "button", class: "cta ghost", onclick: () => { toggleIn(hiddenCh, c.name, "hidden"); rebuildFeeds(); lab(); } });
  const lab = () => { const on = follows.has(c.name); fol.textContent = on ? "Following" : "Follow"; fol.className = on ? "cta ghost" : "cta"; fol.setAttribute("aria-pressed", String(on)); hid.textContent = hiddenCh.has(c.name) ? "Show in my feed" : "Hide from my feed"; };
  lab(); draw(); pageCleanup = () => g.stop();
  return [h("div", { class: "bar" }, backBtn()),
    h("div", { class: "prof" }, disc(c), h("h1", {}, c.name), h("p", {}, badge(c.f), " " + plural(c.vids.length, "video")),
      h("div", { class: "row" }, fol, h("button", { type: "button", class: "cta ghost", onclick: () => { if (!c.vids.length) return; pendingList = { list: shuffled(c.vids), at: 0, label: c.name }; location.hash = "#/v/" + pendingList.list[0].id; } }, "Shuffle"), hid, c.url ? h("a", { class: "cta ghost", href: c.url, target: "_blank", rel: "noopener" }, "YouTube") : null)),
    tools, out];
}
const finished = () => new Set(hist.filter(x => x[3]).map(x => x[0]));
function pageTopics() {
  return [h("div", { class: "bar" }, h("h1", {}, "Topics")),
    h("p", { class: "hint" }, `${plural(TOTAL, "video")} in ${plural(F.length, "topic")}. Tap one to open its own feed.`),
    ...S.map(s => h("section", {}, h("h2", { class: "sec" }, s.name, h("small", {}, plural(new Set(s.topics.flatMap(f => f.vids)).size, "video"))), s.note ? h("p", { class: "hint" }, s.note) : null, h("div", { class: "chans" }, s.topics.map(topicRow))))];
}
let libTab = "Saved";
function pageLibrary() {
  const src = { Saved: [() => [...saves].reverse(), "Tap Save on a video and it will wait for you here."], Liked: [() => [...likes].reverse(), "Double-tap a video to like it. Your likes collect here."], History: [() => hist.map(x => x[0]), "Videos you watch show up here."] };
  const tabs = h("div", { class: "chips" }), out = h("div"); let g;
  const draw = () => {
    if (g) { g.stop(); g = null; }
    const ids = src[libTab][0](), vs = ids.map(id => byId.get(id)).filter(Boolean), gone = !FULL || libTab === "History" ? [] : ids.filter(id => !byId.has(id));
    tabs.replaceChildren(...Object.keys(src).map(k => chip(k, libTab === k, () => { libTab = k; draw(); })), libTab === "History" && vs.length ? h("button", { type: "button", class: "chip", onclick: () => { hist = []; positions.clear(); watched = 0; store.set("history", []); draw(); } }, "Clear history") : "");
    if (vs.length) g = grid(vs, libTab);
    // A refresh can drop a video from the feed. What you saved still gets a link.
    const left = gone.length ? h("p", { class: "hint" }, `${plural(gone.length, "video")} here left the feed. Open on YouTube, if still there: `, ...gone.flatMap((id, i) => [i ? ", " : "", h("a", { href: "https://www.youtube.com/watch?v=" + id, target: "_blank", rel: "noopener" }, "video " + (i + 1))])) : "";
    out.replaceChildren(g || (left ? "" : h("p", { class: "none" }, src[libTab][1])), left);
  };
  draw(); pageCleanup = () => g && g.stop();
  const fs = CH.filter(c => follows.has(c.name));
  return [h("div", { class: "bar" }, h("h1", {}, "Library"), h("a", { class: "aboutlink", href: "#/about" }, "About " + NAME)), tabs, out, ...(fs.length ? [h("h2", { class: "sec" }, "Following"), h("div", { class: "chans" }, fs.map(chanRow))] : [])];
}
function pageAbout() {
  return [h("div", { class: "bar" }, h("h1", {}, "About")), h("div", { class: "prose" },
    h("p", {}, `${plural(TOTAL, "video")} from ${plural(CH.length, "channel")}: the catalog of `, h("a", { href: CATALOG }, NAME.replace("Tok", "Tube")), ", one video at a time, without the channels that don’t allow playing outside YouTube."),
    h("p", {}, "Videos people recommended on Hacker News come up more, and so do each channel’s most watched. A course comes up by its first lecture; open More on it to play the course in order."),
    h("p", {}, "Sections take turns, and so do their topics. The ones you finish, like or save come up more, and the ones you skip come up less. You can reset this under the filter button."),
    h("h2", { class: "sec" }, "Controls"),
    h("p", {}, "Swipe, scroll or press ↓ and ↑ to change video. Tap to pause, double-tap to like, hold for 2× speed. A video you leave halfway resumes where you stopped. Keys: Space, ← →, 0–9, M, L, S, F, R and /."),
    h("h2", { class: "sec" }, "Your data"),
    h("p", {}, "Likes, saves, follows and history stay in this browser, apart from the original’s. Videos play in YouTube’s own player."))];
}

// ---------- routes ----------
function route() {
  const x = location.hash.replace(/^#\/?/, ""), [p, qs] = x.split("?"), [name, arg] = p.split("/");
  if (name === "c" && chans[+arg]?.vids.length) return { name: "channel", c: chans[+arg] };
  if (name === "f") { const f = F.find(x => x.id === arg); if (f) return { name: "field", f }; }
  if (name === "v" && byId.has(arg)) return { name: "video", v: byId.get(arg) };
  if (name === "search" || name === "explore") return { name: "explore", q: new URLSearchParams(qs || "").get("q") || "" };
  if (["following", "topics", "library", "about"].includes(name)) return { name };
  return { name: "foryou" };
}
const pageScroll = new Map(); let shownHash = null;
function render() {
  const r = route(), pages = { explore: () => pageExplore(r.q), channel: () => pageChannel(r.c), topics: pageTopics, library: pageLibrary, about: pageAbout };
  if (sheet.open && !GENS[r.name]) sheet.close();
  if (!page.hidden && shownHash != null) pageScroll.set(shownHash, [page.scrollTop, shownCount]);
  if (pageCleanup) { pageCleanup(); pageCleanup = null; } pageFull = null;
  const build = pages[r.name];
  document.body.classList.toggle("paging", !!build);
  if (build) {
    theater(false); suspend(true);
    const [top, count] = pageScroll.get(location.hash) || [0, 0];
    restoreCount = count; shownCount = 0;
    page.replaceChildren(h("div", { class: "wrap" }, ...build())); restoreCount = 0; page.hidden = false; $("#stage").inert = true;
    shownHash = location.hash; page.scrollTop = top; page.focus({ preventScroll: true });
    document.title = (r.c ? r.c.name : { explore: "Explore", topics: "Topics", library: "Library", about: "About" }[r.name]) + " · " + NAME;
  } else {
    page.hidden = true; page.replaceChildren(); $("#stage").inert = false; shownHash = null;
    if (FULL && r.name === "foryou" && location.hash.startsWith("#/v/")) toast("That video isn’t in this feed any more");
    let f;
    if (r.name === "video") {
      const p = pendingList; pendingList = null;
      if (p && p.list[p.at] === r.v) {
        const from = Math.max(0, p.at - 30);
        f = makeFeed("list", listGen(p.list.slice(p.at + 1)), { label: p.label, vid: r.v.id, items: p.list.slice(from, p.at + 1), active: p.at - from });
        feeds.list = f;
      } else if (feeds.list && feeds.list.vid === r.v.id) f = feeds.list;
      else { seen.add(r.v.id); f = feeds.list = makeFeed("list", weightedGen(() => true), { label: "Shared video", mix: true, vid: r.v.id, items: [r.v] }); }
    } else if (r.name === "field") {
      const key = "f" + r.f.id, gen = () => weightedGen(() => true, [r.f]);
      f = feeds.field && feeds.field.key === key ? feeds.field : (r.f.vids.forEach(v => seen.delete(v.id)), feeds.field = makeFeed("list", gen(), { label: r.f.name, mix: true, regen: gen, key }));
    } else f = baseFeed(r.name);
    suspended = false;
    if (f === feed && slides.length) { syncTabs(); layout(); resume(); } else showFeed(f);
    if (!sheet.open) feedEl.focus({ preventScroll: true });
  }
  syncNav(r);
}
function suspend() { if (suspended) return; clearTimeout(loadTimer); clearTimeout(errTimer); suspended = true; if (activeVid) remember(activeVid); cmdAt = performance.now(); endFast(); call("pauseVideo"); }
function resume() {
  const v = activeVid; if (!v) return;
  document.title = `${v.title} · ${NAME}`; progressAt = cmdAt = performance.now();
  if (live) { if (want) call("playVideo"); } else enterVideo(v, 0);
}
function syncTabs() {
  const list = feed.kind === "list"; $("#tabs").hidden = list; $("#listhead").hidden = !list; $("#listname").textContent = feed.label || "";
  document.querySelectorAll("[data-tab]").forEach(a => a.dataset.tab === feed.kind ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  $("#top [data-act=filters]").hidden = list;
}
function syncNav(r) {
  document.querySelectorAll("#nav [data-nav]").forEach(a => a.dataset.nav === r.name || (a.dataset.nav === "foryou" && document.body.dataset.layout !== "wide" && ["following"].includes(r.name)) ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
}
function paintNavChans() {
  const list = CH.filter(c => follows.has(c.name));
  if (!list.length) return $("#navchans").replaceChildren(...S.flatMap(s => [h("p", {}, s.name), ...s.topics.map(f => h("a", { href: "#/f/" + f.id }, h("span", { class: "disc t-" + tone(f), "aria-hidden": "true" }, initials(f.name)), h("span", {}, f.name)))]));
  $("#navchans").replaceChildren(h("p", {}, "Following"), ...list.map(c => h("a", { href: "#/c/" + c.i }, disc(c), h("span", {}, c.name))));
}
function allIn() {                // the rest of the catalog has arrived: feeds draw from all of it from here on
  for (const f of new Set([feed, ...Object.values(feeds)])) if (f && (GENS[f.kind] || f.mix)) {
    f.gen = (GENS[f.kind] || f.regen || GENS.foryou)();
    if (f.done) { f.done = false; if (f.items[f.items.length - 1] === null) { f.items.pop(); if (f === feed) { const s = slides.pop(); if (s) s.remove(); f.active = Math.min(f.active, Math.max(0, f.items.length - 1)); } } }
  }
  paintNavChans();
  if (page.hidden) { if (feed) { extend(); if (!activeVid) setActive(feed.active, true); else for (let j = feed.active + 1; j <= feed.active + 2 && j < slides.length; j++) { fillSlide(j); slides[j].inert = true; } } }
  else if (pageFull) pageFull(); else render();
}
let navs = 0;                    // steps taken inside the site, so Back never leaves it
addEventListener("hashchange", () => { navs++; render(); });
// tapping For You while already there gives a fresh feed
$("#nav").addEventListener("click", e => { if (e.target.closest("[data-nav=foryou]") && V.length && route().name === "foryou") { e.preventDefault(); surprise(); } });

// ---------- keyboard ----------
addEventListener("keydown", e => {
  if (e.ctrlKey || e.metaKey || e.altKey || !V.length || sheet.open) return;
  const typing = e.target.matches("input:not([type=range]),textarea"), k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (typing) return;
  if (k === "/") { e.preventDefault(); if (route().name !== "explore") { location.hash = "#/explore"; setTimeout(() => $("#page input")?.focus(), 60); } else $("#page input")?.focus(); return; }
  if (!page.hidden) { if (k === "Escape") navs ? history.back() : location.hash = "#/"; return; }
  if ((k === " " || k === "Enter") && e.target.closest("button,a")) return;
  const d = call("getDuration") || (activeVid ? activeVid.dur : 0);
  const run = { ArrowDown: () => step(1), j: () => step(1), n: () => step(1), PageDown: () => step(1), ArrowUp: () => step(-1), k: () => step(-1), p: () => step(-1), PageUp: () => step(-1),
    " ": toggle, ArrowLeft: () => seekTo(progress - 10), ArrowRight: () => seekTo(progress + 10), m: () => setMuted(!muted), l: () => setMark("like"), c: () => setSubs(!subs), s: () => setMark("save"),
    f: () => theater(), t: () => theater(), r: surprise, Escape: () => theater(false) }[k] || (/^\d$/.test(k) ? () => seekTo(d * k / 10) : null);
  if (run) { e.preventDefault(); if (!e.repeat || k.startsWith("Arrow")) run(); }
});

// ---------- start ----------
async function start() {
  const box = $("#loading"); box.hidden = false; box.replaceChildren(h("p", {}, "Loading videos…"));
  try { await loadCatalog(); }
  catch { box.replaceChildren(h("p", {}, "The video list couldn’t be loaded. Check your connection and try again."), h("button", { type: "button", class: "cta", onclick: start }, "Try again")); return; }
  box.hidden = true; paintDot(); paintSound(); paintNavChans(); loadApi();
  if (/^#\/(v|c)\//.test(location.hash) && route().name === "foryou") { box.hidden = false; try { await full; } catch {} box.hidden = true; }      // a link to a video from the rest
  render(); full.then(allIn, () => toast("Some videos couldn’t be loaded. Reload to try again."));
}
start();
