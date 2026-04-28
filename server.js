const fs = require("fs");
const path = require("path");
const express = require("express");

const app = express();
const PORT = Number(process.env.PORT || 3131);
const HOST = process.env.HOST || "0.0.0.0";
const KIWIX_BASE = process.env.KIWIX_BASE || "http://127.0.0.1:9999";

const ROOT = __dirname;
const ARCADE_DIR = process.env.ARCADE_DIR || path.join(ROOT, "arcade");
const ASSETS_DIR = process.env.ASSETS_DIR || path.join(ROOT, "assets");
const ZIM_CONFIG_PATH = process.env.ZIM_CONFIG_PATH || path.join(ROOT, "zim-modules.json");
const KIWIX_ORIGIN = new URL(KIWIX_BASE).origin;

function safeReadJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (_error) {
    return fallback;
  }
}

function listDirectories(dirPath) {
  if (!fs.existsSync(dirPath)) {
    return [];
  }

  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

function buildHtml5Games() {
  return listDirectories(ARCADE_DIR)
    .map((slug) => {
      const configPath = path.join(ARCADE_DIR, slug, "game.json");
      const config = safeReadJson(configPath, {});
      return {
        id: `html5-${slug}`,
        kind: "html5",
        title: config.title || slug,
        description: config.description || "Local HTML5 game",
        thumbnail: config.thumbnail || `/arcade/${slug}/thumb.jpg`,
        url: config.url || `/arcade/${slug}/index.html`
      };
    })
    .filter((game) => game.url);
}

function buildZimModules() {
  const configured = safeReadJson(ZIM_CONFIG_PATH, []);
  return configured.map((item, index) => ({
    id: `zim-${index}`,
    kind: "zim",
    title: item.title,
    category: item.category || "General",
    description: item.description || "OpenZIM learning module",
    thumbnail: item.thumbnail || "/assets/default-zim-thumb.jpg",
    url: `${KIWIX_BASE}${item.path}`
  }));
}

app.get("/api/library", (_req, res) => {
  res.json({
    html5Games: buildHtml5Games(),
    zimModules: buildZimModules()
  });
});

app.get("/api/epub", async (req, res) => {
  const rawUrl = `${req.query.url || ""}`;
  if (!rawUrl) {
    res.status(400).json({ error: "Missing url query parameter" });
    return;
  }

  let requested;
  try {
    requested = new URL(rawUrl);
  } catch (_error) {
    res.status(400).json({ error: "Invalid EPUB URL" });
    return;
  }

  if (requested.origin !== KIWIX_ORIGIN) {
    res.status(403).json({ error: "EPUB proxy only allows configured Kiwix origin" });
    return;
  }

  try {
    const upstream = await fetch(requested.href);
    if (!upstream.ok) {
      res.status(upstream.status).json({ error: "Failed to fetch EPUB from Kiwix" });
      return;
    }

    const bytes = Buffer.from(await upstream.arrayBuffer());
    res.setHeader("Content-Type", "application/epub+zip");
    res.setHeader("Content-Disposition", "inline");
    res.setHeader("Cache-Control", "no-store");
    res.send(bytes);
  } catch (_error) {
    res.status(500).json({ error: "Could not stream EPUB" });
  }
});

app.use("/arcade", express.static(ARCADE_DIR));
app.use("/assets", express.static(ASSETS_DIR));
app.use(express.static(ROOT));

app.listen(PORT, HOST, () => {
  console.log(`KidsNet running on http://${HOST}:${PORT}`);
  console.log(`Kiwix base: ${KIWIX_BASE}`);
});
