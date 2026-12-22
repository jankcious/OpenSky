/* OpenSky drag to scroll (loaded by MMM-OpenSky-Sidebar, started once for the whole screen).
 * Touchscreens tell the computer about a finger in one of three ways, and only the first scrolls by itself:
 *   - "touch": a real touchscreen. The browser scrolls a swipe itself and says so with a pointercancel.
 *   - "mouse": some touchscreens (or the desktop's "mouse emulation") turn a finger into a mouse. A mouse drag only
 *     selects text, so nothing scrolls (Settings, Lists, the agenda, Food…) while sliders still work.
 *   - "pen": some touch monitors say they are a drawing tablet; a pen drag doesn't scroll either.
 * This makes a mouse or pen drag scroll whatever scrolls under it, with the same coasting a finger gets, and the
 * press doesn't count as a tap. A touch is left to the browser; only if the finger has clearly moved and the browser
 * still hasn't started scrolling (no pointercancel, the list hasn't moved) does this scroll it instead.
 *
 * Left alone: sliders, text boxes, dropdowns, the on-screen keyboard, web pages, a press on a scrollbar, anything
 * with touch-action: none (a swipe area of its own, like the Photos page) and anything marked data-no-drag-scroll.
 * Works when the picture is turned for a portrait screen (window.OpenSkyView: a drag is turned with it).
 *
 *   OpenSkyDragScroll.start()     — on (opensky.json screen.dragToScroll: false leaves it off)
 *   OpenSkyDragScroll.lastInput   — "touch" | "mouse" | "pen" | null: how the last press arrived (Settings shows it)
 */
