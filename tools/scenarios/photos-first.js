// The Photos page as the first page: MMM-pages never "resumes" its first page, so the slideshow must start by itself
// (and count as busy: no going back to Home, no photo frame).
module.exports = async (page, h) => {
  const R = {}; const ok = (k, v, i) => { R[k] = v; h.log(`${v ? "PASS" : "FAIL"}  ${k}${i !== undefined ? "  — " + JSON.stringify(i) : ""}`); };
  const until = async (fn, n = 40) => { for (let i = 0; i < n && !(await fn()); i++) await h.sleep(250); return fn(); };
  ok("Photos first: a photo shows with no tap", await until(() => page.evaluate(() => !!document.querySelector(".ph-slide.on .ph-img"))));
  ok("…and it plays (busy: no going back, no photo frame)", await page.evaluate(() => MM.getModules().withClass("MMM-OpenSky-Photos")[0].busy()));
  const f = Object.entries(R).filter(([, v]) => !v).map(([k]) => k);
  h.log(`SUMMARY: ${f.length ? "FAILED: " + f.join("; ") : "ALL CHECKS PASSED"} (${Object.keys(R).length} checks)`);
};
module.exports.patchSettings = (s) => { s.pages = ["photos", ...s.pages.filter((p) => p !== "photos")]; };
