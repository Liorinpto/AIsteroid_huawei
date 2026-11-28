import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'

// Exercise the actual controller logic with hardware boundaries replaced; not an ArkTS build.
const source = await readFile(new URL('../watch-app/harmony/entry/src/main/ets/services/WatchController.ets', import.meta.url), 'utf8')
const code = stripTypeScriptTypes(source.replace(/^import .*;\r?\n/gm, '').replace('export class', 'class'))
function deferred() { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } }
function harness() {
  const Runtime = {}
  const calls = []
  let serial = 0
  class WatchStore { origin = 'https://example.test'; token = 'token'; sessionId = 'session'; startId = ''; samples = []; metrics = []; pending = null; finishing = false; volume = 0.7 }
  class WatchApi {
    store = new WatchStore()
    async init() {}
    async save() {}
    id() { return 'id-' + ++serial }
    async post(path, body) { calls.push({ path, body }); if (path.endsWith('interactions')) return { interaction: { reply: '你好' } }; return {} }
  }
  class HeartRateService {
    active = false
    constructor(_api, emit) { this.emit = emit }
    async start() { this.active = true }
    stop() { this.active = false }
  }
  class VoiceService {
    starts = 0; spoken = []
    constructor(emit) { this.emit = emit }
    async start() { this.starts++ }
    pause() {}
    stop() {}
    async speak(text) { this.spoken.push(text) }
    setForeground() {}
    dispose() {}
  }
  const Controller = new Function('WatchApi', 'WatchStore', 'HeartRateService', 'VoiceService', 'Runtime', 'MotionService', code + '\nreturn WatchController')(WatchApi, WatchStore, HeartRateService, VoiceService, Runtime, HeartRateService)
  return { controller: new Controller(() => {}), Runtime, calls }
}

test('background during health permission never starts a late microphone; returning requires a tap', async t => {
  const { controller: c, Runtime } = harness(); t.after(() => c.dispose()); await c.init()
  const permission = deferred(); c.heart.start = () => permission.promise
  const starting = c.begin(); await new Promise(resolve => setImmediate(resolve))
  Runtime.onState(false); permission.resolve(); await starting
  assert.equal(c.voice.starts, 0)
  Runtime.onState(true)
  assert.equal(c.voice.starts, 0)
  assert.equal(c.state, 'IDLE')
})

test('stopped waiting reply is not spoken', async t => {
  const { controller: c } = harness(); t.after(() => c.dispose()); await c.init()
  const response = deferred(); c.api.post = () => response.promise
  c.api.store.pending = { clientRequestId: 'turn', userText: '你好' }
  const sending = c.send(); await new Promise(resolve => setImmediate(resolve)); c.stopReply()
  response.resolve({ interaction: { reply: '迟到的回复' } }); await sending
  assert.deepEqual(c.voice.spoken, [])
  assert.equal(c.state, 'IDLE')
  assert.equal(c.api.store.pending, null)
})

const heartSource = await readFile(new URL('../watch-app/harmony/entry/src/main/ets/services/HeartRateService.ets', import.meta.url), 'utf8')
const heartCode = stripTypeScriptTypes(heartSource.replace(/^import .*;\r?\n/gm, '').replace('export class', 'class'))
test('heart sensor gaps and wear state remain distinct; stop unsubscribes both sensors', async t => {
  const callbacks = new Map(), samples = []
  const sensor = {
    SensorId: { HEART_RATE: 278, WEAR_DETECTION: 280 },
    async getSingleSensor() {},
    on(id, callback) { callbacks.set(id, callback) },
    off(id) { callbacks.delete(id) },
  }
  const access = { createAtManager: () => ({ requestPermissionsFromUser: async () => ({ authResults: [0] }) }) }
  const Service = new Function('sensor', 'abilityAccessCtrl', 'Runtime', heartCode + '\nreturn HeartRateService')(sensor, access, { context: {} })
  let serial = 0
  const service = new Service({ id: () => String(++serial) }, s => samples.push(s)); t.after(() => service.stop())
  await service.start()
  assert.equal(samples.at(-1).status, 'NO_READING')
  assert.equal(samples.at(-1).wearState, 'UNKNOWN')
  service.lastEmission = 0; callbacks.get(278)({ heartRate: 78 })
  assert.equal(samples.at(-1).bpm, 78)
  assert.equal(samples.at(-1).wearState, 'UNKNOWN')
  callbacks.get(280)({ value: 0 })
  assert.equal(samples.at(-1).status, 'NOT_WORN')
  service.lastEmission = 0; callbacks.get(278)({ heartRate: 80 })
  assert.equal(samples.at(-1).bpm, null)
  callbacks.get(280)({ value: 1 }); service.lastEmission = 0; callbacks.get(278)({ heartRate: 0.1 })
  assert.equal(samples.at(-1).status, 'NO_READING')
  const late = callbacks.get(278), count = samples.length
  service.stop(); late({ heartRate: 88 })
  assert.equal(callbacks.size, 0)
  assert.equal(samples.length, count)
})

