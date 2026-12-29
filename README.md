# KidsNet (Offline Kids Hub)

KidsNet is a **local-only** “kids internet” style hub you can run on a Linux computer.  
The idea: the kid’s browser is only allowed to reach this server, and this server serves safe, offline-friendly content:

- **Learning Library**: auto-populated from your local Kiwix server's catalog feed (titles, descriptions, links, and icons)
- **Bookshelf**: local EPUB, EPUB3 read-along (audio + text highlighting), and PDF books from the `books/` folder, read right in the app without Kiwix
- **Games Zone**: local HTML5 games from the `arcade/` folder **and** classic DOS games from the `dos/` folder, all as one-click tiles in the same Games tab
- **Built-in DOS player**: bundled, fully local js-dos runtime (no separate jsDOS container and no internet needed)
- **Built-in EPUB / PDF reader**: bundled EPUB.js + JSZip for EPUB books, browser-native inline viewing for PDFs

It’s designed to feel fun and kid-friendly (bubbly colors, big buttons, and a magic-wand cursor) while staying fully offline.

## What’s included

- Simple Node/Express server (`server.js`)
- Single-page UI (`index.html`, `styles.css`, `app.js`)
- PUID/PGID-aware Docker entrypoint (runs as a chosen host user/group and owns the writable cache)
- Local arcade/game folders under `arcade/`
- DOS game drop folder (`dos/`) with automatic `.jsdos` setup (`lib/dos.js`)
- Book drop folder (`books/`) with local metadata/cover scanning (`lib/books.js`)
- Local assets under `assets/` (including the wand cursor, bundled EPUB.js + JSZip, and bundled js-dos runtime)
- Kiwix catalog auto-discovery (`lib/kiwix.js`)
- Docker setup (`Dockerfile`, `docker-compose.yml`, `docker-entrypoint.sh`) — one container for everything

## Quick start (local)

1. Install dependencies:
   ```bash
   npm install
   ```

2. Start the server (pointing at your local Kiwix instance for Learning Library links/catalog; Books and Games work without Kiwix):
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
- `PUID` (default `1000`) — UID the container runs as; files it creates in writable folders are owned by this user
- `PGID` (default `1000`) — GID the container runs as
- `KIWIX_BASE` (default `http://host.docker.internal:9999` in compose) — local Kiwix server base URL
- `KIWIX_CATALOG_URL` (optional) — override the catalog feed; defaults to `${KIWIX_BASE}/catalog/v3/entries?count=-1&lang=eng`
- `KIWIX_CATALOG_TTL_MS` (default `5000`) — how long catalog results are cached before checking Kiwix again
- `KIWIX_CATALOG_TIMEOUT_MS` (default `5000`) — Kiwix catalog request timeout
- `ARCADE_DIR` (default `/data/arcade` in compose)
- `ASSETS_DIR` (default `/data/assets` in compose)
- `BOOKS_DIR` (default `/data/books` in compose) — drop EPUB and PDF books here
- `MAX_BOOKS` (default `2000`)
- `DOS_DIR` (default `/data/dos` in compose) — drop DOS games here
- `DOS_CACHE_DIR` (default `/data/dos-cache` in compose) — writable cache for auto-generated `.jsdos` bundles
- `EXODOS_PATH` (optional, `/library/exodos` in compose) — existing eXoDOS/jsDOS library to reuse
- `DOS_AUTO_SETUP` (default `true`) — set to `false` to only convert on first launch
- `MAX_GAMES` (default `5000`)

`PUID` and `PGID` can be set in `docker-compose.yml`, in a `.env` file next to it, or on the command line:

```bash
PUID=1026 PGID=100 docker compose up -d --build
```

At startup the entrypoint creates the matching user/group if needed, ensures `DOS_CACHE_DIR` exists and is owned by `PUID:PGID`, then drops privileges to that user. Read-only data mounts are left untouched.

### Docker volume mappings (`docker-compose.yml`)

