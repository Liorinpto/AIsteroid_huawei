// Browser-compatible adapter: the existing voice state machine owns auto-send.
// Per-recording IDs prevent delayed native callbacks from changing a new draft.
export function createNativeRecognition(voice) {
  return class NativeRecognition {
    lang = 'zh-CN'
    continuous = true
    interimResults = true
    closed = true
    handle = null
    id = null

    start() {
      if (!this.closed) throw new Error('Recognition already active')
      this.closed = false
      this.id = globalThis.crypto.randomUUID()
      const id = this.id
      void (async () => {
        try {
          const handle = await voice.addListener('recognition', (event) => {
            if (this.closed || event.id !== id) return
            if (event.type === 'start') this.onstart?.()
            if (event.type === 'speechStart') this.onspeechstart?.()
            if (event.type === 'speechEnd') this.onspeechend?.()
            if (event.type === 'result') {
              const result = [{ transcript: event.text || '', confidence: 1 }]
              result.isFinal = Boolean(event.final)
              this.onresult?.({ resultIndex: 0, results: [result] })
            }
            if (event.type === 'error') {
              this.onerror?.({ error: event.error || 'service-not-allowed' })
              this.finish()
            }
            if (event.type === 'end') this.finish()
          })
          if (this.closed) { await handle.remove(); return }
          this.handle = handle
          await voice.start({ id, language: this.lang })
          if (this.closed) await voice.abort({ id })
        } catch (error) {
          if (this.closed) return
          this.onerror?.({ error: error.code === 'PERMISSION_DENIED' ? 'not-allowed' : 'service-not-allowed' })
          this.finish()
        }
      })()
    }

    finish() {
      if (this.closed) return
      this.closed = true
      void this.handle?.remove()
      this.handle = null
      this.onend?.()
    }

    stop() {
      if (!this.closed) void voice.stop({ id: this.id }).catch(() => this.finish())
    }

    abort() {
      if (this.closed) return
      const id = this.id
      this.finish()
      void voice.abort({ id }).catch(() => {})
    }
  }
}
