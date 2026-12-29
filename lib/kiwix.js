/**
 * KidsNet Kiwix catalog
 * ---------------------
 * Discovers Learning Library modules directly from Kiwix's Atom/OPDS catalog
 * (e.g. /catalog/v3/entries?count=-1&lang=eng), so adding or removing a ZIM
 * inside Kiwix automatically updates KidsNet without editing JSON config.
 */
"use strict";

const DEFAULT_CATALOG_PATH = "/catalog/v3/entries?count=-1&lang=eng";

const CATEGORY_BY_KIWIX = {
  wikipedia: "Encyclopedia",
  wiktionary: "Encyclopedia",
  wikiversity: "Encyclopedia",
  wikibooks: "Reading",
  wikisource: "Reading",
  wikiquote: "Reading",
  wikinews: "Reading",
  wikivoyage: "Geography",
  gutenberg: "Reading",
  bookdash: "Reading",
  books: "Reading",
  literature: "Reading",
  phet: "Science",
  khanacademy: "Math",
  freecodecamp: "Coding"
};

const CATEGORY_KEYWORDS = [
  ["Math", /\b(math|maths|mathematics|arithmetic|algebra|geometry|calculus|numbers?)\b/i],
  ["Coding", /\b(coding|programming|computers?|computing|software|technology|programmer|javascript|python|scratch)\b/i],
  ["Geography", /\b(geography|geographic|countries|country|continents?|travel|travels|maps?|cities|city)\b/i],
  ["Science", /\b(science|sciences|biology|chemistry|physics|astronomy|space|medicine|medical|health|animals?|nature|environment|dinosaurs?)\b/i],
  ["Reading", /\b(reading|books?|stories|story|literature|poetry|poems?|novels?|fairy|tales?|comics?)\b/i],
  ["Encyclopedia", /\b(encyclopedia|encyclopaedia|wikipedia|wiktionary|reference|dictionary)\b/i]
];

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function decodeXmlEntities(value) {
  const named = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
  return String(value || "").replace(
    /<!\[CDATA\[([\s\S]*?)\]\]>|&#x([0-9a-f]+);|&#(\d+);|&(amp|lt|gt|quot|apos);/gi,
    (match, cdata, hex, dec, name) => {
      if (cdata !== undefined) return cdata;
      if (hex !== undefined) {
        try {
          return String.fromCodePoint(Number.parseInt(hex, 16));
        } catch (_error) {
          return "";
        }
      }
      if (dec !== undefined) {
        try {
          return String.fromCodePoint(Number.parseInt(dec, 10));
        } catch (_error) {
          return "";
        }
      }
      if (name !== undefined) return named[name.toLowerCase()] || match;
      return match;
    }
  );
}

