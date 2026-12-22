# OpenSky architecture

OpenSky is a **distribution on top of upstream MagicMirror²**, not a fork of it. The installer fetches an official
MagicMirror release (pinned), adds OpenSky's own modules and a few pinned community modules, and generates the
MagicMirror config from OpenSky's settings. Upstream MagicMirror can then be updated without merging a fork.

## Versions (development baseline)
- MagicMirror² **v2.38.0** (needs Node.js ≥ 22.22.2 or ≥ 24; development uses **Node 24 LTS**), Electron 44.
- Raspberry Pi OS (Debian 13 "trixie"), Wayland (labwc). Pi 5 reference hardware.

## Repository layout (target)
```
opensky/
  modules/            OpenSky's own MagicMirror modules (MMM-OpenSky-*), each self-contained
  vendor/             community modules OpenSky ships *modified* (with their original LICENSE kept)
  patches/            small patches applied to pinned community modules at install time
  config/             opensky.example.json (settings), secrets.example.json, config.js (builds the MM config)
  services/           helper services outside MagicMirror (screen control, calendar backend)
  installer/          install.sh and friends
  tools/              test harness (off-screen Electron + Playwright) and scenarios
  docs/               user documentation;  docs/development/ for contributors and AI agents
```

## Settings model
- **`config/opensky.json`** — everything a family configures (name, location, pages, providers, colors…).
  No secrets. Later edited through the phone setup page; hand-editable meanwhile.
- **`config/secrets.json`** — API keys, tokens, passwords, PINs. **Read only by node helpers / services on the Pi.**
  Never copied into the MagicMirror config, because MagicMirror serves its config to every device on the network
  (`http://<pi>:8080/config`).
- **`config/config.js`** — MagicMirror's config file. In OpenSky it is *code*: it reads `opensky.json` and builds the
  module list. Users don't edit it.

## Modules (planned names)
| OpenSky module | From the reference build | Notes |
|---|---|---|
| MMM-OpenSky-Sidebar | MMM-SidebarNav | page list from settings; sleep/wake via the screen service |
| MMM-OpenSky-Header | MMM-HeaderBar | family name, clock, weather provider, countdown + sports pills |
| MMM-OpenSky-Home | MMM-HomeDashboard | week tiles, lists card, photos card (providers), pickup icons |
| MMM-OpenSky-CalendarNav / -CalendarHelper / -EventEditor | MMM-CalendarNav / -CalendarHelper / -CalendarEditor | month/week view uses MMM-CalendarExt3 (pinned + patch) |
| MMM-OpenSky-Lists ✅ | MMM-Todoist / MMM-TaskEditor / MMM-TodoistQuickAdd | `lib/lists.js` providers: on-device (default, `config/lists.json`), Todoist (token in secrets.json); add / edit / check-off-with-Undo popups; broadcasts `OPENSKY_LISTS` |
| MMM-OpenSky-ListsPage ✅ | (Todoist page) | page `lists`: every list side by side; columns drawn by `lib/client` `OpenSkyListColumn` (+ `list-columns.css`), same as Home |
| Profiles (in Header, Calendars, Lists) | — | `opensky.json → profiles [{name,color}]`; sources and lists carry `profiles: [names]` (resolved by `config.js`). The Header's circles send `OPENSKY_PROFILE_FILTER {selected}`; Calendars and Lists filter what they broadcast, so every page follows. Unlinked sources/lists hide while a filter is on; Holidays stay |
| MMM-OpenSky-Timer | MMM-Timer | |
| MMM-OpenSky-Settings ✅ | the reference build's settings module | panel on `OPENSKY_SETTINGS_OPEN`; `config/device.json`; brightness: sysfs backlight → ddcutil → software dim; wpctl volume; sleep schedule drives the Sidebar (`OPENSKY_SLEEP`/`OPENSKY_WAKE`); `OPENSKY_DRY_RUN=1` in tests |
| MMM-OpenSky-WordGame ✅ | MMM-Wordle | page `wordgame`; words/ from SCOWL (licence in words/SCOWL-COPYRIGHT.txt); daily word = NYT (default, `OPENSKY_NYT_URL` in tests) or answers[days since 2026-01-01] (backup / `source: "opensky"`); the answer never reaches the page before the game ends; `config/wordgame.json` |
| MMM-OpenSky-Embed ✅ | MMM-EmbedURL + MMM-Finance ideas | one instance per `embeds.<key>` page, told apart by the class `opensky-embed-<key>` (MMM-pages matches classes); `<webview>` (electronOptions.webviewTag); PIN in secrets.json checked by the node helper (timing-safe, 5 tries → 30 s); config.js only learns whether a PIN exists + its length |
| MMM-OpenSky-Music ✅ (add-on) | — | page `music`; `lib/music.js` reads what's playing from go-librespot's API (Spotify Connect, `OPENSKY_SPOTIFY_API`) and shairport-sync's MPRIS on the session bus via `busctl` (AirPlay, `OPENSKY_BUSCTL` in tests), polls 1 s while shown or playing; buttons go back the same way; the volume slider is Settings' (`OPENSKY_VOLUME_SET` / `OPENSKY_VOLUME`); other speakers = Home Assistant media players (`music.speakers`, `/api/states/<entity>`, `media_player.*` services, cover art fetched by the helper → data: URL, token never on the page) as tabs; the shown tab: tapped › playing › still paused › first |
| MMM-OpenSky-Keyboard ✅ | MMM-Keyboard (heavily modified fork) | own, dependency-free: follows focus (text boxes only), hides when the box goes away (MutationObserver — Chromium sends no focus event when a focused node is removed), `body.kb-open` moves popups up |
| MMM-OpenSky-Photos ✅ | — | page `photos`: full-screen slideshow, its own node helper + source (`lib/photos.js`, same `photos` settings as Home, route `/opensky-photos/<id>`); swipe = pointer events on a `touch-action: none` stage (touch, mouse and pen alike), history of shown sets for going back, one set preloaded ahead; `busy()` (playing, on screen) keeps the Sidebar from auto-returning or starting the photo frame; hides the header region while shown (`body.os-photos-page`: the top bar is a fixed region painted after the pages, so no z-index can cover it) |

