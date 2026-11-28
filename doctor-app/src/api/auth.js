import { NativeCookies } from '../mobile/harmony.js'
import { apiFetch, isHarmony } from '../mobile/transport.js'
import { APP_ROLE, ROLE_LABEL } from '../app/config.js'

async function request(path, options = {}) {
  const response = await apiFetch('/api/auth' + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  })
  if (!response.ok) {
    let message = '请求失败 (' + response.status + ')'
    try {
      const body = await response.json()
      message = body?.error?.message || message
    } catch { /* Non-JSON response. */ }
    throw Object.assign(new Error(message), { status: response.status })
  }
  return response.status === 204 ? null : response.json()
}

async function acceptUser(user) {
  if (user?.role === APP_ROLE) return user
  // Backend endpoint permissions remain authoritative; revoke the wrong session
  // as well as rejecting it in the UI.
  await logout()
  throw Object.assign(new Error('当前是' + ROLE_LABEL + '端，请使用' + ROLE_LABEL + '账号登录。'), { code: 'APP_ROLE_MISMATCH' })
}

export async function loginWithPassword({ account, password }) {
  const data = await request('/login', {
    method: 'POST', body: JSON.stringify({ username: account, password }),
  })
  return acceptUser(data.user)
}

// The role is fixed by the application, never selected by the registration form.
export async function register({ username, password, displayName }) {
  const data = await request('/register', {
    method: 'POST', body: JSON.stringify({ username, password, displayName, role: APP_ROLE }),
  })
  return acceptUser(data.user)
}

export async function fetchCurrentUser() {
  try {
    const data = await request('/me')
    return await acceptUser(data.user)
  } catch { return null }
}

export async function logout() {
  try {
    await request('/logout', { method: 'POST' })
  } catch { /* A local logout must remain possible while offline. */ }
  finally {
    if (isHarmony) await NativeCookies.clearAllCookies()
  }
}
