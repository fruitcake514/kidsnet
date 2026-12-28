/**
 * KidsNet DOS library
 * --------------------
 * Discovers classic DOS games from one or more folders and turns them into
 * browser-ready js-dos bundles automatically.
 *
 * Accepted drop-in layouts:
 *   - <dir>/my-game.zip             (raw game archive)
 *   - <dir>/my-game/DOOM.EXE        (extracted game folder)
 *   - <dir>/my-game.jsdos           (already prepared js-dos bundle)
 *
 * Raw zips/folders are converted on first use (and warmed up in the background
 * on startup) into cached .jsdos bundles under DOS_CACHE_DIR. After that every
 * launch is a normal one-click js-dos launch.
 */
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const AdmZip = require("adm-zip");

const EXEC_RE = /\.(?:exe|bat|com)$/i;
const IMAGE_RE = /\.(?:png|jpe?g|webp|gif)$/i;
const THUMB_BASENAME_RE = /^(?:thumb|thumbnail|cover|box|preview|screenshot)\.(?:png|jpe?g|webp|gif)$/i;

const THUMB_CANDIDATES = [
  "thumb.jpg",
  "thumb.jpeg",
  "thumb.png",
  "thumb.webp",
  "thumbnail.jpg",
  "thumbnail.png",
  "cover.jpg",
  "cover.png",
  "box.jpg",
  "box.png"
];

const JSDOS_CONF_ENTRY = ".jsdos/dosbox.conf";

// ----------------------------
// Small helpers
// ----------------------------

function fileExists(filePath) {
  try {
    return Boolean(filePath) && fs.statSync(filePath).isFile();
  } catch (_error) {
    return false;
  }
}

function dirExists(dirPath) {
  try {
    return Boolean(dirPath) && fs.statSync(dirPath).isDirectory();
  } catch (_error) {
    return false;
  }
}

function safeReadJson(filePath, fallback) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch (_error) {
    return fallback;
  }
}

