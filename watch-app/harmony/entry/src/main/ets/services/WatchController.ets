import { WatchApi, WatchStore, HeartSample, MetricSample, RecentReply, PairingReply, PollReply, SessionReply, InteractionReply } from './WatchApi';
import { MotionService } from './MotionService';
import { HeartRateService } from './HeartRateService';
import { VoiceService } from '../bridge/VoiceService';
import { Runtime } from '../bridge/Runtime';

interface Recognition { id: string; type: string; text?: string; final?: boolean; }
export class WatchController {
  api: WatchApi = new WatchApi();
  state: string = 'LOADING';
  message: string = '';
  transcript: string = '';
  heartText: string = '心率未开启';
  activityText: string = '活动未开启';
  syncText: string = '';
  private notify: () => void;
  private foreground: boolean = true;
  private generation: number = 0;
  private recognitionId: string = '';
  private recognitionTimeout: number = -1;
  private sending: boolean = false;
  private syncing: Promise<void> | null = null;
  private disposed: boolean = false;
  private timer: number = -1;
  private voice: VoiceService;
  private heart: HeartRateService;
  private motion: MotionService;
  constructor(notify: () => void) {
    this.notify = notify;
    this.voice = new VoiceService((_event: string, data: Object) => this.onRecognition(data as Recognition));
    this.motion = new MotionService(this.api, (sample: MetricSample) => this.onMetric(sample));
    this.heart = new HeartRateService(this.api, (sample: HeartSample) => this.onSample(sample));
  }
  async init(): Promise<void> {
    try {
      await this.api.init();
      if (this.disposed) return;
      this.voice.volume = this.api.store.volume;
      this.state = this.api.store.token ? 'IDLE' : 'PAIR';
      if (this.api.store.finishing) this.state = 'FINISH_PENDING';
      if (this.api.store.sessionId) this.message = '上次会话已恢复，点击继续或结束';
      Runtime.onState = (active: boolean) => this.setForeground(active);
      this.timer = setInterval(() => { if (this.foreground && this.api.store.sessionId) void this.flush().catch(() => {}); }, 15000);
    } catch (_) { this.state = 'ERROR'; this.message = '无法读取本地记录，请重新打开应用'; }
    this.notify();
  }
  async pair(origin: string): Promise<void> {
    if (this.state === 'BUSY' || this.api.store.sessionId) return;
    this.state = 'BUSY'; this.notify();
    try {
      const next = origin.trim().replace(/\/$/, '');
      if (next !== this.api.store.origin) { this.api.store = new WatchStore(); this.api.store.origin = next; }
      this.api.store.token = '';
      const result = await this.api.post<PairingReply>('/pairings', { name: 'AIsteroid 手表' });
      this.api.store.secret = result.secret; this.api.store.code = result.code; await this.api.save();
      this.message = '在手机「我的手表」确认，10 分钟有效';
    } catch (error) { this.message = (error as Error).message; }
    this.state = 'PAIR'; this.notify();
  }
  async checkPairing(): Promise<void> {
    if (this.state !== 'PAIR' || !this.api.store.secret) return;
    this.state = 'BUSY'; this.notify();
    try {
      const result = await this.api.post<PollReply>('/pairings/poll', { secret: this.api.store.secret });
      if (result.status === 'BOUND' && result.token) {
        this.api.store.token = result.token; this.api.store.secret = ''; this.api.store.code = ''; await this.api.save();
        this.state = 'IDLE'; this.message = '已绑定，点击开始说话';
      } else { this.state = 'PAIR'; this.message = '等待手机确认'; }
    } catch (error) { this.state = 'PAIR'; this.message = (error as Error).message; }
    this.notify();
  }
  async continueLatest(): Promise<void> {
    if (this.state !== 'IDLE' || this.api.store.sessionId) return;
    this.state = 'BUSY'; this.notify();
    try {
      const result = await this.api.post<RecentReply>('/recent', {});
      if (!result.sessions.length) { this.state = 'IDLE'; this.message = '没有可接续的话题，可直接开始说话'; this.notify(); return; }
      this.api.store.continueFrom = result.sessions[0].id; await this.api.save();
      this.state = 'IDLE'; await this.begin();
    } catch (error) { this.state = 'ERROR'; this.message = (error as Error).message; this.notify(); }
  }
  async begin(): Promise<void> {
    if (!this.foreground || this.sending || !['IDLE', 'SPEAKING', 'ERROR'].includes(this.state) || !this.api.store.token || this.api.store.finishing) return;
    if (this.api.store.pending) { await this.send(); return; }
    this.stopVoice(); this.state = 'BUSY'; this.message = ''; this.transcript = ''; this.notify();
    const generation = this.generation;
    try {
      if (!this.api.store.sessionId) {
        if (!this.api.store.startId) this.api.store.startId = this.api.id();
        await this.api.save();
        const result = await this.api.post<SessionReply>('/sessions', { clientRequestId: this.api.store.startId, continueFrom: this.api.store.continueFrom || undefined });
        this.api.store.sessionId = result.session.id; await this.api.save();
      }
      if (generation !== this.generation || !this.foreground) return;
      // Ask health permission before microphone; a refusal never blocks conversation.
      await this.heart.start();
      if (generation !== this.generation || !this.foreground) return;
      await this.motion.start();
      if (generation !== this.generation || !this.foreground) return;
      this.recognitionId = this.api.id(); this.state = 'RECORDING'; this.notify();
      await this.voice.start(this.recognitionId, this.recognitionId);
      if (generation !== this.generation) return;
      this.recognitionTimeout = setTimeout(() => {
        if (this.state === 'RECORDING') { this.stopVoice(); this.state = 'IDLE'; this.message = '录音已超时，请再说一次'; this.notify(); }
      }, 65000);
    } catch (error) { if (generation === this.generation) { this.state = 'ERROR'; this.message = (error as Error).message; this.notify(); } }
  }
  private onRecognition(event: Recognition): void {
    if (!this.foreground || event.id !== this.recognitionId || this.state !== 'RECORDING') return;
    if (event.type === 'result') {
      this.transcript = event.text || ''; this.notify();
      if (event.final) {
        const text = this.transcript.trim(); this.stopVoice();
        if (!text) { this.state = 'IDLE'; this.message = '没听清，请再说一次'; this.notify(); return; }
        this.api.store.pending = { clientRequestId: this.api.id(), userText: text.slice(0, 2000) };
        void this.send();
      }
    } else if (event.type === 'error' || event.type === 'end') {
      this.stopVoice(); this.state = 'IDLE'; this.message = '未得到完整语音，请重试'; this.notify();
    }
  }
  finishRecording(): void { if (this.state === 'RECORDING') this.voice.stop(this.recognitionId); }
  async send(): Promise<void> {
    const pending = this.api.store.pending;
    if (!pending || this.sending || !this.foreground) return;
    this.sending = true; this.state = 'WAITING'; this.message = '小星正在想…'; this.notify();
    const generation = this.generation;
    try {
      await this.api.save();
      // Heart-rate upload failures do not prevent a turn from reaching the AI.
      void this.flush().catch(() => {});
      const result = await this.api.post<InteractionReply>('/sessions/' + this.api.store.sessionId + '/interactions', pending);
      this.api.store.pending = null; await this.api.save();
      if (generation !== this.generation || !this.foreground) return;
      this.message = result.interaction.reply; this.state = 'SPEAKING'; this.notify();
      await this.voice.speak(result.interaction.reply, this.api.id());
      if (generation === this.generation) this.state = 'IDLE';
    } catch (error) {
      if (generation === this.generation) { this.state = 'ERROR'; this.message = (error as Error).message + '；可点击重试或结束'; }
    } finally {
      this.sending = false;
      if (this.state === 'WAITING' && generation !== this.generation) this.state = 'IDLE';
      this.notify();
    }
  }
  async stopReply(): Promise<void> {
    this.stopVoice();
    const pending = this.api.store.pending;
    if (pending) {
      this.state = 'BUSY'; this.message = '正在停止回复…'; this.notify();
      try {
        await this.api.post<Object>('/sessions/' + this.api.store.sessionId + '/cancel', { clientRequestId: pending.clientRequestId });
        if (this.api.store.pending?.clientRequestId === pending.clientRequestId) this.api.store.pending = null;
        await this.api.save();
        this.state = this.sending ? 'WAITING' : 'IDLE'; this.message = '已取消本轮回复';
      } catch (_) { this.state = 'ERROR'; this.message = '未确认取消，请联网后再次停止回复'; }
    } else { this.state = 'IDLE'; this.message = '已停止，可以重新说话'; }
    this.notify();
  }
  private stopVoice(): void {
    this.generation++; this.recognitionId = ''; this.voice.pause();
    if (this.recognitionTimeout !== -1) clearTimeout(this.recognitionTimeout);
    this.recognitionTimeout = -1;
  }
  private onSample(sample: HeartSample): void {
    if (!this.foreground || !this.api.store.sessionId || this.api.store.finishing) return;
    if (sample.status === 'VALID') this.heartText = '心率 ' + sample.bpm + ' 次/分';
    else if (sample.status === 'NOT_WORN') this.heartText = '未佩戴';
    else if (sample.status === 'PERMISSION_DENIED') this.heartText = '心率未授权 · 仍可聊天';
    else if (sample.status === 'UNSUPPORTED') this.heartText = '心率暂不支持 · 仍可聊天';
    else this.heartText = '暂无有效心率';
    // Bounded disk queue: stop collecting rather than silently discard samples.
    if (this.api.store.samples.length >= 2000) { this.heart.stop(); this.motion.stop(); this.syncText = '记录已满，采集暂停，请联网同步'; this.notify(); return; }
    this.api.store.samples.push(sample);
    void this.api.save().catch(() => { this.heart.stop(); this.motion.stop(); this.syncText = '本地保存失败，采集已暂停'; this.notify(); });
    this.notify();
  }
  private onMetric(sample: MetricSample): void {
    if (!this.foreground || !this.api.store.sessionId || this.api.store.finishing) return;
    if (sample.metric === 'STEPS') this.activityText = sample.status === 'VALID' ? '本段活动 ' + sample.value + ' 步' : '步数暂无有效读数';
    if (this.api.store.metrics.length >= 2000) { this.motion.stop(); this.syncText = '活动记录已满，请联网同步'; return; }
    this.api.store.metrics.push(sample);
    void this.api.save().catch(() => { this.motion.stop(); this.syncText = '活动记录保存失败'; this.notify(); });
    this.notify();
  }
  flush(): Promise<void> {
    if (this.syncing) return this.syncing;
    this.syncing = this.upload().finally(() => { this.syncing = null; });
    return this.syncing;
  }
  private async upload(): Promise<void> {
    try {
      while (this.api.store.samples.length && this.api.store.sessionId) {
        const batch = this.api.store.samples.slice(0, 50);
        await this.api.post<Object>('/sessions/' + this.api.store.sessionId + '/samples', { samples: batch });
        this.api.store.samples.splice(0, batch.length); await this.api.save();
      }
      while (this.api.store.metrics.length && this.api.store.sessionId) {
        const batch = this.api.store.metrics.slice(0, 50);
        await this.api.post<Object>('/sessions/' + this.api.store.sessionId + '/metrics', { samples: batch });
        this.api.store.metrics.splice(0, batch.length); await this.api.save();
      }
      this.syncText = '体征已同步';
    } catch (error) { this.syncText = '体征待同步 · ' + (this.api.store.samples.length + this.api.store.metrics.length) + ' 条'; throw error; }
    finally { this.notify(); }
  }
  async finish(): Promise<void> {
    if (!this.api.store.sessionId || this.state === 'FINISHING') return;
    this.stopVoice(); this.heart.stop(); this.motion.stop(); this.api.store.finishing = true; this.state = 'FINISHING'; this.notify();
    try {
      await this.api.save(); await this.flush();
      await this.api.post<Object>('/sessions/' + this.api.store.sessionId + '/finish', {});
      this.api.store.sessionId = ''; this.api.store.startId = ''; this.api.store.continueFrom = ''; this.api.store.pending = null; this.api.store.finishing = false;
      await this.api.save(); this.state = 'IDLE'; this.message = '已保存，可在手机查看'; this.heartText = '心率已停止';
    } catch (error) { this.state = 'FINISH_PENDING'; this.message = '尚未结束，请联网后重试：' + (error as Error).message; }
    this.notify();
  }
  setVolume(value: number): void { this.voice.volume = value; this.api.store.volume = value; void this.api.save().catch(() => {}); }
  rebind(): void {
    if (this.api.store.sessionId || this.state === 'BUSY' || this.sending) return;
    this.stopVoice(); this.api.store.token = ''; this.api.store.continueFrom = ''; this.api.store.startId = ''; this.state = 'PAIR'; this.message = ''; void this.api.save(); this.notify();
  }
  async resetBinding(): Promise<void> {
    if (this.sending || this.syncing || ['BUSY', 'FINISHING'].includes(this.state)) return;
    this.stopVoice(); this.heart.stop(); this.motion.stop();
    const origin = this.api.store.origin;
    this.api.store = new WatchStore(); this.api.store.origin = origin;
    await this.api.save(); this.state = 'PAIR'; this.message = '请在手机解除旧设备绑定';
    this.heartText = '心率未开启'; this.syncText = ''; this.transcript = ''; this.notify();
  }
  private setForeground(active: boolean): void {
    this.foreground = active; this.voice.setForeground(active);
    if (!active) { this.stopVoice(); this.heart.stop(); this.motion.stop(); this.heartText = '采集已暂停'; }
    if (!['PAIR', 'FINISH_PENDING', 'FINISHING', 'LOADING'].includes(this.state)) this.state = this.sending ? 'WAITING' : 'IDLE';
    this.notify();
  }
  dispose(): void {
    this.disposed = true; this.foreground = false; this.stopVoice(); this.heart.stop(); this.motion.stop(); this.voice.dispose();
    Runtime.onState = undefined;
    if (this.timer !== -1) clearInterval(this.timer);
    this.notify = () => {};
  }
}
