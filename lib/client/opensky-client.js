/* OpenSky shared screen-side helpers (loaded by modules via getScripts: "modules/opensky-lib/client/opensky-client.js").
 * Defines window.OpenSkyEventColors and window.OpenSkyFit. Safe to load more than once.
 */
(function () {
  if (window.OpenSkyEventColors) return;

  /* ---------- Event colors ----------
   * Every event gets a pale background + a solid side bar from a named palette. Choose colors in opensky.json:
   *   calendar.colors.calendars: { "<calendar name>": "blue" }       — all events of one calendar
   *   calendar.colors.rules: [{ "match": "dentist", "color": "indigo" }] — title keywords (case-insensitive)
   *   calendar.sources[].color                                         — a source's own color
   * Anything else gets a palette color picked from its title, so the same title always has the same color. */
  const PALETTE = {
    pink: ["#ffc2e2", "#dd4f98"], green: ["#d7f199", "#78b014"], blue: ["#b9ddff", "#2e8bd6"],
    orange: ["#ffc9a3", "#ec7a2c"], yellow: ["#ffe882", "#cfa000"], emerald: ["#b5edc4", "#2e9e57"],
    purple: ["#cdb4ff", "#7b4ae2"], red: ["#ffb3b3", "#e04848"], teal: ["#95e8d6", "#11998e"],
    indigo: ["#b8c2ff", "#4a5bd8"], tan: ["#efd9b5", "#b8864b"], gray: ["#e5e7eb", "#9ca3af"]
  };
  const AUTO = ["pink", "green", "blue", "orange", "yellow", "emerald"];

  // a color code (#rgb / #rrggbb, any case) → "#rrggbb", else null
  const hexCode = (v) => { const m = String(v == null ? "" : v).trim().toLowerCase().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/); return m ? `#${m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1]}` : null; };
  // a palette name or a color code → the name / "#rrggbb", else null
  const colorOf = (v) => (PALETTE[v] ? v : hexCode(v));
  // the pale background that goes with a color code (the palette's pairs are about this light)
  const paleOf = (hex) => `color-mix(in srgb, ${hex} 32%, white)`;

  window.OpenSkyEventColors = {
    PALETTE,
    calendars: {},
    rules: [],
    colorOf,

    /** Called by modules with calendar.colors from the settings (any module may call it; last call wins). */
    configure(colors) {
      if (!colors) return;
      if (colors.calendars && typeof colors.calendars === "object") this.calendars = colors.calendars;
      if (Array.isArray(colors.rules)) {
        this.rules = colors.rules.filter((r) => r && r.match && colorOf(r.color))
          .map((r) => ({ re: new RegExp(String(r.match).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), color: colorOf(r.color) }));
      }
    },

    // Priority: keyword rule → calendar color in settings → the source's own color → a stable palette color.
    // A palette name, or a color code ("#rrggbb") where one was set.
    name(ev) {
      const title = String(ev.title || "").toLowerCase().replace(/\s+/g, " ").trim();
      const rule = this.rules.find((r) => r.re.test(title));
      if (rule) return rule.color;
      const cal = colorOf(this.calendars[ev.calendarName]);
      if (cal) return cal;
      const own = colorOf(ev.colorName);
      if (own) return own;
      let hash = 0;
      for (const ch of title) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
      return AUTO[hash % AUTO.length];
    },

    /** CSS custom properties for an event element: `style="${vars(ev)}"` */
    vars(ev) { const [bg, bar] = this.pair(this.name(ev)); return `--evc-bg:${bg};--evc-bar:${bar}`; },
    bar(ev) { return this.pair(this.name(ev))[1]; },
    /** [pale background, solid bar] for a palette name or a color code */
    pair(c) { const h = hexCode(c); return h ? [paleOf(h), h] : (PALETTE[c] || PALETTE.blue); }
  };

  /* ---------- Accent color ----------
   * opensky.json → look.accent: "peach" (the default), a palette color name, or a color code (#rgb / #rrggbb).
   * The same rule as lib/accent.js (the Pi's side). Used by Settings on the screen and the phone setup page. */
  window.OpenSkyAccent = {
    PEACH: "#e8663f",
    /** A palette name, "#rrggbb" (from #rgb or #rrggbb, any case), or null when it's neither. */
    normalize(v) {
      const s = String(v == null ? "" : v).trim().toLowerCase();
      if (s === "peach" || PALETTE[s]) return s;
      const m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
      return m ? `#${m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1]}` : null;
    },
    /** What someone typed into a color-code box ("3b82f6", "#3B82F6", " #abc ") → "#rrggbb", or null. */
    code(v) { const s = String(v || "").trim(); const n = this.normalize(s.startsWith("#") ? s : `#${s}`); return n && n.startsWith("#") ? n : null; },
    /** The color itself: "#rrggbb" for a name or a code. */
    hex(v) { const n = this.normalize(v); return !n || n === "peach" ? this.PEACH : n.startsWith("#") ? n : PALETTE[n][1]; },
    /** Too light for the white text on buttons (contrast below about 3:1)? */
    light(v) {
      const h = this.hex(v), c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
      return 1.05 / (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] + 0.05) < 3;
    }
  };

  /* ---------- A screen turned on its side (Settings → Screen → Orientation) ----------
   * For a portrait screen the Sidebar turns the whole page a quarter (html[data-os-rot="90" | "270"]): the browser
   * still reports touches and getBoundingClientRect() as they are on the glass. These turn them back into the page's
   * own directions, so "below", "left of" and a drag's direction stay right. Unturned: the numbers as they are. */
  window.OpenSkyView = {
    rot() { const r = Number(document.documentElement.dataset.osRot); return r === 90 || r === 270 ? r : 0; },
    /** a movement on the glass (dx, dy) → the same movement on the page */
    delta(dx, dy) { const r = this.rot(); return r === 90 ? { dx: dy, dy: -dx } : r === 270 ? { dx: -dy, dy: dx } : { dx, dy }; },
    /** a point on the glass (clientX, clientY) → the page's own x, y */
    point(x, y) { const r = this.rot(); return r === 90 ? { x: y, y: window.innerWidth - x } : r === 270 ? { x: window.innerHeight - y, y: x } : { x, y }; },
    /** el.getBoundingClientRect() in the page's own directions: { left, top, right, bottom, width, height } */
    rect(el) {
      const b = el.getBoundingClientRect(), r = this.rot(), W = window.innerWidth, H = window.innerHeight;
      const o = r === 90 ? { left: b.top, right: b.bottom, top: W - b.right, bottom: W - b.left }
        : r === 270 ? { left: H - b.bottom, right: H - b.top, top: b.left, bottom: b.right }
          : { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
      return { ...o, x: o.left, y: o.top, width: o.right - o.left, height: o.bottom - o.top };
    }
  };

  /* ---------- Two-line event names, only where there's room ----------
   * A cut-off title may wrap to a second line, but only if that can't push another event out of view. */
  window.OpenSkyFit = {
    truncated(el) { return !!el && el.scrollWidth > el.clientWidth + 1; },

    // Widen cut-off titles one at a time while `fits()` stays true (Home day tiles)
    grow(pills, titleSel, fits) {
      for (const pill of pills) {
        if (!this.truncated(pill.querySelector(titleSel))) continue;
        pill.classList.add("mf-two");
        if (!fits()) { pill.classList.remove("mf-two"); break; }
      }
    },

    // Month view: one week's event layer. CalendarExt3 places events in a grid of --maxeventlines rows
    // (grid-auto-flow: column dense); a single-day event may span 2 rows if its day has a free row.
    cx3Week(layer) {
      const evs = [...layer.querySelectorAll(":scope > .event")];
      const reset = (e) => { e.classList.remove("mf-two"); e.style.gridRow = ""; };
      evs.forEach(reset);
      const cx3 = layer.closest(".CX3");
      const lines = parseInt(getComputedStyle(cx3).getPropertyValue("--maxeventlines"), 10) || 3;
      const cols = (e) => { const m = (e.style.gridColumn || "").match(/(\d+)\s*\/\s*(\d+)/); return m ? [+m[1], +m[2]] : null; };
      const used = {};
      evs.forEach((e) => { const c = cols(e); if (c) for (let i = c[0]; i < c[1]; i++) used[i] = (used[i] || 0) + 1; });
      const shown = () => evs.filter((e) => window.OpenSkyView.rect(e).height > 1).length;
      const before = shown();
      const changed = [];
      evs.forEach((e) => {
        const c = cols(e);
        if (!c || c[1] - c[0] !== 1 || used[c[0]] + 1 > lines) return;
        if (!this.truncated(e.querySelector(".title"))) return;
        used[c[0]]++;
        e.classList.add("mf-two");
        e.style.gridRow = "span 2";
        changed.push(e);
      });
      if (!changed.length) return;
      // Safety net: if anything got hidden or clipped, undo this week
      const V = window.OpenSkyView, box = V.rect(layer);
      if (shown() < before || evs.some((e) => { const r = V.rect(e); return r.height > 1 && r.bottom > box.bottom + 1; })) changed.forEach(reset);
    },

    cx3All() {
      document.querySelectorAll(".CX3 .week .eventContainer").forEach((layer) => {
        if (layer.getBoundingClientRect().width > 0) this.cx3Week(layer);   // only while the page is visible
      });
    }
  };

  /* Shared toast: OpenSkyToast("Saved", "success" | "error" | "info"). Styles: css/opensky.css (.os-toast). */
  let toastTimer = null;
  window.OpenSkyToast = function (message, type = "info") {
    let toast = document.querySelector(".os-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.className = "os-toast";
      toast.setAttribute("role", "status");
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.dataset.type = type;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), type === "error" ? 5000 : 2500);
  };

  /* One list as a column (Home's lists card, the Lists page). Styles: lib/client/list-columns.css.
   * list = { id, title, color, items: [{ id, text, done? }], loaded, error }
   * on = { add(), check(item, row), edit(item) } — the caller sends OPENSKY_LIST_ADD / _CHECK / _EDIT. */
  const svg = (paths, w = 2.4) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
  window.OpenSkyListColumn = {
    render(list, on, { alt = false } = {}) {
      const col = document.createElement("div");
      col.className = "lc-list" + (alt ? " alt" : "");   // default colors alternate blue, peach, blue…
      const EC = window.OpenSkyEventColors, c = EC && EC.colorOf(list.color);
      if (c) {                                             // a palette name or a color code → accent, pale tint, dark text
        const solid = EC.pair(c)[1];
        col.style.setProperty("--list-accent", solid);
        col.style.setProperty("--list-tint", `color-mix(in srgb, ${solid} 7%, white)`);
        col.style.setProperty("--list-dark", `color-mix(in srgb, ${solid} 78%, black)`);
      }
      const items = list.items || [];
      col.innerHTML = `
        <div class="lc-list-head"><span class="lc-list-title"></span><span class="lc-badge">${items.filter((it) => !it.done).length}</span></div>
        <button class="lc-add-item">${svg(`<path d="M12 5v14M5 12h14"/>`, 2)}<span>Add item</span></button>
        <div class="lc-items"></div>`;
      col.querySelector(".lc-list-title").textContent = list.title || "List";
      col.querySelector(".lc-add-item").onclick = () => on.add();
      const box = col.querySelector(".lc-items");
      if (list.loaded === false) box.innerHTML = `<div class="lc-empty">Loading…</div>`;
      else if (list.error && !items.length) {
        box.innerHTML = `<div class="lc-empty lc-list-error"></div>`;
        box.firstChild.textContent = list.error;
      } else if (!items.length) {
        // (no emoji: Raspberry Pi OS has no color-emoji font)
        box.innerHTML = `<div class="lc-empty lc-all-done">${svg(`<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.8 2.8L16.5 9.5"/>`)}All done!</div>`;
      }
      items.forEach((item) => {
        const row = document.createElement("div");
        row.className = "lc-item" + (item.done ? " is-done" : "");
        row.innerHTML = `<button class="lc-check" aria-label="Check off"></button><span class="lc-item-text"></span>`;
        row.querySelector(".lc-item-text").textContent = item.text;
        row.querySelector(".lc-check").onclick = () => { if (!item.done) on.check(item, row); };
        row.querySelector(".lc-item-text").onclick = () => { if (!item.done) on.edit(item); };
        box.appendChild(row);
      });
      return col;
    }
  };

  /* Calendars on / off for now (Home's week and the Calendar page): OpenSkyCalendarToggle.button(send) → a button that
   * opens a popup with a switch per calendar; send(hiddenNames) passes the choice on (OPENSKY_CALENDAR_HIDE, handled by
   * MMM-OpenSky-Calendars). Modules hand it OPENSKY_CALENDAR_SOURCES with update(payload); every button and an open
   * popup follow. The button shows "2 of 3" while some are off, and hides itself with fewer than two calendars.
   * Styles: css/opensky.css (.os-caltog-*). */
  const calTog = { sources: [], hidden: [], buttons: new Set(), pop: null };
  const calIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M8 2.5v4M16 2.5v4M3 9.5h18"/><path d="m8.5 15 2.3 2.3 4.7-4.6"/></svg>';
  const calPaint = () => {
    const shown = calTog.sources.filter((s) => !calTog.hidden.includes(s.name)).length, all = calTog.sources.length;
    calTog.buttons.forEach((b) => {
      if (!b.isConnected) { calTog.buttons.delete(b); return; }
      b.hidden = all < 2;
      b.classList.toggle("os-caltog-some", shown < all);
      b.querySelector(".os-caltog-text").textContent = shown < all ? `${shown} of ${all}` : "Calendars";
    });
    if (calTog.pop) calTog.drawPop();
  };
  calTog.drawPop = () => {
    const o = calTog.pop, list = o.querySelector(".os-pop-body"), EC = window.OpenSkyEventColors;
    list.replaceChildren(...calTog.sources.map((s) => {
      const on = !calTog.hidden.includes(s.name), row = document.createElement("button");
      row.className = "os-caltog-row" + (on ? " on" : "");
      row.setAttribute("role", "switch"); row.setAttribute("aria-checked", String(on));
      row.innerHTML = `<span class="os-caltog-dot"></span><span class="os-caltog-name" data-no-i18n></span><span class="os-caltog-sw"><span></span></span>`;
      const c = EC && EC.colorOf(s.color);
      row.querySelector(".os-caltog-dot").style.background = c ? EC.pair(c)[1] : "#9ca3af";
      row.querySelector(".os-caltog-name").textContent = s.name;
      row.onclick = () => calTog.send(on ? [...calTog.hidden, s.name] : calTog.hidden.filter((x) => x !== s.name));
      return row;
    }));
    o.querySelector(".os-caltog-all").disabled = !calTog.hidden.length;
  };
  window.OpenSkyCalendarToggle = {
    update(p) {
      if (!p || !Array.isArray(p.sources)) return;
      calTog.sources = p.sources; calTog.hidden = Array.isArray(p.hidden) ? p.hidden : [];
      calPaint();
    },
    button(send) {
      const b = document.createElement("button");
      b.className = "os-caltog-btn";
      b.innerHTML = `${calIcon}<span class="os-caltog-text">Calendars</span>`;
      b.onclick = () => this.open(send);
      calTog.buttons.add(b);
      setTimeout(calPaint, 0);
      return b;
    },
    open(send) {
      this.close();
      calTog.send = (hidden) => { calTog.hidden = hidden; calPaint(); send(hidden); };
      const o = document.createElement("div");
      o.className = "os-pop-overlay os-caltog-pop";
      o.innerHTML = `<div class="os-pop" role="dialog"><div class="os-pop-head"><span class="os-pop-title">Show calendars</span><button class="os-pop-x" aria-label="Close">×</button></div>
        <div class="os-pop-note">Tap a calendar to hide or show its events. Everything comes back when the screen returns to Home by itself.</div>
        <div class="os-pop-body"></div><div class="os-pop-actions"><button class="os-pop-btn os-caltog-all">Show all</button><button class="os-pop-btn primary os-caltog-done">Done</button></div></div>`;
      // a tap outside closes it — only when the press started outside too
      let outside = false;
      o.addEventListener("pointerdown", (e) => { outside = e.target === o; });
      o.addEventListener("click", (e) => { if (e.target === o && outside) this.close(); });
      o.querySelector(".os-pop-x").onclick = () => this.close();
      o.querySelector(".os-caltog-done").onclick = () => this.close();
      o.querySelector(".os-caltog-all").onclick = () => calTog.send([]);
      document.body.appendChild(o);
      calTog.pop = o;
      calTog.drawPop();
    },
    close() { if (calTog.pop) { calTog.pop.remove(); calTog.pop = null; } },
    get hidden() { return [...calTog.hidden]; }
  };

  /* One icon set for the sidebar, Settings and the phone page: 24×24, 2 px round strokes (Lucide-style).
   * OpenSkyIcons.svg(name) → an <svg>; OpenSkyIcons.webPage = the icons a family can pick for a web page. */
  const ICONS = {
    calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="3"/><path d="M8 2.5v4M16 2.5v4M3 9.5h18"/><path d="M8 13.5h.01M12 13.5h.01M16 13.5h.01M8 17.5h.01M12 17.5h.01"/>',
    lists: '<path d="M3.5 6.5l1.5 1.5 3-3M3.5 12.5l1.5 1.5 3-3M3.5 18.5l1.5 1.5 3-3"/><path d="M12 7h8.5M12 13h8.5M12 19h8.5"/>',
    food: '<path d="M5 3v7a2 2 0 0 0 2 2h1v9M10 3v7M7.5 3v6"/><path d="M18 21V3c-2.2 0-4 2.2-4 6v4h4"/>',
    wordgame: '<rect x="3" y="3" width="5" height="5" rx="1.2"/><rect x="9.5" y="3" width="5" height="5" rx="1.2"/><rect x="16" y="3" width="5" height="5" rx="1.2"/><rect x="3" y="9.5" width="5" height="5" rx="1.2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1.2"/><rect x="16" y="9.5" width="5" height="5" rx="1.2"/><path d="M3 18.5h18"/>',
    smarthome: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v10.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V9"/><path d="M8.8 14.2a4.5 4.5 0 0 1 6.4 0M10.4 16.3a2.2 2.2 0 0 1 3.2 0"/><path d="M12 18.4h.01"/>',
    embed: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/>',
    timer: '<path d="M10 2h4M12 14l3-3"/><circle cx="12" cy="14" r="8"/>',
    photos: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.8"/><path d="m21 15.5-4.6-4.6a1.5 1.5 0 0 0-2.1 0L5 20"/>',
    meals: '<path d="M4 13h16a8 8 0 0 1-16 0z"/><path d="M12 13V9M9 5.5c0 1 1 1.5 1 2.5M14 4.5c0 1 1 1.5 1 2.5M3 21h18"/>',
    chores: '<path d="M10 6h10.5M10 12h10.5M10 18h10.5"/><path d="m3.5 6 1.5 1.5L8 4.5M3.5 12l1.5 1.5 3-3"/><path d="m6 16.2.8 1.6 1.7.3-1.2 1.2.3 1.7L6 20.2l-1.6.8.3-1.7-1.2-1.2 1.7-.3z"/>',
    sleep: '<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a6.5 6.5 0 0 0 11 11z"/>',
    settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
    play: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
    cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2.5 3.5h3l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.2a1.5 1.5 0 0 0 1.5-1.1l1.6-6.3H6.4"/>',
    school: '<path d="M2 9.5 12 5l10 4.5-10 4.5z"/><path d="M6 11.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.5"/><path d="M22 9.5v5"/>',
    briefcase: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3 12.5h18"/>',
    heart: '<path d="M12 20s-7.5-4.6-9.2-9.3C1.7 7.6 3.9 4.5 7 4.5c2 0 3.5 1.1 5 3 1.5-1.9 3-3 5-3 3.1 0 5.3 3.1 4.2 6.2C19.5 15.4 12 20 12 20z"/>',
    chart: '<path d="M4 20h16"/><rect x="5.5" y="11" width="3" height="6.5" rx="1"/><rect x="10.5" y="6.5" width="3" height="11" rx="1"/><rect x="15.5" y="9" width="3" height="8.5" rx="1"/>',
    cloud: '<path d="M7 18.5h10a4.5 4.5 0 0 0 .6-9 6 6 0 0 0-11.4 1.6A3.8 3.8 0 0 0 7 18.5z"/>',
    car: '<path d="M5 16.5V12l2-5h10l2 5v4.5"/><path d="M3.5 16.5h17v2.5h-3v-2.5M6.5 19v-2.5"/><circle cx="7.5" cy="13.5" r=".9"/><circle cx="16.5" cy="13.5" r=".9"/><path d="M5 12h14"/>',
    paw: '<circle cx="7" cy="10" r="1.8"/><circle cx="10.5" cy="6.5" r="1.8"/><circle cx="14.5" cy="6.5" r="1.8"/><circle cx="18" cy="10" r="1.8"/><path d="M12 12c-2.8 0-5 2.9-5 5.2 0 1.6 1.3 2.3 2.7 2.3 1 0 1.6-.5 2.3-.5s1.3.5 2.3.5c1.4 0 2.7-.7 2.7-2.3C17 14.9 14.8 12 12 12z"/>',
    book: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v15H5.5A1.5 1.5 0 0 0 4 20.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H13v15h5.5a1.5 1.5 0 0 1 1.5 1.5z"/>'
  };
  window.OpenSkyIcons = {
    paths: ICONS,
    webPage: ["embed", "smarthome", "globe", "camera", "play", "music", "cart", "food", "school", "briefcase", "heart", "chart", "cloud", "car", "paw", "book"],
    svg(name) { return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ICONS.embed}</svg>`; }
  };
})();
