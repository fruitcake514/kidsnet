# KidsNet (Offline Kids Hub)

KidsNet is a **local-only** “kids internet” style hub you can run on a Linux computer.  
The idea: the kid’s browser is only allowed to reach this server, and this server serves safe, offline-friendly content:

- **Learning Library**: links to local OpenZIM content served by your own Kiwix server
- **Games Zone**: local HTML5 games from the `arcade/` folder
- **Built-in EPUB reader**: opens EPUB links inside the app (via a local proxy to Kiwix)

It’s designed to feel fun and kid-friendly (bubbly colors, big buttons, and a magic-wand cursor) while staying fully offline.

## What’s included

- Simple Node/Express server (`server.js`)
- Single-page UI (`index.html`, `styles.css`, `app.js`)
- Local arcade/game folders under `arcade/`
- Local assets under `assets/` (including the wand cursor and bundled EPUB reader script)
- Docker setup (`Dockerfile`, `docker-compose.yml`)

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
- `ZIM_CONFIG_PATH` (default `/data/zim-modules.json` in compose)

### Docker volume mappings

- `./arcade -> /data/arcade` (HTML5 games)
- `./assets -> /data/assets` (images, icons, cursor, local vendor scripts)
- `./zim-modules.json -> /data/zim-modules.json` (OpenZIM module list)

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

## Offline & “kids-only internet” setup (recommended)

This app is intended to be the *only* place a kid can go. For a real locked-down setup, combine it with OS/network controls:

- **Kiosk browser** (Firefox/Chromium kiosk mode) pointed at `http://127.0.0.1:3131`
- **Firewall/DNS rules** so the device can only reach `127.0.0.1` (and your local Kiwix port if needed)
- Run KidsNet as a **non-admin** user
- Keep content local (ZIM files, images, games) so nothing needs the public internet

### Notes on offline behavior

- The UI uses **no external fonts/CDNs** (EPUB.js is bundled locally in `assets/vendor/`).
- Thumbnails/images should be stored locally under `assets/` for a fully offline experience.
- The server sets a restrictive Content-Security-Policy that allows only local resources (and the configured Kiwix origin for embedded content).

## Project structure

```text
.
├── app.js              # Frontend logic (tabs, cards, modal, EPUB reader)
├── index.html          # Main UI
├── styles.css          # Kid-friendly theme + wand cursor
├── server.js           # Express server + /api/library + /api/epub proxy
├── zim-modules.json    # Learning module config (Kiwix links)
├── arcade/             # Local HTML5 games (one folder per game)
└── assets/             # Local images, icons, cursor, vendor scripts
```

## Development notes

- `GET /api/library` returns the configured ZIM modules and discovered arcade games.
- `GET /api/epub?url=...` proxies EPUB files **only** from the configured Kiwix origin.
- The app is meant for trusted LAN/local use; still, avoid exposing it directly to the public internet.
