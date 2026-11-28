import test from 'node:test'
import assert from 'node:assert/strict'
import { createNativeRecognition } from '../patient-app/src/mobile/nativeRecognition.js'
import { createVoiceInput } from '../patient-app/src/api/voiceInput.js'

const tick = () => new Promise(resolve => setImmediate(resolve))
function nativeStub() {
  const listeners = new Set()
  const calls = []
  return {
    calls,
    addListener: async (_, listener) => { listeners.add(listener); return { remove: async () => listeners.delete(listener) } },
    start: async (options) => calls.push(['start', options.id]),
    stop: async (options) => calls.push(['stop', options.id]),
    abort: async (options) => calls.push(['abort', options.id]),
    emit(event) { listeners.forEach(fn => fn(event)) },
    get size() { return listeners.size },
  }
}

test('native interim and final text reach the existing recognition contract', async () => {
  const native = nativeStub()
  const Recognition = createNativeRecognition(native)
  const recognition = new Recognition()
  const results = []
  let ended = 0
  recognition.onresult = event => results.push([event.results[0][0].transcript, event.results[0].isFinal])
  recognition.onend = () => ended++
  recognition.start()
  await tick()
  const id = native.calls[0][1]
  native.emit({ id, type: 'result', text: '苹果', final: false })
  native.emit({ id, type: 'result', text: '红苹果', final: true })
  native.emit({ id, type: 'end' })
  assert.deepEqual(results, [['苹果', false], ['红苹果', true]])
  assert.equal(ended, 1)
  assert.equal(native.size, 0)
})

test('late events from a cancelled recording cannot overwrite the next draft', async () => {
  const native = nativeStub()
  const Recognition = createNativeRecognition(native)
  const first = new Recognition()
  first.start()
  await tick()
  const oldId = native.calls[0][1]
  first.abort()
  const second = new Recognition()
  const results = []
  second.onresult = event => results.push(event.results[0][0].transcript)
  second.start()
  await tick()
  const newId = native.calls.findLast(call => call[0] === 'start')[1]
  native.emit({ id: oldId, type: 'result', text: '旧内容' })
  native.emit({ id: newId, type: 'result', text: '新内容' })
  assert.deepEqual(results, ['新内容'])
  second.abort()
  assert.equal(native.size, 0)
})

test('disposing before listener registration completes never starts recording', async () => {
  let resolveListener
  let removed = 0
  let started = 0
  const Recognition = createNativeRecognition({
    addListener: () => new Promise(resolve => { resolveListener = resolve }),
    start: async () => { started++ },
    abort: async () => {},
  })
  const recognition = new Recognition()
  recognition.start()
  recognition.abort()
  resolveListener({ remove: async () => { removed++ } })
  await tick()
  assert.equal(started, 0)
  assert.equal(removed, 1)
})

test('denied native microphone permission reports a recoverable error', async () => {
  const native = nativeStub()
  native.start = async () => { throw Object.assign(new Error('denied'), { code: 'PERMISSION_DENIED' }) }
  const Recognition = createNativeRecognition(native)
  const recognition = new Recognition()
  let error
  recognition.onerror = event => { error = event.error }
  recognition.start()
  await tick()
  assert.equal(error, 'not-allowed')
  assert.equal(native.size, 0)
})

test('backgrounding stops the microphone and preserves the draft without auto-send', (t) => {
  const previous = globalThis.window
  globalThis.window = new EventTarget()
  t.after(() => { globalThis.window = previous })
  let recorder
  let aborted = 0
  let sent = 0
  let text
  let status
  class Recognition {
    constructor() { recorder = this }
    start() { this.onstart?.() }
    abort() { aborted++ }
  }
  const voice = createVoiceInput({
    Recognition, initialText: '我想说',
    onText: value => { text = value }, onStatus: value => { status = value },
    onError: () => {}, onAutoSend: () => { sent++ },
  })
  voice.start()
  recorder.onresult({ results: [[{ transcript: '你好' }]] })
  window.dispatchEvent(new Event('app-pause'))
  assert.equal(text, '我想说你好')
  assert.equal(status, 'idle')
  assert.equal(sent, 0)
  assert.equal(aborted, 1)
  voice.dispose()
})
