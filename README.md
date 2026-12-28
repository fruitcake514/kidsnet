# KidsNet (Offline Kids Hub)

KidsNet is a **local-only** “kids internet” style hub you can run on a Linux computer.  
The idea: the kid’s browser is only allowed to reach this server, and this server serves safe, offline-friendly content:

- **Learning Library**: links to local OpenZIM content served by your own Kiwix server
- **Games Zone**: local HTML5 games from the `arcade/` folder **and** classic DOS games from the `dos/` folder, all as one-click tiles in the same Games tab
- **Built-in DOS player**: bundled, fully local js-dos runtime (no separate jsDOS container and no internet needed)
- **Built-in EPUB reader**: opens EPUB links inside the app (via a local proxy to Kiwix)

It’s designed to feel fun and kid-friendly (bubbly colors, big buttons, and a magic-wand cursor) while staying fully offline.

## What’s included

- Simple Node/Express server (`server.js`)
- Single-page UI (`index.html`, `styles.css`, `app.js`)
- Local arcade/game folders under `arcade/`
- DOS game drop folder (`dos/`) with automatic `.jsdos` setup (`lib/dos.js`)
- Local assets under `assets/` (including the wand cursor, bundled EPUB reader script, and bundled js-dos runtime)
- Docker setup (`Dockerfile`, `docker-compose.yml`) — one container for everything

## Quick start (local)

1. Install dependencies:
   ```bash
   npm install
   ```

2. Start the server (pointing at your local Kiwix instance):
   ```bash
   KIWIX_BASE=http://127.0.0.1:9999 npm start
   ```

3. Open:
   - http://127.0.0.1:3131

> Note: This repo does not include Kiwix or ZIM files. Run Kiwix separately and point `KIWIX_BASE` to it.

## Run with Docker

```bash
docker compose up --build
```

Then open: http://127.0.0.1:3131

### Docker environment variables

- `HOST` (default `0.0.0.0`)
- `PORT` (default `3131`)
- `KIWIX_BASE` (default `http://host.docker.internal:9999` in compose)
- `ARCADE_DIR` (default `/data/arcade` in compose)
- `ASSETS_DIR` (default `/data/assets` in compose)
- `DOS_DIR` (default `/data/dos` in compose) — drop DOS games here
- `DOS_CACHE_DIR` (default `/data/dos-cache` in compose) — writable cache for auto-generated `.jsdos` bundles
- `EXODOS_PATH` (optional, `/library/exodos` in compose) — existing eXoDOS/jsDOS library to reuse
- `DOS_AUTO_SETUP` (default `true`) — set to `false` to only convert on first launch
- `MAX_GAMES` (default `5000`)
- `ZIM_CONFIG_PATH` (default `/data/zim-modules.json` in compose)

### Docker volume mappings (`docker-compose.yml`)

- `/mnt/pool1/appdata/kidsnet/kidsnet/data -> /data` (read-only; `zim-modules.json`, arcade, assets, dos)
- `/mnt/pool1/appdata/kidsnet/kidsnet/data/arcade -> /data/arcade` (HTML5 games)
- `/mnt/pool1/appdata/kidsnet/kidsnet/data/assets -> /data/assets` (extra local images; bundled app assets also load from the image)
- `/mnt/pool1/appdata/kidsnet/kidsnet/data/dos -> /data/dos` (drop raw DOS zips, folders, or `.jsdos` bundles here)
- `/mnt/pool1/appdata/kidsnet/kidsnet/data/dos-cache -> /data/dos-cache` (must be writable; auto-generated `.jsdos` bundles)
- `/mnt/pool1/appdata/kidsnet/jsdos/data -> /library` (read-only; old jsDOS library scanned at `/library/exodos`)

Before starting, make sure the DOS folders exist on the host:

```bash
mkdir -p /mnt/pool1/appdata/kidsnet/kidsnet/data/dos
mkdir -p /mnt/pool1/appdata/kidsnet/kidsnet/data/dos-cache
```

Existing `.jsdos` games in the old jsDOS library (`/library/exodos`) appear in the Games
tab automatically. The separate `jsdos` service/port is no longer needed.

> The compose file builds from `https://github.com/fruitcake514/kidsnet.git`. After changing
> files locally, push them first or temporarily set `build.context: .` to build locally.

## Add learning content (OpenZIM / Kiwix)

Edit `zim-modules.json` to add items that show up in the Learning Library:

```json
[
  {
    "title": "Vikidia",
    "category": "Encyclopedia",
    "description": "A kid-friendly encyclopedia.",
    "path": "/viewer#vikidia_en_all_maxi_2023-09",
    "thumbnail": "/assets/images/hero-books.jpg"
  }
]
```

- `path` is appended to `KIWIX_BASE` (or can be a full `http(s)` URL to your local Kiwix)
- `category` is used by the filter buttons (Math, Reading, Coding, Geography, Science, Encyclopedia, etc.)
- `thumbnail` should be a **local** path (e.g. `/assets/images/...`) so the app stays offline

## Add HTML5 games

Create a folder under `arcade/`:

- `arcade/my-game/index.html` (required)
- `arcade/my-game/thumb.jpg` (optional, recommended)
- `arcade/my-game/game.json` (optional)

