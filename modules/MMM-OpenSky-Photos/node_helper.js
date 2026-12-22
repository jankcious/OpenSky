/* MMM-OpenSky-Photos node helper: the Photos page's slideshow (the same photo settings as Home's card).
 * - OS_PHOTOS_INIT {provider, folder, usb, url, album} → its own photo source (lib/photos.js: a folder / USB stick or Immich)
 * - OS_PHOTOS_NEXT {pair} → OS_PHOTOS_SET {photos: [{id, date, place, portrait}]} | OS_PHOTOS_ERROR {message}
 *     pair: "portrait" (two portraits side by side — a landscape screen) or "landscape" (two stacked — a portrait screen)
 * - GET /opensky-photos/<id> → the image (ids are opaque; file paths and the Immich key never reach the screen)
 */
const NodeHelper = require("node_helper");
const path = require("path");
const lib = (f) => require(path.join(global.root_path, "modules", "opensky-lib", f));
const { createPhotoSource, explain } = lib("photos.js");
const { secret } = lib("secrets.js");

module.exports = NodeHelper.create({
  start() {
    this.source = null;
    this.expressApp.get("/opensky-photos/:id", async (req, res) => {
      if (!this.source || !/^[A-Za-z0-9-]{8,64}$/.test(req.params.id)) return res.sendStatus(404);
      try {
        const img = await this.source.image(req.params.id);
        if (!img) return res.sendStatus(404);
        res.set("Content-Type", img.type);
        res.set("Cache-Control", "max-age=3600");
        res.send(img.body);
      } catch (e) {
        res.sendStatus(504);
      }
    });
  },

  async socketNotificationReceived(n, p) {
    if (n === "OS_PHOTOS_INIT") {
      this.settings = p || {};
      this.source = createPhotoSource(this.settings, secret);
    } else if (n === "OS_PHOTOS_NEXT") {
      if (!this.source) return this.sendSocketNotification("OS_PHOTOS_ERROR", { message: "Photos aren't set up" });
      const pair = p && ["portrait", "landscape", "none"].includes(p.pair) ? p.pair : "portrait";
      try {
        this.sendSocketNotification("OS_PHOTOS_SET", await this.source.next({ pair }));
      } catch (e) {
        this.sendSocketNotification("OS_PHOTOS_ERROR", { message: explain(this.settings, e) });
      }
    }
  }
});
