// A web page saved under the key "photos" before the Photos page existed keeps working: it's renamed "photos-web"
// on the screen and in opensky.json / secrets.json (its PIN goes with it), and the built-in page doesn't replace it.
module.exports = async (page, h) => {
  const R = {}; const ok = (k, v, i) => { R[k] = v; h.log(`${v ? "PASS" : "FAIL"}  ${k}${i !== undefined ? "  — " + JSON.stringify(i) : ""}`); };
  const until = async (fn, n = 40) => { for (let i = 0; i < n && !(await fn()); i++) await h.sleep(250); return fn(); };
  const fs = require("fs"), path = require("path"), OUT = path.join(__dirname, "..", "out");
  const read = (f) => JSON.parse(fs.readFileSync(path.join(OUT, f), "utf8"));
  ok("the old \"photos\" web page is still in the sidebar (as photos-web), with its own label", await page.evaluate(() => /Immich/.test(document.querySelector(".os-page-photos-web")?.textContent || "") && !document.querySelector(".os-page-photos")));
  const s = await until(() => { const x = read("opensky.test.json"); return !x.embeds.photos && x.embeds["photos-web"] ? x : null; });
  const sec = read("secrets.test.json");
  ok("…renamed in opensky.json (pages too) and secrets.json (with its PIN)", !!s && s.pages.includes("photos-web") && !s.pages.includes("photos") && sec.embeds["photos-web"]?.pin === "1357" && !sec.embeds.photos, { pages: s && s.pages, sec: Object.keys(sec.embeds || {}) });
  await h.tap(".os-page-photos-web"); await h.sleep(1000);
  ok("…and it still asks for its PIN", await page.evaluate(() => !!document.querySelector(".opensky-embed-photos-web .oe-key, .opensky-embed-photos-web [class*=pin]")));
  const f = Object.entries(R).filter(([, v]) => !v).map(([k]) => k);
  h.log(`SUMMARY: ${f.length ? "FAILED: " + f.join("; ") : "ALL CHECKS PASSED"} (${Object.keys(R).length} checks)`);
};
module.exports.patchSettings = (s) => { s.embeds = { ...(s.embeds || {}), photos: { title: "Immich", icon: "camera" } }; s.pages = ["home", "photos", ...s.pages.filter((p) => p !== "home")]; };
module.exports.patchSecrets = (sec) => { sec.embeds = { ...(sec.embeds || {}), photos: { url: "http://nas:2283", pin: "1357" } }; };
