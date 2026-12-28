/**
 * KidsNet Books library
 * ---------------------
 * Discovers local EPUB and PDF books from one or more folders so kids can
 * read them in the browser without any internet or Kiwix dependency.
 *
 * Accepted drop-in layout:
 *   - <books>/story.epub              (EPUB 2/3, including EPUB3 read-along)
 *   - <books>/comic.pdf               (PDF)
 *   - <books>/story.jpg               (optional cover next to a PDF/EPUB)
 *   - <books>/story.json              (optional metadata/cover sidecar)
 *   - nested folders are scanned too
 *
 * EPUB titles, authors, descriptions, covers, and media-overlay read-along
 * flags are read from the book's OPF package document. PDFs use the filename
 * (or sidecar) for their title and metadata.
 */
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const AdmZip = require("adm-zip");

const BOOK_EXT_RE = /\.(epub|pdf)$/i;
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif)$/i;
const MAX_SCAN_DEPTH = 8;

const MIME_BY_EXT = {
  ".epub": "application/epub+zip",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif"
};

// ----------------------------
// Small helpers
// ----------------------------

function safeReadJson(filePath, fallback) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : fallback;
  } catch (_error) {
    return fallback;
  }
}

function statFile(filePath) {
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile() ? stat : null;
  } catch (_error) {
    return null;
  }
}

function isPathInside(base, target) {
  const rel = path.relative(base, target);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function toPosix(value) {
  return String(value).split(path.sep).join("/").replace(/\\/g, "/");
}

function decodeXmlEntities(value) {
  return String(value || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex) => {
      try {
        return String.fromCodePoint(Number.parseInt(hex, 16));
      } catch (_error) {
        return "";
      }
    })
    .replace(/&#(\d+);/g, (_match, dec) => {
      try {
        return String.fromCodePoint(Number.parseInt(dec, 10));
      } catch (_error) {
        return "";
      }
    })
    .replace(/&amp;/g, "&");
}

