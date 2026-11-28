import { beforeEach, after, test } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import { createApp } from '../src/app.js'
import prisma from '../src/db/prisma.js'

const app = createApp()
const phone = (method, path, cookie) => request(app)[method]('/api/watch/phone' + path).set('Cookie', cookie)
const watch = (path, token) => request(app).post('/api/watch' + path).set('Authorization', 'Bearer ' + token)
async function register(name, role = 'PATIENT') {
  const r = await request(app).post('/api/auth/register').send({ username: name, password: 'correct-horse-battery-staple', displayName: name, role })
  assert.equal(r.status, 201)
  return { cookie: r.headers['set-cookie'][0].split(';')[0], user: r.body.user }
}
async function bind(cookie) {
  const pairing = await request(app).post('/api/watch/pairings').send({ name: '测试手表' })
  assert.equal(pairing.status, 201)
  const { code, secret } = pairing.body
  const pending = await request(app).post('/api/watch/pairings/poll').send({ secret })
  assert.equal(pending.body.status, 'PENDING')
  assert.equal((await phone('post', '/confirm', cookie).send({ code })).status, 200)
  const result = await request(app).post('/api/watch/pairings/poll').send({ secret })
  assert.equal(result.body.status, 'BOUND')
  const repeated = await request(app).post('/api/watch/pairings/poll').send({ secret })
  assert.equal(repeated.body.token, result.body.token)
  return result.body.token
}
beforeEach(async () => { await prisma.user.deleteMany(); await prisma.watchPairing.deleteMany() })
after(async () => { await prisma.$disconnect() })

test('activity samples validate units, segments, ownership and deduplicate uploads', async () => {
  const patient = await register('watch.motion'), token = await bind(patient.cookie)
  const other = await register('watch.motion.other'), otherToken = await bind(other.cookie)
  const id = (await watch('/sessions', token).send({ clientRequestId: 'motion' })).body.session.id
  const sample = { clientSampleId: 'steps-1', metric: 'STEPS', measuredAt: new Date().toISOString(), value: 12, unit: 'count', status: 'VALID', source: 'SENSOR_SERVICE', segmentId: 'segment-1' }
  for (const change of [{ unit: 'state' }, { value: -1 }, { value: null }, { segmentId: undefined }, { status: 'NO_READING' }, { metric: 'SPO2' }, { measuredAt: '2000-01-01T00:00:00.000Z' }]) {
    assert.equal((await watch(`/sessions/${id}/metrics`, token).send({ samples: [{ ...sample, ...change }] })).status, 400)
  }
  assert.equal((await watch(`/sessions/${id}/metrics`, otherToken).send({ samples: [sample] })).status, 404)
  for (let n = 0; n < 2; n++) assert.equal((await watch(`/sessions/${id}/metrics`, token).send({ samples: [sample] })).status, 200)
  const detail = await phone('get', `/sessions/${id}`, patient.cookie)
  assert.equal(detail.body.observations.length, 1)
  assert.equal(detail.body.observations[0].value, 12)
  assert.equal(detail.body.catalog.find(m => m.metric === 'SPO2').enabled, false)
  assert.equal((await watch(`/sessions/${id}/interactions`, token).send({ clientRequestId: 'activity', userText: '今天散步了' })).status, 201)
  const audit = await prisma.aiInteraction.findFirst({ where: { sessionId: id } })
  assert.equal(JSON.parse(audit.requestJson).physiologicalContext.activity[0].segmentId, 'segment-1')
})

test('memory preference, cross-device continuation and forgetting preserve original records', async () => {
  const patient = await register('watch.preferences'), token = await bind(patient.cookie)
  const id = (await watch('/sessions', token).send({ clientRequestId: 'preferences' })).body.session.id
  await watch(`/sessions/${id}/interactions`, token).send({ clientRequestId: 'topic', userText: '我喜欢花园' })
  const call = (method, path) => request(app)[method]('/api/companion' + path).set('Cookie', patient.cookie)
  assert.equal((await call('get', '/timeline')).body.sessions[0].source, 'WATCH')
  const continued = await call('post', `/continue/${id}`).send({})
  assert.equal(continued.status, 201)
  const row = await prisma.trainingSession.findUnique({ where: { id: continued.body.session.id } })
  assert.match(row.previousConversationMemoryJson, /花园/)
  assert.equal((await call('patch', '/preferences').send({ memoryEnabled: false, preferredName: '小林', communicationNotes: '简短回答' })).status, 200)
  assert.equal((await watch('/recent', token).send({})).body.sessions.length, 0)
  assert.equal((await watch(`/sessions/${id}/finish`, token).send({})).status, 200)
  assert.equal(await prisma.sessionConversationMemory.count({ where: { sessionId: id } }), 0)
  assert.equal((await call('post', '/forget').send({})).status, 200)
  assert.equal((await prisma.trainingSession.findUnique({ where: { id: row.id } })).previousConversationMemoryJson, null)
  assert.equal((await call('get', '/preferences')).body.preferences.preferredName, '')
  assert.ok(await prisma.conversationTurn.count({ where: { sessionId: id } }) > 0)
  const other = await register('watch.preferences.other')
  assert.equal((await request(app).get(`/api/companion/sessions/${id}`).set('Cookie', other.cookie)).status, 404)
})

