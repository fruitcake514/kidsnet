/**
 * KidsNet server
 * - Serves the KidsNet UI
 * - Serves local HTML5 games from /arcade
 * - Discovers DOS games (raw zips/folders or .jsdos bundles) and auto-sets
 *   them up for in-browser play with the bundled js-dos runtime
 * - Exposes a small library API based on zim-modules.json
 * - Discovers local EPUB, EPUB3 read-along, and PDF books from /books
 *
 * Designed for fully-offline / LAN use on a trusted network.
 */
const fs = require("fs");
const path = require("path");
const express = require("express");
const { createDosLibrary } = require("./lib/dos");
const { createBookLibrary } = require("./lib/books");

const app = express();

const PORT = Number.parseInt(process.env.PORT || "3131", 10);
const HOST = process.env.HOST || "0.0.0.0";
const KIWIX_BASE = (process.env.KIWIX_BASE || "http://127.0.0.1:9999").replace(/\/+$/, "");

const ROOT = __dirname;
const ARCADE_DIR = process.env.ARCADE_DIR || path.join(ROOT, "arcade");
const ASSETS_DIR = process.env.ASSETS_DIR || path.join(ROOT, "assets");
const ZIM_CONFIG_PATH = process.env.ZIM_CONFIG_PATH || path.join(ROOT, "zim-modules.json");
const DOS_DIR = process.env.DOS_DIR || path.join(ROOT, "dos");
const EXODOS_PATH = process.env.EXODOS_PATH || "";
const DOS_CACHE_DIR = process.env.DOS_CACHE_DIR || path.join(ROOT, "dos-cache");
const DOS_MAX_GAMES = Number.parseInt(process.env.MAX_GAMES || "5000", 10) || 5000;
const BOOKS_DIR = process.env.BOOKS_DIR || path.join(ROOT, "books");
const MAX_BOOKS = Number.parseInt(process.env.MAX_BOOKS || "2000", 10) || 2000;

const DOS_ROOTS = [{ key: "dos", path: DOS_DIR }];
if (EXODOS_PATH) {
  // Existing eXoDOS/jsDOS libraries hold prepared .jsdos bundles; scan only
  // those so support zips/files inside them are not misreported as games.
  DOS_ROOTS.push({ key: "exodos", path: EXODOS_PATH, bundlesOnly: true });
}

const dosLibrary = createDosLibrary({
  dirs: DOS_ROOTS,
  cacheDir: DOS_CACHE_DIR,
  maxGames: DOS_MAX_GAMES
});

const bookLibrary = createBookLibrary({
  dirs: [{ key: "books", path: BOOKS_DIR }],
  maxBooks: MAX_BOOKS
});

let KIWIX_ORIGIN = null;
try {
  KIWIX_ORIGIN = new URL(KIWIX_BASE).origin;
} catch (_error) {
  console.warn(`[kidsnet] Invalid KIWIX_BASE "${KIWIX_BASE}". Kiwix links will be disabled.`);
}

app.disable("x-powered-by");

function safeReadJson(filePath, fallback) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw);
  } catch (_error) {
    return fallback;
  }
}