function stripMarkup(value) {
  return decodeXmlEntities(String(value || "").replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(value, maxLength) {
  const text = String(value || "");
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

function safeDecodeUri(value) {
  try {
    return decodeURIComponent(value);
  } catch (_error) {
    return value;
  }
}

function normalizeZipPath(value) {
  const parts = [];
  for (const part of String(value || "").replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.join("/");
}

function resolveZipPath(baseFile, href) {
  const clean = String(href || "").split("#")[0].split("?")[0];
  if (!clean) return "";
  const decoded = safeDecodeUri(clean);
  if (decoded.startsWith("/")) return normalizeZipPath(decoded);
  const baseDir = path.posix.dirname(String(baseFile || ""));
  return normalizeZipPath(baseDir === "." ? decoded : path.posix.join(baseDir, decoded));
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseAttributes(tagText) {
  const attrs = {};
  const re = /([:\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = re.exec(String(tagText || "")))) {
    attrs[match[1]] = decodeXmlEntities(match[2] !== undefined ? match[2] : match[3]);
  }
  return attrs;
}

function firstTextByNames(xml, names) {
  for (const name of names) {
    const escaped = escapeRegExp(name);
    const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i");
    const match = String(xml || "").match(re);
    if (match) {
      const value = stripMarkup(match[1]);
      if (value) return value;
    }
  }
  return "";
}

function titleFromFilename(fileName) {
  const cleaned = String(fileName || "")
    .replace(/\.(?:epub|pdf)$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "Untitled Book";
  return cleaned
    .split(" ")
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(" ");
}

function mimeForExt(fileName) {
  const ext = path.extname(String(fileName || "")).toLowerCase();
  return MIME_BY_EXT[ext] || "application/octet-stream";
}

function imageMime(fileName) {
  return mimeForExt(fileName);
}

// ----------------------------
// EPUB package parsing
// ----------------------------

function readZipText(zip, entryName) {
  const normalized = normalizeZipPath(entryName);
  if (!normalized) return "";
  const entry = zip.getEntry(normalized) || zip.getEntry(`/${normalized}`);
  if (!entry) return "";
  try {
    return entry.getData().toString("utf8");
  } catch (_error) {
    return "";
  }
}

function findManifestCover(items, opfXml, zip) {
  const entries = items.filter((item) => IMAGE_EXT_RE.test(item.href || "") || /^image\//i.test(item.type || ""));
  const imageExt = (item) => IMAGE_EXT_RE.test(item.href || "");
  const itemById = new Map(items.map((item) => [item.id, item]));

  // 1. EPUB3 cover-image property
  let cover = entries.find((item) => (item.properties || []).includes("cover-image"));
  if (cover) return cover;

  // 2. EPUB2 <meta name="cover" content="..."/>
  let metaCoverId = "";
  const metaRe = /<meta\b[^>]*>/gi;
  let match;
  while ((match = metaRe.exec(opfXml))) {
    const attrs = parseAttributes(match[0]);
    if ((attrs.name || "").toLowerCase() === "cover" && attrs.content) {
      metaCoverId = attrs.content;
      break;
    }
  }
  if (metaCoverId) {
    cover = itemById.get(metaCoverId) || entries.find((item) => item.id === metaCoverId);
    if (cover) return cover;
  }

  // 3. Common "cover" id/href names
  cover = entries.find((item) => /(?:^|[\/_-])cover(?:[\/_.-]|$)/i.test(`${item.id || ""} ${item.href || ""}`));
  if (cover) return cover;

  // 4. Loose cover image in the archive
  const archiveEntries = (zip.getEntries() || [])
    .map((entry) => entry.entryName)
    .filter((name) => !name.endsWith("/") && IMAGE_EXT_RE.test(name));
  const looseCover = archiveEntries
    .filter((name) => /(?:^|\/)cover\.(?:png|jpe?g|webp|gif)$/i.test(name))
    .sort((a, b) => a.length - b.length)[0];
  if (looseCover) {
    return {
      id: "cover-fallback",
      href: looseCover,
      type: imageMime(looseCover),
      properties: [],
      absolutePath: normalizeZipPath(looseCover)
    };
  }

  return null;
}

function parseEpubMetadata(filePath) {
  let zip;
  try {
    zip = new AdmZip(filePath);
  } catch (_error) {
    return {};
  }

  try {
    const containerXml = readZipText(zip, "META-INF/container.xml");
    let opfPath = "";
    if (containerXml) {
      const rootfileRe = /<rootfile\b[^>]*>/gi;
      let rootMatch;
      while ((rootMatch = rootfileRe.exec(containerXml))) {
        const attrs = parseAttributes(rootMatch[0]);
        if (attrs["full-path"]) {
          opfPath = normalizeZipPath(safeDecodeUri(attrs["full-path"]));
          break;
        }
      }
    }
    if (!opfPath) {
      const opfEntry = (zip.getEntries() || []).find((entry) => !entry.isDirectory && /\.opf$/i.test(entry.entryName));
      if (opfEntry) opfPath = normalizeZipPath(opfEntry.entryName);
    }
    if (!opfPath) return {};

    const opfXml = readZipText(zip, opfPath);
    if (!opfXml) return {};

    const metadataMatch = opfXml.match(/<metadata\b[^>]*>([\s\S]*?)<\/metadata>/i);
    const metadataXml = metadataMatch ? metadataMatch[1] : opfXml;

    const title = firstTextByNames(metadataXml, ["dc:title", "title"]);
    const creator = firstTextByNames(metadataXml, ["dc:creator", "creator"]);
    const description = firstTextByNames(metadataXml, ["dc:description", "description"]);
    const language = firstTextByNames(metadataXml, ["dc:language", "language"]);

    const items = [];
    const manifestMatch = opfXml.match(/<manifest\b[^>]*>([\s\S]*?)<\/manifest>/i);
    if (manifestMatch) {
      const itemRe = /<item\b[^>]*>/gi;
      let itemMatch;
      while ((itemMatch = itemRe.exec(manifestMatch[1]))) {
        const attrs = parseAttributes(itemMatch[0]);
        if (!attrs.id || !attrs.href) continue;
        items.push({
          id: attrs.id,
          href: attrs.href,
          type: attrs["media-type"] || "",
          properties: String(attrs.properties || "").split(/\s+/).filter(Boolean),
          overlay: attrs["media-overlay"] || attrs["epub:media-overlay"] || "",
          absolutePath: resolveZipPath(opfPath, attrs.href)
        });
      }
    }

    let readAlong = false;
    const smilExists = items.some((item) => /application\/smil\+xml/i.test(item.type));
    const spineMatch = opfXml.match(/<spine\b[^>]*>([\s\S]*?)<\/spine>/i);
    if (spineMatch) {
      const itemrefRe = /<itemref\b[^>]*>/gi;
      let itemrefMatch;
      while ((itemrefMatch = itemrefRe.exec(spineMatch[1]))) {
        const attrs = parseAttributes(itemrefMatch[0]);
        const overlayId = attrs["media-overlay"] || attrs["epub:media-overlay"] || "";
        if (!overlayId) continue;
        const overlayItem = items.find((item) => item.id === overlayId);
        if (overlayItem && /application\/smil\+xml/i.test(overlayItem.type)) {
          readAlong = true;
          break;
        }
      }
    }
    if (!readAlong && smilExists && /media-overlay\s*=/i.test(spineMatch ? spineMatch[1] : "")) {
      readAlong = true;
    }

    const coverItem = findManifestCover(items, opfXml, zip);

    return {
      title,
      creator,
      description,
      language,
      readAlong,
      coverEntry: coverItem ? coverItem.absolutePath : "",
      coverMime: coverItem ? (coverItem.type || imageMime(coverItem.absolutePath)) : ""
    };
  } catch (_error) {
    return {};
  }
}

// ----------------------------
// Cover image helpers
// ----------------------------

function findSiblingCover(book, rootDir) {
  const dir = path.dirname(book.filePath);
  const stem = path.basename(book.filePath, path.extname(book.filePath));
  const names = [];

  if (book.type === "pdf") {
    names.push(
      `${stem}.jpg`, `${stem}.jpeg`, `${stem}.png`, `${stem}.webp`, `${stem}.gif`,
      `${stem}-cover.jpg`, `${stem}-cover.jpeg`, `${stem}-cover.png`, `${stem}-cover.webp`, `${stem}-cover.gif`,
      `${stem}.cover.jpg`, `${stem}.cover.png`, `${stem}.cover.gif`
    );
  } else {
    names.push(
      `${stem}.jpg`, `${stem}.jpeg`, `${stem}.png`, `${stem}.webp`, `${stem}.gif`
    );
  }

  for (const name of names) {
    const candidate = path.join(dir, name);
    if (statFile(candidate) && isPathInside(rootDir, candidate)) {
      return candidate;
    }
  }
  return "";
}

function resolveSidecarCover(book, rootDir) {
  const raw = String(book.thumbnailOverride || "").trim();
  if (!raw) return "";

  // Only local files inside the books folder are allowed.
  if (/^[a-z]+:/i.test(raw) || raw.startsWith("//") || raw.startsWith("/")) return "";

  const candidate = path.resolve(path.dirname(book.filePath), raw);
  if (!isPathInside(rootDir, candidate)) return "";
  if (IMAGE_EXT_RE.test(candidate) && statFile(candidate)) return candidate;
  return "";
}

// ----------------------------
// Library
// ----------------------------

function createBookLibrary({ dirs, maxBooks = 2000 } = {}) {
  const roots = (Array.isArray(dirs) ? dirs : [])
    .filter((root) => root && root.path)
    .map((root) => ({
      key: root.key || "books",
      path: path.resolve(root.path)
    }));

  const bookLimit = Number.isFinite(maxBooks) && maxBooks > 0 ? maxBooks : 2000;
  const metadataCache = new Map();

  function stackBooks() {
    const found = [];
    for (const root of roots) {
      let rootStat;
      try {
        rootStat = fs.statSync(root.path);
      } catch (_error) {
        continue;
      }
      if (!rootStat.isDirectory()) continue;

      const stack = [{ dir: root.path, depth: 0 }];
      while (stack.length && found.length < bookLimit) {
        const { dir, depth } = stack.pop();
        let entries;
        try {
          entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch (_error) {
          continue;
        }
        entries.sort((a, b) => a.name.localeCompare(b.name));
        const childDirs = [];
        for (const entry of entries) {
          if (entry.name.startsWith(".")) continue;
          if (entry.isSymbolicLink()) continue;
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (depth < MAX_SCAN_DEPTH) childDirs.push({ dir: fullPath, depth: depth + 1 });
            continue;
          }
          if (!entry.isFile() || !BOOK_EXT_RE.test(entry.name)) continue;
          found.push({
            rootKey: root.key,
            rootPath: root.path,
            filePath: fullPath,
            relPath: toPosix(path.relative(root.path, fullPath)),
            fileName: entry.name
          });
          if (found.length >= bookLimit) break;
        }
        for (let i = childDirs.length - 1; i >= 0; i -= 1) stack.push(childDirs[i]);
      }
      if (found.length >= bookLimit) break;
    }
    return found;
  }

  function readSidecar(book) {
    const dir = path.dirname(book.filePath);
    const ext = path.extname(book.fileName);
    const stem = path.basename(book.fileName, ext);
    const candidates = [
      path.join(dir, `${book.fileName}.json`),
      path.join(dir, `${stem}.json`)
    ];
    for (const candidate of candidates) {
      if (statFile(candidate)) {
        return { path: candidate, data: safeReadJson(candidate, {}) };
      }
    }
    return { path: "", data: {} };
  }

  function metadataFor(book) {
    const stat = statFile(book.filePath);
    if (!stat) return null;

    const sidecar = readSidecar(book);
    const sidecarStat = sidecar.path ? statFile(sidecar.path) : null;
    const cacheKey = [
      stat.mtimeMs,
      stat.size,
      sidecarStat ? sidecarStat.mtimeMs : 0,
      sidecarStat ? sidecarStat.size : 0
    ].join(":");
    const cached = metadataCache.get(book.filePath);
    if (cached && cached.key === cacheKey) {
      return cached.meta;
    }

    const type = /\.pdf$/i.test(book.fileName) ? "pdf" : "epub";
    const epubMeta = type === "epub" ? parseEpubMetadata(book.filePath) : {};
    const config = sidecar.data || {};

    const readAlongOverride = typeof config.readAlong === "boolean" ? config.readAlong : undefined;
    const readAlong = readAlongOverride !== undefined
      ? readAlongOverride
      : Boolean(epubMeta.readAlong);

    const title = String(config.title || epubMeta.title || titleFromFilename(book.fileName)).trim();
    const author = String(config.author || config.creator || epubMeta.creator || "").trim();
    const fallbackDescription = type === "pdf"
      ? (author ? `By ${author} · PDF` : "PDF document")
      : (author
        ? `By ${author}${readAlong ? " · Read-along" : ""}`
        : (readAlong ? "Read-along story with audio" : "EPUB book"));

    const description = truncate(String(config.description || epubMeta.description || fallbackDescription).trim(), 280);
    const thumbnailOverride = String(config.thumbnail || config.cover || "").trim();

    const meta = {
      type,
      title: title || "Untitled Book",
      author,
      description,
      readAlong,
      coverEntry: epubMeta.coverEntry || "",
      coverMime: epubMeta.coverMime || "",
      thumbnailOverride
    };
    metadataCache.set(book.filePath, { key: cacheKey, meta });
    return meta;
  }

  function makeId(rootKey, relPath) {
    return `book-${crypto.createHash("sha1").update(`${rootKey}:${relPath}`).digest("hex").slice(0, 16)}`;
  }

  function scan() {
    const books = [];
    const byId = new Map();

    for (const found of stackBooks()) {
      const meta = metadataFor(found);
      if (!meta) continue;
      const id = makeId(found.rootKey, found.relPath);
      const formatLabel = meta.type === "pdf"
        ? "PDF"
        : meta.readAlong
          ? "EPUB Read-Along"
          : "EPUB";

      const internal = {
        ...found,
        ...meta,
        id,
        formatLabel,
        mime: meta.type === "pdf" ? "application/pdf" : "application/epub+zip"
      };
      const publicBook = {
        id,
        kind: "book",
        type: meta.type,
        format: formatLabel,
        title: meta.title,
        author: meta.author,
        description: meta.description,
        readAlong: meta.readAlong,
        thumbnail: `/api/books/thumb/${encodeURIComponent(id)}`,
        url: `/api/books/file/${encodeURIComponent(id)}`
      };
      books.push(publicBook);
      byId.set(id, internal);
    }

    books.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), undefined, { sensitivity: "base" }));
    return { books, byId };
  }

  function listBooks() {
    return scan().books;
  }

  function getBook(id) {
    if (!id) return null;
    return scan().byId.get(String(id)) || null;
  }

  function getCover(book) {
    if (!book) return null;

    const sidecarPath = resolveSidecarCover(book, book.rootPath);
    if (sidecarPath) {
      return { filePath: sidecarPath, mime: imageMime(sidecarPath) };
    }

    if (book.type === "epub" && book.coverEntry) {
      try {
        const zip = new AdmZip(book.filePath);
        const entry = zip.getEntry(book.coverEntry) || zip.getEntry(`/${book.coverEntry}`);
        if (entry) {
          const buffer = entry.getData();
          if (buffer && buffer.length) {
            return { buffer, mime: book.coverMime || imageMime(book.coverEntry) };
          }
        }
      } catch (_error) {
        // Fall through to sibling/fallback cover below.
      }
    }

    const sibling = findSiblingCover(book, book.rootPath);
    if (sibling) {
      return { filePath: sibling, mime: imageMime(sibling) };
    }

    return null;
  }

  return {
    roots,
    listBooks,
    getBook,
    getCover
  };
}

module.exports = { createBookLibrary };