Community modules used (all MIT): MMM-CalendarExt3 (MMRIZE), MMM-Keyboard (lavolp3), MMM-Todoist (cbrooker),
MMM-pages (edward-shen), MMM-Remote-Control (Jopyth), MMM-HomeAssistant (ambarusa), MMM-EmbedURL (Tom-Hirschberger).

## Built-in page IDs and migration
Page IDs are shared by the sidebar, `pages`, and `embeds` keys, so a new built-in page must reserve its ID in both
screen and phone "add web page" flows. The Photos page reserves `photos`. To preserve an older custom page that used
that key, the Settings helper moves its `embeds` entry, `pages` entry, and `secrets.embeds` entry (including its PIN)
to `photos-web`, and keeps a settings `.bak`. `config.js` applies the same mapping in memory and checks the old secret
key during startup, so the built-in page and custom page still render while the helper persists the migration. Keep
both paths and `tools/scenarios/photos-web-rename.js` together when changing this migration.

## Google Calendar (lib/google-calendar.js)
Same process as other MagicMirror Google modules (the user's own Desktop-app OAuth client) but guided from phone setup:
PKCE + loopback redirect `http://127.0.0.1:53682/` (the phone shows "can't be reached"; the user pastes that address),
scopes calendar.calendarlist.readonly + calendar.events, refresh token in secrets.json → google. Google forbids the
device ("TV") flow for calendar scopes and blocks sign-in in embedded browsers — hence the phone. Sources
`type: "google"` are fetched by MMM-OpenSky-Calendars (singleEvents, 30 days back) and edited by the event editor
(find by title + start; repeating events → 409). Tests: tools/test-google.js (fake Google), setup scenario.

## Phone setup (MMM-OpenSky-Setup)
The node helper runs a plain `http` server on 0.0.0.0:`setup.port` (8090) **only while the pairing card is open**
(stops after 30 quiet minutes or Finish). Pairing: 6-digit code (crypto.randomInt, 10 min, timing-safe compare,
5 wrong → 60 s pause, 15 → new code + pause; checked once the code has arrived; only a paired phone keeps setup open) → random 256-bit session cookie (HttpOnly, SameSite=Strict, in memory only).
Guards: Host header must name this Pi (DNS rebinding), POSTs need `X-OpenSky: 1` (CSRF), strict CSP (no inline
script/style — the page sets styles through the DOM), no-store. `/api/state` returns opensky.json + the *paths* of
set secrets; `/api/save` writes opensky.json (keeps `.bak`) and merges secrets under allowed roots (chmod 600).
Phone page: `modules/MMM-OpenSky-Setup/phone/` (no libraries). QR: `lib/client/vendor/qrcode.js` (MIT).

## Screen orientation (portrait)
`look.orientation` = `"portrait-right"` (screen turned clockwise → the page turns 270°) or `"portrait-left"` (→ 90°).
The Sidebar sets `html[data-os-rot]`; `css/opensky.css` gives the body the turned size and rotates it, and swaps
`--vh`/`--vw`. It's done inside the page on purpose: Chromium hit-tests through CSS transforms, so touches stay aligned
with no compositor or touchscreen calibration (rotating the output with wlr-randr would need a matching libinput
calibration matrix and labwc `mapToOutput` — easy to get wrong on a kiosk with no mouse). A window taller than wide
(rotated by the OS instead) gets the same tall layouts without the turn. `html.os-portrait` = tall layouts (design base
1080×1920 instead of 1920×1080; `applyScale`). Settings changes it live (`OPENSKY_ORIENTATION_SET` → Sidebar →
`resize` event + `OPENSKY_ORIENTATION {orientation, portrait}` to the modules).
On a turned page `getBoundingClientRect()` and pointer `clientX/Y` are in the glass's directions: use
`window.OpenSkyView` (`lib/client/opensky-client.js`): `rect(el)` (the page's own left/top/right/bottom), `delta(dx, dy)`
(a drag), `point(x, y)`; or `offsetWidth/offsetHeight` for sizes. Tested by `tools/scenarios/portrait.js` (both turns,
taps, drags, finger swipes, the keyboard, Photos, back to landscape).

## Calendars on / off for now
`MMM-OpenSky-Calendars` keeps `offCalendars` (names; never saved) next to the profile filter and leaves those events out
of `CALENDAR_EVENTS`, so every page follows. `OPENSKY_CALENDAR_HIDE {hidden}` sets it; `OPENSKY_IDLE_RESET` clears it;
`OPENSKY_CALENDAR_SOURCES {sources, hidden}` tells the pages. The button + popup are shared: `OpenSkyCalendarToggle` in
`lib/client/opensky-client.js` (Home's card header, the Calendar page's toolbar). Test: `tools/scenarios/calendar-toggle.js`.

## Touch input (scrolling)
Touchscreens reach Chromium as `touch` (the browser scrolls), `mouse` (some screens, or compositor mouse emulation: a
drag selects text) or `pen` (screens that register as a tablet). `lib/client/dragscroll.js` scrolls for mouse and pen
drags, and for a finger only when the browser hasn't taken it over (no `pointercancel`, the list hasn't moved, past 28 px).
It skips form fields, scrollbars, `touch-action: none` areas and `[data-no-drag-scroll]`. MagicMirror hides every
scrollbar (`main.css`); Settings brings back a finger-sized one. `OpenSkyDragScroll.lastInput` is shown in Settings →
System. Tests: `tools/scenarios/drag-scroll.js` (+ `-scaled`).

## Services
- **Screen service** (from the reference build's `monitor_control.py`): on/off/status HTTP API, wake-on-touch,
  night re-sleep, idle time. Back-ends: DPMS/wlr-randr (default), DDC/CI, soft sleep, HDMI-CEC, Pi display backlight.
- **Calendar service** (`services/calendar-service`, Python/Flask, 127.0.0.1 only, port `calendar.service.port`, default 5747):
  CalDAV read/write. Accounts in `secrets.json` → `calendar.caldav.<name>`. `config.js` points `type: "caldav"` sources at
  `http://127.0.0.1:<port>/<name>/calendar.ics`; the event editor POSTs `<name>/create|update|delete-event`. Keeps the last
  good feed in `config/calendar-cache/`. Repeating events are read-only (409).

- **Music add-on speakers** (`tools/addons/music.sh`, `opensky addon music`): user services `opensky-airplay`
  (shairport-sync from apt, AirPlay 1, port 5100, PulseAudio output, D-Bus/MPRIS on the session bus; the package's
  system service is disabled) and `opensky-spotify` (go-librespot, pinned release + sha256, zeroconf via avahi, API on
  localhost:3678). Each writes its config from opensky.json first (`services/music/render.js`: speaker name rule shared
  with config.js); `ExecCondition` (`render.js enabled <w>`) keeps a switched-off one from starting. `install.sh` rewrites
  the units on updates; `opensky restart` and phone setup's Finish run `music.sh apply` (stop what's switched off, start
  what's on, restart only when the rendered config differs). AirPlay's position isn't reported by shairport-sync:
  lib/music.js counts it per song. Cover pictures go to the page once (`OS_MUSIC_ART`, states carry `art:<id>`).

## MagicMirror 2.38 notes
- Electron's language (date/time boxes) comes from the `LANGUAGE` environment variable on Linux, not from
  `--lang` or the page: `tools/opensky-start` sets it from `locale.locale` (the harness does the same).
- A module's own fields and methods must not reuse MagicMirror's `Module` names: `this.data` (holds `classes`;
  overwriting it breaks MMM-pages), `show()`, `hide()`, `config`, `name`, `identifier`, `file()`… Pick specific names.
- `config.js` is read as text and evaluated (`requireFromString`), so `__dirname` inside it is not the config
  folder — locate files with `global.root_path`. Node helpers should also require OpenSky's shared library via
  `path.join(global.root_path, "modules", "opensky-lib", …)` (module folders may be links in development).
- MagicMirror 2.38 has its own secret mechanism: `config/config.env` with `SECRET_*` variables used as
  `${SECRET_X}` in config.js; the copy served to screens shows `**SECRET_X**`. OpenSky's `secrets.json` (read only by
  node helpers) is compatible with it and also covers things that aren't module config (service passwords, PINs).
- Custom CSS is expected in `config/` (2.38 warns about `css/custom.css`); OpenSky sets `customCss` explicitly.

- Events broadcast as `CALENDAR_EVENTS` must look like MagicMirror's calendar output — including `symbol` (an array):
  MMM-CalendarExt3 calls `event.symbol.join()` and stops drawing the month without it.

## Lessons from the reference build (keep these true)
- MagicMirror serves `config.js` to the network → secrets live in `secrets.json`, read server-side.
- Never name a module property `this.data` (MagicMirror uses `module.data`).
- MagicMirror's window has Node integration: browser scripts must attach to `window` even when `module` exists.
- Popups/overlays are appended to `<body>` (a region's CSS filter traps z-index).
- Test off-screen (headless labwc + Playwright); Playwright's page screenshot mis-renders `<webview>` content —
  use `grim` on the headless output to see true framing.

## Lessons from real hardware (2026-10-16, Elo ET2494L touch monitor)
- DDC/CI "power off" (VCP D6=04) powered the monitor fully down, touch controller included; nothing from the Pi (DDC,
  forcing the HDMI connector on, CEC) woke it — only its power button. So OpenSky never sends it.
- Black screen + brightness 0 over DDC/CI works and comes back reliably.
- On Raspberry Pi OS a user service's log is in the system journal (`journalctl _SYSTEMD_USER_UNIT=…`, readable by the
  default user via the adm group); `journalctl --user` finds nothing.
- Port 5050 (first choice for the calendar helper) clashed with another program on a real Pi → 5747, and the service
  now says plainly when its port is taken.
- Never use the browser's own `<select>`, `<input type=time>` or `<input type=date>` on the screen: Electron opens
  them in a separate native popup that a finger can't drag to scroll (a user needed a keyboard). Use
  `lib/client/picker.js` (`OpenSkyPicker.enhance(root)` after drawing; the original stays hidden as the value
  holder, so `.value` and `change` keep working). Tested with real touch events in `tools/scenarios/touch-pickers.js`.

