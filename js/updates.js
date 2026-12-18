// 运行中的页面与已经接管下一次导航的缓存版本可能不同。
const meta = 'meta[name="app-version"]'
export const APP_VERSION = document.querySelector(meta).content
const unavailable = '当前环境无法检查更新，请用 Safari 打开 HTTPS 网址。'
const offline = '当前离线，请联网后再检查更新。'
const failed = '检查更新失败，请检查网络后重试。'
const incomplete = '更新尚未准备好，请稍后重试。'

function newer(version) {
  const current = APP_VERSION.split('.').map(Number)
  const next = version.split('.').map(Number)
  const index = current.findIndex((value, i) => value !== next[i])
  return index >= 0 && next[index] > current[index]
}

// update() 返回时可能才开始安装。等待接管，再由该工作线程核对缓存和首页。
function installedVersion(worker) {
  if (!worker) return Promise.reject(new Error(incomplete))
  const service = navigator.serviceWorker
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => finish(null), 15000)
    function finish(version) {
      clearTimeout(timer)
      channel.port1.close()
      worker.removeEventListener('statechange', inspect)
      service.removeEventListener('controllerchange', inspect)
      if (version && service.controller === worker && worker.state === 'activated') resolve(version)
      else reject(new Error(incomplete))
    }
    function inspect() {
      if (worker.state === 'redundant') return finish(null)
      if (worker.state !== 'activated' || service.controller !== worker) return
      worker.removeEventListener('statechange', inspect)
      service.removeEventListener('controllerchange', inspect)
      channel.port1.onmessage = event => finish(event.data)
      try {
        worker.postMessage('timetable:version', [channel.port2])
      } catch {
        finish(null)
      }
    }
    worker.addEventListener('statechange', inspect)
    service.addEventListener('controllerchange', inspect)
    inspect()
  })
}

export function setupUpdates(onReady, onError) {
  let service
  try {
    service = window.isSecureContext && navigator.serviceWorker
  } catch {
    // 受限浏览上下文可能拒绝读取此属性，保留基础课表和文件管理功能。
  }
  if (!service) {
    return { async check() { throw new Error(unavailable) } }
  }

  const register = async () => service.register('./sw.js', { updateViaCache: 'none' })
  let announced
  async function announce() {
    const version = await installedVersion(service.controller).catch(() => null)
    if (version && version !== announced && newer(version)) {
      announced = version
      onReady(version)
    }
  }
  service.addEventListener('controllerchange', announce)
  register().then(reg => {
    if (service.controller) announce()
    // 注册成功后，首次离线包下载仍可能因网络或存储失败。
    else if (!reg.active && reg.installing) return installedVersion(reg.installing)
  }).catch(() => onError('离线功能暂不可用，请联网后重新打开。'))

  async function probe(signal) {
    // 带查询参数的非导航请求绕过本应用的缓存。不能只凭本机版本判断已是最新。
    const result = await fetch(`./index.html?check=${Date.now()}`, {
      cache: 'no-store', signal, redirect: 'error',
    })
    if (!result.ok) throw new Error()
    const html = new DOMParser().parseFromString(await result.text(), 'text/html')
    const expected = html.querySelector(meta)?.content
    if (!/^\d+\.\d+\.\d+$/.test(expected)) throw new Error()
    const reg = await register()
    if (!reg.installing && !reg.waiting) await reg.update()
    const version = await installedVersion(reg.installing || reg.waiting || reg.active)
    if (expected !== version || (version !== APP_VERSION && !newer(version))) throw new Error(incomplete)
    return version
  }

  async function check() {
    if (!navigator.onLine) throw new Error(offline)
    const abort = new AbortController()
    let timer
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        abort.abort()
        reject(new Error(failed))
      }, 20000)
    })
    try {
      return await Promise.race([probe(abort.signal), timeout])
    } catch (error) {
      if (error.message === incomplete) throw error
      throw new Error(navigator.onLine ? failed : offline)
    } finally {
      clearTimeout(timer)
    }
  }
  return { check }
}
