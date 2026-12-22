// The Photos page: a full-screen slideshow of the family's photos. Swipe left = next, right = the one before (a
// finger, a touchscreen that acts as a mouse, a pen); going back walks through what was shown; the arrows do the
// same; a tap shows / hides the buttons; Pause / Play; it moves on by itself; Full screen covers the sidebar; while it
// plays the screen doesn't go back to Home or start the photo frame. Photos: the fixture folder (tools/fixtures/photos).
module.exports = async (page, h) => {
  const R = {}; const ok = (k, v, i) => { R[k] = v; h.log(`${v ? "PASS" : "FAIL"}  ${k}${i !== undefined ? "  — " + JSON.stringify(i) : ""}`); };
  const until = async (fn, n = 40) => { for (let i = 0; i < n && !(await fn()); i++) await h.sleep(250); return fn(); };
  const cdp = await page.context().newCDPSession(page);
  const shown = () => page.evaluate(() => [...document.querySelectorAll(".ph-slide.on .ph-img")].map((i) => i.getAttribute("src")).join("+"));
  const ui = () => page.evaluate(() => document.querySelector(".ph-root").classList.contains("ph-ui"));
  const stage = () => page.evaluate(() => { const r = document.querySelector(".ph-stage").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; });
  const settled = () => h.sleep(900);
  const finger = async (dx, dy = 0) => {
    const s = await stage();
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: s.x, y: s.y }] });
    for (let i = 1; i <= 8; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: s.x + (dx * i) / 8, y: s.y + (dy * i) / 8 }] }); await h.sleep(20); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await settled();
  };
  const mouse = async (dx) => { const s = await stage(); await page.mouse.move(s.x, s.y); await page.mouse.down(); for (let i = 1; i <= 8; i++) { await page.mouse.move(s.x + (dx * i) / 8, s.y); await h.sleep(20); } await page.mouse.up(); await settled(); };
  const pen = async (dx) => {
    const s = await stage(), ev = (type, x, buttons) => cdp.send("Input.dispatchMouseEvent", { type, x, y: s.y, button: "left", buttons, clickCount: 1, pointerType: "pen" });
    await ev("mouseMoved", s.x, 0); await ev("mousePressed", s.x, 1);
    for (let i = 1; i <= 8; i++) { await ev("mouseMoved", s.x + (dx * i) / 8, 1); await h.sleep(20); }
    await ev("mouseReleased", s.x + dx, 0); await settled();
  };
  const tapAt = async (x, y) => { await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await h.sleep(60); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await h.sleep(400); };
  const sb = (code) => page.evaluate(code);
  // a button: the buttons fade out after a few seconds, so bring them back first (a tap on the photo)
  const button = async (sel) => { if (!(await ui())) { const c = await stage(); await tapAt(c.x, c.y); } await h.tap(sel); };

  ok("the sidebar has a Photos page", await page.evaluate(() => /Photos/.test(document.querySelector(".os-page-photos")?.textContent || "")));
  await h.tap(".os-page-photos");
  ok("a photo fills the page (beside the sidebar, over the header)", await until(async () => !!(await shown())) && await page.evaluate(() => {
    const r = document.querySelector(".ph-root").getBoundingClientRect(), img = document.querySelector(".ph-slide.on .ph-img");
    const top = document.elementFromPoint(r.x + r.width / 2, 20);
    return r.top <= 0 && r.bottom >= innerHeight - 1 && r.right >= innerWidth - 1 && r.left > 50 && r.left < 120 && img.naturalWidth > 0 && !!top.closest(".ph-root");
  }));
  const headerShown = () => page.evaluate(() => getComputedStyle(document.querySelector(".region.top.bar")).visibility !== "hidden");
  ok("the header bar steps aside on this page (nothing drawn over the photo)", !(await headerShown()));
  await h.shot("photos-page");
  const A = await shown();

  // swipes: left = next, right = back (through what was shown)
  await finger(-500);
  const B = await shown();
  ok("a finger swipe left → the next photo", !!B && B !== A, { A, B });
  await finger(500);
  ok("a finger swipe right → back to the one before", (await shown()) === A);
  await finger(500);
  ok("…at the first one, a swipe right just springs back", (await shown()) === A && await page.evaluate(() => /translateX\(0(px)?\)|none|^$/.test(document.querySelector(".ph-slide.on").style.transform)));
  await mouse(-500);
  ok("a mouse drag left (a touchscreen that acts as a mouse) → forward again, to the same next photo", (await shown()) === B);
  await pen(-500);
  const C = await shown();
  ok("a pen drag left (a touchscreen that acts as a pen) → a new photo", !!C && C !== B && C !== A, { C });
  await pen(500);
  ok("…and a pen drag right goes back", (await shown()) === B);
  await finger(60);
  ok("a short drag isn't a swipe: the photo stays", (await shown()) === B);
  await finger(0, -500);
  ok("an up / down swipe doesn't change the photo", (await shown()) === B);

  // buttons: a tap shows / hides them; the arrows
  const s = await stage();
  const before = await ui();
  await tapAt(s.x, s.y);
  ok("a tap shows or hides the buttons", (await ui()) === !before);
  await button(".ph-next"); await settled();
  ok("the right arrow → the next photo (the one seen before)", (await shown()) === C);
  await button(".ph-prev"); await settled();
  ok("the left arrow → the one before", (await shown()) === B);
  ok("the buttons hide by themselves after a few seconds", await until(async () => !(await ui()), 30));

  // plays by itself; Pause stops it
  const p0 = await shown();
  ok("it moves on by itself (every photos.intervalSeconds — 5 s here)", await until(async () => (await shown()) !== p0, 40));
  await button(".ph-play");
  ok("Pause → the button says Play", await page.evaluate(() => document.querySelector(".ph-play").getAttribute("aria-label") === "Play"));
  const p1 = await shown(); await h.sleep(6500);
  ok("…and the photo stays", (await shown()) === p1);

  // while it plays: no going back to Home, no photo frame; paused: the usual
  await button(".ph-play");
  ok("Play → the button says Pause again", await page.evaluate(() => document.querySelector(".ph-play").getAttribute("aria-label") === "Pause"));
  await sb(() => { const m = MM.getModules().withClass("MMM-OpenSky-Sidebar")[0]; m.lastActivity = Date.now() - 60 * 60 * 1000; m.idleHandled = false; return m.checkIdle(); });
  await h.sleep(500);
  ok("playing: an hour without a touch doesn't send it back to Home", await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Sidebar")[0].activeIndex === MM.getModules().withClass("MMM-OpenSky-Sidebar")[0].config.pages.find((p) => p.key === "photos").index));
  await sb(() => { const m = MM.getModules().withClass("MMM-OpenSky-Sidebar")[0]; m.frameMinutes = 1; m.lastActivity = Date.now() - 60 * 60 * 1000; return m.checkFrame(); });
  await h.sleep(1200);
  ok("…nor start the photo frame", !(await page.evaluate(() => !!document.querySelector(".os-frame"))));

  // full screen
  await button(".ph-full"); await h.sleep(400);
  ok("Full screen covers the sidebar too", await page.evaluate(() => { const r = document.querySelector(".ph-root").getBoundingClientRect(); return r.left <= 0 && !!document.elementFromPoint(40, innerHeight / 2).closest(".ph-root"); }));
  await h.shot("photos-full");
  const inFull = await shown();
  await finger(-500);
  ok("…swiping works there too (a photo still loading slides in when it arrives)", await until(async () => (await shown()) !== inFull, 20));
  await button(".ph-full"); await h.sleep(400);
  ok("…and the button brings the sidebar back", await page.evaluate(() => !!document.elementFromPoint(40, innerHeight / 2).closest(".os-side-wrap")));

  // paused: the screen goes back to Home after the quiet minutes, as always
  await button(".ph-play");
  await sb(() => { const m = MM.getModules().withClass("MMM-OpenSky-Sidebar")[0]; m.lastActivity = Date.now() - 60 * 60 * 1000; m.idleHandled = false; return m.checkIdle(); });
  await h.sleep(800);
  ok("paused: a long quiet time goes back to Home, as usual", await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Sidebar")[0].activeIndex === 0));
  ok("…where the header bar is back", await headerShown());

  const f = Object.entries(R).filter(([, v]) => !v).map(([k]) => k);
  h.log(`SUMMARY: ${f.length ? "FAILED: " + f.join("; ") : "ALL CHECKS PASSED"} (${Object.keys(R).length} checks)`);
};
module.exports.patchSettings = (s) => {
  s.pages = ["home", "photos", ...s.pages.filter((p) => p !== "home" && p !== "photos")];
  s.photos = { ...(s.photos || {}), intervalSeconds: 5 };
};
