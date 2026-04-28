const els = {
  tabs: document.querySelectorAll(".tab-btn"),
  learnTab: document.getElementById("learnTab"),
  gamesTab: document.getElementById("gamesTab"),
  libraryGrid: document.getElementById("libraryGrid"),
  html5Grid: document.getElementById("html5Grid"),
  framePanel: document.getElementById("framePanel"),
  frameTitle: document.getElementById("frameTitle"),
  contentFrame: document.getElementById("contentFrame"),
  closeFramePanel: document.getElementById("closeFramePanel"),
  epubPanel: document.getElementById("epubPanel"),
  epubTitle: document.getElementById("epubTitle"),
  epubMount: document.getElementById("epubMount"),
  epubPrev: document.getElementById("epubPrev"),
  epubNext: document.getElementById("epubNext"),
  closeEpubPanel: document.getElementById("closeEpubPanel")
};

let currentEpubBook = null;
let currentEpubRendition = null;
let libraryModules = [];
let activeCategory = "All";

function isEpubLink(url = "") {
  return /\.epub([?#].*)?$/i.test(url);
}

function closeEpubReader() {
  if (currentEpubRendition) {
    currentEpubRendition.destroy();
    currentEpubRendition = null;
  }
  if (currentEpubBook) {
    currentEpubBook.destroy();
    currentEpubBook = null;
  }
  els.epubMount.innerHTML = "";
  els.epubPanel.classList.add("hidden");
  document.body.classList.remove("modal-open");
}

function openEpubReader(sourceUrl, title) {
  closeEpubReader();
  const proxiedUrl = `/api/epub?url=${encodeURIComponent(sourceUrl)}`;
  currentEpubBook = window.ePub(proxiedUrl);
  currentEpubRendition = currentEpubBook.renderTo("epubMount", {
    width: "100%",
    height: "100%"
  });
  currentEpubRendition.display();
  els.epubTitle.textContent = `Reading: ${title || "EPUB"}`;
  els.epubPanel.classList.remove("hidden");
  document.body.classList.add("modal-open");
  els.framePanel.classList.add("hidden");
  els.epubPanel.scrollIntoView({ behavior: "smooth", block: "start" });
}

function wireIframeEpubInterceptor() {
  try {
    const frameDoc = els.contentFrame.contentDocument;
    const frameWin = els.contentFrame.contentWindow;
    if (!frameDoc || !frameWin) {
      return;
    }

    frameDoc.addEventListener("click", (event) => {
      const link = event.target.closest("a[href]");
      if (!link) {
        return;
      }

      const resolvedUrl = new URL(link.getAttribute("href"), frameWin.location.href).href;
      if (!isEpubLink(resolvedUrl)) {
        return;
      }

      event.preventDefault();
      openEpubReader(resolvedUrl, link.textContent.trim() || "EPUB Book");
    });
  } catch (_error) {
    // If iframe is cross-origin, browser blocks inspection.
  }
}

function cardTemplate(item) {
  return `
    <button class="module-card" type="button" data-id="${item.id}" data-kind="${item.kind}">
      <img class="module-thumb" src="${item.thumbnail}" alt="${item.title} thumbnail">
      <p class="module-title">${item.title}</p>
      <p class="module-desc">${item.description}</p>
    </button>`;
}

function setTab(tabName) {
  const tabs = {
    learn: els.learnTab,
    games: els.gamesTab
  };

  Object.entries(tabs).forEach(([name, node]) => {
    node.classList.toggle("hidden", name !== tabName);
  });

  els.tabs.forEach((tabBtn) => tabBtn.classList.toggle("active", false));
}

function openFrame(title, src) {
  if (isEpubLink(src)) {
    openEpubReader(src, title.replace(/^Playing: |^Reading: /, ""));
    return;
  }

  els.frameTitle.textContent = title;
  els.contentFrame.src = src;
  els.framePanel.classList.remove("hidden");
  document.body.classList.add("modal-open");
  closeEpubReader();
  els.framePanel.scrollIntoView({ behavior: "smooth", block: "start" });
}

function wireCards(grid, list, onOpen) {
  grid.querySelectorAll(".module-card").forEach((card) => {
    card.addEventListener("click", () => {
      const item = list.find((entry) => entry.id === card.dataset.id);
      if (!item) {
        return;
      }
      onOpen(item);
    });
  });
}

function moduleCategory(item) {
  return item.category || "General";
}

function renderLibraryGrid() {
  const list =
    activeCategory === "All"
      ? libraryModules
      : libraryModules.filter((item) => moduleCategory(item) === activeCategory);
  els.libraryGrid.innerHTML = list.map(cardTemplate).join("");
  wireCards(els.libraryGrid, list, (item) => {
    openFrame(`Reading: ${item.title}`, item.url);
  });
}

function renderLibrary(zimModules) {
  libraryModules = zimModules;
  renderLibraryGrid();
}

function renderHtml5(games) {
  els.html5Grid.innerHTML = games.map(cardTemplate).join("");
  wireCards(els.html5Grid, games, (item) => {
    openFrame(`Playing: ${item.title}`, item.url);
  });
}

async function boot() {
  const response = await fetch("/api/library");
  const payload = await response.json();

  renderLibrary(payload.zimModules);
  renderHtml5(payload.html5Games);
}

els.tabs.forEach((tabBtn) => {
  tabBtn.addEventListener("click", () => {
    const tabName = tabBtn.dataset.tab;
    const selectedCategory = tabBtn.dataset.category;
    setTab(tabName);

    if (tabName === "learn") {
      activeCategory = selectedCategory || "All";
      renderLibraryGrid();
    }

    els.tabs.forEach((button) => button.classList.toggle("active", button === tabBtn));
  });
});

els.closeFramePanel.addEventListener("click", () => {
  els.contentFrame.src = "about:blank";
  els.framePanel.classList.add("hidden");
  document.body.classList.remove("modal-open");
});

els.contentFrame.addEventListener("load", wireIframeEpubInterceptor);

els.closeEpubPanel.addEventListener("click", closeEpubReader);

els.epubPrev.addEventListener("click", () => {
  if (currentEpubRendition) {
    currentEpubRendition.prev();
  }
});

els.epubNext.addEventListener("click", () => {
  if (currentEpubRendition) {
    currentEpubRendition.next();
  }
});

boot().catch(() => {
  els.libraryGrid.innerHTML = "<p>Could not load library metadata. Start KidsNet server first.</p>";
});