Example `game.json`:

```json
{
  "title": "My Game",
  "description": "A fun offline game",
  "thumbnail": "/arcade/my-game/thumb.jpg",
  "url": "/arcade/my-game/index.html"
}
```

KidsNet auto-detects game folders in `arcade/`.

## Add DOS games (no manual conversion!)

Drop a DOS game into the `dos/` folder (or `/data/dos` in Docker). Any of these work:

```text
dos/
├── doom.zip              # raw game archive
├── commander-keen/       # extracted game folder (contains KEEN.EXE, etc.)
│   ├── KEEN4E.EXE
│   └── thumb.jpg
└── digger.jsdos          # already prepared js-dos bundle
```

- **First run auto-setup**: KidsNet scans the folder, finds startup files
  (`.bat`, `.exe`, `.com`), creates `.jsdos/dosbox.conf` with sensible launch
  settings, and caches a ready `.jsdos` bundle in `dos-cache/`.
- Setup runs automatically in the background on startup. If a game is clicked
  before it finishes, it is converted on the spot and then launches — no manual
  pre-conversion step is ever required.
- **One-click afterwards**: cached bundles are reused on later launches, and
  HTML5 + DOS games appear as tiles together in the **Games** tab.
- Games already prepared as `.jsdos` bundles are detected and served directly.
- Existing eXoDOS/jsDOS libraries can be scanned too by setting
  `EXODOS_PATH` (e.g. `EXODOS_PATH=/library/exodos`).

### Optional DOS game metadata

For a game folder, drop a `game.json` inside it. For a zip/bundle, put a
sidecar json next to it with the same base name (e.g. `doom.json` next to
`doom.zip` or `doom.jsdos`):

```json
{
  "title": "My DOS Game",
  "description": "A fun retro adventure.",
  "thumbnail": "thumb.jpg",
  "command": "START.EXE",
  "workdir": "GAME",
  "autoexec": ["mount d .", "d:", "START.EXE"]
}
```

- `title`, `description`, `thumbnail` are optional (thumbnails should be local
  `.jpg/.png/.webp/.gif` files; `thumb.jpg` in the folder also works automatically).
- Auto-detection handles most games; `command` / `workdir` / `autoexec` are an
  escape hatch if a game needs a specific startup file. `autoexec` lines are
  appended after the generated mount/cd/command lines.
- If a zip/folder contains a `dosbox.conf`, its `[autoexec]` hints (`cd`,
  `imgmount`, `path=`, `set `) are used when generating the bundle config.

## Offline & “kids-only internet” setup (recommended)

This app is intended to be the *only* place a kid can go. For a real locked-down setup, combine it with OS/network controls:

- **Kiosk browser** (Firefox/Chromium kiosk mode) pointed at `http://127.0.0.1:3131`
- **Firewall/DNS rules** so the device can only reach `127.0.0.1` (and your local Kiwix port if needed)
- Run KidsNet as a **non-admin** user
- Keep content local (ZIM files, images, games) so nothing needs the public internet

### Notes on offline behavior

- The UI uses **no external fonts/CDNs** (EPUB.js and js-dos are bundled locally in `assets/vendor/`).
- Thumbnails/images should be stored locally under `assets/` (or in the game folders) for a fully offline experience.
- The server sets a restrictive Content-Security-Policy that allows only local resources (and the configured Kiwix origin for embedded content). The relaxed js-dos WASM policy is scoped to `/dos.html` only.
- js-dos makes no network calls to dos.zone: its sidebar/social/networking UI is disabled and the runtime assets are served locally from `/assets/vendor/jsdos-v7/`.

## Project structure

```text
.
├── app.js              # Frontend logic (tabs, cards, modal, EPUB reader)
├── index.html          # Main UI
├── styles.css          # Kid-friendly theme + wand cursor
├── server.js           # Express server + /api/library + /api/epub + DOS APIs
├── lib/dos.js          # DOS game discovery + automatic .jsdos setup/cache
├── dos.html            # Standalone DOS player page (iframe target)
├── dos-player.js       # js-dos launcher for the DOS player page
├── dos-player.css      # DOS player page styling
├── zim-modules.json    # Learning module config (Kiwix links)
├── arcade/             # Local HTML5 games (one folder per game)
├── dos/                # Drop raw DOS games here (zips, folders, .jsdos)
├── dos-cache/          # Auto-generated .jsdos bundles (runtime, writable)
└── assets/             # Local images, icons, cursor, vendor scripts (EPUB.js, js-dos)
```

## Development notes

- `GET /api/library` returns the configured ZIM modules, discovered arcade games, and discovered DOS games.
- `GET /api/dos/launch?id=...` prepares (if needed) and returns the local `.jsdos` bundle URL for a DOS game.
- `GET /api/dos/bundle/:id` streams the local `.jsdos` bundle to the browser player.
- `GET /api/dos/thumb/:id` serves a DOS game's local thumbnail (or a built-in DOS fallback tile).
- `GET /api/epub?url=...` proxies EPUB files **only** from the configured Kiwix origin.
- The app is meant for trusted LAN/local use; still, avoid exposing it directly to the public internet.