function safeTitleFromSlug(slug) {
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

function listDirectories(dirPath) {
  try {
    if (!fs.existsSync(dirPath)) return [];
    return fs
      .readdirSync(dirPath, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  } catch (_error) {
    return [];
  }
}

function fileExists(filePath) {
  try {
    return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
  } catch (_error) {
    return false;
  }
}

function pickGameThumbnail(slug, config) {
  if (config && typeof config.thumbnail === "string" && config.thumbnail.trim()) {
    return config.thumbnail.trim();
  }

  const candidates = ["thumb.jpg", "thumb.jpeg", "thumb.png", "thumb.webp", "thumbnail.jpg", "thumbnail.png"];
  for (const name of candidates) {
    if (fileExists(path.join(ARCADE_DIR, slug, name))) {
      return `/arcade/${encodeURIComponent(slug)}/${name}`;
    }
  }
  return "/assets/games-thumb.svg";
}

function normalizeArcadeUrl(slug, config) {
  const raw = config && typeof config.url === "string" ? config.url.trim() : "";
  if (raw) {
    // Allow absolute local paths ("/arcade/...") or plain relative file names.
    if (raw.startsWith("/")) return raw;
    return `/arcade/${encodeURIComponent(slug)}/${raw.replace(/^\/+/, "")}`;
  }
  return `/arcade/${encodeURIComponent(slug)}/index.html`;
}

function buildHtml5Games() {
  return listDirectories(ARCADE_DIR)
    .map((slug) => {
      const configPath = path.join(ARCADE_DIR, slug, "game.json");
      const config = safeReadJson(configPath, {});
      const entryFile = path.join(ARCADE_DIR, slug, "index.html");

      // Only list folders that actually look like a runnable local game.
      if (!fileExists(entryFile) && !(config && config.url)) {
        return null;
      }

      return {
        id: `html5-${slug}`,
        kind: "html5",
        title: (config && config.title) || safeTitleFromSlug(slug),
        description: (config && config.description) || "Local HTML5 game",
        thumbnail: pickGameThumbnail(slug, config),
        url: normalizeArcadeUrl(slug, config)
      };
    })
    .filter(Boolean);
}

function normalizeKiwixPath(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;
  // Accept "/content/..." or "content/..." or "/viewer#..."
  return raw.startsWith("/") ? raw : `/${raw}`;
}

function buildZimModules() {
  const configured = safeReadJson(ZIM_CONFIG_PATH, []);
  if (!Array.isArray(configured)) return [];

  return configured
    .filter((item) => item && typeof item === "object" && item.title && item.path)
    .map((item, index) => {
      const modulePath = normalizeKiwixPath(item.path);
      const url = modulePath.startsWith("http://") || modulePath.startsWith("https://")
        ? modulePath
        : `${KIWIX_BASE}${modulePath}`;

      return {
        id: `zim-${index}`,
        kind: "zim",
        title: String(item.title),
        category: item.category ? String(item.category) : "General",
        description: item.description ? String(item.description) : "OpenZIM learning module",
        thumbnail: item.thumbnail ? String(item.thumbnail) : "/assets/learning-thumb.svg",
        url
      };
    });
}

// --- Security / headers ----------------------------------------------------
// This is meant to run as the only reachable server on a kid's computer.
// We still set conservative headers for defense in depth.
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  // unload=(self) allows bundled EPUB.js to register its cleanup hooks inside
  // same-origin book iframes without triggering a browser policy violation.
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=(), unload=(self)");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");

  // Allow embedding the local Kiwix server (different port/origin) inside our iframe.
  // Everything else stays local.
  // blob: allows the local EPUB reader to render its own sandboxed book
  // iframes, stylesheets, and embedded fonts without reaching the network.
  const frameSources = ["'self'", "blob:"];
  if (KIWIX_ORIGIN) frameSources.push(KIWIX_ORIGIN);

  const connectSources = ["'self'"];
  if (KIWIX_ORIGIN) connectSources.push(KIWIX_ORIGIN);

  // The standalone DOS player page embeds the local js-dos runtime, which
  // compiles WebAssembly and evaluates its local emulator module. Keep the
  // relaxed policy scoped to /dos.html only; the main KidsNet UI stays strict.
  const isDosPlayerPage = req.path === "/dos.html" || req.path === "/dos";
  const scriptSources = ["'self'"];
  if (isDosPlayerPage) {
    scriptSources.push("'unsafe-eval'", "'wasm-unsafe-eval'");
  }

  // EPUB.js is served locally. Inline styles are used by the app (sparkle
  // effects) and EPUB.js; blob: styles let it apply book stylesheets from the
  // local archive. No external fonts/scripts are required.
  const csp = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'self'",
    `frame-src ${frameSources.join(" ")}`,
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self' data: blob:",
    "style-src 'self' 'unsafe-inline' blob:",
    `script-src ${scriptSources.join(" ")}`,
    "worker-src 'self' blob:",
    `connect-src ${connectSources.join(" ")}`,
    "form-action 'self'"
  ].join("; ");

  res.setHeader("Content-Security-Policy", csp);
  next();
});

app.use(express.json({ limit: "64kb" }));

// --- API -------------------------------------------------------------------

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    name: "kidsnet",
    mode: "offline-local",
    kiwixBase: KIWIX_BASE
  });
});