function isPathInside(base, target) {
  const rel = path.relative(base, target);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function toPosix(value) {
  return String(value).split(path.sep).join("/").replace(/\\/g, "/");
}

function safeTitleFromSlug(slug) {
  const cleaned = String(slug || "")
    .replace(/\.(?:zip|jsdos)$/i, "")
    .replace(/[-_.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "DOS Game";
  return cleaned.replace(/\b\w/g, (match) => match.toUpperCase());
}

function slugify(value) {
  const slug = String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "game";
}

function uniqueSorted(names) {
  return Array.from(new Set(names)).sort((a, b) => a.localeCompare(b));
}

// ----------------------------
// ZIP normalization and metadata parsing
// (ported from jsDOS convert_to_jsdos.py so existing recipes keep working)
// ----------------------------

function normalizeNames(rawNames) {
  const clean = [];
  for (const raw of rawNames) {
    const name = String(raw).replace(/\\/g, "/");
    if (!name || name.endsWith("/")) continue;
    clean.push(name);
  }

  const topParts = new Set();
  let hasRootFiles = false;
  for (const name of clean) {
    if (name.includes("/")) {
      topParts.add(name.split("/")[0]);
    } else {
      hasRootFiles = true;
    }
  }

  let rootPrefix = null;
  if (topParts.size === 1 && !hasRootFiles) {
    rootPrefix = Array.from(topParts)[0];
  }

  if (rootPrefix) {
    const prefix = `${rootPrefix}/`;
    const trimmed = clean.map((name) => (name.startsWith(prefix) ? name.slice(prefix.length) : name));
    return { rootPrefix, names: trimmed };
  }

  return { rootPrefix: null, names: clean };
}

function extractAutoexec(confText) {
  let inAutoExec = false;
  const lines = [];

  for (const raw of String(confText || "").split(/\r?\n/)) {
    let line = raw.trim();
    const low = line.toLowerCase();

    if (line.startsWith("[") && line.endsWith("]")) {
      inAutoExec = low === "[autoexec]";
      continue;
    }

    if (!inAutoExec) continue;
    if (!line || low.startsWith("rem") || low.startsWith("#")) continue;
    if (line.startsWith("@")) line = line.slice(1).trim();
    if (!line) continue;

    const normalized = line.toLowerCase();
    if (normalized === "cls" || normalized === "exit" || normalized === "c:" || normalized === "z:") {
      continue;
    }

    lines.push(line);
  }

  return lines;
}

function normalizeCdPath(value) {
  return String(value || "")
    .replace(/^[a-zA-Z]:\\?/, "")
    .replace(/\//g, "\\")
    .replace(/^\\+|\\+$/g, "")
    .trim();
}

function extractCd(lines) {
  for (const line of lines) {
    if (line.toLowerCase().startsWith("cd ")) {
      return normalizeCdPath(line.slice(3));
    }
  }
  return null;
}

function extractSetupLines(lines) {
  const keep = [];
  for (const line of lines) {
    const low = line.toLowerCase();
    if (low.startsWith("imgmount") || low.startsWith("path=") || low.startsWith("set ")) {
      keep.push(line);
    }
  }
  return keep;
}

function chooseCommand(names) {
  const candidates = names.filter((name) => EXEC_RE.test(name));
  if (!candidates.length) return null;

  function score(name) {
    const low = name.toLowerCase();
    const base = path.posix.basename(low);
    const stem = base.replace(/\.(?:exe|bat|com)$/i, "");
    let value = 0;

    if (low.endsWith(".exe")) value += 30;
    if (low.endsWith(".bat")) value += 10;
    if (low.endsWith(".com")) value += 20;
    if (low.includes("/windows/")) value -= 100;

    if (/^(?:setup|install|config|graphset|uninst|readme|file_id)/.test(base)) {
      value -= 120;
    }

    if (
      new Set([
        "graphset.exe",
        "setsound.exe",
        "sound.exe",
        "soundset.exe",
        "setupsnd.exe",
        "install.exe",
        "setup.exe",
        "config.exe",
        "uninstal.exe",
        "uninstall.exe",
        "dos4gw.exe",
        "pkunzip.exe",
        "lha.exe",
        "arj.exe"
      ]).has(base)
    ) {
      value -= 200;
    }

    if (
      new Set([
        "go",
        "install",
        "setup",
        "config",
        "readme",
        "dosinst",
        "sndsetup",
        "setsound",
        "setblaster",
        "mouse",
        "keyb",
        "vga",
        "ega",
        "cga"
      ]).has(stem)
    ) {
      value -= 120;
    }

    if (/^(?:play|run|game)/.test(base)) value += 40;
    return value;
  }

  return candidates.reduce((best, current) => (score(current) > score(best) ? current : best), candidates[0]);
}

function detectWorkdir(names, command) {
  if (command) {
    const base = path.posix
      .basename(command.toLowerCase())
      .replace(/\.(?:exe|bat|com)$/i, "");

    for (const name of names) {
      const low = name.toLowerCase();
      if (path.posix.basename(low).includes(base) && low.includes("/")) {
        return low.split("/", 1)[0];
      }
    }
  }

  const exeDirs = new Map();
  for (const name of names) {
    if (!name.includes("/")) continue;
    if (!EXEC_RE.test(name)) continue;
    const dir = name.split("/", 1)[0];
    exeDirs.set(dir, (exeDirs.get(dir) || 0) + 1);
  }

  if (!exeDirs.size) return null;

  for (const key of exeDirs.keys()) {
    if (key.toLowerCase() === "hegames") return key;
  }

  let best = null;
  let bestCount = -1;
  for (const [dir, count] of exeDirs.entries()) {
    if (count > bestCount) {
      best = dir;
      bestCount = count;
    }
  }
  return best;
}

function makeDosboxConf(names, rootPrefix, metadataLines, overrides) {
  const config = overrides && typeof overrides === "object" ? overrides : {};
  const autoexec = ["@echo off", "mount c .", "c:"];

  if (rootPrefix) {
    autoexec.push(`cd ${normalizeCdPath(rootPrefix)}`);
  }

  const setupLines = extractSetupLines(metadataLines || []);
  autoexec.push(...setupLines);

  const explicitCommand = typeof config.command === "string" && config.command.trim()
    ? config.command.trim()
    : null;
  const explicitWorkdir = typeof config.workdir === "string" && config.workdir.trim()
    ? normalizeCdPath(config.workdir)
    : null;

  let runCommand = explicitCommand || chooseCommand(names) || "echo No game detected";
  const metadataCd = extractCd(metadataLines || []);

  if (metadataCd && !explicitWorkdir && runCommand.includes("/")) {
    const prefix = `${metadataCd.toLowerCase().replace(/\\/g, "/")}/`;
    if (runCommand.toLowerCase().startsWith(prefix)) {
      runCommand = runCommand.slice(prefix.length);
    }
  }

  let workdir = explicitWorkdir || metadataCd || null;
  let derivedWorkdirFromCommand = false;

  if (!workdir && runCommand.includes("/")) {
    const commandDir = path.posix.dirname(runCommand);
    if (commandDir && commandDir !== ".") {
      workdir = commandDir;
      derivedWorkdirFromCommand = true;
    }
  }

  if (rootPrefix && workdir) {
    const rootNorm = normalizeCdPath(rootPrefix).toLowerCase();
    const workNorm = normalizeCdPath(workdir).toLowerCase();
    if (workNorm === rootNorm) {
      workdir = null;
    } else if (workNorm.startsWith(`${rootNorm}\\`)) {
      workdir = normalizeCdPath(workdir).slice(normalizeCdPath(rootPrefix).length + 1);
    }
  }

  if (workdir) {
    autoexec.push(`cd ${normalizeCdPath(workdir)}`);
  }

  if (derivedWorkdirFromCommand) {
    runCommand = path.posix.basename(runCommand);
  }

  autoexec.push(runCommand.replace(/\//g, "\\"));

  if (Array.isArray(config.autoexec)) {
    for (const line of config.autoexec) {
      const trimmed = String(line || "").trim();
      if (trimmed) autoexec.push(trimmed);
    }
  }

  return `[sdl]
fullscreen=false
output=opengl

[dosbox]
memsize=32

[cpu]
core=auto
cycles=max

[autoexec]
${autoexec.join("\n")}
`;
}

// ----------------------------
// Folder walking
// ----------------------------

function walkFiles(rootDir, options) {
  const maxFiles = (options && options.maxFiles) || 25000;
  const skipDirs = new Set([".git", "node_modules", "__MACOSX"]);
  const files = [];

  function walk(current) {
    if (files.length >= maxFiles) return;

    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true })
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch (_error) {
      return;
    }

    for (const entry of entries) {
      if (files.length >= maxFiles) return;
      const abs = path.join(current, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name) || entry.name.startsWith(".")) continue;
        walk(abs);
      } else if (entry.isFile()) {
        files.push({
          abs,
          rel: toPosix(path.relative(rootDir, abs))
        });
      }
    }
  }

  walk(rootDir);
  return files;
}

function findThumbInDir(dirPath) {
  for (const candidate of THUMB_CANDIDATES) {
    const abs = path.join(dirPath, candidate);
    if (fileExists(abs)) return abs;
  }
  return null;
}

function findSiblingThumb(filePath) {
  const dir = path.dirname(filePath);
  const stem = path.basename(filePath).replace(/\.(?:zip|jsdos)$/i, "");
  const names = [
    `${stem}.jpg`,
    `${stem}.jpeg`,
    `${stem}.png`,
    `${stem}.webp`,
    `${stem}.gif`,
    `${stem}-thumb.jpg`,
    `${stem}-thumb.png`,
    `${stem}-thumb.webp`,
    `${stem}_thumb.jpg`,
    `${stem}_thumb.png`,
    `${stem}.thumb.jpg`,
    `${stem}.thumb.png`
  ];
  for (const name of names) {
    const abs = path.join(dir, name);
    if (fileExists(abs)) return abs;
  }
  return null;
}

function hasExecutableInTree(dirPath, depth) {
  const level = depth || 0;
  if (level > 8) return false;
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch (_error) {
    return false;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    if (entry.isFile() && EXEC_RE.test(entry.name)) return true;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "__MACOSX") continue;
    if (hasExecutableInTree(path.join(dirPath, entry.name), level + 1)) return true;
  }
  return false;
}

// ----------------------------
// Library factory
// ----------------------------

function createDosLibrary(options) {
  const opts = options || {};
  const roots = (opts.dirs || []).filter((entry) => entry && entry.path);
  const cacheDir = path.resolve(opts.cacheDir || path.join(process.cwd(), "dos-cache"));
  const thumbsDir = path.join(cacheDir, "thumbs");
  const maxGames = Number(opts.maxGames || 5000);
  const maxCacheAgeMs = Number(opts.scanTtlMs || 30000);

  let cachedScan = null;
  const conversions = new Map();

  function ensureCacheDirs() {
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.mkdirSync(thumbsDir, { recursive: true });
      return true;
    } catch (error) {
      console.warn(`[kidsnet] Could not create DOS cache dir "${cacheDir}": ${error.message}`);
      return false;
    }
  }

  ensureCacheDirs();

  function cachePathsFor(id) {
    const bundlePath = path.join(cacheDir, `${id}.jsdos`);
    return {
      bundlePath,
      metaPath: `${bundlePath}.meta.json`
    };
  }

  function findCachedThumb(id) {
    for (const ext of [".png", ".jpg", ".jpeg", ".webp", ".gif"]) {
      const candidate = path.join(thumbsDir, `${id}${ext}`);
      if (fileExists(candidate)) return candidate;
    }
    return null;
  }

  function saveCachedThumb(id, data, ext) {
    if (!ensureCacheDirs()) return null;
    const cleanExt = String(ext || ".png").toLowerCase();
    const target = path.join(thumbsDir, `${id}${cleanExt}`);
    try {
      for (const oldExt of [".png", ".jpg", ".jpeg", ".webp", ".gif"]) {
        const old = path.join(thumbsDir, `${id}${oldExt}`);
        if (old !== target) {
          try { fs.rmSync(old, { force: true }); } catch (_error) { /* ignore */ }
        }
      }
      fs.writeFileSync(target, data);
      return target;
    } catch (error) {
      console.warn(`[kidsnet] Could not cache DOS thumbnail ${id}: ${error.message}`);
      return null;
    }
  }

  function resolveMetadataFile(game) {
    if (!game || !game.sourcePath) return {};

    if (game.sourceType === "dir") {
      const insideConfig = path.join(game.sourcePath, "game.json");
      const fromFolder = safeReadJson(insideConfig, null);
      if (fromFolder) return fromFolder;
      return {};
    }

    const baseNoExt = game.sourcePath.replace(/\.(?:zip|jsdos)$/i, "");
    const sidecars = [`${baseNoExt}.json`, `${game.sourcePath}.json`];
    for (const sidecar of sidecars) {
      const parsed = safeReadJson(sidecar, null);
      if (parsed) return parsed;
    }
    if (game.sourceType === "bundle") {
      const fromFolder = safeReadJson(path.join(path.dirname(game.sourcePath), "game.json"), null);
      if (fromFolder) return fromFolder;
    }
    return {};
  }

  function resolveConfiguredThumb(game, metadata) {
    if (!metadata || typeof metadata.thumbnail !== "string" || !metadata.thumbnail.trim()) {
      return null;
    }
    const raw = metadata.thumbnail.trim();
    if (raw.startsWith("/assets/")) return raw; // built-in public asset path
    if (/^[a-z]+:\/\//i.test(raw)) return null; // no external assets, stay offline

    const baseDir = game.sourceType === "dir" ? game.sourcePath : path.dirname(game.sourcePath);
    const candidate = path.resolve(baseDir, raw);
    if (!isPathInside(baseDir, candidate)) return null;
    if (!fileExists(candidate) || !IMAGE_RE.test(candidate)) return null;
    return candidate;
  }

  function scanGames(force) {
    const now = Date.now();
    if (!force && cachedScan && now - cachedScan.scannedAt < maxCacheAgeMs) {
      return cachedScan;
    }

    const games = [];
    const seenPaths = new Set();
    const seenIds = new Set();

    function addGame(rootEntry, sourcePath, sourceType) {
      if (games.length >= maxGames) return;
      const resolved = path.resolve(sourcePath);
      const dedupeKey = `${sourceType}:${resolved}`;
      if (seenPaths.has(dedupeKey)) return;

      const relPath = toPosix(path.relative(path.resolve(rootEntry.path), resolved));
      if (!relPath || relPath.startsWith("..")) return;

      const baseName = path.basename(resolved).replace(/\.(?:zip|jsdos)$/i, "");
      const hash = crypto
        .createHash("sha1")
        .update(`${rootEntry.key}:${relPath}`)
        .digest("hex")
        .slice(0, 8);
      let id = `dos-${slugify(baseName)}-${hash}`;
      if (seenIds.has(id)) {
        id = `${id}-${games.length}`;
      }

      let metadata = {};
      let thumbSourcePath = null;
      let thumbAssetUrl = null;

      metadata = resolveMetadataFile({ sourceType, sourcePath: resolved });
      const configuredThumb = resolveConfiguredThumb({ sourceType, sourcePath: resolved }, metadata);
      if (configuredThumb && configuredThumb.startsWith("/assets/")) {
        thumbAssetUrl = configuredThumb;
      } else if (configuredThumb) {
        thumbSourcePath = configuredThumb;
      }

      if (sourceType === "dir") {
        if (!thumbSourcePath && !thumbAssetUrl) thumbSourcePath = findThumbInDir(resolved);
      } else {
        if (!thumbSourcePath && !thumbAssetUrl) {
          // A matching-name image next to a zip/bundle (e.g. doom.jpg for
          // doom.zip) is a handy fallback without guessing across games.
          thumbSourcePath = findSiblingThumb(resolved);
        }
      }

      const { bundlePath, metaPath } = cachePathsFor(id);
      const title = (metadata && typeof metadata.title === "string" && metadata.title.trim())
        ? metadata.title.trim()
        : safeTitleFromSlug(baseName);
      const description = (metadata && typeof metadata.description === "string" && metadata.description.trim())
        ? metadata.description.trim()
        : "Classic DOS game played right in your browser.";

      const game = {
        id,
        kind: "dos",
        sourceType,
        sourcePath: resolved,
        rootKey: rootEntry.key,
        relPath,
        title,
        description,
        metadata,
        thumbSourcePath,
        thumbAssetUrl,
        cachePath: sourceType === "bundle" ? resolved : bundlePath,
        metaPath,
        cachedThumbPath: findCachedThumb(id),
        bundleReady: sourceType === "bundle" || fileExists(bundlePath)
      };

      seenPaths.add(dedupeKey);
      seenIds.add(id);
      games.push(game);
    }

    function scanRoot(rootEntry) {
      const rootPath = path.resolve(rootEntry.path);
      if (!dirExists(rootPath)) return;
      if (seenPaths.has(`root:${rootPath}`)) return;
      seenPaths.add(`root:${rootPath}`);

      function walk(current, isRoot) {
        if (games.length >= maxGames) return;

        let entries;
        try {
          entries = fs.readdirSync(current, { withFileTypes: true })
            .sort((a, b) => a.name.localeCompare(b.name));
        } catch (_error) {
          return;
        }

        const files = entries.filter((entry) => entry.isFile() && !entry.isSymbolicLink());
        const dirs = entries
          .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
          .filter((entry) => !entry.name.startsWith(".") && !["node_modules", "__MACOSX"].includes(entry.name));

        const directBundles = [];
        const directZips = [];
        for (const file of files) {
          const low = file.name.toLowerCase();
          if (low.endsWith(".jsdos")) {
            directBundles.push(file.name);
          } else if (low.endsWith(".zip")) {
            if (low.startsWith("!") || low.includes("metadata")) continue;
            directZips.push(file.name);
          }
        }

        const bundleStems = new Set(directBundles.map((name) => name.replace(/\.jsdos$/i, "").toLowerCase()));

        for (const bundleName of directBundles) {
          addGame(rootEntry, path.join(current, bundleName), "bundle");
        }

        if (rootEntry.bundlesOnly) {
          for (const dirEntry of dirs) {
            if (games.length >= maxGames) return;
            walk(path.join(current, dirEntry.name), false);
          }
          return;
        }

        for (const zipName of directZips) {
          const stem = zipName.replace(/\.zip$/i, "");
          // If the same game was extracted alongside its zip, prefer the folder.
          const folderSibling = dirs.find((entry) => entry.name.toLowerCase() === stem.toLowerCase());
          if (folderSibling) {
            const folderPath = path.join(current, folderSibling.name);
            if (hasExecutableInTree(folderPath)) continue;
          }
          if (bundleStems.has(stem.toLowerCase())) continue;
          addGame(rootEntry, path.join(current, zipName), "zip");
        }

        const hasDirectExecutable = files.some((entry) => EXEC_RE.test(entry.name));
        if (hasDirectExecutable && !isRoot && directBundles.length === 0) {
          addGame(rootEntry, current, "dir");
          return;
        }

        // A dropped game folder often has a wrapper folder around the real
        // game files (e.g. dos/MyGame/GAME/DOOM.EXE). If this folder has no
        // direct game markers but exactly one branch containing executables,
        // treat the whole folder as one game. Multiple such branches means a
        // container of separate games, so recurse into them instead.
        if (!isRoot && !hasDirectExecutable && directBundles.length === 0 && directZips.length === 0 && dirs.length > 0) {
          const branchesWithGames = dirs.filter((entry) => hasExecutableInTree(path.join(current, entry.name)));
          if (branchesWithGames.length === 1) {
            addGame(rootEntry, current, "dir");
            return;
          }
        }

        for (const dirEntry of dirs) {
          if (games.length >= maxGames) return;
          // If an archive with the same name as this folder exists directly above,
          // the archive is the canonical copy (we skipped it above when the folder
          // looked valid). Still recurse in case the folder holds another game.
          walk(path.join(current, dirEntry.name), false);
        }
      }

      walk(rootPath, true);
    }

    for (const rootEntry of roots) {
      scanRoot(rootEntry);
      if (games.length >= maxGames) break;
    }

    const sorted = games.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));
    const byId = new Map(sorted.map((game) => [game.id, game]));

    cachedScan = {
      games: sorted,
      byId,
      scannedAt: Date.now()
    };
    return cachedScan;
  }

  function publicThumbnail(game) {
    if (game.thumbAssetUrl) return game.thumbAssetUrl;
    // Route through the thumbnail endpoint so a bundled/folder image is found
    // lazily; the endpoint falls back to the built-in DOS tile if none exists.
    return `/api/dos/thumb/${encodeURIComponent(game.id)}`;
  }

  function toPublicGame(game) {
    return {
      id: game.id,
      kind: "dos",
      title: game.title,
      description: game.description,
      category: "Games",
      thumbnail: publicThumbnail(game),
      url: `/dos.html?game=${encodeURIComponent(game.id)}`
    };
  }

  function listGames(force) {
    return scanGames(Boolean(force)).games.map(toPublicGame);
  }

  function getInternalGame(id, forceFresh) {
    if (!id) return null;
    let found = forceFresh ? null : scanGames(false).byId.get(id);
    if (!found) {
      // The user may have dropped a new game or edited its sidecar metadata
      // without reloading /api/library.
      found = scanGames(true).byId.get(id);
    }
    return found || null;
  }

  function fingerprintFor(game) {
    const metadataKey = JSON.stringify(game.metadata || {});
    if (game.sourceType === "dir") {
      const files = walkFiles(game.sourcePath);
      const hash = crypto.createHash("sha1");
      hash.update(`meta:${metadataKey};`);
      for (const file of files) {
        try {
          const stat = fs.statSync(file.abs);
          hash.update(`${file.rel}:${stat.size}:${Math.floor(stat.mtimeMs)};`);
        } catch (_error) {
          // File disappeared mid-walk; include the name so changes invalidate.
          hash.update(`${file.rel}:missing;`);
        }
      }
      return `dir:${hash.digest("hex")}`;
    }

    try {
      const stat = fs.statSync(game.sourcePath);
      return `file:${stat.size}:${Math.floor(stat.mtimeMs)}:${metadataKey}`;
    } catch (_error) {
      return `missing:${Date.now()}`;
    }
  }

  function extractThumbFromZip(game) {
    if (game.sourceType === "dir") return null;

    let zip;
    try {
      zip = new AdmZip(game.sourcePath);
    } catch (_error) {
      return null;
    }

    let entries;
    try {
      entries = zip.getEntries();
    } catch (_error) {
      return null;
    }

    for (const entry of entries) {
      if (entry.isDirectory) continue;
      const name = String(entry.entryName || "").replace(/\\/g, "/");
      const base = path.posix.basename(name);
      if (!THUMB_BASENAME_RE.test(base)) continue;
      const ext = path.posix.extname(base).toLowerCase() || ".png";
      try {
        const data = entry.getData();
        if (data && data.length) {
          const saved = saveCachedThumb(game.id, data, ext);
          if (saved) {
            game.cachedThumbPath = saved;
            return saved;
          }
        }
      } catch (_error) {
        // Try the next candidate image.
      }
      break;
    }
    return null;
  }

  function readZipEntryText(zip, entryNameMatcher) {
    try {
      const entries = zip.getEntries();
      for (const entry of entries) {
        if (entry.isDirectory) continue;
        const name = String(entry.entryName || "").replace(/\\/g, "/");
        if (entryNameMatcher(name)) {
          return entry.getData().toString("utf8");
        }
      }
    } catch (_error) {
      // Ignore malformed metadata.
    }
    return "";
  }

  function findDosboxConfText(zip) {
    const entries = zip.getEntries();
    for (const entry of entries) {
      if (entry.isDirectory) continue;
      const name = String(entry.entryName || "").replace(/\\/g, "/");
      if (name.toLowerCase().endsWith("dosbox.conf")) {
        return entry.getData().toString("utf8");
      }
    }
    return "";
  }

  function atomicWrite(targetPath, writeFn) {
    ensureCacheDirs();
    const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
    try {
      writeFn(tmpPath);
      fs.renameSync(tmpPath, targetPath);
    } catch (error) {
      try { fs.rmSync(tmpPath, { force: true }); } catch (_error) { /* ignore */ }
      throw error;
    }
  }

  function convertZip(game) {
    let zip;
    try {
      zip = new AdmZip(game.sourcePath);
    } catch (error) {
      throw new Error(`Could not open zip: ${error.message}`);
    }

    const entries = zip.getEntries();
    const rawNames = entries
      .filter((entry) => !entry.isDirectory)
      .map((entry) => String(entry.entryName || "").replace(/\\/g, "/"));

    const hasBundleConf = rawNames.some((name) => name.toLowerCase() === JSDOS_CONF_ENTRY);

    if (!hasBundleConf) {
      const confText = findDosboxConfText(zip);
      const metadataLines = extractAutoexec(confText);
      const { rootPrefix, names } = normalizeNames(rawNames);
      const conf = makeDosboxConf(names, rootPrefix, metadataLines, game.metadata);
      zip.addFile(JSDOS_CONF_ENTRY, Buffer.from(conf, "utf8"));
    }

    atomicWrite(game.cachePath, (tmpPath) => {
      zip.writeZip(tmpPath);
    });

    extractThumbFromZip(game);
  }

  function convertDirectory(game) {
    const files = walkFiles(game.sourcePath);
    const rawNames = files.map((file) => file.rel);
    const hasBundleConf = rawNames.some((name) => name.toLowerCase() === JSDOS_CONF_ENTRY);

    let metadataLines = [];
    if (!hasBundleConf) {
      const existingConf = files.find((file) => file.rel.toLowerCase().endsWith("dosbox.conf"));
      if (existingConf) {
        try {
          metadataLines = extractAutoexec(fs.readFileSync(existingConf.abs, "utf8"));
        } catch (_error) {
          metadataLines = [];
        }
      }
    }

    const outZip = new AdmZip();
    for (const file of files) {
      try {
        outZip.addFile(file.rel, fs.readFileSync(file.abs));
      } catch (_error) {
        // Skip unreadable files rather than failing the whole game.
      }
    }

    if (!hasBundleConf) {
      const { rootPrefix, names } = normalizeNames(rawNames);
      const conf = makeDosboxConf(names, rootPrefix, metadataLines, game.metadata);
      outZip.addFile(JSDOS_CONF_ENTRY, Buffer.from(conf, "utf8"));
    }

    atomicWrite(game.cachePath, (tmpPath) => {
      outZip.writeZip(tmpPath);
    });

    const thumb = findThumbInDir(game.sourcePath);
    if (thumb) {
      try {
        const ext = path.extname(thumb).toLowerCase() || ".png";
        const saved = saveCachedThumb(game.id, fs.readFileSync(thumb), ext);
        if (saved) game.cachedThumbPath = saved;
      } catch (_error) {
        // Keep using the folder thumbnail if caching fails.
      }
    }
  }

  function ensureBundle(game) {
    if (!game) return Promise.reject(new Error("DOS game not found"));

    if (game.sourceType === "bundle") {
      if (!fileExists(game.sourcePath)) {
        return Promise.reject(new Error("The DOS game file is missing"));
      }
      return Promise.resolve(game.sourcePath);
    }

    const inFlight = conversions.get(game.id);
    if (inFlight) return inFlight;

    const task = Promise.resolve()
      .then(() => {
        const fingerprint = fingerprintFor(game);
        const existingMeta = safeReadJson(game.metaPath, {});
        if (fileExists(game.cachePath) && existingMeta && existingMeta.fingerprint === fingerprint) {
          game.bundleReady = true;
          return game.cachePath;
        }

        if (game.sourceType === "zip") {
          if (!fileExists(game.sourcePath)) throw new Error("The DOS game zip is missing");
          convertZip(game);
        } else if (game.sourceType === "dir") {
          if (!dirExists(game.sourcePath)) throw new Error("The DOS game folder is missing");
          convertDirectory(game);
        } else {
          throw new Error("Unsupported DOS game source");
        }

        try {
          fs.writeFileSync(
            game.metaPath,
            JSON.stringify({ fingerprint, convertedAt: new Date().toISOString() })
          );
        } catch (error) {
          console.warn(`[kidsnet] Could not write DOS cache metadata for ${game.id}: ${error.message}`);
        }

        game.bundleReady = true;
        cachedScan = null;
        return game.cachePath;
      })
      .catch((error) => {
        throw error;
      });

    conversions.set(game.id, task);
    task.finally(() => {
      conversions.delete(game.id);
    }).catch(() => {});
    return task;
  }

  function getThumbnailPath(game) {
    if (!game) return null;

    if (game.thumbAssetUrl) return null; // served directly from /assets

    if (game.thumbSourcePath && fileExists(game.thumbSourcePath)) {
      return game.thumbSourcePath;
    }

    const cached = game.cachedThumbPath && fileExists(game.cachedThumbPath)
      ? game.cachedThumbPath
      : findCachedThumb(game.id);
    if (cached) {
      game.cachedThumbPath = cached;
      return cached;
    }

    if (game.sourceType === "dir") {
      const folderThumb = findThumbInDir(game.sourcePath);
      if (folderThumb) {
        game.thumbSourcePath = folderThumb;
        return folderThumb;
      }
    } else {
      const extracted = extractThumbFromZip(game);
      if (extracted) return extracted;
    }

    return null;
  }

  async function warmUp(onProgress) {
    const games = scanGames(true).games.filter((game) => game.sourceType !== "bundle");
    let completed = 0;
    let failed = 0;

    for (const game of games) {
      try {
        await ensureBundle(game);
      } catch (error) {
        failed += 1;
        console.warn(`[kidsnet] DOS auto-setup failed for "${game.title}": ${error.message}`);
      }
      completed += 1;
      if (typeof onProgress === "function") {
        onProgress({ completed, total: games.length, game, failed });
      }
      // Let the event loop serve requests between conversions.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    return { total: games.length, completed, failed };
  }

  return {
    roots: roots.map((root) => ({ key: root.key, path: path.resolve(root.path) })),
    cacheDir,
    thumbsDir,
    scanGames,
    listGames,
    getInternalGame,
    ensureBundle,
    getThumbnailPath,
    warmUp,
    findCachedThumb
  };
}

module.exports = {
  createDosLibrary,
  // exported for tests / reuse
  normalizeNames,
  extractAutoexec,
  chooseCommand,
  detectWorkdir,
  makeDosboxConf
};