function stripMarkup(value) {
  const unwrapped = String(value || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  return decodeXmlEntities(unwrapped)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(value, maxLength) {
  const text = String(value || "");
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

function parseAttributes(tagText) {
  const attrs = {};
  const re = /([:\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = re.exec(String(tagText || "")))) {
    attrs[match[1].toLowerCase()] = decodeXmlEntities(match[2] !== undefined ? match[2] : match[3]);
  }
  return attrs;
}

function extractTag(block, names) {
  for (const name of names) {
    const escaped = escapeRegExp(name);
    const re = new RegExp(
      `<(?:[\\w.-]+:)?${escaped}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?${escaped}>`,
      "i"
    );
    const match = String(block || "").match(re);
    if (match) {
      const value = stripMarkup(match[1]);
      if (value) return value;
    }
  }
  return "";
}

function parseLinks(block) {
  const links = [];
  const re = /<(?:[\w.-]+:)?link\b[^>]*>/gi;
  let match;
  while ((match = re.exec(String(block || "")))) {
    const attrs = parseAttributes(match[0]);
    if (attrs.href) {
      links.push({
        rel: attrs.rel || "",
        type: attrs.type || "",
        href: attrs.href
      });
    }
  }
  return links;
}

function resolveAgainstBase(href, baseCandidates) {
  const raw = String(href || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith("//")) {
    const absoluteBase = baseCandidates.find((base) => /^https?:\/\//i.test(base));
    if (absoluteBase) {
      try {
        return `${new URL(absoluteBase).protocol}${raw}`;
      } catch (_error) {
        return raw;
      }
    }
  }
  const base = baseCandidates.find((candidate) => /^https?:\/\//i.test(candidate));
  if (!base) return raw;
  try {
    const normalizedBase = base.endsWith("/") ? base : `${base}/`;
    return new URL(raw, normalizedBase).toString();
  } catch (_error) {
    return raw;
  }
}

function inferCategory(entry) {
  const rawCategory = String(entry.category || "").trim().toLowerCase();
  const explicit = CATEGORY_BY_KIWIX[rawCategory] || "";
  // Wikipedia covers many topics; use its title/summary to place it in the
  // most relevant KidsNet shelf while keeping the fallback as Encyclopedia.
  if (explicit && rawCategory !== "wikipedia") return explicit;

  const searchable = `${rawCategory} ${entry.title || ""} ${entry.summary || ""} ${entry.tags || ""}`;
  for (const [category, pattern] of CATEGORY_KEYWORDS) {
    if (pattern.test(searchable)) return category;
  }
  if (explicit) return explicit;
  return "Encyclopedia";
}

function parseCatalogFeed(xml, { kiwixBase = "", catalogUrl = "", fallbackThumbnail = "/assets/learning-thumb.svg" } = {}) {
  const baseCandidates = [String(kiwixBase || "").trim(), String(catalogUrl || "").trim()].filter(Boolean);
  const modules = [];
  const entryRe = /<(?:[\w.-]+:)?entry\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?entry>/gi;
  let match;
  let index = 0;

  while ((match = entryRe.exec(String(xml || "")))) {
    const block = match[1];
    const title = extractTag(block, ["title"]);
    if (!title) continue;

    const summary = extractTag(block, ["summary", "content"]);
    const tags = extractTag(block, ["tags"]);
    const rawCategory = extractTag(block, ["category"]);
    // <author><name>...</name></author> also has a <name> tag. Ignore those
    // nested blocks before reading the ZIM identifier <name> element.
    const metaBlock = block
      .replace(/<(?:[\w.-]+:)?author\b[\s\S]*?<\/(?:[\w.-]+:)?author>/gi, " ")
      .replace(/<(?:[\w.-]+:)?publisher\b[\s\S]*?<\/(?:[\w.-]+:)?publisher>/gi, " ");
    const zimName = extractTag(metaBlock, ["name"]);
    const flavour = extractTag(metaBlock, ["flavour"]);
    const links = parseLinks(block);

    const htmlLink = links.find((link) => /^text\/html\b/i.test(link.type))
      || links.find((link) => /\/content\//i.test(link.href) || /\/viewer\b/i.test(link.href));
    const thumbnailLink = links.find((link) => /image\/thumbnail/i.test(link.rel))
      || links.find((link) => /^image\//i.test(link.type));

    const fallbackPath = zimName
      ? `/content/${[zimName, flavour].filter(Boolean).join("_")}`
      : "";
    const rawHref = htmlLink ? htmlLink.href : fallbackPath;
    if (!rawHref) continue;

    const entryUrl = resolveAgainstBase(rawHref, baseCandidates);
    const thumbnail = thumbnailLink
      ? resolveAgainstBase(thumbnailLink.href, baseCandidates)
      : fallbackThumbnail;
    const category = inferCategory({
      category: rawCategory,
      tags,
      title,
      summary
    });

    modules.push({
      id: `zim-${index}`,
      kind: "zim",
      title,
      category,
      description: truncate(summary || "OpenZIM learning module", 280),
      thumbnail: thumbnail || fallbackThumbnail,
      url: entryUrl
    });
    index += 1;
  }

  return modules;
}

function createKiwixCatalog({
  baseUrl = "",
  catalogUrl = "",
  fetchImpl = typeof fetch === "function" ? fetch.bind(globalThis) : null,
  timeoutMs = 5000,
  cacheTtlMs = 5000,
  fallbackThumbnail = "/assets/learning-thumb.svg",
  logger = console
} = {}) {
  const resolvedBase = String(baseUrl || "").trim().replace(/\/+$/, "");
  const derivedCatalogUrl = resolvedBase ? `${resolvedBase}${DEFAULT_CATALOG_PATH}` : "";
  const resolvedCatalogUrl = String(catalogUrl || derivedCatalogUrl).trim();

  let cachedModules = null;
  let lastAttemptAt = 0;
  let inFlight = null;

  async function fetchModules() {
    if (typeof fetchImpl !== "function") {
      throw new Error("fetch is not available");
    }
    if (!resolvedCatalogUrl) {
      throw new Error("no catalog URL configured");
    }

    const controller = new AbortController();
    const timer = timeoutMs > 0
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
    try {
      const response = await fetchImpl(resolvedCatalogUrl, {
        headers: {
          Accept: "application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.1"
        },
        signal: controller.signal
      });
      if (!response || !response.ok) {
        throw new Error(`HTTP ${response ? response.status : "request failed"}`);
      }
      const xml = await response.text();
      return parseCatalogFeed(xml, {
        kiwixBase: resolvedBase,
        catalogUrl: resolvedCatalogUrl,
        fallbackThumbnail
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function getModules() {
    const now = Date.now();
    if (lastAttemptAt && now - lastAttemptAt < cacheTtlMs) {
      return cachedModules || [];
    }
    if (inFlight) return inFlight;

    inFlight = (async () => {
      try {
        const modules = await fetchModules();
        cachedModules = modules;
        return modules;
      } catch (error) {
        if (cachedModules) {
          logger.warn(`[kidsnet] Could not refresh Kiwix catalog (${error.message}); using cached modules`);
          return cachedModules;
        }
        logger.error(`[kidsnet] Could not load Kiwix catalog from ${resolvedCatalogUrl}: ${error.message}`);
        return [];
      } finally {
        lastAttemptAt = Date.now();
        inFlight = null;
      }
    })();

    return inFlight;
  }

  return {
    catalogUrl: resolvedCatalogUrl,
    getModules
  };
}

module.exports = {
  DEFAULT_CATALOG_PATH,
  parseCatalogFeed,
  createKiwixCatalog
};
