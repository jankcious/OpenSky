// Unit test for lib/photos.js (folder provider) with the synthetic photos in tools/fixtures/photos.
// Run: node tools/test-photos.js
const path = require("path");
const { createPhotoSource, readInfo } = require("../lib/photos.js");
let pass = 0, fail = 0; const ok = (k, v, i = "") => { v ? pass++ : fail++; console.log(`${v ? "PASS" : "FAIL"}  ${k} ${i}`); };
const DIR = path.join(__dirname, "fixtures", "photos");
(async () => {
  const r = readInfo(path.join(DIR, "rotated-portrait.jpg"));
  ok("1 JPEG size + EXIF orientation + date taken", r.width === 1400 && r.height === 900 && r.orientation === 6 && /^2024:07:04/.test(r.taken || ""), JSON.stringify(r));
  const src = createPhotoSource({ provider: "folder", folder: DIR, usb: false }, () => null);
  const seen = new Map();
  for (let k = 0; k < 40; k++) { const n = await src.next(); n.photos.forEach((p) => seen.set(p.id, p)); if (n.photos.length === 2) ok.pairs = (ok.pairs || 0) + 1; if (n.photos[0].portrait && n.photos.length !== 2) ok.lonelyPortrait = true; }
  ok("2 finds all 5 photos", seen.size === 5, `(${seen.size})`);
  const portraits = [...seen.values()].filter((p) => p.portrait).length;
  ok("3 portrait detection incl. the rotated one (3 portraits)", portraits === 3, `(${portraits})`);
  ok("4 portraits come in pairs", ok.pairs > 0 && !ok.lonelyPortrait, `(pairs ${ok.pairs})`);
  let stacked = 0, mixed = 0, lonely = 0, single = true;
  for (let k = 0; k < 30; k++) {
    const n = await src.next({ pair: "landscape" });
    if (n.photos.length === 2) { stacked++; if (n.photos.some((p) => p.portrait)) mixed++; } else if (!n.photos[0].portrait) lonely++;
    if ((await src.next({ pair: "none" })).photos.length !== 1) single = false;
  }
  ok("4b a portrait screen: landscape photos come two at a time (stacked), never with a portrait", stacked > 5 && mixed === 0 && lonely <= 3, `(stacked ${stacked}, mixed ${mixed}, alone ${lonely})`);
  ok("4c pair: none → always one photo", single);
  const rot = [...seen.values()].find((p) => p.date && p.date.startsWith("2024-07-04"));
  ok("5 date from EXIF", !!rot);
  const img = await src.image([...seen.keys()][0]);
  ok("6 serves image bytes by opaque id", img && img.body.length > 1000 && /image\//.test(img.type));
  ok("7 unknown id → nothing (no path tricks)", (await src.image("../../etc/passwd")) === null);
  const empty = createPhotoSource({ provider: "folder", folder: "/nonexistent-folder", usb: false }, () => null);
  ok("8 empty folder → clear error", await empty.next().then(() => false, (e) => /no photos/.test(e.message)));
  const im = createPhotoSource({ provider: "immich", url: "" }, () => null);
  ok("9 Immich without settings → explains what's missing", await im.next().then(() => false, (e) => /photos\.url/.test(e.message)));
  // Immich albums, against a fake Immich: 2 albums + a timeline; an "old" mode that refuses albumIds in search/random
  {
    const http = require("http");
    const A1 = "11111111-1111-4111-8111-111111111111", A2 = "22222222-2222-4222-8222-222222222222";
    const asset = (n, album) => ({ id: `${album.slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`, type: "IMAGE", originalFileName: `IMG_${n}.jpg`, exifInfo: { exifImageWidth: 4000, exifImageHeight: 3000, city: "Boston" }, localDateTime: "2026-05-01T12:00:00.000Z" });
    const albums = { [A1]: { id: A1, albumName: "Family Favorites", assets: [1, 2, 3, 4].map((n) => asset(n, A1)) }, [A2]: { id: A2, albumName: "Beach 2026", assets: [5, 6].map((n) => asset(n, A2)) } };
    const timeline = [7, 8, 9].map((n) => asset(n, "99999999"));
    let old = false; const bodies = [];
    const srv = http.createServer((req, res) => {
      let data = ""; req.on("data", (c) => { data += c; }); req.on("end", () => {
        const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
        if (req.headers["x-api-key"] !== "k-123") return send(401, { message: "Invalid API key" });
        if (req.method === "POST" && req.url === "/api/search/random") {
          const b = JSON.parse(data || "{}"); bodies.push(b);
          if (b.albumIds) return old ? send(400, { message: "property albumIds should not exist" }) : send(200, b.albumIds.flatMap((id) => (albums[id] ? albums[id].assets : [])));
          return send(200, timeline);
        }
        if (req.method === "GET" && req.url === "/api/albums") return send(200, Object.values(albums).map(({ assets, ...a }) => a));
        const m = req.url.match(/^\/api\/albums\/([0-9a-f-]+)$/);
        if (req.method === "GET" && m) return albums[m[1]] ? send(200, albums[m[1]]) : send(400, { message: "Not found or no album.read access" });
        send(404, {});
      });
    });
    await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    const url = `http://127.0.0.1:${srv.address().port}`, key = () => "k-123";
    const ids = async (src, turns = 12) => { const s = new Set(); for (let i = 0; i < turns; i++) (await src.next()).photos.forEach((p) => s.add(p.id)); return s; };
    const inAlbum = (set, a) => [...set].every((id) => albums[a].assets.some((x) => x.id === id));
    let got = await ids(createPhotoSource({ provider: "immich", url }, key));
    ok("9b Immich, no album: the whole timeline, as before (visibility timeline, no albumIds)", got.size === 3 && bodies.every((b) => b.visibility === "timeline" && !b.albumIds));
    bodies.length = 0;
    got = await ids(createPhotoSource({ provider: "immich", url, album: `${url}/albums/${A1}` }, key));
    ok("9c album by its link (from Immich's address bar): only that album's photos", got.size === 4 && inAlbum(got, A1) && bodies.every((b) => b.albumIds && b.albumIds[0] === A1), [...got].length);
    got = await ids(createPhotoSource({ provider: "immich", url, album: "beach 2026" }, key));
    ok("9d album by name (any case)", got.size === 2 && inAlbum(got, A2));
    got = await ids(createPhotoSource({ provider: "immich", url, album: [A1, "Beach 2026"] }, key), 20);
    ok("9e several albums: photos from each", got.size === 6);
    got = await ids(createPhotoSource({ provider: "immich", url, album: `${url}/albums/${A1}, ${url}/albums/${A2}` }, key), 20);
    ok("9e2 two album links pasted in one box: both albums", got.size === 6);
    ok("9f an album name Immich doesn't have → says so plainly", await createPhotoSource({ provider: "immich", url, album: "Holiday 1999" }, key).next().then(() => false, (e) => /no album named “Holiday 1999”/.test(e.message)));
    old = true;
    got = await ids(createPhotoSource({ provider: "immich", url, album: A2 }, key));
    ok("9g an older Immich (no albumIds in search): the album's photos from the album itself", got.size === 2 && inAlbum(got, A2));
    ok("9h a wrong album id → says where to fix it", await createPhotoSource({ provider: "immich", url, album: "33333333-3333-4333-8333-333333333333" }, key).next().then(() => false, (e) => /can't find that album/.test(e.message)));
    ok("9i a wrong API key → says which setting to check", await createPhotoSource({ provider: "immich", url, album: A1 }, () => "wrong").next().then(() => false, (e) => /photos\.immich\.apiKey/.test(e.message)));
    srv.close();
  }
  // upload + delete (the phone page)
  const fs = require("fs"), os = require("os");
  const { listFolder, savePhoto, deletePhoto } = require("../lib/photos.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "os-photos-")), o = { folder: tmp };
  const jpg = fs.readFileSync(path.join(DIR, fs.readdirSync(DIR).find((f) => /\.jpe?g$/i.test(f))));
  const a = savePhoto(o, "Beach day.JPG", jpg), b = savePhoto(o, "Beach day.jpg", jpg);
  ok("10 upload saves into the folder, never overwriting", a.name === "Beach day.jpg" && b.name === "Beach day (2).jpg" && listFolder(o).length === 2, `${a.name} / ${b.name}`);
  ok("11 the name can't escape the folder", fs.existsSync(path.join(tmp, savePhoto(o, "../../evil.jpg", jpg).name)) && fs.readdirSync(os.tmpdir()).indexOf("evil.jpg") < 0);
  ok("12 not a photo → refused (checked by content, not name)", (() => { try { savePhoto(o, "x.jpg", Buffer.from("<html>not an image at all</html>")); } catch (e) { return e.status === 400; } })());
  deletePhoto(o, a.id);
  ok("13 delete removes only that photo", listFolder(o).length === 2 && !listFolder(o).some((p) => p.id === a.id));
  ok("14 delete with an unknown id → 404, nothing removed", (() => { try { deletePhoto(o, "../../etc/passwd"); } catch (e) { return e.status === 404 && listFolder(o).length === 2; } })());
  // a photo added from the phone is in the slideshow at its next turn (no 10-minute wait); a deleted one is gone from it
  for (const f of fs.readdirSync(tmp)) fs.rmSync(path.join(tmp, f));
  const show = createPhotoSource({ provider: "folder", folder: tmp, usb: false });
  const made = []; for (let i = 0; i < 6; i++) made.push(savePhoto(o, `P${i}.jpg`, jpg).id);
  const turns = async (n) => { const out = []; for (let i = 0; i < n; i++) out.push(...(await show.next()).photos.map((x) => x.id)); return out; };
  await turns(1);                                  // several photos are lined up now
  const gone = made.slice(0, 5); gone.forEach((id) => deletePhoto(o, id));
  const left = await turns(6);
  ok("15 deleted photos never come up again, even ones already lined up", left.length >= 6 && left.every((id) => id === made[5]), left.length);
  const added = savePhoto(o, "New.jpg", jpg).id;
  ok("16 an added photo is in the slideshow right away (no 10-minute wait)", (await turns(8)).includes(added) && !!(await show.image(added)));
  const shot = savePhoto(o, "Screenshot_20261201.png", jpg);
  ok("16b a screenshot added on purpose is renamed, so the slideshow shows it", !/screen/i.test(shot.name) && (await turns(20)).includes(shot.id), shot.name);
  process.env.OPENSKY_KEEP_FREE_MB = "999999999"; const n = fs.readdirSync(tmp).length;
  ok("17 storage almost full → refused, nothing left behind", (() => { try { savePhoto(o, "Full.jpg", jpg); } catch (e) { return e.status === 507 && /almost full/.test(e.message) && fs.readdirSync(tmp).length === n; } })());
  delete process.env.OPENSKY_KEEP_FREE_MB;
  ok("18 no half-written files left in the folder", !fs.readdirSync(tmp).some((f) => f.startsWith(".")));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`SUMMARY pass=${pass} fail=${fail}`);
})();
