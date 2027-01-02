/* A small player for YouTube videos, in place of YouTube's own iframe_api script, so that no outside code runs in a page that holds the
   unlock key. It offers the part of that script's interface that the pages use, as window.YT. The video itself still plays in YouTube's
   frame, which can't see the page. The same file is in cld-source (docs/yt.js) and tube-source (yt.js). */
(() => {
  const me = document.currentScript, SILENT = 25000;       // a frame that says nothing for this long is blocked: the page's own "couldn't load" message is shown
  const EVENTS = ["onReady", "onStateChange", "onError", "onAutoplayBlocked", "onPlaybackRateChange", "onApiChange"];
  let count = 0;
  class Player {
    #frame; #old; #host; #id = "yt" + ++count; #on; #info = {}; #options = {}; #at = 0; #heard = false; #ready = false; #queue = []; #hello; #late; #listen;
    constructor(el, { host = "https://www.youtube-nocookie.com", videoId = "", width = 640, height = 390, playerVars = {}, events = {} }) {
      const old = this.#old = typeof el === "string" ? document.getElementById(el) : el, f = this.#frame = document.createElement("iframe");
      for (const a of old.attributes) f.setAttribute(a.name, a.value);
      const q = new URLSearchParams({ ...playerVars, enablejsapi: 1, origin: location.origin, widgetid: count });
      Object.assign(f, { width, height, title: "YouTube video player", allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen", referrerPolicy: "strict-origin-when-cross-origin", allowFullscreen: true });
      f.src = `${host}/embed/${encodeURIComponent(videoId)}?${q}`; this.#host = host; this.#on = events;
      addEventListener("message", this.#listen = e => { if (e.source === f.contentWindow && e.origin === host) this.#hear(e.data); });
      const hello = () => this.#say({ event: "listening" });
      f.addEventListener("load", hello); this.#hello = setInterval(hello, 250);
      this.#late = setTimeout(() => me?.dispatchEvent(new Event("error")), SILENT);
      old.replaceWith(f);
    }
    #say(m) { try { this.#frame.contentWindow?.postMessage(JSON.stringify({ ...m, id: this.#id, channel: "widget" }), this.#host); } catch {} }
    #fire(name, data) { try { this.#on[name]?.({ target: this, data }); } catch (e) { console.error(e); } }
    #hear(text) {
      let m; try { m = JSON.parse(text); } catch { return; }
      if (m?.id !== this.#id) return;
      const x = m.info;
      if (!this.#heard) { this.#heard = true; clearInterval(this.#hello); clearTimeout(this.#late); for (const e of EVENTS) this.#say({ event: "command", func: "addEventListener", args: [e] }); }
      if (m.event === "initialDelivery" || m.event === "infoDelivery") { if (x) { Object.assign(this.#info, x); if ("currentTime" in x || "playerState" in x) this.#at = performance.now(); } return; }
      if (m.event === "apiInfoDelivery") { Object.assign(this.#options, x); return; }
      if (m.event === "onStateChange") { this.#info.playerState = +x; this.#at = performance.now(); }
      if (m.event === "onReady") { if (this.#ready) return; this.#ready = true; for (const c of this.#queue.splice(0)) this.#say(c); }
      if (EVENTS.includes(m.event)) this.#fire(m.event, x);
    }
    #do(func, ...args) { const c = { event: "command", func, args }; this.#ready ? this.#say(c) : this.#queue.push(c); }
    playVideo() { this.#do("playVideo"); }
    pauseVideo() { this.#do("pauseVideo"); }
    seekTo(s, ahead = true) { this.#info.currentTime = s; this.#at = performance.now(); this.#do("seekTo", s, ahead); }
    loadVideoById(v, s) { this.#info.currentTime = v?.startSeconds ?? s ?? 0; this.#at = performance.now(); this.#do("loadVideoById", ...(s == null ? [v] : [v, s])); }
    mute() { this.#info.muted = true; this.#do("mute"); }
    unMute() { this.#info.muted = false; this.#do("unMute"); }
    setVolume(n) { this.#info.volume = n; this.#do("setVolume", n); }
    setPlaybackRate(r) { this.#do("setPlaybackRate", r); }
    loadModule(n) { this.#do("loadModule", n); }
    unloadModule(n) { this.#do("unloadModule", n); }
    setOption(n, o, v) { this.#do("setOption", n, o, v); }
    getOption(n, o) { return this.#options[n]?.[o]; }
    isMuted() { return !!this.#info.muted; }
    getVolume() { return this.#info.volume ?? 100; }
    getPlayerState() { return this.#info.playerState ?? -1; }
    getPlaybackRate() { return this.#info.playbackRate || 1; }
    getAvailablePlaybackRates() { return this.#info.availablePlaybackRates || []; }
    getDuration() { return this.#info.duration || 0; }
    getVideoUrl() { return this.#info.videoUrl || ""; }
    getVideoData() { return this.#info.videoData || {}; }
    getCurrentTime() {                                      // YouTube reports the time about four times a second; in between, count on
      const t = this.#info.currentTime || 0, d = this.getDuration();
      return this.getPlayerState() === 1 ? Math.min(t + Math.min(performance.now() - this.#at, 1000) / 1000 * this.getPlaybackRate(), d || Infinity) : t;
    }
    getIframe() { return this.#frame; }
    destroy() { clearInterval(this.#hello); clearTimeout(this.#late); removeEventListener("message", this.#listen); this.#on = {}; if (this.#frame.isConnected) this.#frame.replaceWith(this.#old); }
  }
  window.YT = { Player, PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } };
  setTimeout(() => window.onYouTubeIframeAPIReady?.());
})();
