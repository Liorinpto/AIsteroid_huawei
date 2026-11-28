import { webview } from '@kit.ArkWeb';
import { url } from '@kit.ArkTS';
import { NativeBridge } from '../bridge/NativeBridge';
import { Runtime } from '../bridge/Runtime';

class BackButtonEvent {}

const ORIGIN: string = 'https://aisteriod.local';

@Entry
@Component
struct Index {
  private controller: webview.WebviewController = new webview.WebviewController();
  private bridge: NativeBridge = new NativeBridge(this.controller);

  aboutToAppear(): void { Runtime.onState = (active: boolean) => this.bridge.state(active); }
  aboutToDisappear(): void { Runtime.onState = undefined; this.bridge.dispose(); }
  onBackPress(): boolean { this.bridge.event('backButton', new BackButtonEvent()); return true; }

  private resource(address: string): WebResourceResponse {
    const response = new WebResourceResponse();
    try {
      const location = new url.URL(address);
      if (location.origin !== ORIGIN) throw new Error('Remote resource blocked');
      let file = decodeURIComponent(location.pathname).replace(/^\//, '');
      if (!file) file = 'index.html';
      if (file.includes('..') || file.includes('\\') || file.includes('\0')) throw new Error('Invalid path');
      const data = Runtime.context?.resourceManager.getRawFileContentSync('web/' + file);
      if (!data) throw new Error('Resource unavailable');
      let mime = 'application/octet-stream';
      if (file.endsWith('.html')) mime = 'text/html';
      else if (file.endsWith('.js')) mime = 'application/javascript';
      else if (file.endsWith('.css')) mime = 'text/css';
      else if (file.endsWith('.svg')) mime = 'image/svg+xml';
      else if (file.endsWith('.png')) mime = 'image/png';
      else if (file.endsWith('.jpg') || file.endsWith('.jpeg')) mime = 'image/jpeg';
      else if (file.endsWith('.json')) mime = 'application/json';
      else if (file.endsWith('.txt')) mime = 'text/plain';
      else if (file.endsWith('.woff2')) mime = 'font/woff2';
      response.setResponseData(data.buffer);
      response.setResponseMimeType(mime);
      response.setResponseEncoding('utf-8');
      response.setResponseCode(200);
      response.setReasonMessage('OK');
      response.setResponseHeader([
        { headerKey: 'Cache-Control', headerValue: 'no-store' },
        { headerKey: 'Content-Security-Policy', headerValue: "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'none'" },
      ]);
    } catch (_) {
      response.setResponseData('Local resource unavailable');
      response.setResponseMimeType('text/plain');
      response.setResponseEncoding('utf-8');
      response.setResponseCode(404);
      response.setReasonMessage('Not Found');
    }
    return response;
  }
  build() {
    Column() {
      Web({ src: ORIGIN + '/index.html', controller: this.controller })
        .width('100%').height('100%')
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .fileAccess(false)
        .multiWindowAccess(false)
        .mixedMode(MixedMode.None)
        .javaScriptProxy({ object: this.bridge, name: 'AisteriodNative', methodList: ['postMessage'], controller: this.controller })
        .onLoadIntercept((event) => {
          if (!event) return true;
          const address = event.data.getRequestUrl();
          return !(address === ORIGIN + '/' || address.startsWith(ORIGIN + '/index.html'));
        })
        .onInterceptRequest((event) => this.resource(event?.request.getRequestUrl() || ''))
    }.width('100%').height('100%').backgroundColor('#f3f7ff')
  }
}
