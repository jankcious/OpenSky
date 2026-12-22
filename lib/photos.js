/* OpenSky photo sources (server side). Used by MMM-OpenSky-Home's node helper.
 *
 *   { provider: "folder", folder: "~/Pictures", usb: true }   (default — no account needed)
 *       every JPEG/PNG/WebP under the folder (and under an "OpenSky" folder on any USB stick, if usb is true)
 *   { provider: "immich", url: "http://nas:2283" }            API key from secrets.json → photos.immich.apiKey
 *   { provider: "immich", url, album: "<link, id or name>" }   only that album (or a list of albums)
 *
 * next() → { photos: [{ id, date, place, portrait }] } — one photo, or two portrait photos to show side by side.
 * image(id) → { type, body } for the screen (ids are opaque: file paths never leave the Pi).
 */
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");

const IMAGE_RE = /\.(jpe?g|png|webp)$/i;
const SCREENSHOT_RE = /screen ?shot|screen_?recording/i;
const RESCAN_MS = 10 * 60 * 1000;
let changes = 0;   // photos added or deleted from the phone: the slideshow looks again at its next turn

const folderOf = (o) => {
  const f = o && o.folder ? String(o.folder) : "";
  return f ? f.replace(/^~(?=$|\/)/, os.homedir()) : path.join(os.homedir(), "Pictures");
};

/* ---------- tiny image header readers (no dependencies) ---------- */
// JPEG: size from the SOF marker, EXIF orientation (0x0112) and DateTimeOriginal (0x9003)
function jpegInfo(buf) {
  const info = {};
  let i = 2;
  while (i + 4 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1], len = buf.readUInt16BE(i + 2);
    if (marker === 0xe1 && buf.toString("ascii", i + 4, i + 8) === "Exif") Object.assign(info, exif(buf, i + 10));
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xcb)) {
      info.height = buf.readUInt16BE(i + 5); info.width = buf.readUInt16BE(i + 7);
      break;
    }
    i += 2 + len;
  }
  return info;
}
function exif(buf, tiff) {
  const out = {};
  try {
    const le = buf.toString("ascii", tiff, tiff + 2) === "II";
    const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
    const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
    const ifd = (start, wantSub) => {
      const n = u16(tiff + start);
      for (let k = 0; k < n; k++) {
        const e = tiff + start + 2 + k * 12, tag = u16(e);
        if (tag === 0x0112) out.orientation = u16(e + 8);
        if (tag === 0x9003) out.taken = buf.toString("ascii", tiff + u32(e + 8), tiff + u32(e + 8) + 19);
        if (tag === 0x8769 && wantSub) ifd(u32(e + 8), false);
      }
    };
    ifd(u32(tiff + 4), true);
  } catch (e) { /* damaged EXIF: ignore */ }
  return out;
}
function pngInfo(buf) { return buf.toString("ascii", 12, 16) === "IHDR" ? { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) } : {}; }

function readInfo(file) {
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.alloc(256 * 1024);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const b = buf.subarray(0, n);
    if (b[0] === 0xff && b[1] === 0xd8) return jpegInfo(b);
    if (b.toString("ascii", 1, 4) === "PNG") return pngInfo(b);
    return {};
  } finally { fs.closeSync(fd); }
}

