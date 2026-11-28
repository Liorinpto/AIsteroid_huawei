// Doctor application deliberately has no microphone permission or CoreSpeech dependency.
export class VoiceService {
  constructor(_emit: (event: string, data: Object) => void) {}
  async start(_id: string, _requestId: string): Promise<void> { throw new Error('医生端不提供录音'); }
  stop(_id: string): void {}
  abort(_id: string = ''): void {}
  cancelRequest(_id: string): void {}
  async speak(_text: string, _requestId: string): Promise<void> { throw new Error('医生端不提供语音播报'); }
  stopSpeech(): void {}
  setForeground(_active: boolean): void {}
  pause(): void {}
  dispose(): void {}
}
