# KidsNet (Offline Local Platform)

KidsNet is a local-only portal for:
- OpenZIM learning modules via your own Kiwix server
- HTML5 games from local folders

## Start

1. Install deps:
   - `npm install`
2. Run server:
   - `KIWIX_BASE=http://127.0.0.1:9999 npm start`
3. Open:
   - `http://127.0.0.1:3131`

## Docker

Run everything in a container:

- `docker compose up --build`

KidsNet will be on `http://127.0.0.1:3131`.

### Docker environment variables

- `NODE_ENV` (default `production`)
- `HOST` (default `0.0.0.0`)
- `PORT` (default `3131`)
- `KIWIX_BASE` (default `http://host.docker.internal:9999` in compose)
- `ARCADE_DIR` (default `/data/arcade` in compose)
- `ASSETS_DIR` (default `/data/assets` in compose)
- `ZIM_CONFIG_PATH` (default `/data/zim-modules.json` in compose)

### Docker volume mappings

- `./arcade -> /data/arcade` (HTML5 games)
- `./assets -> /data/assets` (thumbnails/icons)
- `./zim-modules.json -> /data/zim-modules.json` (OpenZIM module list)

## Add OpenZIM Modules

Edit `zim-modules.json`:

```json
[
  {
    "title": "Wikipedia for Schools",
    "category": "Encyclopedia",
    "path": "/viewer#wikipedia_en_school_maxi_2026-01",
    "thumbnail": "/assets/wikipedia-thumb.svg"
  }
]
```

`path` is appended to `KIWIX_BASE`.

## Add HTML5 Games

Create folder under `arcade/`:

- `arcade/my-game/index.html`
- `arcade/my-game/thumb.jpg`
- `arcade/my-game/game.json` (optional)

Example `game.json`:

```json
{
  "title": "My Game",
  "description": "Fun offline game",
  "thumbnail": "/arcade/my-game/thumb.jpg",
  "url": "/arcade/my-game/index.html"
}
```

## Notes

- This is offline-first and designed for LAN/local use.
- Keep Kiwix as the OpenZIM backend; KidsNet is your themed front-end platform.
- EPUB links are routed through `GET /api/epub?url=...` so forced downloads are served inline to the in-app reader.
