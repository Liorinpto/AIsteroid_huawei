import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const source = (await readFile(new URL('../patient-app/src/api/training.js', import.meta.url), 'utf8')).replace(/^import .*\r?\n/gm, '').replaceAll('export ', '')
test('phone restores a phone session while a newer watch session is active', async () => {
  const values = new Map()
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
  const get = async path => path === '/api/auth/me' ? { user: { id: 1, role: 'PATIENT' } } : { sessions: [
    { id: 'watch', status: 'ACTIVE', metadata: { source: 'WATCH' } },
    { id: 'phone', status: 'ACTIVE', metadata: { source: 'PHONE' } },
  ] }
  const load = new Function('apiGet', 'apiPost', 'localStorage', source + '\nreturn getActiveTrainingSession')(get, () => assert.fail('must not create a session'), storage)
  assert.equal((await load()).sessionId, 'phone')
})
