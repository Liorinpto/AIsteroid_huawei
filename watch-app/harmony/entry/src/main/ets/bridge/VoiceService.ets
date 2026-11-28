import { speechRecognizer, textToSpeech } from '@kit.CoreSpeechKit';
import { abilityAccessCtrl } from '@kit.AbilityKit';
import { Runtime } from './Runtime';

interface RecognitionEvent { id: string; type: string; text?: string; final?: boolean; error?: string; }

export class VoiceService {
  volume: number = 0.7;
  private emit: (event: string, data: Object) => void;
  private asr: speechRecognizer.SpeechRecognitionEngine | undefined = undefined;
  private tts: textToSpeech.TextToSpeechEngine | undefined = undefined;
  private current: string = '';
  private startRequest: string = '';
  private starting: boolean = false;
  private foreground: boolean = true;
  private ttsGeneration: number = 0;
  private speakRequest: string = '';
  private speechResolve: (() => void) | undefined = undefined;
  private speechReject: ((error: Error) => void) | undefined = undefined;

  constructor(emit: (event: string, data: Object) => void) { this.emit = emit; }
  private notify(id: string, type: string, text: string = '', final: boolean = false, error: string = ''): void {
    if (id !== this.current) return;
    const event: RecognitionEvent = { id: id, type: type, text: text, final: final, error: error };
    this.emit('recognition', event);
  }
  async start(id: string, requestId: string): Promise<void> {
    if (!id || this.starting || this.current) throw new Error('语音识别正在使用中');
    this.starting = true;
    this.current = id;
    this.startRequest = requestId;
    try {
      const context = Runtime.context;
      if (!context) throw new Error('语音服务未就绪');
      const permissions = await abilityAccessCtrl.createAtManager().requestPermissionsFromUser(context, ['ohos.permission.MICROPHONE']);
      if (permissions.authResults.some((result: number) => result !== 0)) {
        this.notify(id, 'error', '', false, 'not-allowed');
        throw new Error('请允许麦克风权限后重试');
      }
      if (this.current !== id) return;
      if (!this.asr) {
        this.asr = await speechRecognizer.createEngine({ language: 'zh-CN', online: 1 });
        const listener: speechRecognizer.RecognitionListener = {
          onStart: (sid: string, _message: string) => this.notify(sid, 'start'),
          onEvent: (_sid: string, _code: number, _message: string) => {},
          onResult: (sid: string, result: speechRecognizer.SpeechRecognitionResult) => {
            this.notify(sid, 'result', result.result, result.isFinal || result.isLast);
          },
          onComplete: (sid: string, _message: string) => {
            this.notify(sid, 'end');
            if (this.current === sid) this.current = '';
          },
          onError: (sid: string, _code: number, _message: string) => {
            this.notify(sid, 'error', '', false, 'service-not-allowed');
            if (this.current === sid) this.current = '';
          },
        };
        this.asr.setListener(listener);
      }
      if (this.current !== id || !this.foreground) return;
      const params: speechRecognizer.StartParams = {
        sessionId: id,
        audioInfo: { audioType: 'pcm', sampleRate: 16000, soundChannel: 1, sampleBit: 16 },
        extraParams: { 'audioSourceType': 1, 'recognitionMode': 0, 'maxDuration': 60000 },
      };
      this.asr.startListening(params);
    } catch (error) {
      if (this.current === id) this.current = '';
      throw new Error((error as Error).message || '语音服务启动失败');
    } finally { this.starting = false; }
  }
  stop(id: string): void { if (id && id === this.current) this.asr?.finish(id); }
  abort(id: string = ''): void {
    if (id && id !== this.current) return;
    const active = this.current;
    this.current = '';
    if (active) { try { this.asr?.cancel(active); } catch (_) {} }
  }
  cancelRequest(id: string): void {
    if (id === this.startRequest) this.abort();
    if (id === this.speakRequest) this.stopSpeech();
  }
  async speak(text: string, requestId: string): Promise<void> {
    this.stopSpeech();
    if (!text.trim() || text.length > 10000) throw new Error('播报文字长度无效');
    const generation = this.ttsGeneration;
    this.speakRequest = requestId;
    if (!this.tts) this.tts = await textToSpeech.createEngine({ language: 'zh-CN', person: 0, online: 1 });
    if (generation !== this.ttsGeneration || !this.foreground) return;
    const engine = this.tts;
    return new Promise<void>((resolve, reject) => {
      this.speechResolve = resolve;
      this.speechReject = reject;
      const listener: textToSpeech.SpeakListener = {
        onStart: (_id: string, _response: textToSpeech.StartResponse) => {},
        onComplete: (id: string, response: textToSpeech.CompleteResponse) => {
          if (id === this.speakRequest && response.type === 1) this.finishSpeech();
        },
        onStop: (id: string, _response: textToSpeech.StopResponse) => { if (id === this.speakRequest) this.finishSpeech(); },
        onData: (_id: string, _audio: ArrayBuffer, _response: textToSpeech.SynthesisResponse) => {},
        onError: (id: string, _code: number, _message: string) => {
          if (id === this.speakRequest) this.finishSpeech(new Error('设备中文语音暂不可用'));
        },
      };
      engine.setListener(listener);
      try { engine.speak(text, { requestId: requestId, extraParams: { 'speed': 0.85, 'volume': this.volume, 'pitch': 1 } }); }
      catch (_) { this.finishSpeech(new Error('无法开始播报')); }
    });
  }
  private finishSpeech(error?: Error): void {
    const resolve = this.speechResolve;
    const reject = this.speechReject;
    this.speechResolve = undefined;
    this.speechReject = undefined;
    this.speakRequest = '';
    if (error) reject?.(error); else resolve?.();
  }
  stopSpeech(): void {
    this.ttsGeneration++;
    this.finishSpeech();
    try { this.tts?.stop(); } catch (_) {}
  }
  setForeground(active: boolean): void { this.foreground = active; if (!active) this.pause(); }
  pause(): void { this.abort(); this.stopSpeech(); }
  dispose(): void { this.foreground = false; this.pause(); this.asr?.shutdown(); this.tts?.shutdown(); }
}