/* ---------- folder provider ---------- */
class FolderPhotos {
  constructor(o) {
    this.roots = [folderOf(o)];
    this.usb = o.usb !== false;
    this.files = [];
    this.scannedAt = 0;
  }
  usbRoots() {
    if (!this.usb) return [];
    const base = path.join("/media", os.userInfo().username);
    try {
      return fs.readdirSync(base).flatMap((stick) => {
        try { return fs.readdirSync(path.join(base, stick)).filter((d) => /^opensky/i.test(d)).map((d) => path.join(base, stick, d)); } catch (e) { return []; }
      });
    } catch (e) { return []; }
  }
  scan() {
    const found = [];
    const walk = (dir, depth) => {
      if (depth > 6 || found.length > 50000) return;
      let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      for (const e of entries) {
        if (e.name.startsWith(".")) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p, depth + 1);
        else if (IMAGE_RE.test(e.name) && !SCREENSHOT_RE.test(e.name)) found.push(p);
      }
    };
    [...this.roots, ...this.usbRoots()].forEach((r) => walk(r, 0));
    this.files = found;
    this.seen = changes;
    this.byId = new Map(found.map((f) => [crypto.createHash("sha1").update(f).digest("hex").slice(0, 20), f]));
    this.idOf = new Map([...this.byId].map(([id, f]) => [f, id]));
    this.scannedAt = Date.now();
  }
  describe(file) {
    let info = {}; try { info = readInfo(file); } catch (e) { /* unreadable: still show it */ }
    let w = info.width, h = info.height;
    if ([5, 6, 7, 8].includes(info.orientation)) [w, h] = [h, w];
    // Only the camera's "date taken" (EXIF). A file's modified date is when it was copied, not when it was taken.
    const date = info.taken && /^\d{4}:\d\d:\d\d/.test(info.taken) ? info.taken.slice(0, 10).replace(/:/g, "-") + "T12:00:00Z" : null;
    return { id: this.idOf.get(file), portrait: !!(w && h && h > w), date, place: null };
  }
  async candidates(n) {
    if (!this.files.length || Date.now() - this.scannedAt > RESCAN_MS || this.seen !== changes) this.scan();
    const out = [];
    for (let k = 0; k < n && this.files.length; k++) out.push(this.describe(this.files[Math.floor(Math.random() * this.files.length)]));
    return out;
  }
  async image(id) {
    const f = this.byId && this.byId.get(id);
    if (!f) return null;
    const ext = path.extname(f).toLowerCase();
    return { type: ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg", body: await fs.promises.readFile(f) };
  }
}