app.get("/api/library", (_req, res) => {
  let dosGames = [];
  try {
    dosGames = dosLibrary.listGames(true);
  } catch (error) {
    console.error("[kidsnet] Could not scan DOS library:", error);
  }

  let books = [];
  try {
    books = bookLibrary.listBooks();
  } catch (error) {
    console.error("[kidsnet] Could not scan books library:", error);
  }

  res.json({
    html5Games: buildHtml5Games(),
    dosGames,
    books,
    zimModules: buildZimModules()
  });
});

// --- DOS games -------------------------------------------------------------

app.get("/api/dos/games", (_req, res) => {
  try {
    const games = dosLibrary.listGames(true);
    res.json({ total: games.length, games });
  } catch (error) {
    console.error("[kidsnet] Could not scan DOS library:", error);
    res.status(500).json({ error: "Could not scan DOS games" });
  }
});

app.get("/api/dos/launch", async (req, res) => {
  const id = String(req.query.id || "");
  const game = dosLibrary.getInternalGame(id, true);
  if (!game) {
    res.status(404).json({ error: "DOS game not found" });
    return;
  }

  try {
    await dosLibrary.ensureBundle(game);
    res.json({
      id: game.id,
      title: game.title,
      bundle: `/api/dos/bundle/${encodeURIComponent(game.id)}`
    });
  } catch (error) {
    console.error(`[kidsnet] Could not prepare DOS game "${game.title}":`, error);
    res.status(422).json({
      error: error && error.message ? error.message : "Could not set up this DOS game"
    });
  }
});

app.get("/api/dos/bundle/:id", async (req, res) => {
  const id = String(req.params.id || "");
  const game = dosLibrary.getInternalGame(id, true);
  if (!game) {
    res.status(404).end();
    return;
  }

  try {
    const bundlePath = await dosLibrary.ensureBundle(game);
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Cache-Control", "no-store");
    res.sendFile(bundlePath, (error) => {
      if (error && !res.headersSent) {
        res.status(404).end();
      }
    });
  } catch (error) {
    console.error(`[kidsnet] Could not serve DOS bundle "${game.title}":`, error);
    res.status(422).json({
      error: error && error.message ? error.message : "Could not set up this DOS game"
    });
  }
});

app.get("/api/dos/thumb/:id", (req, res) => {
  const id = String(req.params.id || "");
  const game = dosLibrary.getInternalGame(id);
  if (!game) {
    res.status(404).end();
    return;
  }

  const thumbPath = dosLibrary.getThumbnailPath(game);
  if (thumbPath) {
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.sendFile(thumbPath, (error) => {
      if (error && !res.headersSent) {
        res.status(404).end();
      }
    });
    return;
  }

  res.sendFile(path.join(ROOT, "assets", "dos-thumb.svg"));
});

// --- Books (local EPUB / EPUB3 read-along / PDF) ---------------------------

app.get("/api/books", (_req, res) => {
  try {
    const books = bookLibrary.listBooks();
    res.json({ total: books.length, books });
  } catch (error) {
    console.error("[kidsnet] Could not scan books library:", error);
    res.status(500).json({ error: "Could not scan books" });
  }
});