test('cancellation tombstone rejects a delayed request without saving speech', async () => {
  const patient = await register('watch.cancel'), token = await bind(patient.cookie)
  const id = (await watch('/sessions', token).send({ clientRequestId: 'cancel' })).body.session.id
  assert.equal((await watch(`/sessions/${id}/cancel`, token).send({ clientRequestId: 'late' })).status, 200)
  assert.equal((await watch(`/sessions/${id}/interactions`, token).send({ clientRequestId: 'late', userText: '迟到请求' })).status, 409)
  assert.equal(await prisma.conversationTurn.count({ where: { sessionId: id } }), 0)
  assert.equal((await watch(`/sessions/${id}/interactions`, token).send({ clientRequestId: 'new', userText: '重新说话' })).status, 201)
})

test('cancelling an in-flight provider aborts transport and prevents late assistant writes', async t => {
  const patient = await register('watch.cancel.running'), token = await bind(patient.cookie)
  const id = (await watch('/sessions', token).send({ clientRequestId: 'running' })).body.session.id
  const originalFetch = globalThis.fetch, provider = process.env.AI_INTERACTION_PROVIDER, key = process.env.QWEN_API_KEY
  t.after(() => { globalThis.fetch = originalFetch; process.env.AI_INTERACTION_PROVIDER = provider; if (key === undefined) delete process.env.QWEN_API_KEY; else process.env.QWEN_API_KEY = key })
  process.env.AI_INTERACTION_PROVIDER = 'qwen'; process.env.QWEN_API_KEY = 'test-only'
  let entered, release, signal
  const started = new Promise(resolve => { entered = resolve })
  globalThis.fetch = async (_url, options) => { signal = options.signal; entered(); await new Promise(resolve => { release = resolve }); return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ reply: '迟到回复', emotion: 'neutral' }) } }] }) } }
  const pending = watch(`/sessions/${id}/interactions`, token).send({ clientRequestId: 'inflight', userText: '你好' }).then(r => r)
  await started
  try {
    assert.equal((await watch(`/sessions/${id}/cancel`, token).send({ clientRequestId: 'inflight' })).status, 200)
    assert.equal(signal.aborted, true)
  } finally { release() }
  assert.equal((await pending).status, 409)
  assert.equal(await prisma.conversationTurn.count({ where: { sessionId: id, role: 'ASSISTANT' } }), 0)
  assert.equal((await prisma.aiInteraction.findFirst({ where: { sessionId: id } })).status, 'CANCELLED')
})

test('watch binding, idempotent conversation and heart-rate sync reuse patient memory', async () => {
  const patient = await register('watch.patient')
  const token = await bind(patient.cookie)
  const started = await watch('/sessions', token).send({ clientRequestId: 'start-1' })
  assert.equal(started.status, 201)
  const sessionId = started.body.session.id
  assert.equal((await watch('/sessions', token).send({ clientRequestId: 'start-1' })).body.session.id, sessionId)
  const samples = [
    { clientSampleId: 'hr-1', measuredAt: new Date().toISOString(), status: 'VALID', bpm: 78, wearState: 'WORN' },
    { clientSampleId: 'hr-2', measuredAt: new Date().toISOString(), status: 'NO_READING', bpm: null, wearState: 'UNKNOWN' },
  ]
  for (let i = 0; i < 2; i++) assert.equal((await watch(`/sessions/${sessionId}/samples`, token).send({ samples })).status, 200)
  const turn = { clientRequestId: 'turn-1', userText: '我喜欢看花，明天想接着聊花园。' }
  const first = await watch(`/sessions/${sessionId}/interactions`, token).send(turn)
  assert.equal(first.status, 201, JSON.stringify(first.body))
  assert.equal((await watch(`/sessions/${sessionId}/interactions`, token).send(turn)).body.interaction.id, first.body.interaction.id)
  assert.equal((await watch(`/sessions/${sessionId}/interactions`, token).send({ clientRequestId: 'turn-2', userText: '我今天去了公园。' })).status, 201)
  assert.equal((await watch(`/sessions/${sessionId}/finish`, token).send({})).status, 200)
  assert.equal((await watch(`/sessions/${sessionId}/finish`, token).send({})).status, 200)
  const detail = await phone('get', `/sessions/${sessionId}`, patient.cookie)
  assert.equal(detail.status, 200)
  assert.equal(detail.body.samples.length, 2)
  assert.equal(detail.body.session.conversationTurns.length, 4)
  assert.equal(detail.body.session.status, 'COMPLETED')
  const memory = await prisma.sessionConversationMemory.findUnique({ where: { sessionId } })
  assert.equal(memory.status, 'READY')
  const next = await watch('/sessions', token).send({ clientRequestId: 'start-2' })
  const row = await prisma.trainingSession.findUnique({ where: { id: next.body.session.id } })
  assert.equal(row.previousConversationMemoryJson, memory.resultJson)
  // Phone uses the same patient memory store after a watch conversation.
  const phoneSession = await request(app).post('/api/training/sessions').set('Cookie', patient.cookie).send({})
  assert.equal(phoneSession.status, 201)
  const phoneRow = await prisma.trainingSession.findUnique({ where: { id: phoneSession.body.session.id } })
  assert.equal(phoneRow.previousConversationMemoryJson, memory.resultJson)
})

