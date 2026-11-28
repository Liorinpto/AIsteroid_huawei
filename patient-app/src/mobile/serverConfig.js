import { APP_ID } from '../app/config.js'
export const SERVER_KEY = APP_ID + '.server.v1'

function isPrivateHost(host) {
  if (host === 'localhost' || host === '[::1]') return true
  const parts = host.split('.').map(Number)
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false
  return parts[0] === 10 || parts[0] === 127 ||
    (parts[0] === 192 && parts[1] === 168) ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31)
}

export function normalizeServerUrl(input, allowLocalHttp = false) {
  let url
  try { url = new URL(String(input).trim()) } catch { throw new Error('请输入完整服务器地址，例如 https://api.example.com') }
  if (url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) {
    throw new Error('请仅填写服务器地址和端口，不要附加 /api、账号、参数或路径。')
  }
  if (url.protocol !== 'https:' && !(allowLocalHttp && url.protocol === 'http:' && isPrivateHost(url.hostname))) {
    throw new Error(allowLocalHttp ? '正式服务器需使用 HTTPS；HTTP 仅用于本机或局域网测试。' : '此版本仅支持 HTTPS 服务器。')
  }
  return url.origin
}

export const allowLocalHttp = import.meta.env?.DEV || import.meta.env?.VITE_ALLOW_LOCAL_HTTP === 'true'

export function getServerUrl() {
  let stored
  try { stored = globalThis.localStorage?.getItem(SERVER_KEY) } catch { /* Storage unavailable. */ }
  const value = stored || import.meta.env?.VITE_API_BASE_URL || ''
  if (!value) return ''
  try { return normalizeServerUrl(value, allowLocalHttp) } catch { return '' }
}

export function saveServerUrl(value) {
  const normalized = normalizeServerUrl(value, allowLocalHttp)
  globalThis.localStorage.setItem(SERVER_KEY, normalized)
  return normalized
}
