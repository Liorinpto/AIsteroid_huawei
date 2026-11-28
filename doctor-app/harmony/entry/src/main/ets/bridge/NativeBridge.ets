import { webview } from '@kit.ArkWeb';
import { http, connection } from '@kit.NetworkKit';
import { preferences } from '@kit.ArkData';
import { util, url } from '@kit.ArkTS';
import { Runtime } from './Runtime';
import { VoiceService } from './VoiceService';
import { ALLOW_LOCAL_HTTP } from './BuildConfig';

class EmptyResult {}

interface Params {
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeout?: number;
  id?: string;
  text?: string;
}
interface Request { id: string; method: string; params: Params; }
interface HttpResult { status: number; headers: Record<string, string>; body: string; }
interface NetworkStatus { connected: boolean; }
interface State { isActive: boolean; }
interface Reply { id?: string; data?: Object; error?: string; code?: string; event?: string; }

export class NativeBridge {
  private controller: webview.WebviewController;
  private prefs: Promise<preferences.Preferences>;
  private requests: Map<string, http.HttpRequest> = new Map();
  private epoch: number = 0;
  private pendingHttp: Set<string> = new Set();
  private cancelled: Set<string> = new Set();
  private sessionQueue: Promise<void> = Promise.resolve();
  private closed: boolean = false;
  private network: connection.NetConnection = connection.createNetConnection();
  private voice: VoiceService;

  constructor(controller: webview.WebviewController) {
    this.controller = controller;
    const context = Runtime.context;
    if (!context) throw new Error('Ability context unavailable');
    this.prefs = preferences.getPreferences(context, { name: 'native_sessions' });
    this.voice = new VoiceService((event: string, data: Object) => this.event(event, data));
    this.network.on('netAvailable', () => this.refreshNetwork());
    this.network.on('netLost', () => this.refreshNetwork());
    this.network.register(() => {});
  }