- `/mnt/pool1/appdata/kidsnet/kidsnet/data -> /data` (read-only; arcade, assets, books, dos)
- `/mnt/pool1/appdata/kidsnet/kidsnet/data/arcade -> /data/arcade` (HTML5 games)
- `/mnt/pool1/appdata/kidsnet/kidsnet/data/assets -> /data/assets` (extra local images; bundled app assets also load from the image)
- `/mnt/pool1/appdata/kidsnet/kidsnet/data/books -> /data/books` (drop local EPUB, read-along EPUB3, and PDF books here)
- `/mnt/pool1/appdata/kidsnet/kidsnet/data/dos -> /data/dos` (drop raw DOS zips, folders, or `.jsdos` bundles here)
- `/mnt/pool1/appdata/kidsnet/kidsnet/data/dos-cache -> /data/dos-cache` (must be writable; auto-generated `.jsdos` bundles)
- `/mnt/pool1/appdata/kidsnet/jsdos/data -> /library` (read-only; old jsDOS library scanned at `/library/exodos`)

Before starting, make sure the host folders exist:

```bash
mkdir -p /mnt/pool1/appdata/kidsnet/kidsnet/data/books
mkdir -p /mnt/pool1/appdata/kidsnet/kidsnet/data/dos
mkdir -p /mnt/pool1/appdata/kidsnet/kidsnet/data/dos-cache
```

Make sure the writable cache folder is owned by the PUID/PGID you plan to use (the entrypoint
will also fix its ownership when it starts as root).

Existing `.jsdos` games in the old jsDOS library (`/library/exodos`) appear in the Games
tab automatically. The separate `jsdos` service/port is no longer needed.

> The compose file builds from `https://github.com/fruitcake514/kidsnet.git`. After changing
> files locally, push them first or temporarily set `build.context: .` to build locally.

## Add learning content (OpenZIM / Kiwix)

The Learning Library is populated automatically from the Kiwix Atom/OPDS catalog feed:

```text
${KIWIX_BASE}/catalog/v3/entries?count=-1&lang=eng
```

- **No `zim-modules.json` needed.** Add or remove a ZIM inside Kiwix and it automatically appears or disappears in KidsNet (the catalog is refreshed after a short ~5 second cache, or immediately after a restart).
- Each feed entry's **title**, **summary/description**, **content link**, and **catalog thumbnail icon** are used for the tile.
- Categories are inferred from the Kiwix category/tags/title/summary and mapped to KidsNet's tabs (Math, Reading, Coding, Geography, Science, Encyclopedia).
- To use a different catalog path or language, set `KIWIX_CATALOG_URL` (for example `http://192.168.1.5:9999/catalog/v3/entries?count=-1&lang=fra`). If your Kiwix host/port changes, update `KIWIX_BASE` too so content links and CSP match.
- The Kiwix server must be reachable from KidsNet for the catalog and thumbnails; its origin is allowed in the app's Content-Security-Policy. If Kiwix is temporarily unavailable, KidsNet keeps the last good module list when it has one.
- ZIM modules open as normal Kiwix pages in the Learning Library. The local Books tab is separate and works without Kiwix.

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

## Add books (EPUB, EPUB3 read-along, PDF)

Drop book files into the `books/` folder (or `/data/books` in Docker). Nested folders are scanned too.

```text
books/
├── Moonlight Stories.epub        # EPUB 2/3
├── Read Along Tales.epub         # EPUB3 with Media Overlays (audio + text sync)
├── Read Along Tales.jpg          # optional cover for a PDF or sidecar
├── My PDF Book.pdf               # browser-native PDF
└── My PDF Book.json              # optional metadata/cover sidecar
```

Supported files:

- **EPUB (`.epub`)**: title, author, description, and cover are read from the EPUB package. Opens in the built-in Books reader with Back/Next page controls.
- **EPUB3 read-along (`.epub`)**: EPUB3 books with Media Overlays (`media-overlay` in the OPF spine + SMIL files + audio) get a **Read to Me** button. KidsNet highlights the matching sentence, plays each audio clip, and advances to the next page automatically. Audio starts when the button is clicked.
- **PDF (`.pdf`)**: opens inline in the browser's built-in PDF viewer. No external service is used.

