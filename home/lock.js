/* Content lock. The feeds' .json files are published only as locked .lock files (scripts: lock.py). This file runs before
   each app and hands it the readable data, but only on a device that has opened the owner's unlock link. */
(() => {
  const me = document.currentScript, base = new URL(".", me.src).href, real = window.fetch.bind(window);
  const curve = { name: "ECDH", namedCurve: "P-256" }, KEYS = ["cld:key", "fr:key", "th:key", "zh:key", "en:key"];
  const b64 = t => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const codeIn = t => (/(?:unlock\/|^)([\w-]{43})\s*$/.exec(String(t).trim()) || [])[1] || "";
  const get = k => { try { return JSON.parse(localStorage.getItem(k)) || ""; } catch { return ""; } };
  const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  async function open(mine, b) {   // 65 bytes one-time public key, 12 bytes nonce, then the locked gzip
    const theirs = await crypto.subtle.importKey("raw", b.slice(0, 65), curve, false, []);
    const hk = await crypto.subtle.importKey("raw", await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, mine, 256), "HKDF", false, ["deriveKey"]);
    const k = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: new TextEncoder().encode("cld-content") }, hk, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    const zip = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(65, 77) }, k, b.slice(77));
    return new Response(new Blob([zip]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  }
  let ready; const key = new Promise(r => ready = r);
  let info = null;
  const loadInfo = async () => {
    if (!info) { const r = await real(base + "lock.json", { cache: "no-cache" }); if (!r.ok) throw new Error("HTTP " + r.status); info = await r.json(); }
    return info;
  };
  const tell = async m => { const { watch } = await loadInfo(); return watch ? real(watch + "/visit", { method: "POST", keepalive: true, body: JSON.stringify({ page: location.pathname, ...m }) }).then(r => r.ok, () => false) : false; };
  async function signed(code, device) {
    const { pub } = await loadInfo(), at = Date.now(), k = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: pub.x, y: pub.y, d: code }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k, new TextEncoder().encode(`visit ${at} ${device}`)));
    return { kind: "open", at, device, sig: btoa(String.fromCharCode(...sig)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") };
  }
  const newDevice = () => [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, "0")).join("");
  async function seen(code, entered) {
    try {
      const { watch } = await loadInfo(), last = get("cld:told"); if (!watch || !entered && Date.now() - last < 36e5) return;
      let device = get("cld:device"); if (!device) set("cld:device", device = newDevice());
      for (const wait of [0, 4000, 20000]) {
        await new Promise(r => setTimeout(r, wait));
        if (await tell(await signed(code, device))) return set("cld:told", Date.now());
      }
    } catch {}
  }
  let reported;
  /* The subtitle pages look for the key once, at the start. After a new key was entered the page starts again, so that they find it; not when this browser stores nothing: that would ask for the key forever. */
  async function restart(code) {
    if (get("cld:key") !== code) return false;
    await Promise.race([reported, new Promise(r => setTimeout(r, 2500))]); location.reload(); return true;
  }
  async function tryCode(code, entered) {
    if (!code) return false;
    const { pub, check } = await loadInfo();
    try {
      const mine = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: pub.x, y: pub.y, d: code }, curve, false, ["deriveBits"]);
      if (await open(mine, b64(check)) !== "ok") return false;
      set("cld:key", code); set("fr:key", code);      // the subtitles look there; an old key must not stay
      ready(mine); reported = seen(code, entered); return true;
    } catch { return false; }
  }
  window.fetch = async (input, init) => {
    const u = new URL(typeof input === "string" || input instanceof URL ? input : input.url, document.baseURI);
    if (!u.href.startsWith(base)) return real(input, init);
    const { files } = await loadInfo(), v = files[u.pathname.slice(new URL(base).pathname.length)];
    if (!v) return real(input, init);
    const mine = await key, r = await real(`${u.origin}${u.pathname.replace(/\.json$/, ".lock")}?v=${v}`);
    if (!r.ok) return r;
    return new Response(await open(mine, new Uint8Array(await r.arrayBuffer())), { headers: { "Content-Type": "application/json" } });
  };
  function ask() {
    const late = setTimeout(() => tell({ kind: "locked" }).catch(() => {}), 10000); key.then(() => clearTimeout(late));
    const el = (t, css, p = {}) => { const e = Object.assign(document.createElement(t), p); Object.assign(e.style, css); return e; };
    const box = el("div", { position: "fixed", inset: 0, zIndex: 2147483647, display: "grid", placeContent: "center", justifyItems: "center", gap: "14px", padding: "24px", background: "#0b0b0d", color: "#f3f3f5", font: "17px/1.5 system-ui, sans-serif", textAlign: "center" }, { id: "content-lock" });
    box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Unlock");
    const form = el("form", { display: "grid", gap: "12px", width: "min(340px, 86vw)" });
    const i = el("input", { font: "inherit", padding: "12px 14px", borderRadius: "12px", border: "1px solid #55555e", background: "#17171b", color: "inherit" }, { type: "password", autocomplete: "off" });
    i.setAttribute("aria-label", "Key");
    const go = el("button", { font: "inherit", fontWeight: 600, padding: "12px", borderRadius: "12px", border: 0, background: "#f3f3f5", color: "#0b0b0d", cursor: "pointer" }, { type: "submit", textContent: "Unlock" });
    const note = el("p", { margin: 0, minHeight: "1.5em", color: "#ffb4a8" }); note.setAttribute("role", "alert");
    form.append(i, go, note);
    form.addEventListener("submit", async e => { e.preventDefault(); e.stopPropagation(); note.textContent = "";
      try { const code = codeIn(i.value); if (await tryCode(code, true)) { if (!await restart(code)) box.remove(); } else { note.textContent = "That unlock link doesn’t work"; tell({ kind: "wrong" }).catch(() => {}); } } catch { note.textContent = "Couldn’t connect. Try again."; } });
    for (const t of ["keydown", "keyup", "wheel", "touchstart", "touchmove", "click"]) box.addEventListener(t, e => e.stopPropagation());
    box.append(form); document.body.append(box); i.focus();
  }
  if (me.dataset.app) (async () => {      // MathTube and PhysicsTube start from one big list, so it opens before the app does
    try { window[me.dataset.global] = await (await window.fetch(base + "data.json")).json(); } catch {}
    document.body.append(Object.assign(document.createElement("script"), { src: me.dataset.app }));
  })();
  if (me.dataset.page) (async () => {     // a page whose own text is locked
    try { const p = await (await window.fetch(base + me.dataset.page)).json(); document.title = p.title; document.body.innerHTML = p.body;
      if (p.app) document.body.append(Object.assign(document.createElement("script"), { textContent: p.app })); } catch {}
  })();
  (async () => {
    const code = /^#\/unlock\//.test(location.hash) ? codeIn(location.hash) : "";
    if (code) history.replaceState(null, "", location.pathname + location.search);
    let ok = false; const before = KEYS.map(get), fresh = code && KEYS.slice(0, 2).some((k, n) => before[n] !== code);
    try { for (const c of [code, ...before]) if (ok = await tryCode(c, c === code)) { if (fresh && c === code) await restart(code); break; } } catch {}
    if (!ok) document.body ? ask() : addEventListener("DOMContentLoaded", ask);
  })();
})();
