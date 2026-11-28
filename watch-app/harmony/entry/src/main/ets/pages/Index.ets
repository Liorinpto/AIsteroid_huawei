import { WatchController } from '../services/WatchController';

@Entry
@Component
struct Index {
  @State private state: string = 'LOADING';
  @State private message: string = '';
  @State private heart: string = '心率未开启';
  @State private activity: string = '';
  @State private sync: string = '';
  @State private code: string = '';
  @State private origin: string = '';
  @State private transcript: string = '';
  @State private session: boolean = false;
  @State private volume: number = 70;
  private controller: WatchController = new WatchController(() => this.update());
  aboutToAppear(): void { void this.controller.init().then(() => { this.origin = this.controller.api.store.origin; this.volume = this.controller.api.store.volume * 100; }); }
  aboutToDisappear(): void { this.controller.dispose(); }
  private update(): void {
    this.state = this.controller.state; this.message = this.controller.message;
    this.activity = this.controller.activityText;
    this.heart = this.controller.heartText; this.sync = this.controller.syncText;
    this.code = this.controller.api.store.code; this.transcript = this.controller.transcript;
    this.session = !!this.controller.api.store.sessionId;
  }
  build() {
    Scroll() {
      Column({ space: 10 }) {
        Text('小星陪你聊').fontSize(20).fontColor('#FFFFFF').fontWeight(FontWeight.Bold)
        if (this.state === 'PAIR' || (!this.controller.api.store.token && this.state === 'BUSY')) {
          TextInput({ text: this.origin, placeholder: 'https://服务器' }).height(44).onChange((value: string) => { this.origin = value; })
          Button('生成绑定码').height(48).width('100%').enabled(this.state !== 'BUSY').onClick(() => { void this.controller.pair(this.origin); })
          if (this.code) {
            Text(this.code).fontSize(28).fontColor('#6EE7C8').fontWeight(FontWeight.Bold)
            Button('手机已确认').height(48).width('100%').enabled(this.state !== 'BUSY').onClick(() => { void this.controller.checkPairing(); })
          }
        } else {
          Text(this.heart).fontSize(14).fontColor('#6EE7C8')
          Text(this.activity).fontSize(14).fontColor('#B7C4D5')
          if (this.state === 'RECORDING') {
            Text('正在听你说…').fontSize(18).fontColor('#FFFFFF')
            Button('说好了').height(56).width('100%').onClick(() => this.controller.finishRecording())
            Button('重新说').height(48).width('100%').onClick(() => { void this.controller.stopReply().then(() => this.controller.begin()); })
          } else if (this.state === 'WAITING' || this.state === 'SPEAKING') {
            Button('停止回复').height(56).width('100%').onClick(() => { void this.controller.stopReply(); })
          } else if (this.state === 'FINISH_PENDING') {
            Button('重试保存并结束').height(56).width('100%').onClick(() => { void this.controller.finish(); })
          } else {
            Button(this.controller.api.store.pending ? '重试这句话' : '开始说话').height(56).width('100%')
              .enabled(this.state === 'IDLE' || this.state === 'ERROR').onClick(() => { void this.controller.begin(); })
          }
          if (this.state === 'ERROR' && this.controller.api.store.pending) {
            Button('取消这句话').height(48).onClick(() => { void this.controller.stopReply(); })
          }
          if (this.session && this.state !== 'FINISH_PENDING') {
            Button('结束会话').height(48).width('100%').backgroundColor('#333F50')
              .enabled(this.state !== 'FINISHING' && this.state !== 'BUSY').onClick(() => { void this.controller.finish(); })
          }
          Text('音量').fontColor('#B7C4D5').fontSize(14)
          Slider({ value: this.volume, min: 0, max: 100, step: 10 }).width('100%')
            .onChange((value: number) => { this.volume = value; this.controller.setVolume(value / 100); })
        }
        if (this.message) { Text(this.message).fontSize(16).fontColor('#FFFFFF').width('100%') }
        if (this.transcript) { Text('我：' + this.transcript).fontSize(14).fontColor('#B7C4D5').width('100%') }
        if (this.sync) { Text(this.sync).fontSize(12).fontColor('#B7C4D5') }
        if (!this.session && this.state === 'IDLE') {
          Button('接着上次话题').height(48).onClick(() => { void this.controller.continueLatest(); })
          Button('重新绑定').height(44).backgroundColor('#333F50').onClick(() => this.controller.rebind())
        }
        if (this.state === 'ERROR' || this.state === 'FINISH_PENDING') {
          Button('重置绑定').height(44).backgroundColor('#333F50').onClick(() => {
            AlertDialog.show({ title: '清除本机待同步记录？',
              message: '未上传的心率与语音文字将丢失。已上传记录仍在手机，请在手机解除旧设备绑定。',
              primaryButton: { value: '取消', action: () => {} },
              secondaryButton: { value: '清除并重新绑定', action: () => { void this.controller.resetBinding(); } } });
          })
        }
      }.width('72%').padding({ top: 40, bottom: 44 })
    }.width('100%').height('100%').backgroundColor('#101923').scrollBar(BarState.Off)
  }
}