/* ---------- Immich provider ----------
 * Every photo (the timeline), or only some albums: photos.album = an album's link (copied from Immich's address bar),
 * its id, or its name — or a list of them. Names are looked up once (GET /api/albums). Random photos come from
 * POST /api/search/random (with albumIds for albums); an older Immich that doesn't take albumIds there gets the
 * album's photos from GET /api/albums/<id> instead. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UUID_IN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const albumList = (v) => (Array.isArray(v) ? v : [v]).map((a) => String(a == null ? "" : a).trim()).filter(Boolean).slice(0, 20);
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
class ImmichPhotos {
  constructor(o, apiKey) { this.url = String(o.url || "").replace(/\/+$/, ""); this.apiKey = apiKey; this.albums = albumList(o.album); this.albumIds = null; }
  async api(p, init = {}) {
    const r = await fetch(`${this.url}${p}`, { ...init, headers: { "x-api-key": this.apiKey, "Content-Type": "application/json", ...(init.headers || {}) }, signal: AbortSignal.timeout(15000) });
    if (r.status === 401) throw new Error("Immich didn't accept the API key — check photos.immich.apiKey in secrets.json");
    if (r.status === 403) throw new Error("The Immich API key isn't allowed to read albums and photos — give it the album.read and asset.read permissions (or all) in Immich");
    return r;
  }
  // the albums' ids: a link or an id as it is; a name through the album list
  async resolveAlbums() {
    if (this.albumIds) return this.albumIds;
    const ids = [], names = [];
    // (one entry may hold several links or ids, e.g. pasted together)
    for (const a of this.albums) { const m = a.match(UUID_IN); if (m) ids.push(...m.map((x) => x.toLowerCase())); else names.push(a); }
    if (names.length) {
      const r = await this.api("/api/albums");
      if (!r.ok) throw new Error(`Immich albums HTTP ${r.status}`);
      const all = await r.json();
      for (const n of names) {
        const hit = (Array.isArray(all) ? all : []).find((x) => x && String(x.albumName || "").trim().toLowerCase() === n.toLowerCase());
        if (!hit || !UUID_RE.test(hit.id)) throw new Error(`Immich has no album named “${n}” — check photos.album (or paste the album's link from Immich)`);
        ids.push(hit.id);
      }
    }
    this.albumIds = [...new Set(ids)];
    return this.albumIds;
  }
  photo(a) {
    const x = a.exifInfo || {};
    let w = x.exifImageWidth, h = x.exifImageHeight;
    if (["5", "6", "7", "8"].includes(String(x.orientation))) [w, h] = [h, w];
    return { id: a.id, portrait: !!(w && h && h > w), date: a.localDateTime || a.fileCreatedAt || null, place: [x.city, x.state].filter(Boolean).join(", ") || null };
  }
  usable(a) { return a && UUID_RE.test(a.id) && (!a.type || a.type === "IMAGE") && !SCREENSHOT_RE.test(a.originalFileName || "") && !a.isTrashed; }
  async random(size, albumId) {
    const body = albumId ? { size, type: "IMAGE", withExif: true, albumIds: [albumId] } : { size, type: "IMAGE", withExif: true, visibility: "timeline" };
    const r = await this.api("/api/search/random", { method: "POST", body: JSON.stringify(body) });
    if (albumId && r.status === 400) return this.fromAlbum(size, albumId);   // an older Immich: no albumIds here
    if (!r.ok) throw new Error(`Immich search/random HTTP ${r.status}`);
    const assets = await r.json();
    return Array.isArray(assets) ? assets : [];
  }
  async fromAlbum(size, albumId) {
    const r = await this.api(`/api/albums/${albumId}`);
    if (r.status === 400 || r.status === 404) throw new Error("Immich can't find that album — check photos.album (paste the album's link from Immich)");
    if (!r.ok) throw new Error(`Immich album HTTP ${r.status}`);
    const album = await r.json();
    return shuffle((album && Array.isArray(album.assets) ? album.assets : []).filter((a) => this.usable(a))).slice(0, size);
  }
  async candidates(n) {
    if (!this.url || !this.apiKey) throw new Error("Immich needs photos.url in opensky.json and photos.immich.apiKey in secrets.json");
    const size = Math.max(n, 30);
    let assets;
    if (!this.albums.length) assets = await this.random(size, null);
    else {
      const ids = await this.resolveAlbums();
      const each = Math.max(10, Math.ceil(size / ids.length));
      assets = shuffle((await Promise.all(ids.map((id) => this.random(each, id)))).flat());
    }
    return assets.filter((a) => this.usable(a)).map((a) => this.photo(a));
  }
  async image(id) {
    if (!UUID_RE.test(id)) return null;
    const r = await fetch(`${this.url}/api/assets/${id}/thumbnail?size=preview`, { headers: { "x-api-key": this.apiKey }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    return { type: r.headers.get("content-type") || "image/jpeg", body: Buffer.from(await r.arrayBuffer()) };
  }
}

/* ---------- shared picking: no recent repeats, portraits come in pairs ---------- */
class PhotoPicker {
  constructor(source) { this.source = source; this.queue = []; this.recent = []; }
  async refill() {
    const list = await this.source.candidates(30);
    const fresh = list.filter((p) => p.id && !this.recent.includes(p.id));
    const seen = new Set();
    this.queue = (fresh.length ? fresh : list).filter((p) => p.id && !seen.has(p.id) && seen.add(p.id));
    this.pool = list;   // everything just fetched, incl. recently shown — used to find a portrait partner
  }
  // pair: which photos share the screen two at a time — "portrait" (side by side, the usual), "landscape" (one above
  // the other, for a portrait screen) or "none"
  async next({ pair = "portrait" } = {}) {
    // a photo was added or deleted from the phone: drop the ones lined up (a deleted one may be among them)
    if (this.seen !== changes) { this.seen = changes; this.queue = []; this.pool = []; }
    if (!this.queue.length) await this.refill();
    const first = this.queue.shift();
    if (!first) throw new Error("no photos found");
    const photos = [first];
    const kind = (q) => (pair === "landscape" ? !q.portrait : q.portrait);
    if (pair !== "none" && kind(first)) {
      let i = this.queue.findIndex((q) => kind(q) && q.id !== first.id);
      if (i < 0) { await this.refill(); i = this.queue.findIndex((q) => kind(q) && q.id !== first.id); }
      if (i >= 0) photos.push(this.queue.splice(i, 1)[0]);
      else {
        // small library: a recently shown one is a better partner than none
        const again = (this.pool || []).find((q) => kind(q) && q.id !== first.id);
        if (again) photos.push(again);
      }
    }
    photos.forEach((p) => this.recent.push(p.id));
    this.recent = this.recent.slice(-15);
    return { photos };
  }
  image(id) { return this.source.image(id); }
}

/* ---------- managing the folder from the phone page: list, upload, delete ----------
 * Only the photo folder itself (and its sub-folders) is touched, never a USB stick. Ids are opaque, as for the screen. */