test('health permission refusal produces a missing-data status without subscribing', async () => {
  const samples = []
  const access = { createAtManager: () => ({ requestPermissionsFromUser: async () => ({ authResults: [-1] }) }) }
  const Service = new Function('sensor', 'abilityAccessCtrl', 'Runtime', heartCode + '\nreturn HeartRateService')({}, access, { context: {} })
  const service = new Service({ id: () => 'denied' }, s => samples.push(s))
  await service.start(); service.stop()
  assert.equal(samples[0].status, 'PERMISSION_DENIED')
  assert.equal(samples[0].bpm, null)
})

test('failed upload retains samples; retry sends same IDs before finishing', async t => {
  const { controller: c, calls } = harness(); t.after(() => c.dispose()); await c.init()
  const sample = { clientSampleId: 'sample-1', measuredAt: new Date().toISOString(), status: 'NO_READING', bpm: null, wearState: 'UNKNOWN' }
  c.onSample(sample)
  const original = c.api.post.bind(c.api)
  c.api.post = async () => { throw new Error('offline') }
  await c.finish()
  assert.equal(c.state, 'FINISH_PENDING')
  assert.equal(c.heart.active, false)
  assert.deepEqual(c.api.store.samples, [sample])
  assert.equal(c.api.store.sessionId, 'session')
  c.api.post = original; await c.finish()
  assert.equal(calls[0].body.samples[0].clientSampleId, 'sample-1')
  assert.match(calls[1].path, /finish$/)
  assert.equal(c.api.store.sessionId, '')
  assert.equal(c.state, 'IDLE')
})

test('network failure retries the same utterance ID and recording cannot overlap waiting', async t => {
  const { controller: c } = harness(); t.after(() => c.dispose()); await c.init()
  c.api.store.pending = { clientRequestId: 'same-turn', userText: '你好' }
  const posted = []; c.api.post = async (_path, body) => { posted.push(body.clientRequestId); throw new Error('offline') }
  await c.send(); await c.begin()
  assert.deepEqual(posted, ['same-turn', 'same-turn'])
  assert.equal(c.voice.starts, 0)
  assert.equal(c.api.store.pending.clientRequestId, 'same-turn')
})

test('late ASR callbacks and samples after background are ignored', async t => {
  const { controller: c, Runtime, calls } = harness(); t.after(() => c.dispose()); await c.init(); await c.begin()
  const id = c.recognitionId; Runtime.onState(false)
  c.onRecognition({ id, type: 'result', text: '不应发送', final: true })
  c.onSample({ status: 'VALID', bpm: 80 })
  assert.equal(c.api.store.pending, null)
  assert.equal(c.api.store.samples.length, 0)
  assert.equal(calls.length, 0)
  assert.equal(c.heart.active, false)
})

const motionSource = await readFile(new URL('../watch-app/harmony/entry/src/main/ets/services/MotionService.ets', import.meta.url), 'utf8')
const motionCode = stripTypeScriptTypes(motionSource.replace(/^import .*;\r?\n/gm, '').replace('export class', 'class'))
test('pedometer uses segment baselines, handles counter resets and ignores callbacks after stop', async () => {
  const callbacks = new Map(), samples = []
  const sensor = { SensorId: { WEAR_DETECTION: 280, PEDOMETER: 266 }, async getSingleSensor() {}, on(id, fn) { callbacks.set(id, fn) }, off(id) { callbacks.delete(id) } }
  const access = { createAtManager: () => ({ requestPermissionsFromUser: async () => ({ authResults: [0] }) }) }
  const Service = new Function('sensor', 'abilityAccessCtrl', 'Runtime', motionCode + '\nreturn MotionService')(sensor, access, { context: {} })
  let id = 0
  const service = new Service({ id: () => String(++id) }, s => samples.push(s))
  await service.start()
  const callback = callbacks.get(266)
  callback({ steps: 1000 }); assert.equal(samples.at(-1).value, 0)
  const segment = samples.at(-1).segmentId
  service.lastEmission = 0; callback({ steps: 1008 }); assert.equal(samples.at(-1).value, 8)
  callback({ steps: 2 }); assert.equal(samples.at(-1).value, 0); assert.notEqual(samples.at(-1).segmentId, segment)
  callback({ steps: -1 }); assert.equal(samples.at(-1).status, 'NO_READING')
  callbacks.get(280)({ value: 0 }); assert.equal(samples.at(-1).value, 0)
  service.stop(); const count = samples.length; callback({ steps: 20 })
  assert.equal(callbacks.size, 0); assert.equal(samples.length, count)
})
