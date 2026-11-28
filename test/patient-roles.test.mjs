import test from 'node:test'
import assert from 'node:assert/strict'
import { loginWithPassword, register, fetchCurrentUser } from '../patient-app/src/api/auth.js'
import { APP_ROLE } from '../patient-app/src/app/config.js'

function mockRequests(t, role) {
  const calls = []
  const previous = globalThis.fetch
  globalThis.fetch = async (path, options) => {
    calls.push({ path, ...options })
    if (path.endsWith('/logout')) return new Response(null, { status: 204 })
    return Response.json({ user: { id: 'user-1', role } })
  }
  t.after(() => { globalThis.fetch = previous })
  return calls
}

test('wrong-role login is rejected and its backend session is revoked', async t => {
  const calls = mockRequests(t, APP_ROLE === 'PATIENT' ? 'DOCTOR' : 'PATIENT')
  await assert.rejects(loginWithPassword({ account: 'other', password: 'password-123' }), { code: 'APP_ROLE_MISMATCH' })
  assert.equal(calls.at(-1).path, '/api/auth/logout')
  assert.equal(calls.at(-1).method, 'POST')
})

test('matching account can log in without being logged out', async t => {
  const calls = mockRequests(t, APP_ROLE)
  const user = await loginWithPassword({ account: 'correct', password: 'password-123' })
  assert.equal(user.role, APP_ROLE)
  assert.equal(calls.length, 1)
})

test('registration always sends the role belonging to this application', async t => {
  const calls = mockRequests(t, APP_ROLE)
  await register({ username: 'new-user', password: 'password-123', displayName: '测试', role: 'ADMIN' })
  assert.equal(JSON.parse(calls[0].body).role, APP_ROLE)
})

test('an incompatible restored session is revoked and treated as logged out', async t => {
  const calls = mockRequests(t, 'ADMIN')
  assert.equal(await fetchCurrentUser(), null)
  assert.equal(calls.at(-1).path, '/api/auth/logout')
})
