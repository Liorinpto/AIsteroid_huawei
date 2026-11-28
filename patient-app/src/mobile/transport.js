import { isHarmony, callNative } from './harmony.js'
import { getServerUrl } from './serverConfig.js'
export { isHarmony }
export function getApiUrl(path, baseUrl = getServerUrl()) {
  if (!path.startsWith('/api/') || path.includes('://')) throw new Error('无效的接口路径')
  if (isHarmony && !baseUrl) throw new Error('请先在连接设置中配置服务器。')
  return baseUrl + path
}
export function createTransport({ native, call = callNative, browserFetch }) {
  return async (url, options = {}) => {
    const { signal, timeout = 30000, ...init } = options
    if (signal?.aborted) throw new DOMException('请求已取消', 'AbortError')
    if (!native) {
      const timed = AbortSignal.timeout(timeout)
      return (browserFetch || globalThis.fetch)(url, { credentials: 'include', ...init, signal: signal ? AbortSignal.any([signal, timed]) : timed })
    }
    const result = await call('http', {
      url, method: init.method || 'GET', headers: Object.fromEntries(new Headers(init.headers)),
      body: init.body || '', timeout,
    }, { signal, timeout: timeout + 1000 })
    const body = [204, 205, 304].includes(result.status) ? null
      : Uint8Array.from(atob(result.body), (char) => char.charCodeAt(0))
    return new Response(body, { status: result.status, headers: result.headers })
  }
}
const request = createTransport({ native: isHarmony })
export async function apiFetch(path, options = {}, baseUrl) {
  try { return await request(getApiUrl(path, baseUrl), options) }
  catch (error) {
    if (error.name === 'AbortError') throw error
    if (error instanceof TypeError || /connect|network|resolve|hostname/i.test(error.message)) {
      throw new Error('无法连接服务器，请检查网络和连接设置。', { cause: error })
    }
    throw error
  }
}
