// Drag to scroll: a touchscreen that acts as a mouse (a user's screen: sliders worked, Settings wouldn't scroll by
// touch). A mouse drag now scrolls whatever scrolls under it — Settings, the agenda — and coasts on after a quick
// flick; the press isn't a tap on the button it started on; a plain mouse tap still presses buttons; a slider still
// slides (and nothing scrolls); no text gets selected. A real finger swipe scrolls as before.
module.exports = async (page, h) => {
  const R = {}; const ok = (k, v, i) => { R[k] = v; h.log(`${v ? "PASS" : "FAIL"}  ${k}${i !== undefined ? "  — " + JSON.stringify(i) : ""}`); };
  const until = async (fn, n = 40) => { for (let i = 0; i < n && !(await fn()); i++) await h.sleep(250); return fn(); };
  const cdp = await page.context().newCDPSession(page);
  const center = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
  const top = (sel) => page.evaluate((s) => Math.round(document.querySelector(s).scrollTop), sel);
  // a mouse drag: press, move in steps (slow: 40 ms apart; quick: 8 ms), hold still a moment if slow, let go
  const drag = async (from, dx, dy, quick = false) => {
    await page.mouse.move(from.x, from.y); await page.mouse.down();
    const n = 10;
    for (let i = 1; i <= n; i++) { await page.mouse.move(from.x + (dx * i) / n, from.y + (dy * i) / n); await h.sleep(quick ? 8 : 40); }
    if (!quick) await h.sleep(200);
    await page.mouse.up();
  };

  await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Sidebar")[0].sendNotification("OPENSKY_SETTINGS_OPEN"));
  await until(() => page.evaluate(() => !!document.querySelector('.ost-body [data-seg="pastEvents"]')));
  await h.sleep(800);
  ok("the drag-to-scroll helper is on (the default)", await page.evaluate(() => !!window.OpenSkyDragScroll && window.OpenSkyDragScroll.on));
  const BODY = ".ost-body";
  ok("Settings is long enough to scroll", await page.evaluate((s) => { const b = document.querySelector(s); return b.scrollHeight > b.clientHeight + 200; }, BODY));

  // the System button in the header: straight to Restart / Shut down, no scrolling needed (a finger tap)
  const jump = await center(".ost-jump");
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: jump.x, y: jump.y }] }); await h.sleep(60);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  ok("Settings → System (in the header) jumps to Restart OpenSky / Restart Pi / Shut down", await until(() => page.evaluate(() => {
    const b = document.querySelector(".ost-body").getBoundingClientRect(), btn = document.querySelector('.ost-system [data-act="reboot"]'), r = btn.getBoundingClientRect();
    return r.top >= b.top && r.bottom <= b.bottom && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === btn;
  }), 24), await page.evaluate(() => {
    const body = document.querySelector(".ost-body"), b = body.getBoundingClientRect(), btn = document.querySelector('.ost-system [data-act="reboot"]'), r = btn.getBoundingClientRect();
    return { top: body.scrollTop, max: body.scrollHeight - body.clientHeight, b: [b.top, b.bottom], r: [r.top, r.bottom], at: (document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) || {}).className };
  }));
  await page.evaluate((s) => { document.querySelector(s).scrollTop = 0; }, BODY); await h.sleep(300);

  // 1. a slow mouse drag up, started on a page's on/off switch: the list follows the drag, the switch isn't flipped
  const pagesBefore = await page.evaluate(() => [...document.querySelectorAll(".ost-page")].map((r) => r.querySelector(".ost-toggle").className).join());
  await page.evaluate(() => { const b = document.querySelector(".ost-body"); b.scrollTop = 0; b.scrollTop = document.querySelector(".ost-page .ost-toggle").getBoundingClientRect().top - b.getBoundingClientRect().top - 150; }); await h.sleep(300);
  const sw = await page.evaluate(() => { const t = document.querySelector(".ost-page .ost-toggle").getBoundingClientRect(); return { x: t.x + t.width / 2, y: t.y + t.height / 2 }; });
  let t0 = await top(BODY);
  await drag(sw, 0, -300);
  await h.sleep(600);
  let t1 = await top(BODY);
  const pagesAfter = await page.evaluate(() => [...document.querySelectorAll(".ost-page")].map((r) => r.querySelector(".ost-toggle").className).join());
  const zoom = await page.evaluate(() => parseFloat(document.body.style.zoom) || 1);   // a scaled screen: 300 px on the glass
  ok("mouse drag up 300 px → Settings moves 300 px under the finger, at any screen scale (no coasting after holding still)", Math.abs((t1 - t0) * zoom - 300) <= 30, { from: t0, to: t1, zoom });
  ok("…the switch the drag started on wasn't flipped (a drag isn't a tap)", pagesBefore === pagesAfter);
  ok("…no text got selected", (await page.evaluate(() => String(window.getSelection()))) === "");

  // 2. a quick flick coasts on after letting go
  t0 = await top(BODY);
  await drag(await center(BODY), 0, -150, true);
  const atRelease = await top(BODY);
  await h.sleep(900);
  t1 = await top(BODY);
  ok("a quick flick keeps coasting after letting go, like a finger", atRelease - t0 >= 100 && t1 > atRelease + 40, { start: t0, atRelease, after: t1 });

  // 3. drag back down (from the labels' side: the middle may be a text box, which is left alone)
  t0 = await top(BODY);
  const leftSide = await page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + 60, y: r.top + r.height / 2 }; }, BODY);
  await drag(leftSide, 0, 250);
  t1 = await top(BODY);
  ok("dragging down scrolls back up", t0 - t1 >= 200, { from: t0, to: t1 });

  // 4. a plain mouse tap still presses buttons
  await page.evaluate(() => document.querySelector('[data-seg="pastEvents"]').scrollIntoView({ block: "center" })); await h.sleep(300);
  await h.tap('[data-seg="pastEvents"] button[data-v="hide"]'); await h.sleep(900);
  ok("a mouse tap (no movement) still presses a button", await page.evaluate(() => document.querySelector('[data-seg="pastEvents"] button.on')?.dataset.v === "hide"));

  // 5. a slider: dragging slides it, nothing scrolls
  await page.evaluate(() => document.querySelector(".ost-slider").scrollIntoView({ block: "center" })); await h.sleep(300);
  const sl = await page.evaluate(() => { const s = document.querySelector(".ost-slider"), r = s.getBoundingClientRect(); return { x: r.x + r.width * 0.2, y: r.y + r.height / 2, w: r.width, v: s.value, id: s.dataset.id }; });
  t0 = await top(BODY);
  await drag(sl, sl.w * 0.5, 40);
  const v1 = await page.evaluate((id) => document.querySelector(`.ost-slider[data-id="${id}"]`).value, sl.id);
  t1 = await top(BODY);
  ok("a mouse drag on a slider moves the slider, and Settings doesn't scroll", v1 !== sl.v && t0 === t1, { before: sl.v, after: v1, scroll: [t0, t1] });

  // 6. a real finger swipe still scrolls (the browser's own scrolling, untouched)
  await page.evaluate((s) => { document.querySelector(s).scrollTop = 0; }, BODY); await h.sleep(300);
  const L = await center(BODY);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: L.x, y: L.y }] });
  for (let i = 1; i <= 10; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: L.x, y: L.y - i * 30 }] }); await h.sleep(16); }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await h.sleep(800);
  ok("a finger swipe scrolls Settings as before", (await top(BODY)) >= 150, await top(BODY));

  // 6b. …and only once: the browser scrolled it, so the helper stood back (a double scroll would go much further)
  await page.evaluate((s) => { document.querySelector(s).scrollTop = 0; }, BODY); await h.sleep(300);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: L.x, y: L.y }] });
  for (let i = 1; i <= 10; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: L.x, y: L.y - i * 20 }] }); await h.sleep(40); }
  await h.sleep(300);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await h.sleep(800);
  const once = await top(BODY);
  ok("…a slow finger swipe of 200 px moves it about 200 px, not twice that (the browser's scroll only)", once >= 120 && once <= 260, once);
  ok("Settings → System shows how this screen's touches arrive", await page.evaluate(() => {
    MM.getModules().withClass("MMM-OpenSky-Settings")[0].renderStatus();
    return [...document.querySelectorAll(".ost-stat")].some((s) => /Touch screen/.test(s.textContent) && /^Touch$/.test(s.children[1].textContent));
  }));

  // 6c. a touchscreen that says it's a pen (a drawing tablet): a pen drag scrolls like the mouse drag
  await page.evaluate((s) => { document.querySelector(s).scrollTop = 0; }, BODY); await h.sleep(300);
  const pen = async (type, x, y, buttons) => cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1, pointerType: "pen" });
  await pen("mouseMoved", L.x, L.y, 0); await pen("mousePressed", L.x, L.y, 1);
  for (let i = 1; i <= 10; i++) { await pen("mouseMoved", L.x, L.y - i * 25, 1); await h.sleep(40); }
  await h.sleep(200); await pen("mouseReleased", L.x, L.y - 250, 0); await h.sleep(500);
  const penTop = await top(BODY), z2 = await page.evaluate(() => parseFloat(document.body.style.zoom) || 1);
  ok("a pen drag up 250 px scrolls Settings 250 px (touch monitors that act as a pen)", Math.abs(penTop * z2 - 250) <= 30, { penTop, z2 });
  ok("…and Settings says the screen acts as a pen", await page.evaluate(() => { MM.getModules().withClass("MMM-OpenSky-Settings")[0].renderStatus(); return [...document.querySelectorAll(".ost-stat b")].some((b) => /^Acts as a pen · drag to scroll on$/.test(b.textContent)); }));

  // 6d. finger touches the browser doesn't scroll (no pointercancel, the list stays put): the helper scrolls instead
  await page.evaluate((s) => { document.querySelector(s).scrollTop = 0; }, BODY); await h.sleep(200);
  const fallback = await page.evaluate(async (s) => {
    const b = document.querySelector(s), r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const target = document.elementFromPoint(x, y);
    const ev = (type, dy) => new PointerEvent(type, { pointerId: 77, pointerType: "touch", isPrimary: true, bubbles: true, cancelable: true, clientX: x, clientY: y + dy, button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1 });
    target.dispatchEvent(ev("pointerdown", 0));
    for (let i = 1; i <= 12; i++) { window.dispatchEvent(ev("pointermove", -i * 25)); await new Promise((res) => setTimeout(res, 30)); }
    await new Promise((res) => setTimeout(res, 150));
    window.dispatchEvent(ev("pointerup", -300));
    return Math.round(b.scrollTop * (parseFloat(document.body.style.zoom) || 1));
  }, BODY);
  ok("touches the browser doesn't scroll itself: a 300 px swipe still scrolls Settings (about 250 px: it starts once the finger has clearly moved)", fallback >= 230 && fallback <= 300, fallback);

  // 6e. Settings has a scrollbar again (MagicMirror hides them all), and its handle can be dragged with a mouse
  await page.evaluate((s) => { document.querySelector(s).scrollTop = 0; }, BODY); await h.sleep(200);
  const bar = await page.evaluate((s) => { const b = document.querySelector(s), r = b.getBoundingClientRect(), z = parseFloat(document.body.style.zoom) || 1; return { w: (b.offsetWidth - b.clientWidth) * z, x: r.right - 11 * z, y: r.top + 40 * z }; }, BODY);
  ok("Settings shows a finger-sized scrollbar", bar.w / z2 >= 18, bar);
  await page.mouse.move(bar.x, bar.y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) { await page.mouse.move(bar.x, bar.y + i * 20); await h.sleep(30); }
  await page.mouse.up(); await h.sleep(300);
  ok("…dragging its handle down scrolls Settings down (the helper leaves the scrollbar alone)", (await top(BODY)) > 200, await top(BODY));
  await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Settings")[0].close()); await h.sleep(400);

  // 7. the agenda (another page's list)
  await h.tap(".os-page-calendar"); await h.sleep(2000);
  await h.tap(".os-view-agenda"); await h.sleep(800);
  const AG = ".os-ag-list";
  const long = await page.evaluate((s) => { const l = document.querySelector(s); return l.scrollHeight > l.clientHeight + 300; }, AG);
  t0 = await top(AG);
  const firstTitle = await page.evaluate(() => document.querySelector(".os-pop, .event-view") ? "popup" : "none");
  await drag(await center(AG), 0, -300);
  t1 = await top(AG);
  ok("the agenda scrolls with a mouse drag too, without opening the event under it", long && t1 - t0 >= 250 && firstTitle === "none" && (await page.evaluate(() => !document.querySelector(".event-view-overlay.visible, .event-view.visible"))), { long, from: t0, to: t1 });
  await h.shot("drag-scroll-agenda");
  await h.tap(".os-view-month");

  const f = Object.entries(R).filter(([, v]) => !v).map(([k]) => k);
  h.log(`SUMMARY: ${f.length ? "FAILED: " + f.join("; ") : "ALL CHECKS PASSED"} (${Object.keys(R).length} checks)`);
};
module.exports.writableSettings = true;
