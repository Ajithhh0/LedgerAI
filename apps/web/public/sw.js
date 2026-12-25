// Lets the installed app open without a connection. It stores only the app itself: pages
// are empty shells, and anything under /api is never touched, so no personal data is here.

const PAGES = ["/", "/accounts", "/activity", "/budget", "/savings", "/settings", "/spending", "/split"];
const PAGE_CACHE = "pages-v1";
const ASSET_CACHE = "assets-v1"; // file names change with their content, so never stale
const PATIENCE_MS = 2500; // a sleeping server doesn't refuse, it just never answers

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("message", (event) => {
  if (event.data === "save-pages") event.waitUntil(savePages());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/_next/static/") || /^\/icon[-.\w]*$/.test(url.pathname)) {
    event.respondWith(fromCacheFirst(request));
  } else if (PAGES.includes(url.pathname)) {
    event.respondWith(fromNetworkFirst(event, request));
  }
});

async function fromCacheFirst(request) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function fromNetworkFirst(event, request) {
  const cache = await caches.open(PAGE_CACHE);
  const network = fetch(request).then(async (response) => {
    // A proxy in front of a stopped server answers with 502.
    if (response.status >= 500) throw new Error(`Server answered ${response.status}`);
    if (response.ok && !response.redirected) await cache.put(request, response.clone());
    return response;
  });
  event.waitUntil(network.catch(() => {}));
  const timeout = new Promise((_, reject) => setTimeout(reject, PATIENCE_MS));
  try {
    return await Promise.race([network, timeout]);
  } catch {
    // Without a saved copy: a page keeps waiting, and a background navigation request
    // fails so that Next.js falls back to loading the page, which is saved.
    const cached = await cache.match(request, { ignoreVary: true });
    return cached ?? (request.mode === "navigate" ? network : Response.error());
  }
}

/** Saves every page and the files each needs, including pages not visited yet. */
async function savePages() {
  const [pages, assets] = await Promise.all([caches.open(PAGE_CACHE), caches.open(ASSET_CACHE)]);
  for (const page of PAGES) {
    try {
      const response = await fetch(page);
      if (!response.ok || response.redirected) continue;
      const html = await response.clone().text();
      const files = new Set(html.match(/\/_next\/static\/[^"'\\\s)<>]+/g));
      await Promise.all(
        [...files].map(async (file) => {
          if (!(await assets.match(file))) await assets.add(file);
        }),
      );
      // Last, so a saved page always has its files.
      await pages.put(page, response);
    } catch {
      // Keep the copy we had.
    }
  }
  // Drop the oldest leftovers from earlier versions, but never the saved pages themselves.
  await trim(assets, await assets.keys(), 400);
  const navigations = (await pages.keys()).filter((key) => new URL(key.url).search);
  await trim(pages, navigations, 100);
}

async function trim(cache, keys, max) {
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((key) => cache.delete(key)));
}
