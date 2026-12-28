/**
 * KidsNet - offline kids hub
 * Renders learning modules (from Kiwix/ZIM config) and local HTML5 games.
 */
(() => {
  "use strict";

  const els = {
    tabs: Array.from(document.querySelectorAll(".tab-btn")),
    learnTab: document.getElementById("learnTab"),
    gamesTab: document.getElementById("gamesTab"),
    libraryGrid: document.getElementById("libraryGrid"),
    html5Grid: document.getElementById("html5Grid"),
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
    categoryPill: document.getElementById("categoryPill"),
    learnHint: document.getElementById("learnHint")
  };

  const state = {
    libraryModules: [],
    html5Games: [],
    dosGames: [],
    activeCategory: "All",
    activeTab: "learn",
    currentFrameUrl: "",
    currentEpubBook: null,
    currentEpubRendition: null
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

  function isEpubLink(url = "") {
    return /\.epub([?#].*)?$/i.test(String(url));
  }

  function categoryFor(item) {
    return item.category || "General";
  }

  function fallbackThumb(kind) {
    // Local SVG fallbacks so the app stays pretty even with missing thumbs
    if (kind === "html5") return "/assets/games-thumb.svg";
    if (kind === "dos") return "/assets/dos-thumb.svg";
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
      Games: "/assets/images/games.jpg"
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
      Games: "/assets/games-thumb.svg"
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

  // --- EPUB reader ---------------------------------------------------------

  function closeEpubReader() {
    if (state.currentEpubRendition) {
      try { state.currentEpubRendition.destroy(); } catch (_e) { /* ignore */ }
      state.currentEpubRendition = null;
    }
    if (state.currentEpubBook) {
      try { state.currentEpubBook.destroy(); } catch (_e) { /* ignore */ }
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
    // Use the local proxy for kiwix-hosted EPUBs so they render inline.
    const proxiedUrl = `/api/epub?url=${encodeURIComponent(sourceUrl)}`;
    state.currentEpubBook = window.ePub(proxiedUrl);
    state.currentEpubRendition = state.currentEpubBook.renderTo("epubMount", {
      width: "100%",
      height: "100%",
      spread: "none"
    });
    state.currentEpubRendition.display();

    els.epubTitle.textContent = `Reading: ${title || "Book"}`;
    els.epubPanel.classList.remove("hidden");
    els.framePanel.classList.add("hidden");
    syncModalState();
  }

  function wireIframeEpubInterceptor() {
    try {
      const frameDoc = els.contentFrame.contentDocument;
      const frameWin = els.contentFrame.contentWindow;
      if (!frameDoc || !frameWin) return;

      frameDoc.addEventListener("click", (event) => {
        const link = event.target && event.target.closest ? event.target.closest("a[href]") : null;
        if (!link) return;
        const href = link.getAttribute("href");
        if (!href) return;

        let resolvedUrl;
        try {
          resolvedUrl = new URL(href, frameWin.location.href).href;
        } catch (_e) {
          return;
        }

        if (!isEpubLink(resolvedUrl)) return;
        event.preventDefault();
        openEpubReader(resolvedUrl, (link.textContent || "Book").trim());
      });
    } catch (_error) {
      // Cross-origin iframe content cannot be inspected; that's fine.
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

    if (isEpubLink(url)) {
      openEpubReader(url, title.replace(/^Playing:\s*|^Reading:\s*/i, ""));
      return;
    }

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
    const category = isGame ? "Games" : categoryFor(item);
    const title = escapeHtml(item.title || "Untitled");
    const defaultDesc = kind === "html5"
      ? "A fun local game."
      : kind === "dos"
        ? "A classic DOS game played right here."
        : "A fun learning activity.";
    const desc = escapeHtml(item.description || defaultDesc);
    const thumb = escapeHtml(item.thumbnail || categoryThumb(category) || fallbackThumb(kind));
    const fallback = escapeHtml(fallbackThumb(kind));
    const url = escapeHtml(item.url || "");
    const badge = kind === "html5" ? "Play ▶" : kind === "dos" ? "Play DOS ▶" : "Open ✨";
    const tag = escapeHtml(kind === "dos" ? "DOS Game" : category);

    return `
      <button
        class="module-card"
        type="button"
        data-id="${escapeHtml(item.id)}"
        data-kind="${escapeHtml(kind)}"
        data-category="${escapeHtml(category)}"
        data-url="${url}"
        data-title="${title}"
        aria-label="${isGame ? "Play" : "Open"} ${title}">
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
    state.activeTab = tabName;
    const showLearn = tabName === "learn";
    els.learnTab.classList.toggle("hidden", !showLearn);
    els.gamesTab.classList.toggle("hidden", showLearn);

    // Update active state on top-level tabs (Games vs learn categories)
    els.tabs.forEach((btn) => {
      const isGamesBtn = btn.dataset.tab === "games";
      const isLearnBtn = btn.dataset.tab === "learn";
      if (showLearn) {
        btn.classList.toggle("active", isLearnBtn && btn.dataset.category === state.activeCategory);
      } else {
        btn.classList.toggle("active", isGamesBtn);
      }
    });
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
        : state.libraryModules;
    const item = list.find((entry) => entry.id === id);
    if (!item) return;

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
        setCategory(tabBtn.dataset.category || "All");
      });
    });

    wireImageFallbacks();
    els.libraryGrid.addEventListener("click", onGridClick);
    els.html5Grid.addEventListener("click", onGridClick);

    els.closeFramePanel.addEventListener("click", closeFrame);
    els.closeEpubPanel.addEventListener("click", closeEpubReader);

    els.openFrameNewTab.addEventListener("click", () => {
      if (state.currentFrameUrl) {
        // Open in a new tab/window. In a locked-down kiosk this may be blocked,
        // but it's useful on normal setups.
        window.open(state.currentFrameUrl, "_blank", "noopener");
      }
    });

    els.contentFrame.addEventListener("load", wireIframeEpubInterceptor);

    els.epubPrev.addEventListener("click", () => {
      if (state.currentEpubRendition) state.currentEpubRendition.prev();
    });
    els.epubNext.addEventListener("click", () => {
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
        if (event.key === "ArrowLeft") state.currentEpubRendition.prev();
        if (event.key === "ArrowRight") state.currentEpubRendition.next();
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

    try {
      const response = await fetch("/api/library", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(`Library request failed: ${response.status}`);
      }
      const payload = await response.json();

      const zimModules = Array.isArray(payload.zimModules) ? payload.zimModules : [];
      const html5Games = Array.isArray(payload.html5Games) ? payload.html5Games : [];
      const dosGames = Array.isArray(payload.dosGames) ? payload.dosGames : [];

      state.libraryModules = zimModules.map(normalizeModule);
      state.html5Games = html5Games.map(normalizeGame);
      state.dosGames = dosGames.map(normalizeDosGame);

      renderLibrary();
      renderGames();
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
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
