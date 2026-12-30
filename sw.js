// These concrete defaults also run when GitHub Pages serves the repository root.
// The optional build replaces these asset declarations with hashed assets.
const CACHE_NAME = "vault-shell-source-v54";
const OPTIONAL_ASSETS = ["./assets/after-dark-hero.webp"];
const SOURCE_ASSETS = [
  "./oauth-complete.html",
  "./oauth-complete.js",
  "./legal.css",
  "./styles/hall.css",
  "./styles/tokens.css",
  "./styles/desktop-shell.css",
  "./styles/hall-editorial.css",
  "./styles/shared-controls.css",
  "./styles/interface.css",
  "./modules/appearance.js",
  "./modules/hall-model.js",
  "./modules/hall.js",
  "./modules/hall-banner.js",
  "./modules/linked-folders.js",
  "./modules/virtual-catalog.js",
  "./modules/thumbnail-cache.js",
  "./modules/resumable-upload.js",
  "./styles/privacy-hall.css",
  "./styles/wallpaper.css",
  "./app.js",
  "./privacy-init.js",
  "./modules/privacy.js",
  "./modules/private-vault.js",
  "./modules/vault-interface.js",
  "./modules/library-tabs.js",
  "./modules/library-tab-bar.js",
  "./modules/library-panes.js",
  "./modules/folder-templates.js",
  "./modules/justified-gallery.js",
  "./styles/artist-gallery.css",
  "./modules/library-transfer.js",
  "./styles/library-tabs.css",
  "./modules/video-scenes.js",
  "./styles.css",
  "./styles/legacy.css",
  "./vendor/lucide.js",
  "./modules/async-queue.js",
  "./modules/board-model.js",
  "./modules/drive-credential-provider.js",
  "./modules/file-hash.js",
  "./modules/file-hash-worker.js",
  "./vendor/sha256.js",
  "./modules/folder-covers.js",
  "./modules/shelf-cover-previews.js",
  "./modules/google-drive.js",
  "./modules/icons.js",
  "./modules/interface.js",
  "./modules/legacy-import.js",
  "./modules/library-wallpaper.js",
  "./modules/local-store.js",
  "./modules/local-text-search.js",
  "./modules/manga-preloader.js",
  "./modules/image-reader.js",
  "./modules/manga-translator/assets.js",
  "./modules/manga-translator/catalog.js",
  "./modules/manga-translator/worker.js",
  "./modules/manga-translator/ocr-engine.js",
  "./modules/manga-translator/image-preprocessor.js",
  "./modules/manga-translator/text-detector.js",
  "./modules/manga-translator/translation-engine.js",
  "./modules/manga-translator/translation-cache.js",
  "./modules/manga-translator/translation-queue.js",
  "./modules/manga-translator/engine-client.js",
  "./modules/manga-translator/overlay-renderer.js",
  "./modules/manga-translator/translator-ui.js",
  "./modules/manga-translator/index.js",
  "./modules/manga-translator/translator.css",
  "./modules/mural.js",
  "./modules/wallpaper.js",
  "./modules/page-order.js",
  "./modules/photo-metadata.js",
  "./modules/pwa.js",
];
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/vault-icon.svg",
  ...SOURCE_ASSETS,
];
self.addEventListener("install", (event) =>
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)),
  ),
);
self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("vault-shell-") && k !== CACHE_NAME)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    const oauthReturn = new URL(
      "./oauth-complete.html",
      self.registration.scope,
    );
    const fallback =
      url.href === oauthReturn.href ? "./oauth-complete.html" : "./index.html";
    event.respondWith(
      fetch(request).catch(() =>
        caches.open(CACHE_NAME).then((c) => c.match(fallback)),
      ),
    );
    return;
  }
  const matches = (path) =>
    new URL(path, self.registration.scope).href === url.href;
  const optional = OPTIONAL_ASSETS.some(matches);
  if (!optional && !APP_SHELL.some(matches)) return;
  // Source filenames are stable, unlike the optional build's hashed assets.
  // Prefer the network so an installed worker cannot pin old source code.
  if (CACHE_NAME.startsWith("vault-shell-source-")) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        try {
          const response = await fetch(request);
          if (response.ok) await cache.put(request, response.clone());
          return response;
        } catch (error) {
          const cached = await cache.match(request);
          if (cached) return cached;
          throw error;
        }
      }),
    );
    return;
  }
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (optional && response.ok) await cache.put(request, response.clone());
      return response;
    }),
  );
});
