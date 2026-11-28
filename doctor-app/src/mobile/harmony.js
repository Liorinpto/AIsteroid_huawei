// ArkWeb exposes only postMessage. Replies/events are delivered by native ArkTS.
export const isHarmony = Boolean(globalThis.AisteriodNative)
export function createBridge(scope = globalThis) {
  let sequence = 0
  const pending = new Map()
  const listeners = new Map()
  scope.__aisteriodReceive = (message) => {
    if (message.event) {
      for (const listener of listeners.get(message.event) || []) listener(message.data)
      return
    }
    const task = pending.get(message.id)
    if (!task) return
    task.cleanup()
    if (message.error) task.reject(Object.assign(new Error(message.error), { code: message.code }))
    else task.resolve(message.data)
  }
  function call(method, params = {}, { timeout = 30000, signal } = {}) {
    if (signal?.aborted) return Promise.reject(new DOMException('请求已取消', 'AbortError'))
    if (!scope.AisteriodNative) return Promise.reject(new Error('鸿蒙原生服务未连接'))
    return new Promise((resolve, reject) => {
      const id = `${Date.now()}-${++sequence}`
      const cancel = () => { try { scope.AisteriodNative.postMessage(JSON.stringify({ id: `${id}-cancel`, method: 'cancel', params: { id } })) } catch { /* Disposed Web. */ } }
      const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); pending.delete(id) }
      const abort = () => { cleanup(); cancel(); reject(new DOMException('请求已取消', 'AbortError')) }
      const timer = setTimeout(() => { cleanup(); cancel(); reject(new Error('连接超时，请重试。')) }, timeout)
      pending.set(id, { resolve, reject, cleanup })
      signal?.addEventListener('abort', abort, { once: true })
      try { scope.AisteriodNative.postMessage(JSON.stringify({ id, method, params })) }
      catch (error) { cleanup(); reject(error) }
    })
  }
  async function addListener(name, callback) {
    if (!listeners.has(name)) listeners.set(name, new Set())
    listeners.get(name).add(callback)
    return { remove: async () => listeners.get(name)?.delete(callback) }
  }
  return { call, addListener }
}
const bridge = createBridge()
export const callNative = bridge.call
export const NativeCookies = { clearAllCookies: () => callNative('clearCookies') }
export const NativeApp = { addListener: bridge.addListener, exitApp: () => callNative('exit') }
export const Network = {
  getStatus: async () => isHarmony ? callNative('networkStatus') : { connected: navigator.onLine },
  addListener: async (name, callback) => {
    if (isHarmony) return bridge.addListener(name, callback)
    const update = () => callback({ connected: navigator.onLine })
    window.addEventListener('online', update); window.addEventListener('offline', update)
    return { remove: async () => { window.removeEventListener('online', update); window.removeEventListener('offline', update) } }
  },
}
export const NativeVoice = {
  addListener: bridge.addListener,
  start: (params) => callNative('voiceStart', params),
  stop: (params) => callNative('voiceStop', params),
  abort: (params) => callNative('voiceAbort', params),
  speak: (params) => callNative('speak', params, { timeout: 180000 }),
  stopSpeech: () => callNative('stopSpeech'),
}
