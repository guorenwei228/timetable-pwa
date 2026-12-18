// 发布时只要应用资源有改动，就更新这个版本号。
const VERSION = '0.2.0'
const HOME = self.registration.scope
const CACHE_PREFIX = `timetable-pwa:${encodeURIComponent(HOME)}:`
const CACHE_NAME = CACHE_PREFIX + VERSION
const INDEX = new URL('index.html', HOME).href
const ASSETS = new Set([
  './',
  'css/style.css',
  'css/courses.css',
  'js/app.js',
  'js/calendar.js',
  'js/courses.js',
  'js/course-editor.js',
  'js/settings.js',
  'js/timetable.js',
  'manifest.json',
  'assets/icons/favicon.svg',
  'assets/icons/apple-touch-icon.png',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
].map(path => new URL(path, HOME).href))

async function installShell() {
  const cache = await caches.open(CACHE_NAME)
  // 全部资源写入成功后才替换旧版，避免断网更新留下不完整的课表。
  await cache.addAll([...ASSETS].map(url => new Request(url, { cache: 'reload' })))
  await self.skipWaiting()
}

async function activateShell() {
  const names = await caches.keys()
  const outdated = names.filter(name => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
  await Promise.all(outdated.map(name => caches.delete(name)))
  await self.clients.claim()
}

self.addEventListener('install', event => event.waitUntil(installShell()))
self.addEventListener('activate', event => event.waitUntil(activateShell()))
self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return

  // 在根目录、子目录、带查询参数的入口下复用同一份首页。
  let key = request.url
  if (request.mode === 'navigate') {
    const page = new URL(request.url)
    page.search = ''
    page.hash = ''
    key = page.href
  }
  if (key === INDEX) key = HOME
  if (!ASSETS.has(key)) return

  event.respondWith(
    caches.match(key, { cacheName: CACHE_NAME })
      .catch(() => null)
      .then(response => response || fetch(request)),
  )
})
