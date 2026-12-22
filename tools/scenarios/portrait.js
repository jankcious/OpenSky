// Screen orientation (Settings → Look & extras → Screen orientation): for a screen standing on its side the whole
// page turns a quarter inside the app and switches to the tall layouts. Checked here, on the usual 1920×1080 screen:
// picked from Settings (a touch picker) it works at once and is saved; taps land where things are seen; a drag and a
// finger swipe scroll Settings the right way; a swipe on the Photos page goes the right way; the on-screen keyboard
// types; Home is laid out tall (the week above the lists); turned right, turned left, and back to landscape.
module.exports = async (page, h) => {
  const R = {}; const ok = (k, v, i) => { R[k] = v; h.log(`${v ? "PASS" : "FAIL"}  ${k}${i !== undefined ? "  — " + JSON.stringify(i) : ""}`); };
  const until = async (fn, n = 40) => { for (let i = 0; i < n && !(await fn()); i++) await h.sleep(250); return fn(); };
  const fs = require("fs"), path = require("path");
  const saved = () => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "out", "opensky.test.json"), "utf8")).look || {};
  const cdp = await page.context().newCDPSession(page);
  const rot = () => page.evaluate(() => Number(document.documentElement.dataset.osRot || 0));
  const portrait = () => page.evaluate(() => document.documentElement.classList.contains("os-portrait"));
  // where something is on the glass (the browser's own coordinates) — a tap there must reach it
  const at = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  const tap = async (sel) => { const p = await at(sel); await page.mouse.click(p.x, p.y); };
  // a movement in the page's own directions → the movement on the glass
  const glass = async (dx, dy) => { const r = await rot(); return r === 90 ? { x: -dy, y: dx } : r === 270 ? { x: dy, y: -dx } : { x: dx, y: dy }; };
  const drag = async (sel, dx, dy) => {
    const p = await at(sel), g = await glass(dx, dy);
    await page.mouse.move(p.x, p.y); await page.mouse.down();
    for (let i = 1; i <= 10; i++) { await page.mouse.move(p.x + (g.x * i) / 10, p.y + (g.y * i) / 10); await h.sleep(40); }
    await h.sleep(200); await page.mouse.up(); await h.sleep(400);
  };
  const swipe = async (sel, dx, dy) => {
    const p = await at(sel), g = await glass(dx, dy);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y }] });
    for (let i = 1; i <= 10; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: p.x + (g.x * i) / 10, y: p.y + (g.y * i) / 10 }] }); await h.sleep(30); }
    await h.sleep(200); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await h.sleep(800);
  };
  const settings = async () => {
    await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Sidebar")[0].sendNotification("OPENSKY_SETTINGS_OPEN"));
    await until(() => page.evaluate(() => !!document.querySelector('.ost-body [data-pref="orientation"]')));
    await h.sleep(500);
  };
  // the touch picker for Screen orientation (the real <select> is hidden behind it)
  const pickOrientation = async (label) => {
    await page.evaluate(() => document.querySelector('[data-pref="orientation"]').closest(".ost-row").scrollIntoView({ block: "center" }));
    await h.sleep(300);
    await tap('.ost-row:has([data-pref="orientation"]) .osp-field');
    await until(() => page.evaluate(() => !!document.querySelector(".osp-overlay .osp-option")));
    const ix = await page.evaluate((l) => [...document.querySelectorAll(".osp-overlay .osp-option")].findIndex((o) => o.textContent.trim().startsWith(l)), label);
    await tap(`.osp-overlay .osp-option:nth-of-type(${ix + 1})`);
    await h.sleep(1200);
  };

  ok("landscape to start with (no turn)", (await rot()) === 0 && !(await portrait()));
  await settings();
  ok("Settings → Look & extras has Screen orientation", await page.evaluate(() => /Screen orientation/.test(document.querySelector('.ost-row:has([data-pref="orientation"])').textContent)));
  await pickOrientation("Portrait — screen turned right");
  ok("Portrait, turned right → the page turns (270°) and gets the tall layouts, at once", (await rot()) === 270 && (await portrait()));
  ok("…and it's saved (look.orientation)", await until(() => saved().orientation === "portrait-right"), saved());
  ok("…the screen's scale stays 1 (a 1920×1080 screen standing up is 1080×1920)", await page.evaluate(() => !document.body.style.zoom || document.body.style.zoom === "1"));
  await h.shot("portrait-settings");

  // Settings scrolls the right way: a mouse drag up (on the turned page) and a finger swipe up
  const BODY = ".ost-body", top = () => page.evaluate((s) => Math.round(document.querySelector(s).scrollTop), BODY);
  await page.evaluate((s) => { document.querySelector(s).scrollTop = 0; }, BODY); await h.sleep(200);
  await drag(BODY, 0, -300);
  const t1 = await top();
  ok("turned: a mouse drag up scrolls Settings down by the same amount", Math.abs(t1 - 300) <= 30, t1);
  await page.evaluate((s) => { document.querySelector(s).scrollTop = 0; }, BODY); await h.sleep(200);
  await swipe(BODY, 0, -300);
  const t2 = await top();
  ok("turned: a finger swipe up scrolls Settings down (the browser follows the turn)", t2 >= 150, t2);

  // the on-screen keyboard types into a box on the turned page
  await page.evaluate(() => { const i = document.querySelector(".ost-hex"); i.value = ""; i.scrollIntoView({ block: "center" }); }); await h.sleep(300);
  await tap(".ost-hex");
  await until(() => page.evaluate(() => document.body.classList.contains("kb-open")));
  await h.sleep(500);
  const keyA = await page.evaluate(() => [...document.querySelectorAll(".okb button, .okb [data-key]")].findIndex((k) => k.textContent.trim().toLowerCase() === "a"));
  if (keyA >= 0) { const p = await page.evaluate((i) => { const r = [...document.querySelectorAll(".okb button, .okb [data-key]")][i].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, keyA); await page.mouse.click(p.x, p.y); await h.sleep(300); }
  ok("turned: the on-screen keyboard opens and a tap on its A types an a", /a/i.test(await page.evaluate(() => document.querySelector(".ost-hex").value)), { keyA });
  await h.shot("portrait-keyboard");
  await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Sidebar")[0].sendNotification("HIDE_KEYBOARD"));
  await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Settings")[0].close()); await h.sleep(500);

  // taps land on what's seen: the sidebar's Calendar tile, then Home's layout
  await tap(".os-page-calendar"); await h.sleep(1500);
  ok("turned: a tap on the Calendar tile opens the Calendar", await page.evaluate(() => { const sb = MM.getModules().withClass("MMM-OpenSky-Sidebar")[0]; return sb.config.pages[sb.activeIndex].key === "calendar"; }));
  await tap(".os-page-home"); await h.sleep(1500);
  const home = await page.evaluate(() => {
    const V = window.OpenSkyView, root = document.querySelector(".hd-root"), cal = V.rect(document.querySelector(".hd-calendar")), right = V.rect(document.querySelector(".hd-right"));
    return { tall: root.offsetHeight > root.offsetWidth, weekAbove: cal.bottom <= right.top + 1, wide: cal.width > root.offsetWidth * 0.9 };
  });
  ok("Home is laid out tall: the week across the top, the lists and photo below", home.tall && home.weekAbove && home.wide, home);
  await h.shot("portrait-home");

  // the Photos page: a swipe left (on the turned page) shows the next photo
  await tap(".os-page-photos");
  const shown = () => page.evaluate(() => [...document.querySelectorAll(".ph-slide.on .ph-img")].map((i) => i.getAttribute("src")).join("+"));
  await until(async () => !!(await shown()));
  await h.sleep(800);
  const A = await shown();
  await swipe(".ph-stage", -450, 0);
  const B = await shown();
  ok("turned: a swipe left on Photos → the next photo; right → back", !!B && B !== A && (await swipe(".ph-stage", 450, 0), (await shown()) === A), { A, B });
  const seen = [];
  let stacked = false;
  for (let i = 0; i < 10 && !stacked; i++) {
    await swipe(".ph-stage", -450, 0);
    const o = await page.evaluate(() => { const el = document.querySelector(".ph-slide.on"); return { cls: el.className, n: el.querySelectorAll(".ph-img").length }; });
    seen.push(o); stacked = /stack/.test(o.cls) && o.n === 2;
  }
  ok("…a portrait screen gets landscape photos two at a time, one above the other", stacked, seen);
  await h.shot("portrait-photos");
  await tap(".os-page-home"); await h.sleep(800);

  // turned left, then back to landscape
  await settings();
  await pickOrientation("Portrait — screen turned left");
  ok("Portrait, turned left → 90°, saved", (await rot()) === 90 && (await portrait()) && (await until(() => saved().orientation === "portrait-left")));
  await page.evaluate((s) => { document.querySelector(s).scrollTop = 0; }, BODY); await h.sleep(200);
  await drag(BODY, 0, -250);
  ok("turned left: a drag up scrolls Settings down too", Math.abs((await top()) - 250) <= 30, await top());
  await pickOrientation("Landscape");
  ok("Landscape → no turn, the wide layouts, and nothing left in opensky.json", (await rot()) === 0 && !(await portrait()) && (await until(() => !("orientation" in saved()))), saved());
  await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Settings")[0].close());

  const f = Object.entries(R).filter(([, v]) => !v).map(([k]) => k);
  h.log(`SUMMARY: ${f.length ? "FAILED: " + f.join("; ") : "ALL CHECKS PASSED"} (${Object.keys(R).length} checks)`);
};
module.exports.writableSettings = true;
module.exports.patchSettings = (s) => { s.pages = ["home", "calendar", "lists", "photos", ...s.pages.filter((p) => !["home", "calendar", "lists", "photos"].includes(p))]; };
