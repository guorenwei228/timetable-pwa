// 每次应用发布同步更新 index.html 的 app-version 和这里的版本。
const VERSION = '0.4.0'
const HOME = self.registration.scope
const CACHE_PREFIX = `timetable-pwa:${encodeURIComponent(HOME)}:`
const CACHE_NAME = CACHE_PREFIX + VERSION
const INDEX = new URL('index.html', HOME).href
const ASSETS = new Set([
  './',
  'css/style.css',
  'css/courses.css',
  'css/preferences.css',
  'js/app.js',
  'js/backup.js',
  'js/calendar.js',
  'js/courses.js',
  'js/course-editor.js',
  'js/preferences.js',
  'js/settings.js',
  'js/timetable.js',
  'js/updates.js',
  'manifest.json',
  'assets/icons/favicon.svg',
  'assets/icons/apple-touch-icon.png',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
].map(path => new URL(path, HOME).href))

async function verifyShell() {
  if (!await caches.has(CACHE_NAME)) return false
  const cache = await caches.open(CACHE_NAME)
  const keys = await cache.keys()
  if (keys.length !== ASSETS.size || !keys.every(key => ASSETS.has(key.url))) return false
  const home = await cache.match(HOME)
  return home?.ok && (await home.text()).includes(`<meta name="app-version" content="${VERSION}"`)
}

async function installShell() {
  // 站点切换期间首页与脚本可能错版，确认同一版本的资源齐全再接管。
  const existing = await caches.has(CACHE_NAME)
  const cache = await caches.open(CACHE_NAME)
  try {
    await cache.addAll([...ASSETS].map(url => new Request(url, { cache: 'reload' })))
    if (!await verifyShell()) throw new Error('应用资源与版本不一致')
  } catch (error) {
    if (!existing) await caches.delete(CACHE_NAME)
    throw error
  }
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
self.addEventListener('message', event => {
  if (event.data !== 'timetable:version' || !event.ports[0]) return
  event.waitUntil(verifyShell().catch(() => false).then(ok => {
    event.ports[0].postMessage(ok ? VERSION : null)
  }))
})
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
