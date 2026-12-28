/**
 * KidsNet DOS player page
 * Loads a prepared .jsdos bundle and runs it with the local js-dos runtime.
 * This page is opened inside KidsNet's reader modal iframe (or a new tab).
 */
(() => {
  "use strict";

  // js-dos loads its wasm helper modules relative to this path.
  if (window.emulators) {
    window.emulators.pathPrefix = "/assets/vendor/jsdos-v7/";
  }

  // Turn off js-dos's built-in onboarding slideshow. It expects to walk kids
  // through a sidebar/social UI that we intentionally hide; without this it
  // covers the game on first launch until someone clicks through the slides.
  try {
    localStorage.setItem("emulators.ui.ui.tipsV2", "false");
    localStorage.setItem("emulators.ui.ui.autolockTipsV2", "false");
  } catch (_error) {
    // Private mode or blocked storage: not a problem, the player still works.
  }

  const root = document.getElementById("dosRoot");
  const statusEl = document.getElementById("dosStatus");
  const params = new URLSearchParams(window.location.search);
  const gameId = params.get("game") || "";

  let dosInstance = null;

  function setStatus(message, isError) {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.classList.remove("hidden");
    statusEl.classList.toggle("is-error", Boolean(isError));
  }

  function hideStatus() {
    if (statusEl) statusEl.classList.add("hidden");
  }

  async function boot() {
    if (!gameId) {
      setStatus("No DOS game was selected.", true);
      return;
    }

    try {
      setStatus("Getting your game ready…");
      const response = await fetch(`/api/dos/launch?id=${encodeURIComponent(gameId)}`, {
        cache: "no-store"
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || "Could not prepare this DOS game.");
      }

      document.title = `${payload.title || "DOS Game"} - KidsNet`;

      if (typeof window.Dos !== "function") {
        throw new Error("The DOS player did not load.");
      }

      setStatus("Starting DOSBox…");
      dosInstance = window.Dos(root, {
        noSideBar: true,
        noSocialLinks: true,
        noFullscreen: true,
        withNetworkingApi: false,
        withExperimentalApi: false
      });

      if (!dosInstance || typeof dosInstance.run !== "function") {
        throw new Error("The DOS player could not start.");
      }

      await dosInstance.run(payload.bundle);
      hideStatus();
    } catch (error) {
      console.error("KidsNet DOS launch error:", error);
      setStatus(error && error.message ? error.message : "Could not start this DOS game.", true);
    }
  }

  function stopPlayer() {
    try {
      if (dosInstance && typeof dosInstance.stop === "function") {
        dosInstance.stop();
      }
    } catch (_error) {
      // Ignore cleanup errors while navigating away.
    }
  }

  window.addEventListener("beforeunload", stopPlayer);
  window.addEventListener("pagehide", stopPlayer);

  boot();
})();