  private send(reply: Reply): void {
    if (this.closed) return;
    // JSON serialization prevents a text/AI reply from becoming executable source.
    this.controller.runJavaScript(`window.__aisteriodReceive && window.__aisteriodReceive(${JSON.stringify(reply)})`).catch(() => {});
  }
  event(event: string, data: Object): void { this.send({ event: event, data: data }); }
  private refreshNetwork(): void {
    connection.hasDefaultNet().then((connected: boolean) => {
      const status: NetworkStatus = { connected: connected };
      this.event('networkStatusChange', status);
    }).catch(() => {});
  }
  state(active: boolean): void {
    this.voice.setForeground(active);
    const state: State = { isActive: active };
    this.event('appStateChange', state);
    if (active) this.refreshNetwork();
  }
  postMessage(serialized: string): void {
    if (this.closed || serialized.length > 2000000) return;
    let request: Request;
    try { request = JSON.parse(serialized) as Request; } catch (_) { return; }
    if (!request.id || !request.method || !request.params) return;
    if (request.method === 'http') this.pendingHttp.add(request.id);
    this.dispatch(request).then((data: Object) => this.send({ id: request.id, data: data }))
      .catch((error: Error) => this.send({ id: request.id, error: error.message || '原生服务暂不可用' }))
      .finally(() => { this.pendingHttp.delete(request.id); this.cancelled.delete(request.id); });
  }
  private async dispatch(request: Request): Promise<Object> {
    const p = request.params;
    switch (request.method) {
      case 'http': return this.fetch(request.id, p);
      case 'cancel':
        if (this.pendingHttp.has(p.id || '')) this.cancelled.add(p.id || '');
        this.requests.get(p.id || '')?.destroy();
        this.requests.delete(p.id || '');
        this.voice.cancelRequest(p.id || '');
        return new EmptyResult();
      case 'clearCookies': {
        // Invalidate in-flight login replies before clearing durable sessions.
        this.epoch++;
        this.requests.forEach((task: http.HttpRequest) => task.destroy());
        this.requests.clear();
        this.sessionQueue = this.sessionQueue.catch(() => {}).then(async () => {
          const prefs = await this.prefs;
          await prefs.clear();
          await prefs.flush();
        });
        await this.sessionQueue;
        return new EmptyResult();
      }
      case 'networkStatus': {
        const status: NetworkStatus = { connected: await connection.hasDefaultNet() };
        return status;
      }
      case 'exit': this.voice.pause(); await Runtime.context?.terminateSelf(); return new EmptyResult();
      case 'voiceStart': await this.voice.start(p.id || '', request.id); return new EmptyResult();
      case 'voiceStop': this.voice.stop(p.id || ''); return new EmptyResult();
      case 'voiceAbort': this.voice.abort(p.id || ''); return new EmptyResult();
      case 'speak': await this.voice.speak(p.text || '', request.id); return new EmptyResult();
      case 'stopSpeech': this.voice.stopSpeech(); return new EmptyResult();
      default: throw new Error('不支持的原生操作');
    }
  }
  private validate(input: string): url.URL {
    const parsed = new url.URL(input);
    if (parsed.username || parsed.password || parsed.hash || !parsed.pathname.startsWith('/api/')) {
      throw new Error('无效的服务器接口');
    }
    const host = parsed.hostname;
    const parts = host.split('.').map((part: string) => Number(part));
    const ipv4 = /^\d+\.\d+\.\d+\.\d+$/.test(host) && parts.every((part: number) => part >= 0 && part <= 255);
    const privateIp = ipv4 && (parts[0] === 127 || parts[0] === 10 || (parts[0] === 192 && parts[1] === 168) || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31));
    if (parsed.protocol !== 'https:' && !(ALLOW_LOCAL_HTTP && parsed.protocol === 'http:' && (privateIp || host === 'localhost' || host === '[::1]'))) {
      throw new Error('正式版仅支持 HTTPS，调试版 HTTP 仅允许局域网');
    }
    return parsed;
  }
  private async fetch(id: string, p: Params): Promise<HttpResult> {
    const parsed = this.validate(p.url || '');
    const method = p.method || 'GET';
    if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) throw new Error('不支持的请求方法');
    const version = this.epoch;
    const prefs = await this.prefs;
    if (version !== this.epoch || this.closed) throw new Error('会话已失效');
    const key = encodeURIComponent(parsed.origin);
    await this.sessionQueue;
    const cookie = await prefs.get(key, '') as string;
    if (this.cancelled.has(id) || version !== this.epoch || this.closed) throw new Error('请求已取消');
    const headers: Record<string, string> = { 'Accept': 'application/json' };
    const incoming: Record<string, string> = p.headers || {};
    // Never accept cookies or arbitrary authorization headers from page scripts.
    Object.keys(incoming).forEach((name: string) => {
      if (['content-type', 'accept'].includes(name.toLowerCase())) headers[name] = incoming[name];
    });
    if (cookie) headers['Cookie'] = cookie;
    const task = http.createHttp();
    this.requests.set(id, task);
    try {
      const options: http.HttpRequestOptions = {
        method: method as http.RequestMethod, header: headers,
        expectDataType: http.HttpDataType.ARRAY_BUFFER, usingCache: false,
        connectTimeout: 15000, readTimeout: Math.min(180000, Math.max(1000, p.timeout || 30000)),
      };
      if (p.body) options.extraData = p.body;
      const result = await task.request(parsed.toString(), options);
      if (version !== this.epoch || this.closed) throw new Error('会话已失效');
      if (result.responseCode >= 300 && result.responseCode < 400) throw new Error('服务器接口不能重定向，请填写最终地址');
      // Preserve only this backend's opaque session. It is never returned to the Web.
      const match = result.cookies?.match(/(?:^|[\s,;])((?:__Host-)?aisteriod_session)=([^;\s,]*)/);
      if (match) {
        const cookieName = match[1];
        const cookieValue = match[2];
        this.sessionQueue = this.sessionQueue.catch(() => {}).then(async () => {
          if (version !== this.epoch || this.closed || this.cancelled.has(id)) return;
          if (cookieValue) await prefs.put(key, `${cookieName}=${cookieValue}`);
          else await prefs.delete(key);
          await prefs.flush();
        });
        await this.sessionQueue;
      }
      const rawHeaders = result.header as Record<string, string>;
      const safeHeaders: Record<string, string> = {};
      Object.keys(rawHeaders).forEach((name: string) => {
        if (['content-type', 'cache-control'].includes(name.toLowerCase())) safeHeaders[name] = String(rawHeaders[name]);
      });
      const resultBody = result.result;
      const bytes = resultBody instanceof ArrayBuffer ? new Uint8Array(resultBody)
        : new util.TextEncoder().encodeInto(String(resultBody));
      return { status: result.responseCode, headers: safeHeaders, body: new util.Base64Helper().encodeToStringSync(bytes) };
    } finally { task.destroy(); this.requests.delete(id); }
  }
  dispose(): void {
    this.closed = true;
    this.epoch++;
    this.voice.dispose();
    this.requests.forEach((task: http.HttpRequest) => task.destroy());
    this.requests.clear();
    this.network.unregister(() => {});
  }
}
