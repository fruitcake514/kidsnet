/**
 * KidsNet - offline kids hub
 * Renders learning modules (from Kiwix/ZIM config), local HTML5/DOS games,
 * and local EPUB / EPUB3 read-along / PDF books.
 */
(() => {
  "use strict";

  const els = {
    tabs: Array.from(document.querySelectorAll(".tab-btn")),
    learnTab: document.getElementById("learnTab"),
    gamesTab: document.getElementById("gamesTab"),
    booksTab: document.getElementById("booksTab"),
    libraryGrid: document.getElementById("libraryGrid"),
    html5Grid: document.getElementById("html5Grid"),
    booksGrid: document.getElementById("booksGrid"),
    framePanel: document.getElementById("framePanel"),
    frameTitle: document.getElementById("frameTitle"),
    contentFrame: document.getElementById("contentFrame"),
    closeFramePanel: document.getElementById("closeFramePanel"),
    openFrameNewTab: document.getElementById("openFrameNewTab"),
    epubPanel: document.getElementById("epubPanel"),
    epubTitle: document.getElementById("epubTitle"),
    epubMount: document.getElementById("epubMount"),
    epubPrev: document.getElementById("epubPrev"),
    epubNext: document.getElementById("epubNext"),
    closeEpubPanel: document.getElementById("closeEpubPanel"),
    readAlongBar: document.getElementById("readAlongBar"),
    readAlongToggle: document.getElementById("readAlongToggle"),
    readAlongStatus: document.getElementById("readAlongStatus"),
    categoryPill: document.getElementById("categoryPill"),
    learnHint: document.getElementById("learnHint")
  };

  function createReadAlongState() {
    return {
      book: null,
      rendition: null,
      index: null,
      hasOverlays: false,
      loadedSectionIndex: -1,
      loadedSmilPath: "",
      currentSection: null,
      pendingSection: null,
      waitingForSectionIndex: -1,
      clips: [],
      clipIndex: 0,
      playing: false,
      loading: false,
      audio: null,
      currentAudioUrl: "",
      playToken: 0,
      loadToken: 0,
      clipTimer: null,
      lastShownCfi: ""
    };
  }

  const state = {
    libraryModules: [],
    html5Games: [],
    dosGames: [],
    books: [],
    activeCategory: "All",
    activeTab: "learn",
    currentFrameUrl: "",
    currentEpubBook: null,
    currentEpubRendition: null,
    epubOpenToken: 0,
    readAlong: createReadAlongState()
  };

  // --- Utilities -----------------------------------------------------------

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function categoryFor(item) {
    return item.category || "General";
  }

  function fallbackThumb(kind) {
    // Local SVG fallbacks so the app stays pretty even with missing thumbs
    if (kind === "html5") return "/assets/games-thumb.svg";
    if (kind === "dos") return "/assets/dos-thumb.svg";
    if (kind === "book") return "/assets/book-thumb.svg";
    return "/assets/learning-thumb.svg";
  }

  function categoryThumb(category) {
    const map = {
      Math: "/assets/images/math.jpg",
      Reading: "/assets/images/reading.jpg",
      Science: "/assets/images/science.jpg",
      Geography: "/assets/images/learning.jpg",
      Coding: "/assets/images/learning.jpg",
      Encyclopedia: "/assets/images/hero-books.jpg",
      Games: "/assets/images/games.jpg",
      Books: "/assets/images/reading.jpg"
    };
    return map[category] || "/assets/images/learning.jpg";
  }

  function categoryFallback(category) {
    const map = {
      Math: "/assets/category-math.svg",
      Science: "/assets/category-science.svg",
      Coding: "/assets/category-coding.svg",
      Geography: "/assets/category-geography.svg",
      Reading: "/assets/learning-thumb.svg",
      Encyclopedia: "/assets/learning-thumb.svg",
      Games: "/assets/games-thumb.svg",
      Books: "/assets/book-thumb.svg"
    };
    return map[category] || "/assets/learning-thumb.svg";
  }

  function hintForCategory(category) {
    const hints = {
      All: "Pick something fun to learn about!",
      Math: "Count, sort, and solve puzzles!",
      Reading: "Stories, books, and reading adventures!",
      Coding: "Learn how computers think!",
      Geography: "Explore places around the world!",
      Science: "Discover how the world works!",
      Encyclopedia: "Look up amazing facts!"
    };
    return hints[category] || "Pick something fun to learn about!";
  }

  function setModalOpen(isOpen) {
    document.body.classList.toggle("modal-open", isOpen);
  }

  function syncModalState() {
    const anyOpen = !els.framePanel.classList.contains("hidden") || !els.epubPanel.classList.contains("hidden");
    setModalOpen(anyOpen);
  }

  // --- Bookshelf -----------------------------------------------------------

  function normalizeBook(item, index) {
    const type = item.type === "pdf" ? "pdf" : "epub";
    return {
      id: item.id || `book-${index}`,
      kind: "book",
      type,
      format: item.format || (type === "pdf" ? "PDF" : item.readAlong ? "EPUB Read-Along" : "EPUB"),
      title: item.title || "Untitled Book",
      author: item.author || "",
      description: item.description || (type === "pdf" ? "PDF document" : "EPUB book"),
      readAlong: Boolean(item.readAlong),
      thumbnail: item.thumbnail || fallbackThumb("book"),
      url: item.url || ""
    };
  }

  function renderBooks() {
    if (!state.books.length) {
      els.booksGrid.innerHTML = emptyState(
        "📚",
        "No books yet",
        "Drop EPUB, read-along EPUB3, or PDF files into the books folder (/data/books in Docker), then refresh the shelf."
      );
      return;
    }
    els.booksGrid.innerHTML = state.books.map(moduleCard).join("");
  }

  async function refreshBooks({ silent = false } = {}) {
    try {
      const response = await fetch("/api/books", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Books request failed: ${response.status}`);
      }
      const payload = await response.json();
      const books = Array.isArray(payload.books) ? payload.books : [];
      state.books = books.map(normalizeBook);
      renderBooks();
    } catch (error) {
      console.error("KidsNet: could not load books", error);
      if (!silent && !state.books.length) {
        els.booksGrid.innerHTML = emptyState(
          "😕",
          "Could not load books",
          "Make sure the KidsNet server is running, then refresh this page."
        );
      }
    }
  }

  // --- EPUB / PDF reader ---------------------------------------------------

  const READ_ALONG_STYLE_ID = "kidsnet-readalong-style";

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
    const base = String(baseFile || "");
    const slash = base.lastIndexOf("/");
    const baseDir = slash >= 0 ? base.slice(0, slash) : "";
    return normalizeZipPath(baseDir ? `${baseDir}/${decoded}` : decoded);
  }

  function splitFragment(src) {
    const raw = String(src || "");
    const hash = raw.indexOf("#");
    if (hash < 0) return { path: raw, fragment: "" };
    return { path: raw.slice(0, hash), fragment: raw.slice(hash + 1) };
  }

  function parseClock(value) {
    let text = String(value || "").trim();
    if (!text) return null;
    if (/^npt=/i.test(text)) text = text.slice(4).trim();
    if (/^\d+(?:\.\d+)?$/.test(text)) {
      const n = Number.parseFloat(text);
      return Number.isFinite(n) ? n : null;
    }
    // SMIL clock values can use a metric suffix, e.g. "0.350s", "250ms", "2min".
    const metric = text.match(/^(\d+(?:\.\d+)?)\s*(ms|h|min|s)$/i);
    if (metric) {
      const amount = Number.parseFloat(metric[1]);
      const unit = metric[2].toLowerCase();
      const multiplier = unit === "ms" ? 0.001 : unit === "min" ? 60 : unit === "h" ? 3600 : 1;
      const n = amount * multiplier;
      return Number.isFinite(n) ? n : null;
    }
    const parts = text.split(":");
    if (!parts.length || parts.some((part) => !/^\d*(?:\.\d+)?$/.test(part) || part === "")) {
      return null;
    }
    let seconds = 0;
    for (const part of parts) {
      seconds = seconds * 60 + Number.parseFloat(part);
    }
    return Number.isFinite(seconds) ? seconds : null;
  }

  function encodedArchivePath(zipPath) {
    return `/${String(zipPath).split("/").map(encodeURIComponent).join("/")}`;
  }

  async function archiveEntryText(book, zipPath) {
    const archive = book && book.archive;
    if (!archive) throw new Error("Book archive is not available");
    const entry = archive.zip ? archive.zip.file(zipPath) : null;
    if (entry) return entry.async("string");
    if (typeof archive.getText === "function") {
      const text = await archive.getText(encodedArchivePath(zipPath));
      if (text) return text;
    }
    throw new Error(`Missing file inside book: ${zipPath}`);
  }

  async function archiveEntryUrl(book, zipPath) {
    const archive = book && book.archive;
    if (!archive) throw new Error("Book archive is not available");
    const encoded = encodedArchivePath(zipPath);
    if (typeof archive.createUrl === "function") {
      return archive.createUrl(encoded);
    }
    const entry = archive.zip ? archive.zip.file(zipPath) : null;
    if (!entry) throw new Error(`Missing audio inside book: ${zipPath}`);
    const bytes = await entry.async("uint8array");
    const ext = String(zipPath).toLowerCase();
    const mime = ext.endsWith(".mp3")
      ? "audio/mpeg"
      : ext.endsWith(".m4a") || ext.endsWith(".mp4")
        ? "audio/mp4"
        : ext.endsWith(".ogg") || ext.endsWith(".oga")
          ? "audio/ogg"
          : ext.endsWith(".wav")
            ? "audio/wav"
            : "application/octet-stream";
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  }

  function xmlElements(root, localName) {
    if (!root) return [];
    if (typeof root.getElementsByTagNameNS === "function") {
      const byNs = root.getElementsByTagNameNS("*", localName);
      if (byNs && byNs.length) return Array.from(byNs);
    }
    return Array.from(root.getElementsByTagName(localName) || []);
  }

  function xmlAttr(element, name) {
    if (!element) return "";
    if (typeof element.hasAttribute === "function" && element.hasAttribute(name)) {
      return element.getAttribute(name) || "";
    }
    if (element.attributes) {
      for (const attr of Array.from(element.attributes)) {
        if (attr.localName === name || attr.name === name) return attr.value || "";
      }
    }
    return "";
  }

  async function buildReadAlongIndex(book) {
    let opfPath = "";
    try {
      const containerText = await archiveEntryText(book, "META-INF/container.xml");
      const containerDoc = new DOMParser().parseFromString(containerText, "application/xml");
      const rootfile = xmlElements(containerDoc, "rootfile")[0];
      if (rootfile) {
        opfPath = normalizeZipPath(safeDecodeUri(xmlAttr(rootfile, "full-path")));
      }
    } catch (_error) {
      // Try the archive's .opf file below.
    }

    if (!opfPath && book.archive && book.archive.zip && book.archive.zip.files) {
      const opfName = Object.keys(book.archive.zip.files).find((name) => /\.opf$/i.test(name));
      if (opfName) opfPath = normalizeZipPath(opfName);
    }
    if (!opfPath) {
      return { opfPath: "", manifest: new Map(), overlays: new Map(), byIdref: new Map(), hasOverlays: false };
    }

    const opfText = await archiveEntryText(book, opfPath);
    const opfDoc = new DOMParser().parseFromString(opfText, "application/xml");
    const manifest = new Map();
    for (const itemEl of xmlElements(opfDoc, "item")) {
      const id = xmlAttr(itemEl, "id");
      const href = xmlAttr(itemEl, "href");
      if (!id || !href) continue;
      manifest.set(id, {
        id,
        href,
        type: xmlAttr(itemEl, "media-type"),
        properties: xmlAttr(itemEl, "properties"),
        zipPath: resolveZipPath(opfPath, href)
      });
    }

    const overlays = new Map();
    const byIdref = new Map();
    for (const itemref of xmlElements(opfDoc, "itemref")) {
      const idref = xmlAttr(itemref, "idref");
      const overlayId = xmlAttr(itemref, "media-overlay");
      if (!idref || !overlayId) continue;
      const chapterItem = manifest.get(idref);
      const overlayItem = manifest.get(overlayId);
      if (!overlayItem || !/application\/smil\+xml/i.test(overlayItem.type || "")) continue;
      const entry = {
        idref,
        smilZipPath: overlayItem.zipPath,
        smilHref: overlayItem.href
      };
      byIdref.set(idref, entry);
      if (chapterItem) overlays.set(chapterItem.zipPath, entry);
    }

    return {
      opfPath,
      manifest,
      overlays,
      byIdref,
      hasOverlays: overlays.size > 0 || byIdref.size > 0
    };
  }

  async function parseSmilClips(book, overlay) {
    const smilText = await archiveEntryText(book, overlay.smilZipPath);
    const doc = new DOMParser().parseFromString(smilText, "application/xml");
    const clips = [];
    for (const par of xmlElements(doc, "par")) {
      const textEl = xmlElements(par, "text")[0] || null;
      const audioEl = xmlElements(par, "audio")[0] || null;
      const textSrc = textEl ? xmlAttr(textEl, "src") : "";
      const audioSrc = audioEl ? xmlAttr(audioEl, "src") : "";
      if (!textSrc && !audioSrc) continue;

      const textSplit = splitFragment(textSrc);
      const textZipPath = textSplit.path ? resolveZipPath(overlay.smilZipPath, textSplit.path) : "";
      const textId = textSplit.fragment ? safeDecodeUri(textSplit.fragment) : "";
      const audioZipPath = audioSrc ? resolveZipPath(overlay.smilZipPath, audioSrc) : "";

      clips.push({
        textSrc,
        textZipPath,
        textId,
        audioZipPath,
        clipBegin: parseClock(audioEl ? xmlAttr(audioEl, "clipBegin") : ""),
        clipEnd: parseClock(audioEl ? xmlAttr(audioEl, "clipEnd") : "")
      });
    }
    return clips;
  }

  function getReadAlongOverlay(section) {
    const ra = state.readAlong;
    if (!ra.index || !section) return null;
    if (section.idref && ra.index.byIdref.has(section.idref)) {
      return ra.index.byIdref.get(section.idref);
    }
    const sectionPath = resolveZipPath(ra.index.opfPath, section.href || "");
    return ra.index.overlays.get(sectionPath) || null;
  }

  function getRenderedContents() {
    const rendition = state.currentEpubRendition;
    if (!rendition || typeof rendition.getContents !== "function") return [];
    try {
      return rendition.getContents() || [];
    } catch (_error) {
      return [];
    }
  }

  function injectReadAlongStyleDoc(doc) {
    if (!doc || typeof doc.getElementById !== "function") return;
    if (doc.getElementById(READ_ALONG_STYLE_ID)) return;
    const style = doc.createElement("style");
    style.id = READ_ALONG_STYLE_ID;
    style.textContent = [
      ".kidsnet-readalong-active {",
      "  background: #ffe066 !important;",
      "  color: #1f3b63 !important;",
      "  border-radius: 6px;",
      "  box-shadow: 0 0 0 3px #ffb347;",
      "  padding: 1px 2px;",
      "}"
    ].join("\n");
    try {
      (doc.head || doc.documentElement).appendChild(style);
    } catch (_error) {
      // Ignore injected style errors; highlighting still uses the class.
    }
  }

  function injectReadAlongStyles(contents) {
    if (contents && contents.document) injectReadAlongStyleDoc(contents.document);
  }

  function clearReadAlongHighlight() {
    for (const contents of getRenderedContents()) {
      const doc = contents && contents.document;
      if (!doc || typeof doc.querySelectorAll !== "function") continue;
      for (const el of Array.from(doc.querySelectorAll(".kidsnet-readalong-active"))) {
        el.classList.remove("kidsnet-readalong-active");
      }
    }
  }

  function highlightReadAlongClip(clip) {
    clearReadAlongHighlight();
    if (!clip) return "";
    const ra = state.readAlong;
    const contentsList = getRenderedContents();
    let target = null;

    for (const contents of contentsList) {
      const section = contents.section;
      if (!section) continue;
      const sectionPath = ra.index ? resolveZipPath(ra.index.opfPath, section.href || "") : "";
      if (clip.textZipPath && sectionPath === clip.textZipPath) {
        target = contents;
        break;
      }
    }
    if (!target && contentsList.length) target = contentsList[0];
    if (!target || !target.document) return "";

    injectReadAlongStyleDoc(target.document);
    let el = null;
    if (clip.textId) {
      el = target.document.getElementById(clip.textId);
      if (!el && typeof target.document.querySelector === "function") {
        const escaped = String(clip.textId).replace(/["\\]/g, "\\$&");
        try {
          el = target.document.querySelector(`[id="${escaped}"]`);
        } catch (_error) {
          el = null;
        }
      }
    }
    if (!el) return "";

    el.classList.add("kidsnet-readalong-active");

    // If the highlighted sentence is on another page, gently navigate to it.
    const win = target.document.defaultView;
    if (win && typeof el.getBoundingClientRect === "function" && typeof target.cfiFromElement === "function") {
      try {
        const rect = el.getBoundingClientRect();
        const visible = rect.bottom > 0 && rect.right > 0 &&
          rect.top < (win.innerHeight || 0) && rect.left < (win.innerWidth || 0);
        if (!visible) {
          const cfi = target.cfiFromElement(el);
          const rendition = state.currentEpubRendition;
          if (cfi && rendition && ra.lastShownCfi !== cfi) {
            ra.lastShownCfi = cfi;
            rendition.display(cfi);
          }
        }
      } catch (_error) {
        // Ignore navigation errors and keep the highlight active.
      }
    }

    return String(el.textContent || "").replace(/\s+/g, " ").trim();
  }

  function setReadAlongStatus(text) {
    if (els.readAlongStatus) els.readAlongStatus.textContent = text || "";
  }

  function refreshReadAlongUi() {
    const ra = state.readAlong;
    const show = Boolean(ra.index && ra.index.hasOverlays);
    els.readAlongBar.classList.toggle("hidden", !show);
    if (!show) return;

    if (ra.loading) {
      els.readAlongToggle.disabled = true;
      els.readAlongToggle.textContent = "Loading…";
      return;
    }

    const hasClips = ra.clips.length > 0;
    const currentSection = ra.currentSection || ra.pendingSection;
    const hasCurrentOverlay = Boolean(currentSection && getReadAlongOverlay(currentSection));
    els.readAlongToggle.disabled = !hasClips && !hasCurrentOverlay;
    els.readAlongToggle.textContent = ra.playing ? "⏸ Pause" : "▶ Read to Me";
  }

  function clearReadAlongTimer() {
    const ra = state.readAlong;
    if (ra.clipTimer) {
      clearTimeout(ra.clipTimer);
      ra.clipTimer = null;
    }
  }

  function ensureReadAlongAudio() {
    const ra = state.readAlong;
    if (ra.audio) return ra.audio;

    const audio = new Audio();
    audio.preload = "auto";
    audio.addEventListener("timeupdate", () => {
      const current = state.readAlong;
      if (!current.playing || current.audio !== audio) return;
      const clip = current.clips[current.clipIndex];
      if (!clip || clip.clipEnd === null || clip.clipEnd === undefined) return;
      if (audio.currentTime >= clip.clipEnd - 0.04) advanceReadAlongClip();
    });
    audio.addEventListener("ended", () => {
      const current = state.readAlong;
      if (!current.playing || current.audio !== audio) return;
      const clip = current.clips[current.clipIndex];
      if (!clip || clip.clipEnd === null || clip.clipEnd === undefined) advanceReadAlongClip();
    });
    audio.addEventListener("error", () => {
      const current = state.readAlong;
      if (current.audio !== audio) return;
      current.playing = false;
      clearReadAlongTimer();
      setReadAlongStatus("Could not play read-along audio");
      refreshReadAlongUi();
    });
    ra.audio = audio;
    return audio;
  }

  function endReadAlongSequence() {
    const ra = state.readAlong;
    clearReadAlongTimer();
    if (ra.waitingForSectionIndex >= 0) return;

    const current = ra.currentSection;
    if (ra.playing && current && ra.book && ra.book.spine && ra.index) {
      for (let i = current.index + 1; i < ra.book.spine.spineItems.length; i += 1) {
        const next = ra.book.spine.get(i);
        if (!next || !next.linear) continue;
        if (getReadAlongOverlay(next)) {
          ra.waitingForSectionIndex = next.index;
          ra.loadedSectionIndex = -1;
          ra.loadedSmilPath = "";
          state.currentEpubRendition.display(next.href);
          return;
        }
        break;
      }
    }

    ra.playing = false;
    ra.clipIndex = 0;
    ra.waitingForSectionIndex = -1;
    clearReadAlongHighlight();
    setReadAlongStatus("The end! Press Read to Me to hear it again.");
    refreshReadAlongUi();
  }

  function advanceReadAlongClip() {
    const ra = state.readAlong;
    if (!ra.playing || ra.waitingForSectionIndex >= 0) return;
    clearReadAlongTimer();
    const next = ra.clipIndex + 1;
    if (next < ra.clips.length) {
      playReadAlongClip(next);
    } else {
      endReadAlongSequence();
    }
  }

  function playReadAlongClip(index) {
    const ra = state.readAlong;
    if (!ra.playing || !ra.book || ra.waitingForSectionIndex >= 0) return;
    if (index >= ra.clips.length) {
      endReadAlongSequence();
      return;
    }

    const clip = ra.clips[index];
    if (!clip || !clip.audioZipPath) {
      ra.clipIndex = index + 1;
      playReadAlongClip(ra.clipIndex);
      return;
    }

    ra.clipIndex = index;
    clearReadAlongTimer();
    const token = ++ra.playToken;
    const text = highlightReadAlongClip(clip);
    if (text) {
      const spoken = text.length > 110 ? `${text.slice(0, 108).trimEnd()}…` : text;
      setReadAlongStatus(`Reading: ${spoken}`);
    } else {
      setReadAlongStatus("Read-along audio");
    }

    archiveEntryUrl(ra.book, clip.audioZipPath).then((url) => {
      if (token !== ra.playToken || !ra.playing || ra.book !== state.currentEpubBook) return;
      const audio = ensureReadAlongAudio();
      if (ra.currentAudioUrl !== url) {
        ra.currentAudioUrl = url;
        audio.src = url;
      }

      const begin = clip.clipBegin !== null && clip.clipBegin !== undefined ? clip.clipBegin : 0;
      const end = clip.clipEnd;
      const startPlayback = () => {
        if (token !== ra.playToken || !ra.playing || ra.book !== state.currentEpubBook) return;
        try {
          audio.currentTime = begin;
        } catch (_error) {
          // Some browsers only allow seeking once metadata is loaded.
        }
        const played = audio.play();
        if (played && typeof played.catch === "function") {
          played.catch(() => {
            if (token !== ra.playToken) return;
            ra.playing = false;
            clearReadAlongTimer();
            setReadAlongStatus("Tap Read to Me to start the audio");
            refreshReadAlongUi();
          });
        }
        if (end !== null && end !== undefined && end > begin) {
          const rate = audio.playbackRate || 1;
          const ms = Math.max(80, ((end - begin) / rate) * 1000);
          ra.clipTimer = setTimeout(() => {
            if (token === ra.playToken && ra.playing) advanceReadAlongClip();
          }, ms + 140);
        }
      };

      if (audio.readyState >= 1) {
        startPlayback();
      } else {
        const onReady = () => {
          audio.removeEventListener("loadedmetadata", onReady);
          startPlayback();
        };
        audio.addEventListener("loadedmetadata", onReady);
        try {
          audio.load();
        } catch (_error) {
          // Ignore; the browser may already be loading.
        }
      }
    }).catch((error) => {
      if (token !== ra.playToken) return;
      ra.playing = false;
      clearReadAlongTimer();
      setReadAlongStatus("Could not load the read-along audio");
      refreshReadAlongUi();
      console.warn("KidsNet: read-along audio error", error);
    });
  }

  async function loadReadAlongSection(section, overlay, shouldPlay) {
    const ra = state.readAlong;
    if (!ra.book || !section || !overlay) return;

    const loadToken = ++ra.loadToken;
    ra.loading = true;
    ra.clips = [];
    ra.clipIndex = 0;
    ra.loadedSectionIndex = section.index;
    ra.loadedSmilPath = overlay.smilZipPath;
    ra.currentSection = section;
    ra.waitingForSectionIndex = -1;
    ra.lastShownCfi = "";
    clearReadAlongTimer();
    ra.playToken += 1;
    if (ra.audio) ra.audio.pause();
    clearReadAlongHighlight();
    setReadAlongStatus("Loading read-along audio…");
    refreshReadAlongUi();

    try {
      const clips = await parseSmilClips(ra.book, overlay);
      if (loadToken !== ra.loadToken || ra.book !== state.currentEpubBook) return;
      ra.loading = false;
      ra.clips = clips;
      if (!clips.length) {
        ra.playing = false;
        setReadAlongStatus("No narration was found for this page");
        refreshReadAlongUi();
        return;
      }
      setReadAlongStatus(ra.playing ? "Read-along ready" : "Press Read to Me to hear this page");
      refreshReadAlongUi();
      if (shouldPlay && ra.playing) playReadAlongClip(0);
    } catch (error) {
      if (loadToken !== ra.loadToken) return;
      ra.loading = false;
      ra.clips = [];
      ra.playing = false;
      setReadAlongStatus("Could not load read-along audio");
      refreshReadAlongUi();
      console.warn("KidsNet: read-along error", error);
    }
  }

  function handleSectionRendered(section) {
    const ra = state.readAlong;
    if (ra.book !== state.currentEpubBook || !state.currentEpubRendition) return;
    for (const contents of getRenderedContents()) injectReadAlongStyles(contents);
    if (!section) return;

    ra.currentSection = section;
    if (!ra.index) {
      ra.pendingSection = section;
      return;
    }
    ra.waitingForSectionIndex = -1;
    const overlay = getReadAlongOverlay(section);

    if (!overlay) {
      if (ra.loadedSectionIndex !== section.index) {
        ra.loadToken += 1;
        ra.playToken += 1;
        clearReadAlongTimer();
        if (ra.audio) ra.audio.pause();
        clearReadAlongHighlight();
        ra.loading = false;
        ra.loadedSectionIndex = section.index;
        ra.loadedSmilPath = "";
        ra.clips = [];
        ra.clipIndex = 0;
        ra.playing = false;
        refreshReadAlongUi();
        if (ra.index.hasOverlays) setReadAlongStatus("No read-along audio on this page");
      }
      return;
    }

    if (ra.loadedSectionIndex === section.index && ra.loadedSmilPath === overlay.smilZipPath) {
      if (ra.playing && ra.clips.length && ra.clips[ra.clipIndex]) {
        highlightReadAlongClip(ra.clips[ra.clipIndex]);
      }
      return;
    }

    loadReadAlongSection(section, overlay, ra.playing);
  }

  function initializeReadAlong(book, rendition) {
    const ra = state.readAlong;
    ra.book = book;
    ra.rendition = rendition;
    ra.index = null;
    ra.hasOverlays = false;
    ra.loadedSectionIndex = -1;
    ra.loadedSmilPath = "";
    ra.currentSection = null;
    ra.pendingSection = null;
    ra.waitingForSectionIndex = -1;
    ra.clips = [];
    ra.clipIndex = 0;
    ra.playing = false;
    ra.loading = false;
    ra.lastShownCfi = "";
    els.readAlongBar.classList.add("hidden");
    setReadAlongStatus("");

    if (rendition.hooks && rendition.hooks.content && typeof rendition.hooks.content.register === "function") {
      rendition.hooks.content.register((contents) => injectReadAlongStyles(contents));
    }
    rendition.on("rendered", (section) => {
      handleSectionRendered(section);
    });

    // The archive is only available once the book has finished opening.
    Promise.resolve(book.opened)
      .then(() => buildReadAlongIndex(book))
      .then((index) => {
        if (ra.book !== book || state.currentEpubBook !== book) return;
        ra.index = index;
        ra.hasOverlays = Boolean(index && index.hasOverlays);
        refreshReadAlongUi();
        const section = ra.currentSection || ra.pendingSection;
        if (section) {
          handleSectionRendered(section);
        }
      })
      .catch((error) => {
        console.warn("KidsNet: could not inspect read-along data", error);
      });
  }

  function toggleReadAlong() {
    const ra = state.readAlong;
    if (!ra.index || !ra.hasOverlays || ra.loading) return;

    if (!ra.clips.length) {
      const section = ra.currentSection || ra.pendingSection;
      const overlay = section ? getReadAlongOverlay(section) : null;
      if (overlay && section) {
        ra.playing = true;
        refreshReadAlongUi();
        loadReadAlongSection(section, overlay, true);
      }
      return;
    }

    if (ra.playing) {
      ra.playing = false;
      ra.playToken += 1;
      clearReadAlongTimer();
      if (ra.audio) ra.audio.pause();
      setReadAlongStatus("Paused");
      refreshReadAlongUi();
    } else {
      ra.playing = true;
      if (ra.clipIndex >= ra.clips.length) ra.clipIndex = 0;
      refreshReadAlongUi();
      playReadAlongClip(ra.clipIndex);
    }
  }

  function pauseReadAlongForNavigation() {
    const ra = state.readAlong;
    if (!ra.playing) return;
    ra.playing = false;
    ra.playToken += 1;
    clearReadAlongTimer();
    if (ra.audio) ra.audio.pause();
    setReadAlongStatus("Paused");
    refreshReadAlongUi();
  }

  function resetReadAlong() {
    const ra = state.readAlong;
    ra.loadToken += 1;
    ra.playToken += 1;
    clearReadAlongTimer();
    if (ra.audio) {
      try {
        ra.audio.pause();
        ra.audio.removeAttribute("src");
        ra.audio.load();
      } catch (_error) {
        // Ignore cleanup errors.
      }
    }
    Object.assign(ra, createReadAlongState());
    els.readAlongBar.classList.add("hidden");
    setReadAlongStatus("");
  }

  function showEpubError(error) {
    if (error) console.warn("KidsNet: EPUB open error", error);
    state.epubOpenToken += 1;
    if (state.currentEpubRendition) {
      try { state.currentEpubRendition.destroy(); } catch (_error) { /* ignore */ }
      state.currentEpubRendition = null;
    }
    if (state.currentEpubBook) {
      try { state.currentEpubBook.destroy(); } catch (_error) { /* ignore */ }
      state.currentEpubBook = null;
    }
    resetReadAlong();
    els.epubMount.innerHTML = `
      <div class="reader-message" role="alert">
        <h3>Could not open this book</h3>
        <p>Make sure it is a valid EPUB file, then try again.</p>
      </div>`;
  }

  function closeEpubReader() {
    state.epubOpenToken += 1;
    resetReadAlong();
    if (state.currentEpubRendition) {
      try { state.currentEpubRendition.destroy(); } catch (_error) { /* ignore */ }
      state.currentEpubRendition = null;
    }
    if (state.currentEpubBook) {
      try { state.currentEpubBook.destroy(); } catch (_error) { /* ignore */ }
      state.currentEpubBook = null;
    }
    els.epubMount.innerHTML = "";
    els.epubPanel.classList.add("hidden");
    syncModalState();
  }

  function openEpubReader(sourceUrl, title) {
    if (!window.ePub) {
      // If the local EPUB library is missing, fall back to opening the file.
      window.location.href = sourceUrl;
      return;
    }

    closeEpubReader();
    const openToken = ++state.epubOpenToken;
    els.epubTitle.textContent = `Reading: ${title || "Book"}`;
    els.epubMount.innerHTML = `
      <div class="reader-message" role="status">
        <h3>Opening book…</h3>
        <p>Getting your story ready.</p>
      </div>`;
    els.readAlongBar.classList.add("hidden");
    els.epubPanel.classList.remove("hidden");
    els.framePanel.classList.add("hidden");
    syncModalState();

    let book;
    try {
      // The local file route has no .epub suffix, so tell EPUB.js the format.
      book = window.ePub(sourceUrl, { openAs: "epub" });
    } catch (error) {
      showEpubError(error);
      return;
    }
    state.currentEpubBook = book;

    book.on("openFailed", () => {
      if (openToken === state.epubOpenToken && state.currentEpubBook === book) {
        showEpubError(new Error("EPUB open failed"));
      }
    });

    els.epubMount.innerHTML = "";
    let rendition;
    try {
      rendition = book.renderTo("epubMount", {
        width: "100%",
        height: "100%",
        spread: "none"
      });
    } catch (error) {
      showEpubError(error);
      return;
    }
    state.currentEpubRendition = rendition;
    initializeReadAlong(book, rendition);

    const displayed = rendition.display();
    if (displayed && typeof displayed.catch === "function") {
      displayed.catch((error) => {
        if (openToken === state.epubOpenToken && state.currentEpubBook === book) {
          showEpubError(error);
        }
      });
    }
  }

  // --- Frame / modal -------------------------------------------------------

  function closeFrame() {
    els.contentFrame.src = "about:blank";
    els.framePanel.classList.add("hidden");
    state.currentFrameUrl = "";
    syncModalState();
  }

  function openFrame(title, url) {
    if (!url) return;

    closeEpubReader();
    els.frameTitle.textContent = title;
    els.contentFrame.src = url;
    state.currentFrameUrl = url;
    els.framePanel.classList.remove("hidden");
    syncModalState();

    // Move focus to close button for keyboard / accessibility
    els.closeFramePanel.focus({ preventScroll: true });
  }

  // --- Rendering -----------------------------------------------------------

  function moduleCard(item) {
    const kind = item.kind || "zim";
    const isGame = kind === "html5" || kind === "dos";
    const isBook = kind === "book";
    const category = isGame ? "Games" : isBook ? "Books" : categoryFor(item);
    const title = escapeHtml(item.title || "Untitled");
    const defaultDesc = kind === "html5"
      ? "A fun local game."
      : kind === "dos"
        ? "A classic DOS game played right here."
        : "A fun learning activity.";
    let descriptionText = item.description || defaultDesc;
    if (kind === "book") {
      const base = item.description || (item.type === "pdf" ? "PDF document" : "EPUB book");
      const author = String(item.author || "").trim();
      descriptionText = author && !base.toLowerCase().includes(author.toLowerCase())
        ? `By ${author} · ${base}`
        : base;
    }
    const desc = escapeHtml(descriptionText);
    const thumb = escapeHtml(item.thumbnail || categoryThumb(category) || fallbackThumb(kind));
    const fallback = escapeHtml(fallbackThumb(kind));
    const url = escapeHtml(item.url || "");
    const badge = kind === "html5"
      ? "Play ▶"
      : kind === "dos"
        ? "Play DOS ▶"
        : kind === "book"
          ? (item.type === "pdf" ? "Open PDF 📄" : item.readAlong ? "Read Along 🔊" : "Read Book 📖")
          : "Open ✨";
    const tag = escapeHtml(
      kind === "dos"
        ? "DOS Game"
        : kind === "book"
          ? (item.format || (item.type === "pdf" ? "PDF" : "EPUB"))
          : category
    );
    const ariaVerb = isGame ? "Play" : isBook ? "Read" : "Open";

    return `
      <button
        class="module-card"
        type="button"
        data-id="${escapeHtml(item.id)}"
        data-kind="${escapeHtml(kind)}"
        data-category="${escapeHtml(category)}"
        data-url="${url}"
        data-title="${title}"
        aria-label="${ariaVerb} ${title}">
        <div class="module-thumb-wrap">
          <img class="module-thumb" src="${thumb}" alt="" loading="lazy" data-fallback="${fallback}">
        </div>
        <span class="module-category-tag">${tag}</span>
        <h3 class="module-title">${title}</h3>
        <p class="module-desc">${desc}</p>
        <span class="play-badge" aria-hidden="true">${badge}</span>
      </button>`;
  }

  function emptyState(emoji, title, message) {
    return `
      <div class="empty-state" role="status">
        <div class="empty-emoji" aria-hidden="true">${emoji}</div>
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(message)}</p>
      </div>`;
  }

  function renderLibrary() {
    const all = state.libraryModules;
    const filtered = state.activeCategory === "All"
      ? all
      : all.filter((item) => categoryFor(item) === state.activeCategory);

    if (!filtered.length) {
      const msg = all.length === 0
        ? "No learning modules are set up yet. An adult can add them in zim-modules.json."
        : `No ${state.activeCategory} activities yet. Try another category!`;
      els.libraryGrid.innerHTML = emptyState("🧸", "Nothing here yet", msg);
      return;
    }

    els.libraryGrid.innerHTML = filtered.map(moduleCard).join("");
  }

  function renderGames() {
    const games = [...state.html5Games, ...state.dosGames]
      .sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), undefined, { sensitivity: "base" }));
    if (!games.length) {
      els.html5Grid.innerHTML = emptyState(
        "🎲",
        "No games yet",
        "Add HTML5 games to /arcade or drop DOS games into /dos (zips, folders, or .jsdos bundles)."
      );
      return;
    }
    els.html5Grid.innerHTML = games.map(moduleCard).join("");
  }

  // --- Tab / category behavior ---------------------------------------------

  function setTab(tabName) {
    const changed = state.activeTab !== tabName;
    state.activeTab = tabName;
    const showLearn = tabName === "learn";
    const showGames = tabName === "games";
    const showBooks = tabName === "books";
    els.learnTab.classList.toggle("hidden", !showLearn);
    els.gamesTab.classList.toggle("hidden", !showGames);
    els.booksTab.classList.toggle("hidden", !showBooks);

    // Update active state on top-level tabs (learn categories, Books, Games)
    els.tabs.forEach((btn) => {
      const btnTab = btn.dataset.tab;
      if (showLearn) {
        btn.classList.toggle("active", btnTab === "learn" && btn.dataset.category === state.activeCategory);
      } else if (showBooks) {
        btn.classList.toggle("active", btnTab === "books");
      } else {
        btn.classList.toggle("active", btnTab === "games");
      }
    });

    if (showBooks && changed) {
      refreshBooks({ silent: true });
    }
  }

  function setCategory(category) {
    state.activeCategory = category || "All";
    if (els.categoryPill) {
      els.categoryPill.textContent = `Showing: ${state.activeCategory}`;
    }
    if (els.learnHint) {
      els.learnHint.textContent = hintForCategory(state.activeCategory);
    }
    renderLibrary();
    setTab("learn");
  }

  // --- Event wiring --------------------------------------------------------

  function onGridClick(event) {
    const card = event.target.closest(".module-card");
    if (!card) return;

    const id = card.dataset.id;
    const kind = card.dataset.kind;
    const list = kind === "html5"
      ? state.html5Games
      : kind === "dos"
        ? state.dosGames
        : kind === "book"
          ? state.books
          : state.libraryModules;
    const item = list.find((entry) => entry.id === id);
    if (!item) return;

    if (kind === "book") {
      if (item.type === "pdf") {
        openFrame(`Reading: ${item.title}`, item.url);
      } else {
        openEpubReader(item.url, item.title);
      }
      return;
    }

    const isGame = kind === "html5" || kind === "dos";
    const label = isGame ? `Playing: ${item.title}` : `Reading: ${item.title}`;
    openFrame(label, item.url);
  }

  function wireImageFallbacks() {
    function handleError(e) {
      const img = e.target;
      if (!img || img.tagName !== "IMG") return;
      const fallback = img.getAttribute("data-fallback");
      if (!fallback || img.dataset.fallbackApplied === "true") return;
      img.dataset.fallbackApplied = "true";
      img.src = fallback;
    }
    els.libraryGrid.addEventListener("error", handleError, true);
    els.html5Grid.addEventListener("error", handleError, true);
    els.booksGrid.addEventListener("error", handleError, true);
  }

  function wireMagicWand() {
    // Small sparkle trail for the wand cursor. Local-only, lightweight, and optional.
    const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarsePointer = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    if (reduceMotion || coarsePointer) return;

    let last = 0;
    const colors = ["#fff59d", "#ffd54f", "#ffb3d9", "#a6edff", "#cdb8ff", "#ffffff"];

    window.addEventListener("pointermove", (event) => {
      const now = performance.now();
      if (now - last < 35) return; // throttle
      last = now;

      const sparkle = document.createElement("span");
      sparkle.className = "wand-sparkle";
      const size = 6 + Math.random() * 8;
      sparkle.style.width = size + "px";
      sparkle.style.height = size + "px";
      sparkle.style.left = event.clientX + "px";
      sparkle.style.top = event.clientY + "px";
      sparkle.style.background = colors[Math.floor(Math.random() * colors.length)];
      sparkle.style.setProperty("--dx", (Math.random() * 24 - 12).toFixed(1) + "px");
      sparkle.style.setProperty("--dy", (Math.random() * 24 - 4).toFixed(1) + "px");
      document.body.appendChild(sparkle);
      setTimeout(() => sparkle.remove(), 700);
    }, { passive: true });
  }

  function wireEvents() {
    wireMagicWand();
    els.tabs.forEach((tabBtn) => {
      tabBtn.addEventListener("click", () => {
        const tabName = tabBtn.dataset.tab;
        if (tabName === "games") {
          setTab("games");
          return;
        }
        if (tabName === "books") {
          setTab("books");
          return;
        }
        setCategory(tabBtn.dataset.category || "All");
      });
    });

    wireImageFallbacks();
    els.libraryGrid.addEventListener("click", onGridClick);
    els.html5Grid.addEventListener("click", onGridClick);
    els.booksGrid.addEventListener("click", onGridClick);

    els.closeFramePanel.addEventListener("click", closeFrame);
    els.closeEpubPanel.addEventListener("click", closeEpubReader);
    els.readAlongToggle.addEventListener("click", toggleReadAlong);

    els.openFrameNewTab.addEventListener("click", () => {
      if (state.currentFrameUrl) {
        // Open in a new tab/window. In a locked-down kiosk this may be blocked,
        // but it's useful on normal setups.
        window.open(state.currentFrameUrl, "_blank", "noopener");
      }
    });

    els.epubPrev.addEventListener("click", () => {
      pauseReadAlongForNavigation();
      if (state.currentEpubRendition) state.currentEpubRendition.prev();
    });
    els.epubNext.addEventListener("click", () => {
      pauseReadAlongForNavigation();
      if (state.currentEpubRendition) state.currentEpubRendition.next();
    });

    // Keyboard support for modals
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        if (!els.epubPanel.classList.contains("hidden")) {
          closeEpubReader();
          return;
        }
        if (!els.framePanel.classList.contains("hidden")) {
          closeFrame();
        }
      }
      // Simple EPUB page turning with arrow keys when EPUB is open
      if (!els.epubPanel.classList.contains("hidden") && state.currentEpubRendition) {
        if (event.key === "ArrowLeft") {
          pauseReadAlongForNavigation();
          state.currentEpubRendition.prev();
        }
        if (event.key === "ArrowRight") {
          pauseReadAlongForNavigation();
          state.currentEpubRendition.next();
        }
      }
    });
  }

  // --- Data loading --------------------------------------------------------

  function normalizeModule(item, index) {
    return {
      id: item.id || `zim-${index}`,
      kind: item.kind || "zim",
      title: item.title || "Untitled",
      category: item.category || "General",
      description: item.description || "Learning module",
      thumbnail: item.thumbnail || "",
      url: item.url || ""
    };
  }

  function normalizeGame(item, index) {
    return {
      id: item.id || `html5-${index}`,
      kind: "html5",
      title: item.title || "Untitled Game",
      description: item.description || "Local HTML5 game",
      thumbnail: item.thumbnail || "",
      url: item.url || ""
    };
  }

  function normalizeDosGame(item, index) {
    return {
      id: item.id || `dos-${index}`,
      kind: "dos",
      title: item.title || "DOS Game",
      description: item.description || "Classic DOS game",
      thumbnail: item.thumbnail || "",
      url: item.url || ""
    };
  }

  async function boot() {
    wireEvents();
    renderLibrary(); // initial placeholder state
    renderGames();
    renderBooks();

    try {
      const response = await fetch("/api/library", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Library request failed: ${response.status}`);
      }
      const payload = await response.json();

      const zimModules = Array.isArray(payload.zimModules) ? payload.zimModules : [];
      const html5Games = Array.isArray(payload.html5Games) ? payload.html5Games : [];
      const dosGames = Array.isArray(payload.dosGames) ? payload.dosGames : [];
      const books = Array.isArray(payload.books) ? payload.books : [];

      state.libraryModules = zimModules.map(normalizeModule);
      state.html5Games = html5Games.map(normalizeGame);
      state.dosGames = dosGames.map(normalizeDosGame);
      state.books = books.map(normalizeBook);

      renderLibrary();
      renderGames();
      renderBooks();
    } catch (error) {
      console.error("KidsNet: could not load library", error);
      els.libraryGrid.innerHTML = emptyState(
        "😕",
        "Could not load the library",
        "Make sure the KidsNet server is running, then refresh this page."
      );
      els.html5Grid.innerHTML = emptyState(
        "😕",
        "Could not load games",
        "Make sure the KidsNet server is running, then refresh this page."
      );
      els.booksGrid.innerHTML = emptyState(
        "😕",
        "Could not load books",
        "Make sure the KidsNet server is running, then refresh this page."
      );
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