test('ownership, device scope, revoked bindings and expired codes are enforced', async () => {
  const one = await register('watch.one'), two = await register('watch.two'), doctor = await register('watch.doctor', 'DOCTOR')
  const token = await bind(one.cookie), other = await bind(two.cookie)
  const id = (await watch('/sessions', token).send({ clientRequestId: 'scope' })).body.session.id
  assert.equal((await watch(`/sessions/${id}/interactions`, other).send({ clientRequestId: 'no', userText: '你好' })).status, 404)
  assert.equal((await phone('get', `/sessions/${id}`, two.cookie)).status, 404)
  assert.equal((await phone('get', '/devices', doctor.cookie)).status, 403)
  assert.equal((await request(app).get('/api/watch/phone/devices').set('Authorization', 'Bearer ' + token)).status, 401)
  assert.equal((await request(app).post('/api/watch/sessions').set('Cookie', one.cookie).send({ clientRequestId: 'no' })).status, 401)
  const devices = await phone('get', '/devices', one.cookie)
  assert.equal(devices.body.devices[0].tokenHash, undefined)
  await phone('post', `/devices/${devices.body.devices[0].id}/revoke`, one.cookie).send({})
  assert.equal((await watch('/sessions', token).send({ clientRequestId: 'revoked' })).status, 401)
  const pairing = await request(app).post('/api/watch/pairings').send({ name: '过期' })
  await prisma.watchPairing.updateMany({ where: { code: pairing.body.code }, data: { expiresAt: new Date(0) } })
  assert.equal((await phone('post', '/confirm', one.cookie).send({ code: pairing.body.code })).status, 409)
  assert.equal((await request(app).post('/api/watch/pairings/poll').send({ secret: pairing.body.secret })).status, 410)
})

test('missing heart rate permits chat; inconsistent values and out-of-session timestamps are rejected', async () => {
  const patient = await register('watch.validation'), token = await bind(patient.cookie)
  const id = (await watch('/sessions', token).send({ clientRequestId: 'validate' })).body.session.id
  const base = { clientSampleId: 'bad', measuredAt: new Date().toISOString(), status: 'VALID', bpm: 80, wearState: 'WORN' }
  for (const change of [{ bpm: null }, { bpm: 0 }, { wearState: 'NOT_WORN' }, { status: 'NO_READING' }, { measuredAt: '2000-01-01T00:00:00.000Z' }, { measuredAt: new Date(Date.now() + 120000).toISOString() }]) {
    const r = await watch(`/sessions/${id}/samples`, token).send({ samples: [{ ...base, ...change }] })
    assert.equal(r.status, 400, JSON.stringify(change))
  }
  assert.equal((await watch(`/sessions/${id}/interactions`, token).send({ clientRequestId: 'no-heart', userText: '你好' })).status, 201)
  const audit = await prisma.aiInteraction.findFirst({ where: { sessionId: id } })
  assert.equal(JSON.parse(audit.requestJson).physiologicalContext, null)
  assert.equal((await watch(`/sessions/${id}/samples`, token).send({ samples: [{ ...base, status: 'NOT_WORN', bpm: null, wearState: 'NOT_WORN' }] })).status, 200)
})

test('failed generation can retry the same turn without duplicating the patient utterance', async () => {
  const patient = await register('watch.retry'), token = await bind(patient.cookie)
  const id = (await watch('/sessions', token).send({ clientRequestId: 'retry' })).body.session.id
  const turn = await prisma.conversationTurn.create({ data: { sessionId: id, sequence: 1, role: 'USER', content: '你好', context: 'CHAT', inputMethod: 'ASR' } })
  await prisma.trainingSession.update({ where: { id }, data: { nextConversationSequence: 2 } })
  await prisma.aiInteraction.create({ data: { sessionId: id, clientRequestId: 'failed', status: 'FAILED', context: 'CHAT', trigger: 'USER_MESSAGE', userTurnId: turn.id } })
  const result = await watch(`/sessions/${id}/interactions`, token).send({ clientRequestId: 'failed', userText: '你好' })
  assert.equal(result.status, 201)
  assert.equal(await prisma.aiInteraction.count({ where: { sessionId: id } }), 1)
  assert.equal(await prisma.conversationTurn.count({ where: { sessionId: id, role: 'USER' } }), 1)
  assert.equal(await prisma.conversationTurn.count({ where: { sessionId: id, role: 'ASSISTANT' } }), 1)
})
