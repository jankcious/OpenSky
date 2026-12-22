/* MMM-OpenSky-Calendars — the family's calendar sources (no screen of its own).
 * Fetches each source on the Pi (node helper) and broadcasts all events together as CALENDAR_EVENTS, the standard
 * MagicMirror notification, so the Home page, the month view and the header's birthday countdown all see them.
 * Each event carries calendarName (the source's name) and color (its color: palette or code), like MagicMirror's calendar.
 * Status for a settings page: OPENSKY_CALENDAR_STATUS { name: "ok" | "error message" }.
 * Calendars on / off for now (the Calendars button on Home and the Calendar page): OPENSKY_CALENDAR_HIDE { hidden: [names] }
 *   → their events leave every page; OPENSKY_CALENDAR_SOURCES { sources: [{ name, color }], hidden } says what there is.
 *   Not saved: everything is back on after a restart and when the screen goes back to Home by itself (OPENSKY_IDLE_RESET).
 */
Module.register("MMM-OpenSky-Calendars", {
  defaults: {
    sources: [],          // [{ name, type: "local" | "link" | "caldav", url (public links only), color, fetchMinutes }]
    days: 400             // how far ahead (and back) to keep events
  },

  getScripts() { return ["modules/opensky-lib/client/opensky-client.js"]; },

  start() {
    this.events = new Map();   // source name → events
    this.status = {};
    this.filter = [];          // profile names picked in the top bar; empty = everything
    this.offCalendars = [];    // calendars switched off for now (by name)
    this.sendSocketNotification("OS_CAL_START", {
      // everything a source type needs (holidays: country/region; google: calendarId) — no colors, no secrets here
      sources: this.config.sources.map((s) => ({ name: s.name, type: s.type || "link", url: s.url || null, fetchMinutes: s.fetchMinutes,
        country: s.country, region: s.region, calendarId: s.calendarId })),
      days: this.config.days
    });
  },

  socketNotificationReceived(n, p) {
    if (n === "OS_CAL_EVENTS") {
      this.events.set(p.name, Array.isArray(p.events) ? p.events : []);
      this.status[p.name] = "ok";
      this.broadcast();
    } else if (n === "OS_CAL_ERROR") {
      this.status[p.name] = p.message;
      Log.warn(`${this.name}: ${p.name}: ${p.message}`);
      this.sendNotification("OPENSKY_CALENDAR_STATUS", { ...this.status });
    }
  },

  broadcast() {
    let list = [];
    const pickup = [];
    for (const src of this.config.sources) {
      const evs = this.events.get(src.name) || [];
      // a trash/recycling calendar isn't shown as events: the Home page turns it into pickup icons
      if (src.role === "pickup") { evs.forEach((ev) => pickup.push({ title: ev.title, startDate: ev.startDate, fullDayEvent: ev.fullDayEvent })); continue; }
      const EC = window.OpenSkyEventColors, own = EC ? EC.colorOf(src.color) : null;   // a palette name or a color code
      const color = own ? EC.pair(own)[1] : "";
      // symbol: [] — MagicMirror's calendar always sets it and CalendarExt3 requires it (calls symbol.join)
      for (const ev of evs) list.push({ ...ev, calendarName: src.name, color, colorName: src.color || null, symbol: [] });
    }
    const out = this.applyFilter(list).filter((ev) => !this.offCalendars.includes(ev.calendarName));
    out.sort((a, b) => Number(a.startDate) - Number(b.startDate));
    this.sendNotification("CALENDAR_EVENTS", out);
    if (this.config.sources.some((src) => src.role === "pickup")) this.sendNotification("OPENSKY_PICKUP_EVENTS", pickup);
    this.sendNotification("OPENSKY_CALENDAR_STATUS", { ...this.status });
  },

  /* Profile filter (the circles in the top bar): keep an event when its calendar is linked to the picked profile.
   * Holidays always stay; a calendar linked to nobody shows only when nobody is picked. */
  applyFilter(list) {
    if (!this.filter.length) return list;
    const src = new Map(this.config.sources.map((s) => [s.name, s]));
    return list.filter((ev) => {
      const s = src.get(ev.calendarName) || {};
      return s.type === "holidays" || ev.calendarName === "Holidays" || (s.profiles || []).some((p) => this.filter.includes(p));
    });
  },

  // the calendars someone can switch off (not the trash-day calendar: it's icons, not events)
  sendSources() {
    const sources = this.config.sources.filter((s) => s.role !== "pickup").map((s) => ({ name: s.name, color: s.color || null }));
    this.sendNotification("OPENSKY_CALENDAR_SOURCES", { sources, hidden: [...this.offCalendars] });
  },
  setOff(names) {
    const known = new Set(this.config.sources.map((s) => s.name));
    this.offCalendars = [...new Set((Array.isArray(names) ? names : []).map(String).filter((x) => known.has(x)))];
    this.sendSources();
    if (this.events.size) this.broadcast();
  },

  notificationReceived(n, p) {
    if (n === "DOM_OBJECTS_CREATED") { this.sendSources(); return; }
    if (n === "OPENSKY_CALENDAR_HIDE") { this.setOff(p && p.hidden); return; }
    // after a while without a touch, every calendar is back on
    if (n === "OPENSKY_IDLE_RESET") { if (this.offCalendars.length) this.setOff([]); return; }
    if (n === "OPENSKY_PROFILE_FILTER") { this.filter = Array.isArray(p && p.selected) ? p.selected : []; if (this.events.size) this.broadcast(); return; }
    // a page that asks again (e.g. after a reload) gets the current list
    if (n === "OPENSKY_CALENDAR_REFRESH" && this.events.size) this.broadcast();
    // after an edit: fetch that source again now (instead of at its next interval)
    if (n === "OPENSKY_CALENDAR_REFETCH") this.sendSocketNotification("OS_CAL_REFETCH", p || {});
  }
});
