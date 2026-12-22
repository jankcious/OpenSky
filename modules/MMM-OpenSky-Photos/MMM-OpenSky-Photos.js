/* MMM-OpenSky-Photos — the Photos page: the family's photos big, as a slideshow.
 * - Swipe left for the next photo, right for the one before (a finger, or a touchscreen that acts as a mouse or a
 *   pen); the arrows do the same. Going back walks through what was already shown (the last 200).
 * - Plays by itself every photos.intervalSeconds; Pause / Play. Full screen covers the sidebar too. A tap shows or
 *   hides the buttons (they hide by themselves after a few seconds).
 * - While it plays on the screen, the screen doesn't go back to Home or start the photo frame (the Sidebar asks busy()).
 * - Photos come from this module's node helper (the same photo settings as Home's card: a folder, a USB stick or
 *   Immich, an Immich album). The next one is always loaded ahead, so a swipe never waits. A portrait screen gets
 *   landscape photos two at a time (one above the other); a landscape screen portrait photos side by side.
 */
Module.register("MMM-OpenSky-Photos", {
  defaults: {
    photos: { provider: "folder", folder: null, usb: true, url: null, album: null, intervalSeconds: 30 },
    uiSeconds: 5,     // the buttons hide after this long without a touch
    keep: 200         // how many shown photos a swipe back can reach
  },

  getStyles() { return ["MMM-OpenSky-Photos.css"]; },
  getScripts() { return ["modules/opensky-lib/client/opensky-client.js"]; },

  start() {
    this.shots = [];        // [{ photos, ready }] — what was shown, plus the one lined up next
    this.at = -1;           // the one on the screen
    this.playing = true;
    this.onScreen = false;
    this.full = false;
    this.wantNext = false;  // a swipe / tick at the end: show the next one as soon as it's here
    this.asking = 0;
    this.sourceReady = false;
    document.addEventListener("keydown", (e) => {
      if (!this.onScreen || e.target.closest?.("input, textarea, [contenteditable]")) return;
      if (e.key === "ArrowRight") this.go(1);
      else if (e.key === "ArrowLeft") this.go(-1);
    });
  },

  svg(paths) { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`; },
  ICON: {
    prev: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>',
    pause: '<path d="M8 5v14M16 5v14"/>', play: '<path d="M7 4.5v15l12.5-7.5z"/>',
    full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', exit: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'
  },

  getDom() {
    const root = document.createElement("div");
    root.className = "ph-root ph-ui";
    root.innerHTML = `
      <div class="ph-stage" data-no-drag-scroll></div>
      <div class="ph-empty"><span class="ph-empty-ic">${window.OpenSkyIcons ? window.OpenSkyIcons.svg("photos") : ""}</span><span class="ph-msg">Loading photos…</span></div>
      <button class="ph-btn ph-side ph-prev" aria-label="Previous photo">${this.svg(this.ICON.prev)}</button>
      <button class="ph-btn ph-side ph-next" aria-label="Next photo">${this.svg(this.ICON.next)}</button>
      <div class="ph-bar">
        <button class="ph-btn ph-play" aria-label="Pause">${this.svg(this.ICON.pause)}</button>
        <button class="ph-btn ph-full" aria-label="Full screen">${this.svg(this.ICON.full)}</button>
      </div>
      <div class="ph-caption" data-no-i18n></div>`;
    const q = (s) => root.querySelector(s);
    q(".ph-prev").onclick = () => { this.go(-1); this.showUi(); };
    q(".ph-next").onclick = () => { this.go(1); this.showUi(); };
    q(".ph-play").onclick = () => { this.setPlaying(!this.playing); this.showUi(); };
    q(".ph-full").onclick = () => { this.setFull(!this.full); this.showUi(); };
    this.bindSwipe(q(".ph-stage"));
    this.root = root;
    return root;
  },

  notificationReceived(n, p) {
    if (n === "DOM_OBJECTS_CREATED") {
      this.startSource();
      // the first page is never "resumed" by MMM-pages: start it once everything is on screen
      setTimeout(() => { if (!this.hidden && !this.onScreen) this.resume(); }, 500);
    }
    else if (n === "OPENSKY_SCREEN_SLEEP") { this.asleep = !!p; this.restartTimer(); }
    else if (n === "OPENSKY_IDLE_RESET") this.setFull(false);
    else if (n === "OPENSKY_ORIENTATION") { this.shots = this.shots.slice(0, this.at + 1); this.wantNext = false; }   // the next one is paired for the new shape
  },

  startSource() {
    if (this.sourceReady) return;
    this.sourceReady = true;
    const p = this.config.photos || {};
    this.sendSocketNotification("OS_PHOTOS_INIT", { provider: p.provider, folder: p.folder, usb: p.usb, url: p.url, album: p.album });
  },

  // MagicMirror calls these when MMM-pages shows / hides the page
  resume() {
    this.onScreen = true;
    document.body.classList.add("os-photos-page");   // the header bar steps aside (css)
    this.startSource();
    if (this.at < 0) this.ask();
    this.restartTimer();
    this.showUi();
  },
  suspend() {
    this.onScreen = false;
    document.body.classList.remove("os-photos-page");
    this.restartTimer();
    this.setFull(false);
  },

  // the Sidebar: while a slideshow plays on the screen, don't go back to Home or start the photo frame
  busy() { return this.onScreen && this.playing && this.at >= 0; },

  /* ---------------- buttons ---------------- */
  showUi() {
    if (!this.root) return;
    this.root.classList.add("ph-ui");
    clearTimeout(this.uiTimer);
    this.uiTimer = setTimeout(() => this.root.classList.remove("ph-ui"), this.config.uiSeconds * 1000);
  },
  toggleUi() { if (this.root.classList.contains("ph-ui")) { clearTimeout(this.uiTimer); this.root.classList.remove("ph-ui"); } else this.showUi(); },

  setPlaying(on) {
    this.playing = !!on;
    const b = this.root && this.root.querySelector(".ph-play");
    if (b) { b.innerHTML = this.svg(on ? this.ICON.pause : this.ICON.play); b.setAttribute("aria-label", on ? "Pause" : "Play"); }
    this.restartTimer();
  },
  setFull(on) {
    this.full = !!on;
    if (!this.root) return;
    this.root.classList.toggle("ph-is-full", this.full);
    const b = this.root.querySelector(".ph-full");
    b.innerHTML = this.svg(on ? this.ICON.exit : this.ICON.full);
    b.setAttribute("aria-label", on ? "Leave full screen" : "Full screen");
  },
  restartTimer() {
    clearInterval(this.timer);
    this.timer = null;
    if (this.playing && this.onScreen && !this.asleep) this.timer = setInterval(() => this.go(1), Math.max(5, Number(this.config.photos.intervalSeconds) || 30) * 1000);
  },

  /* ---------------- swiping ---------------- */
  bindSwipe(stage) {
    const zoom = () => parseFloat(document.body.style.zoom) || 1;
    const turn = (dx, dy) => (window.OpenSkyView ? window.OpenSkyView.delta(dx, dy) : { dx, dy });
    const cur = () => stage.querySelector(".ph-slide.on");
    stage.addEventListener("pointerdown", (e) => {
      if (!e.isPrimary || (e.pointerType !== "touch" && e.button !== 0)) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, moving: false, sideways: false, trail: [{ t: performance.now(), x: e.clientX, y: e.clientY }] };
      try { stage.setPointerCapture(e.pointerId); } catch (err) { /* already gone */ }
    });
    stage.addEventListener("pointermove", (e) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      const m = turn(e.clientX - d.x, e.clientY - d.y);
      if (!d.moving) {
        if (Math.abs(m.dx) < 12 && Math.abs(m.dy) < 12) return;
        d.moving = true;
        d.sideways = Math.abs(m.dx) >= Math.abs(m.dy);
      }
      if (!d.sideways) return;
      d.dx = m.dx / zoom();
      const now = performance.now();
      d.trail.push({ t: now, x: e.clientX, y: e.clientY });
      while (d.trail.length > 2 && now - d.trail[0].t > 120) d.trail.shift();
      const c = cur();
      if (c) { c.style.transition = "none"; c.style.transform = `translateX(${d.dx}px)`; }
    });
    const end = (e, cancelled) => {
      const d = this.drag;
      if (!d || e.pointerId !== d.id) return;
      this.drag = null;
      if (!d.moving) { if (!cancelled) this.toggleUi(); return; }
      if (!d.sideways) return;
      const a = d.trail[0], b = d.trail[d.trail.length - 1];
      const v = turn(b.x - a.x, b.y - a.y).dx / Math.max(1, b.t - a.t) / zoom();   // px per ms, in the page's direction
      const w = stage.offsetWidth || 1;
      if (!cancelled && (d.dx < -w * 0.15 || v < -0.45)) this.go(1, d.dx);
      else if (!cancelled && (d.dx > w * 0.15 || v > 0.45)) this.go(-1, d.dx);
      else this.settle();
    };
    stage.addEventListener("pointerup", (e) => end(e, false));
    stage.addEventListener("pointercancel", (e) => end(e, true));
  },

  // a swipe that didn't go far enough (or nothing to go to): back into place
  settle() {
    const c = this.root && this.root.querySelector(".ph-slide.on");
    if (!c) return;
    c.style.transition = "transform .3s ease";
    c.style.transform = "translateX(0)";
  },

  /* ---------------- photos ---------------- */
  pair() { const r = this.root; return r && r.offsetHeight > r.offsetWidth ? "landscape" : "portrait"; },
  ask() {
    if (this.asking && Date.now() - this.asking < 20000) return;   // one request at a time
    this.asking = Date.now();
    this.sendSocketNotification("OS_PHOTOS_NEXT", { pair: this.pair() });
  },
  url(ph) { return `/opensky-photos/${encodeURIComponent(ph.id)}`; },

  socketNotificationReceived(n, p) {
    if (n === "OS_PHOTOS_SET") {
      this.asking = 0;
      const photos = ((p && p.photos) || []).filter((ph) => ph && ph.id).slice(0, 2);
      if (!photos.length) return;
      const shot = { photos, ready: false };
      this.shots.push(shot);
      // loaded before it's shown, so a swipe never waits for a picture
      Promise.all(photos.map((ph) => new Promise((res) => { const img = new Image(); img.onload = img.onerror = res; img.src = this.url(ph); }))).then(() => {
        shot.ready = true;
        const i = this.shots.indexOf(shot);
        if (this.at < 0 && i === 0) this.showShot(0, 0);
        else if (this.wantNext && i === this.at + 1) { this.wantNext = false; this.showShot(i, 1); }
      });
    } else if (n === "OS_PHOTOS_ERROR") {
      this.asking = 0;
      if (this.at < 0 && this.root) this.root.querySelector(".ph-msg").textContent = (p && p.message) || "No photos";
    }
  },

  go(dir, fromDx = 0) {
    if (dir < 0) {
      if (this.at <= 0) return this.settle();
      this.showShot(this.at - 1, -1, fromDx);
    } else {
      const nxt = this.shots[this.at + 1];
      if (nxt && nxt.ready) this.showShot(this.at + 1, 1, fromDx);
      else { this.wantNext = true; this.settle(); this.ask(); }
    }
    this.restartTimer();   // a swipe starts the wait for the next photo again
  },

  // put shots[i] on the screen; dir 1 = it comes in from the right, -1 from the left, 0 = fades in
  showShot(i, dir, fromDx = 0) {
    const stage = this.root && this.root.querySelector(".ph-stage"), shot = this.shots[i];
    if (!stage || !shot) return;
    const w = stage.offsetWidth || 1;
    const old = stage.querySelector(".ph-slide.on");
    const slide = this.slide(shot, stage);
    slide.style.transition = "none";
    slide.style.transform = dir ? `translateX(${dir * w + fromDx}px)` : "none";
    if (!dir) slide.style.opacity = "0";
    stage.appendChild(slide);
    void slide.offsetWidth;   // start from there
    slide.style.transition = "transform .38s ease, opacity .6s ease";
    slide.style.transform = "translateX(0)";
    slide.style.opacity = "1";
    slide.classList.add("on");
    if (old) {
      old.classList.remove("on");
      old.style.transition = "transform .38s ease, opacity .6s ease";
      old.style.transform = dir ? `translateX(${-dir * w}px)` : "none";
      if (!dir) old.style.opacity = "0";
      setTimeout(() => old.remove(), 650);
    }
    this.root.querySelector(".ph-empty")?.remove();
    this.at = i;
    this.caption(shot);
    // keep the list short: drop the oldest
    const drop = this.shots.length - this.config.keep - 1;
    if (drop > 0 && this.at > drop) { this.shots.splice(0, drop); this.at -= drop; }
    if (this.at >= this.shots.length - 1) this.ask();   // line up the next one
  },

  // One photo fills the screen (whole, on a blurred copy of itself, unless it's nearly the screen's shape);
  // two share it, side by side or stacked
  slide(shot, stage) {
    const s = document.createElement("div");
    const stacked = shot.photos.length === 2 && this.pair() === "landscape";
    s.className = "ph-slide" + (stacked ? " stack" : "");
    const W = stage.offsetWidth || 1, H = stage.offsetHeight || 1;
    const cw = shot.photos.length === 2 && !stacked ? W / 2 : W, ch = stacked ? H / 2 : H;
    shot.photos.forEach((ph) => {
      const cell = document.createElement("div");
      cell.className = "ph-cell";
      cell.innerHTML = `<div class="ph-blur"></div><img class="ph-img" alt="" draggable="false">`;
      const img = cell.querySelector(".ph-img");
      img.onload = () => { if (Math.abs(img.naturalWidth / img.naturalHeight - cw / ch) < 0.2) cell.classList.add("cover"); };
      img.src = this.url(ph);
      cell.querySelector(".ph-blur").style.backgroundImage = `url("${this.url(ph)}")`;
      s.appendChild(cell);
    });
    return s;
  },

  caption(shot) {
    const box = this.root.querySelector(".ph-caption");
    const loc = (typeof config !== "undefined" && config.locale) || "en-US";
    const one = (p) => {
      const d = p.date ? new Date(p.date) : null;
      const date = d && !isNaN(d) ? d.toLocaleDateString(loc, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "";
      return [date, p.place].filter(Boolean).join(" · ");
    };
    box.textContent = shot.photos.map(one).filter(Boolean)[0] || "";
  }
});