function inlineContentDisposition(fileName) {
  const raw = String(fileName || "book");
  const fallback = raw.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const encoded = encodeURIComponent(raw).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return `inline; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

app.get("/api/books/file/:id", (req, res) => {
  const id = String(req.params.id || "");
  const book = bookLibrary.getBook(id);
  if (!book) {
    res.status(404).json({ error: "Book not found" });
    return;
  }

  // Book files are raw EPUB/PDF data (not HTML app pages). Let the browser's
  // native PDF viewer work without inheriting the app's HTML CSP.
  res.removeHeader("Content-Security-Policy");
  res.removeHeader("Permissions-Policy");
  res.setHeader("Content-Type", book.mime);
  res.setHeader("Content-Disposition", inlineContentDisposition(book.fileName));
  res.setHeader("Cache-Control", "no-store");
  res.sendFile(book.filePath, (error) => {
    if (error && !res.headersSent) {
      res.status(404).json({ error: "Could not open book" });
    }
  });
});

app.get("/api/books/thumb/:id", (req, res) => {
  const id = String(req.params.id || "");
  const book = bookLibrary.getBook(id);
  if (!book) {
    res.status(404).end();
    return;
  }

  const cover = bookLibrary.getCover(book);
  if (cover && cover.buffer) {
    res.setHeader("Content-Type", cover.mime || "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send(cover.buffer);
    return;
  }
  if (cover && cover.filePath) {
    res.setHeader("Content-Type", cover.mime || "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.sendFile(cover.filePath, (error) => {
      if (error && !res.headersSent) {
        res.status(404).end();
      }
    });
    return;
  }

  res.sendFile(path.join(ROOT, "assets", "book-thumb.svg"));
});

// --- Static files ----------------------------------------------------------

app.use("/arcade", express.static(ARCADE_DIR, {
  fallthrough: true,
  redirect: false,
  dotfiles: "ignore",
  setHeaders: (res, filePath) => {
    // Games/assets are local. Allow caching for speed on slow kid PCs.
    if (/\.(?:js|css|png|jpg|jpeg|gif|webp|svg|mp3|wav|ogg|woff2?)$/i.test(filePath)) {
      res.setHeader("Cache-Control", "public, max-age=3600");
    }
  }
}));

// Serve assets bundled with the app first (new offline UI assets, bundled
// EPUB.js and js-dos runtime always work), then fall back to ASSETS_DIR for
// any extra local images/art mounted by the host.
const assetStaticOptions = {
  fallthrough: true,
  redirect: false,
  dotfiles: "ignore",
  setHeaders: (res, filePath) => {
    if (/\.(?:png|jpg|jpeg|gif|webp|svg|js|css|wasm)$/i.test(filePath)) {
      res.setHeader("Cache-Control", "public, max-age=3600");
    }
  }
};

app.use("/assets", express.static(path.join(ROOT, "assets"), assetStaticOptions));
app.use("/assets", express.static(ASSETS_DIR, assetStaticOptions));

// Main app files. Serve only the public UI files from the repo root so
// server code, configs, node_modules, and dropped DOS files are never
// exposed as static downloads.
const PUBLIC_APP_FILES = new Set([
  "index.html",
  "styles.css",
  "app.js",
  "dos.html",
  "dos-player.css",
  "dos-player.js"
]);

app.get(["/", "/index.html"], (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.sendFile(path.join(ROOT, "index.html"));
});

app.get("/:file", (req, res, next) => {
  const file = req.params.file;
  if (!PUBLIC_APP_FILES.has(file)) {
    next();
    return;
  }
  res.sendFile(path.join(ROOT, file));
});

// Friendly fallback for unknown routes (SPA-ish single page)
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next();
  res.sendFile(path.join(ROOT, "index.html"));
});

// Error handler
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error("[kidsnet] server error:", err);
  res.status(500).json({ error: "Something went wrong" });
});

app.listen(PORT, HOST, () => {
  console.log(`KidsNet running on http://${HOST}:${PORT}`);
  console.log(`Kiwix base: ${KIWIX_BASE}`);
  console.log(`Arcade dir: ${ARCADE_DIR}`);
  console.log(`Assets dir: ${ASSETS_DIR}`);
  console.log(`DOS dirs: ${dosLibrary.roots.map((root) => root.path).join(", ")}`);
  console.log(`DOS cache dir: ${DOS_CACHE_DIR}`);
  console.log(`Books dir: ${BOOKS_DIR}`);

  // Auto-setup raw DOS zips/folders in the background so their first click is
  // ready immediately; ensureBundle() also converts on demand if needed.
  const autoSetup = String(process.env.DOS_AUTO_SETUP || "true").toLowerCase() !== "false";
  if (autoSetup) {
    setImmediate(() => {
      dosLibrary
        .warmUp(({ completed, total, game, failed }) => {
          if (completed === total || completed % 10 === 0) {
            console.log(
              `[kidsnet] DOS auto-setup ${completed}/${total}` +
              (failed ? ` (${failed} failed)` : "") +
              (game ? ` — last: ${game.title}` : "")
            );
          }
        })
        .then(({ total, failed }) => {
          if (total > 0) {
            console.log(`[kidsnet] DOS auto-setup finished: ${total - failed}/${total} ready`);
          }
        })
        .catch((error) => {
          console.warn("[kidsnet] DOS auto-setup error:", error.message);
        });
    });
  }
});