const MAX_UPLOAD = 40 * 1024 * 1024;
// Uploads stop while the disk still has this much room: a full SD card breaks more than the slideshow (tests change it)
const KEEP_FREE_MB = () => Number(process.env.OPENSKY_KEEP_FREE_MB) || 500;
const idFor = (f) => crypto.createHash("sha1").update(f).digest("hex").slice(0, 20);
function listFolder(o) {
  const root = folderOf(o), out = [];
  const walk = (dir, depth) => {
    if (depth > 6 || out.length > 5000) return;
    let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (IMAGE_RE.test(e.name)) { try { const st = fs.statSync(p); out.push({ id: idFor(p), name: path.relative(root, p), size: st.size, added: st.mtimeMs, file: p }); } catch (err) { /* gone */ } }
    }
  };
  walk(root, 0);
  return out.sort((a, b) => b.added - a.added);
}
const findInFolder = (o, id) => listFolder(o).find((p) => p.id === id) || null;
// body: a Buffer holding a JPEG, PNG or WebP. Checks the bytes, not the name; never overwrites.
function savePhoto(o, name, body) {
  const fail = (m, status = 400) => Object.assign(new Error(m), { status });
  if (!Buffer.isBuffer(body) || body.length < 12) throw fail("That file is empty");
  if (body.length > MAX_UPLOAD) throw fail("That photo is too big (40 MB at most)", 413);
  const ext = body[0] === 0xff && body[1] === 0xd8 ? ".jpg" : body.toString("ascii", 1, 4) === "PNG" ? ".png" : body.toString("ascii", 0, 4) === "RIFF" && body.toString("ascii", 8, 12) === "WEBP" ? ".webp" : null;
  if (!ext) throw fail("Only JPEG, PNG and WebP photos can be added");
  const root = folderOf(o);
  fs.mkdirSync(root, { recursive: true });
  let free = Infinity; try { const d = fs.statfsSync(root); free = d.bavail * d.bsize; } catch (e) { /* unknown */ }
  if (free - body.length < KEEP_FREE_MB() * 1048576) throw fail("The Pi's storage is almost full, so no more photos can be added", 507);
  // (the slideshow skips files named like a screenshot; one that's added on purpose should show)
  const base = path.basename(String(name || "photo")).replace(/\.[^.]*$/, "").replace(SCREENSHOT_RE, "picture").replace(/[^\w .()&'-]+/g, "_").replace(/^[. ]+/, "").slice(0, 80) || "photo";
  let file = path.join(root, base + ext);
  for (let n = 2; fs.existsSync(file); n++) file = path.join(root, `${base} (${n})${ext}`);
  // written under a hidden name first, so the slideshow never reads half a photo
  const tmp = path.join(root, `.upload-${crypto.randomBytes(6).toString("hex")}`);
  try { fs.writeFileSync(tmp, body, { flag: "wx" }); fs.renameSync(tmp, file); }
  catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  changes++;
  return { id: idFor(file), name: path.basename(file) };
}
function deletePhoto(o, id) {
  const p = findInFolder(o, id);
  if (!p) throw Object.assign(new Error("That photo is already gone"), { status: 404 });
  fs.unlinkSync(p.file);
  changes++;
  return true;
}

function createPhotoSource(o, secretFn) {
  const src = (o.provider || "folder") === "immich" ? new ImmichPhotos(o, secretFn("photos.immich.apiKey")) : new FolderPhotos(o);
  return new PhotoPicker(src);
}

// What the screen says when there's no photo to show (Home's card, the Photos page)
function explain(o, err) {
  const msg = String((err && err.message) || err || "");
  if (!/no photos/.test(msg)) return msg;
  if ((o && o.provider) === "immich") return albumList(o.album).length ? "No photos in the Immich album yet" : "No photos in Immich yet";
  const folder = (o && o.folder) || "~/Pictures";
  return `Add photos from your phone\nSettings → Set up from your phone → Photos\nor put them in ${folder} on the Pi${o && o.usb === false ? "" : ", or a folder named OpenSky on a USB stick"}`;
}

module.exports = { folderOf, createPhotoSource, explain, readInfo, listFolder, findInFolder, savePhoto, deletePhoto, MAX_UPLOAD };
