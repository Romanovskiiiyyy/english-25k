const version = __VERSION__
const scope = self.registration.scope
const prefix = 'english25k:' + scope + ':'
const cacheName = prefix + version
const assets = new Set(__OFFLINE_FILES__.map(path => new URL(path, scope).href))

function isLauncher(url) {
  const page = new URL(url)
  return page.hostname === '127.0.0.1' && page.href.startsWith(scope) &&
    page.searchParams.get('english25k-launch') === '1'
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    await cache.addAll([...assets].map(url => new Request(url, { cache: 'reload' })))
    if (self.registration.active) {
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (clients.some(client => isLauncher(client.url))) await self.skipWaiting()
    }
  })())
})

self.addEventListener('message', event => {
  if (event.data === 'activate-update') event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    let updated = false
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) {
        await caches.delete(key)
        updated = true
      }
    }
    await self.clients.claim()
    if (updated) {
      const clients = await self.clients.matchAll({ type: 'window' })
      for (const client of clients) {
        if (isLauncher(client.url)) void client.navigate(scope).catch(() => {})
      }
    }
  })())
})

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  if (!url.href.startsWith(scope)) return
  const lookup = event.request.mode === 'navigate' ? scope : url.href
  if (!assets.has(lookup)) return
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    return await cache.match(lookup) ?? fetch(event.request)
  })())
})
