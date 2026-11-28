import { http } from '@kit.NetworkKit';
import { preferences } from '@kit.ArkData';
import { util } from '@kit.ArkTS';
import { Runtime } from '../bridge/Runtime';

export interface HeartSample {
  clientSampleId: string;
  measuredAt: string;
  status: string;
  bpm: number | null;
  wearState: string;
  activity: string;
}
export interface MetricSample { clientSampleId: string; measuredAt: string; metric: string; value: number | null; unit: string; status: string; source: string; segmentId: string; }
export interface PendingTurn { clientRequestId: string; userText: string; }
export class WatchStore {
  origin: string = '';
  token: string = '';
  secret: string = '';
  code: string = '';
  sessionId: string = '';
  startId: string = '';
  continueFrom: string = '';
  finishing: boolean = false;
  samples: HeartSample[] = [];
  metrics: MetricSample[] = [];
  pending: PendingTurn | null = null;
  volume: number = 0.7;
}
export interface RecentTopic { id: string; topic: string; }
export interface RecentReply { sessions: RecentTopic[]; }
export interface PairingReply { code: string; secret: string; expiresAt: string; }
export interface PollReply { status: string; token?: string; }
export interface SessionReply { session: SessionIdentity; }
export interface SessionIdentity { id: string; status: string; }
export interface InteractionReply { interaction: Reply; }
export interface Reply { reply: string; }
interface ApiErrorBody { error?: ApiError; }
interface ApiError { message: string; }

export class WatchApi {
  store: WatchStore = new WatchStore();
  private prefs: preferences.Preferences | undefined = undefined;
  private writes: Promise<void> = Promise.resolve();
  async init(): Promise<void> {
    if (!Runtime.context) throw new Error('应用尚未就绪');
    this.prefs = await preferences.getPreferences(Runtime.context, { name: 'watch-v1' });
    const saved = await this.prefs.get('state', '');
    if (saved) this.store = JSON.parse(saved as string) as WatchStore;
    if (!this.store.metrics) this.store.metrics = [];
  }
  save(): Promise<void> {
    const snapshot = JSON.stringify(this.store);
    this.writes = this.writes.catch(() => {}).then(async () => {
      await this.prefs?.put('state', snapshot);
      await this.prefs?.flush();
    });
    return this.writes;
  }
  id(): string { return util.generateRandomUUID(true); }
  async post<T>(path: string, body: Object): Promise<T> {
    if (!/^https:\/\/[^\s/?#@]+(?::\d+)?$/.test(this.store.origin)) throw new Error('请设置 HTTPS 服务器地址，不含路径');
    const request = http.createHttp();
    try {
      const result = await request.request(this.store.origin + '/api/watch' + path, {
        method: http.RequestMethod.POST,
        header: { 'Content-Type': 'application/json', 'Authorization': this.store.token ? 'Bearer ' + this.store.token : '' },
        extraData: JSON.stringify(body), connectTimeout: 15000, readTimeout: 60000,
        expectDataType: http.HttpDataType.STRING,
      });
      const data = JSON.parse(result.result as string) as ApiErrorBody;
      if (result.responseCode < 200 || result.responseCode >= 300) throw new Error(data.error?.message || '请求失败，请重试');
      return data as T;
    } finally { request.destroy(); }
  }
}