(function () {
  if (window.OpenSkyDragScroll) return;
  const START = 10;                 // px of movement before a mouse/pen press becomes a drag (less = still a tap)
  const TOUCH_START = 28;           // a finger: well past the browser's own start (~15 px), so it always goes first
  const SKIP = 'input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable=""], [contenteditable="true"], webview, iframe, .okb, [data-no-drag-scroll]';

  // the page may be turned a quarter for a portrait screen (Settings → Screen): screen movement → page movement
  const toPage = (dx, dy) => (window.OpenSkyView ? window.OpenSkyView.delta(dx, dy) : { dx, dy });
  const zoom = () => parseFloat(document.body.style.zoom) || 1;   // the screen's scale (MMM-OpenSky-Sidebar applyScale)

  const scrolls = (el, axis) => {
    const cs = getComputedStyle(el), o = axis === "y" ? cs.overflowY : cs.overflowX;
    if (o !== "auto" && o !== "scroll") return false;
    return axis === "y" ? el.scrollHeight > el.clientHeight + 1 : el.scrollWidth > el.clientWidth + 1;
  };
  // the nearest box under the press that can scroll (either way); null if something on the way handles swipes itself
  const scroller = (t) => {
    for (let el = t; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      if (getComputedStyle(el).touchAction === "none") return null;
      const y = scrolls(el, "y"), x = scrolls(el, "x");
      if (y || x) return { el, y, x };
    }
    return null;
  };
  // a press on the box's own scrollbar: the scrollbar handles it
  const onScrollbar = (el, e) => {
    const r = el.getBoundingClientRect(), z = zoom();
    const p = window.OpenSkyView ? window.OpenSkyView.point(e.clientX, e.clientY) : { x: e.clientX, y: e.clientY };
    const b = window.OpenSkyView ? window.OpenSkyView.rect(el) : r;
    const lx = (p.x - b.left) / z, ly = (p.y - b.top) / z;
    return (el.offsetWidth - el.clientWidth > 2 && lx > el.clientLeft + el.clientWidth) || (el.offsetHeight - el.clientHeight > 2 && ly > el.clientTop + el.clientHeight);
  };

  let press = null, coast = 0, started = false;
  const api = { start, lastInput: null, get on() { return started; } };

  function stopCoast() { if (coast) cancelAnimationFrame(coast); coast = 0; }
  const handled = (type) => type === "mouse" || type === "pen" || type === "touch";

  function onDown(e) {
    stopCoast();
    if (e.isPrimary && handled(e.pointerType)) api.lastInput = e.pointerType;
    press = null;
    if (!handled(e.pointerType) || !e.isPrimary || (e.pointerType !== "touch" && e.button !== 0)) return;
    const t = e.target instanceof Element ? e.target : null;
    if (!t || t.closest(SKIP)) return;
    const s = scroller(t);
    if (!s || onScrollbar(s.el, e)) return;
    press = { ...s, id: e.pointerId, type: e.pointerType, x0: e.clientX, y0: e.clientY, top: s.el.scrollTop, left: s.el.scrollLeft, dragging: false, trail: [{ t: performance.now(), x: e.clientX, y: e.clientY }] };
  }

  function onMove(e) {
    if (!press || e.pointerId !== press.id) return;
    if (press.type !== "touch" && !(e.buttons & 1)) { press = null; return; }   // the button came up somewhere we didn't hear
    const m = toPage(e.clientX - press.x0, e.clientY - press.y0);
    if (!press.dragging) {
      // a finger: the browser goes first; if it has already moved the list, it's scrolling it
      if (press.type === "touch" && (press.el.scrollTop !== press.top || press.el.scrollLeft !== press.left)) { press = null; return; }
      const need = press.type === "touch" ? TOUCH_START : START;
      if (Math.abs(press.y ? m.dy : 0) < need && Math.abs(press.x ? m.dx : 0) < need) return;
      press.dragging = true;
      // a finger travels further before this takes over: continue from where it is now, so the list doesn't jump
      if (press.type === "touch") { press.x0 = e.clientX; press.y0 = e.clientY; }
      document.body.classList.add("os-drag-scrolling");   // no text selection, no hover effects while dragging
      const sel = window.getSelection && window.getSelection(); if (sel) sel.removeAllRanges();
    }
    const d = toPage(e.clientX - press.x0, e.clientY - press.y0), z = zoom();
    if (press.y) press.el.scrollTop = press.top - d.dy / z;
    if (press.x) press.el.scrollLeft = press.left - d.dx / z;
    const now = performance.now();
    press.trail.push({ t: now, x: e.clientX, y: e.clientY });
    while (press.trail.length > 2 && now - press.trail[0].t > 100) press.trail.shift();
    if (e.cancelable) e.preventDefault();
  }

  function onUp(e) {
    if (!press || e.pointerId !== press.id) return;
    const p = press; press = null;
    if (!p.dragging) return;   // a tap: nothing to do
    document.body.classList.remove("os-drag-scrolling");
    // the click this release makes is not a tap on whatever is under it
    const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
    window.addEventListener("click", eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", eat, true), 0);
    // coast on, like a finger fling, slowing down
    const a = p.trail[0], b = p.trail[p.trail.length - 1], dt = Math.max(1, b.t - a.t);
    if (performance.now() - b.t > 80) return;   // held still before letting go: no coasting
    const z = zoom(), v = toPage((b.x - a.x) / dt / z, (b.y - a.y) / dt / z);
    let vy = p.y ? -v.dy : 0, vx = p.x ? -v.dx : 0;   // px per ms
    let last = performance.now();
    const step = (now) => {
      const ms = Math.min(50, now - last); last = now;
      p.el.scrollTop += vy * ms; p.el.scrollLeft += vx * ms;
      const k = Math.pow(0.996, ms); vy *= k; vx *= k;
      coast = Math.abs(vy) + Math.abs(vx) > 0.02 ? requestAnimationFrame(step) : 0;
    };
    if (Math.abs(vy) + Math.abs(vx) > 0.1) coast = requestAnimationFrame(step);
  }

  // the browser took the touch over (it's scrolling it): stand back
  function onCancel(e) {
    if (press && e.pointerId === press.id) { press = null; document.body.classList.remove("os-drag-scrolling"); }
  }

  function start() {
    if (started) return;
    started = true;
    document.addEventListener("pointerdown", onDown, { capture: true, passive: true });
    window.addEventListener("pointermove", onMove, { capture: true, passive: false });
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onCancel, true);
    window.addEventListener("wheel", stopCoast, { capture: true, passive: true });
    const st = document.createElement("style");
    st.textContent = "body.os-drag-scrolling, body.os-drag-scrolling * { user-select: none !important; cursor: grabbing !important; }";
    document.head.appendChild(st);
  }

  window.OpenSkyDragScroll = api;
})();
