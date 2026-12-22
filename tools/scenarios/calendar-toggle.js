// Calendars on / off for now: Home's Calendars button opens a switch per calendar. Switching one off takes its events
// off Home, the month view and the agenda at once; the button says "2 of 3"; Show all brings them back; the screen
// going back to Home by itself (idle) turns every calendar back on. Also: "Back to Home after" — 10 minutes unless
// set, changed in Settings at once and saved.
module.exports = async (page, h) => {
  const R = {}; const ok = (k, v, i) => { R[k] = v; h.log(`${v ? "PASS" : "FAIL"}  ${k}${i !== undefined ? "  — " + JSON.stringify(i) : ""}`); };
  const until = async (fn, n = 40) => { for (let i = 0; i < n && !(await fn()); i++) await h.sleep(250); return fn(); };
  const fs = require("fs"), path = require("path");
  const saved = () => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "out", "opensky.test.json"), "utf8"));
  const cdp = await page.context().newCDPSession(page);
  const finger = async (sel) => {
    const p = await page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] }); await h.sleep(60);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await h.sleep(600);
  };
  const homeTitles = () => page.evaluate(() => [...document.querySelectorAll(".hd-week .hd-event-title")].map((e) => e.textContent.trim()));
  const btnText = (root) => page.evaluate((r) => document.querySelector(`${r} .os-caltog-btn .os-caltog-text`)?.textContent.trim(), root);
  const row = (name) => `.os-caltog-row:nth-of-type(${name})`;

  await until(async () => (await homeTitles()).some((t) => /Soccer/.test(t)));
  const before = await homeTitles();
  ok("Home shows Family and School events to start with", before.some((t) => /Soccer practice/.test(t)) && before.some((t) => /School assembly/.test(t)), before);
  ok("Home's calendar card has a Calendars button", (await btnText(".hd-root")) === "Calendars");

  await finger(".hd-root .os-caltog-btn");
  const rows = await page.evaluate(() => [...document.querySelectorAll(".os-caltog-row")].map((r) => ({ name: r.querySelector(".os-caltog-name").textContent, on: r.classList.contains("on") })));
  ok("it lists every calendar, all on (not the trash-day calendar)", JSON.stringify(rows.map((r) => r.name)) === '["Family","School","Testers"]' && rows.every((r) => r.on), rows);
  await h.shot("calendar-toggle-popup");

  await finger(row(1));   // Family off
  ok("Family off → its switch shows off, at once", await page.evaluate(() => !document.querySelector(".os-caltog-row:nth-of-type(1)").classList.contains("on")));
  await finger(".os-caltog-done");
  const after = await homeTitles();
  ok("…Family's events leave Home; School's stay", !after.some((t) => /Soccer practice|Family dinner|Dentist/.test(t)) && after.some((t) => /School assembly/.test(t)), after);
  ok("…and the button says 2 of 3 (in the accent color)", (await btnText(".hd-root")) === "2 of 3" && await page.evaluate(() => document.querySelector(".hd-root .os-caltog-btn").classList.contains("os-caltog-some")));

  // every page follows: the month view and the agenda
  await h.tap(".os-page-calendar"); await h.sleep(2500);
  ok("the month view has no Family events either, and its own button says 2 of 3", await page.evaluate(() => !document.querySelector(".CX3 .event.calendar_Family") && !!document.querySelector(".CX3 .event.calendar_School")) && (await btnText(".os-cal-nav")) === "2 of 3");
  await h.tap(".os-view-agenda"); await h.sleep(800);
  ok("…nor the agenda", await page.evaluate(() => { const n = [...document.querySelectorAll(".os-ag-name")].map((e) => e.textContent); return n.length > 0 && !n.some((t) => /Soccer|Family dinner|Dentist/.test(t)); }));
  await h.tap(".os-view-month"); await h.sleep(500);

  // Show all, from the Calendar page's button
  await finger(".os-cal-nav .os-caltog-btn");
  await finger(".os-caltog-all");
  ok("Show all → every switch on again", await page.evaluate(() => [...document.querySelectorAll(".os-caltog-row")].every((r) => r.classList.contains("on"))));
  await finger(".os-caltog-done"); await h.sleep(800);
  ok("…and Family is back in the month view", await page.evaluate(() => !!document.querySelector(".CX3 .event.calendar_Family")));

  // switched off again, then the screen sits untouched: back to Home with everything on
  await finger(".os-cal-nav .os-caltog-btn");
  await finger(row(2));   // School off
  await page.evaluate(() => { const m = MM.getModules().withClass("MMM-OpenSky-Sidebar")[0]; m.lastActivity = Date.now() - 60 * 60 * 1000; m.idleHandled = false; return m.checkIdle(); });
  await h.sleep(1200);
  const back = await homeTitles();
  ok("idle: back on Home, the popup closed, every calendar on again", await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Sidebar")[0].activeIndex === 0 && !document.querySelector(".os-caltog-pop")) &&
    back.some((t) => /School assembly/.test(t)) && back.some((t) => /Soccer practice/.test(t)) && (await btnText(".hd-root")) === "Calendars", back);
  ok("nothing about it was saved (a restart shows everything)", !JSON.stringify(saved()).includes("hidden"));

  // Back to Home after: 10 minutes unless set; Settings changes it at once and saves it
  ok("Back to Home after: 10 minutes by default", await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Sidebar")[0].idleMinutes === 10));
  await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Sidebar")[0].sendNotification("OPENSKY_SETTINGS_OPEN"));
  await until(() => page.evaluate(() => !!document.querySelector('[data-pref="idleMinutes"]')));
  await h.sleep(500);
  ok("Settings shows it as 10 minutes", await page.evaluate(() => document.querySelector('[data-pref="idleMinutes"]').value === "10"));
  await page.evaluate(() => { const s = document.querySelector('[data-pref="idleMinutes"]'); s.value = "15"; s.dispatchEvent(new Event("change")); });
  ok("…set to 15 minutes: works at once and is saved", await until(() => saved().sidebar && saved().sidebar.idleReturnMinutes === 15) && await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Sidebar")[0].idleMinutes === 15));
  await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Settings")[0].close());

  const f = Object.entries(R).filter(([, v]) => !v).map(([k]) => k);
  h.log(`SUMMARY: ${f.length ? "FAILED: " + f.join("; ") : "ALL CHECKS PASSED"} (${Object.keys(R).length} checks)`);
};
module.exports.writableSettings = true;
