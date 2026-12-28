import { createByteLimiter } from "./async-queue.js";
import { captureCover } from "./video-scenes.js";

const COVER_SIZE = 1440;
const CACHE_LIMIT = 8 * 1024 * 1024;

export function captureShelfCover(media) {
  return captureCover(media, {
    maxSize: COVER_SIZE,
    type: "image/webp",
    quality: 0.93,
  });
}

export function createShelfCoverPreviews({ getSource, getBlob }) {
  const reserve = createByteLimiter(2);
  const requests = new Map();
  const cache = new Map();
  let cacheSize = 0;

  function forget(key) {
    cacheSize -= cache.get(key).url.length;
    cache.delete(key);
  }

  function remember(source, url) {
    if (url.length > CACHE_LIMIT) return;
    cache.set(source.key, { id: source.id, url });
    cacheSize += url.length;
    while (cacheSize > CACHE_LIMIT) forget(cache.keys().next().value);
  }

  async function generate(source, request) {
    const { signal } = request.controller;
    const release = await reserve(1, signal);
    try {
      if (!request.users || getSource(source.id)?.key !== source.key) return "";
      const blob = await getBlob(source, signal);
      signal.throwIfAborted();
      const bitmap = await createImageBitmap(blob, {
        imageOrientation: "from-image",
      });
      try {
        if (signal.aborted || getSource(source.id)?.key !== source.key)
          return "";
        const url = captureShelfCover(bitmap);
        remember(source, url);
        return url;
      } finally {
        bitmap.close();
      }
    } finally {
      release();
    }
  }

  function requestCover(source) {
    const cached = cache.get(source.key);
    if (cached) {
      cache.delete(source.key);
      cache.set(source.key, cached);
      return { users: 0, ready: Promise.resolve(cached.url) };
    }
    const pending = requests.get(source.key);
    if (pending) return pending;

    const request = {
      id: source.id,
      users: 0,
      controller: new AbortController(),
    };
    request.ready = generate(source, request)
      .catch(() => "")
      .finally(() => {
        if (requests.get(source.key) === request) requests.delete(source.key);
      });
    requests.set(source.key, request);
    return request;
  }

  function showCover(cardCover, url) {
    let image = cardCover.querySelector("img");
    if (!image) {
      image = document.createElement("img");
      image.loading = "lazy";
      image.alt =
        cardCover.closest(".folder-card")?.querySelector(".folder-card-name")
          ?.textContent || "";
      cardCover.firstElementChild.replaceWith(image);
    }
    // Once upgraded, ordinary thumbnail hydration must leave the image alone.
    image.removeAttribute("data-drive-file-id");
    image.src = url;
    cardCover.classList.add("has-cover");
  }

  return {
    observe(root) {
      const covers = root.querySelectorAll("[data-shelf-cover-id]");
      if (
        !covers.length ||
        typeof IntersectionObserver !== "function" ||
        typeof createImageBitmap !== "function"
      )
        return;

      const subscriptions = new Set();
      let disposed = false;
      const observer = new IntersectionObserver(
        (entries) => {
          if (disposed) return;
          for (const { target, isIntersecting } of entries) {
            if (!isIntersecting) continue;
            observer.unobserve(target);
            const id = target.dataset.shelfCoverId;
            const source = getSource(id);
            if (!source) continue;

            const request = requestCover(source);
            request.users++;
            const unsubscribe = (abortUnused = false) => {
              if (!subscriptions.delete(unsubscribe)) return;
              request.users--;
              if (
                abortUnused &&
                !request.users &&
                requests.get(source.key) === request
              ) {
                requests.delete(source.key);
                request.controller.abort();
              }
            };
            subscriptions.add(unsubscribe);
            void request.ready.then((url) => {
              unsubscribe();
              if (
                url &&
                !disposed &&
                target.isConnected &&
                getSource(id)?.key === source.key
              )
                showCover(target, url);
            });
          }
        },
        { rootMargin: "180px 0px" },
      );

      covers.forEach((cover) => observer.observe(cover));
      return ({ abortUnused = false } = {}) => {
        disposed = true;
        observer.disconnect();
        subscriptions.forEach((unsubscribe) => unsubscribe(abortUnused));
      };
    },

    forgetFiles(ids) {
      for (const [key, entry] of cache) {
        if (ids.has(entry.id)) forget(key);
      }
      for (const [key, request] of requests) {
        if (!ids.has(request.id)) continue;
        request.controller.abort();
        requests.delete(key);
      }
    },
  };
}