Optional extras:

- **Sidecar JSON**: put `<book>.json` or `<stem>.json` next to a book for overrides:
  ```json
  {
    "title": "My PDF Book",
    "author": "A. Author",
    "description": "A fun PDF for KidsNet.",
    "thumbnail": "my-cover.jpg",
    "readAlong": false
  }
  ```
  `thumbnail` must point to a local image inside the books folder.
- **Covers**: EPUB covers come from the book file. For PDFs (or as an EPUB override), use a sibling image with the same base name (`<stem>.jpg`, `.jpeg`, `.png`, `.webp`, `.gif`), or `<stem>-cover.jpg` / `<stem>.cover.jpg` for PDFs.
- **Metadata refresh**: the shelf rescans when the page loads or when you switch back to the Books tab. Refresh the page after adding new files.

Things to know:

- Hidden files/folders (`.*`) and symlinks are ignored while scanning.
- The Books tab is completely local and independent of Kiwix. The old `/api/epub` Kiwix proxy has been removed.
- Files dropped into `books/` are ignored by git and Docker builds; in Docker they are served from the read-only `/data/books` mount.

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
- Keep content local (ZIM files, images, games, books) so nothing needs the public internet

### Notes on offline behavior

- The UI uses **no external fonts/CDNs** (EPUB.js, JSZip, and js-dos are bundled locally in `assets/vendor/`).
- Local thumbnails/images should be stored under `assets/` (or in the game/book folders). ZIM catalog thumbnails and pages come from your local Kiwix server.
- The server sets a restrictive Content-Security-Policy that allows only local resources (and the configured Kiwix origin for catalog icons and embedded pages). The EPUB reader uses local `blob:` URLs for sandboxed book pages, styles, media, and fonts. The relaxed js-dos WASM policy is scoped to `/dos.html` only.
- js-dos makes no network calls to dos.zone: its sidebar/social/networking UI is disabled and the runtime assets are served locally from `/assets/vendor/jsdos-v7/`.

## Project structure

```text
.
├── app.js              # Frontend logic (tabs, cards, modals, EPUB/PDF/read-along readers)
├── index.html          # Main UI
├── styles.css          # Kid-friendly theme + wand cursor
├── server.js           # Express server + library/books/DOS APIs
├── docker-entrypoint.sh # PUID/PGID user setup + cache ownership
├── lib/books.js        # Book discovery, EPUB metadata/covers, sidecar support
├── lib/dos.js          # DOS game discovery + automatic .jsdos setup/cache
├── lib/kiwix.js        # Kiwix Atom/OPDS catalog auto-discovery
├── dos.html            # Standalone DOS player page (iframe target)
├── dos-player.js       # js-dos launcher for the DOS player page
├── dos-player.css      # DOS player page styling
├── arcade/             # Local HTML5 games (one folder per game)
├── books/              # Drop local EPUB / read-along EPUB3 / PDF books here
├── dos/                # Drop raw DOS games here (zips, folders, .jsdos)
├── dos-cache/          # Auto-generated .jsdos bundles (runtime, writable)
└── assets/             # Local images, icons, cursor, vendor scripts (EPUB.js, JSZip, js-dos)
```

## Development notes

- `GET /api/library` returns ZIM modules discovered from the Kiwix catalog feed, discovered arcade games, discovered DOS games, and discovered books.
- `GET /api/books` returns the local book shelf (EPUB, EPUB3 read-along, PDF).
- `GET /api/books/file/:id` serves a book file inline (`application/epub+zip` or `application/pdf`).
- `GET /api/books/thumb/:id` serves a book cover (from EPUB, sibling image, sidecar, or the built-in fallback).
- `GET /api/dos/launch?id=...` prepares (if needed) and returns the local `.jsdos` bundle URL for a DOS game.
- `GET /api/dos/bundle/:id` streams the local `.jsdos` bundle to the browser player.
- `GET /api/dos/thumb/:id` serves a DOS game's local thumbnail (or a built-in DOS fallback tile).
- The app is meant for trusted LAN/local use; still, avoid exposing it directly to the public internet.
