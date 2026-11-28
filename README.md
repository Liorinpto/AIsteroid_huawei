# 星语相伴 · HarmonyOS NEXT 双端工程

已新增 [AIsteroid 手表端 V1 源码与联调说明](watch-app/README.md)：原生圆屏 App、手机确认绑定、多轮语音、聊天期间心率采集与手机记录。**手表 HAP 编译、签名和真机验收尚未完成**；源码工程位于 `watch-app/harmony`，构建命令 `npm run hap:watch`。

从 `D:\AIsteriod-App` 的安卓双端独立迁移，目标为华为 HarmonyOS NEXT / 鸿蒙 5、6，版本 0.3.0。

**当前交付为源码工程和已构建的页面资源，尚未生成或验证 HAP。** 本机未安装 DevEco Studio / HarmonyOS SDK；ArkTS 编译、签名、真机语音和系统行为需要在工具链安装后验证。详见 [验证记录](docs/VALIDATION.md)。

## 工程结构

| 目录 | 内容 | 鸿蒙 bundleName |
| --- | --- | --- |
| `patient-app` | 患者页面、训练游戏、AI 对话及语音适配 | `com.aisteriod.hw.patient` |
| `doctor-app` | 医生工作台、患者管理、难度与记录 | `com.aisteriod.hw.doctor` |
| `patient-app/harmony` | 患者端 DevEco Stage 模型工程 | 独立 HAP |
| `doctor-app/harmony` | 医生端 DevEco Stage 模型工程 | 独立 HAP |
| `server` | 共用后端源码，不含账号数据库或密钥 | 不打包进 HAP |
| `shared` | 后端共用训练规则 | — |

实现方式是 **ArkUI/ArkWeb 鸿蒙原生容器 + 本地 React 页面 + ArkTS 原生服务**。页面随 HAP 打包，不依赖在线网页；UI 沿用原项目，并非全部重写成 ArkUI 控件。安卓的 Capacitor、Java、Gradle 和 APK 不包含在本版本工程中。

## 已迁移内容

- 患者：登录注册、物品命名、物品分类、颜色连线、表情匹配、AI 对话和训练记录上报。
- 医生：登录注册、仪表盘、关联患者、患者资料、四项训练难度、训练记录、对话记录。
- 使用 hash 路由；本地资源由 ArkWeb 拦截加载，禁止远端页面接管原生桥。
- HTTP 由 ArkTS NetworkKit 执行；不向页面返回会话 Cookie。会话保存在应用沙箱 Preferences，按后端 origin 隔离；退出及切换服务器会清理会话。
- 原生请求支持取消、超时及迟到结果丢弃，不自动重试训练写入。
- 患者接入 Core Speech Kit 中文识别与本地播报；云端音频保留。医生端不申请麦克风权限。
- 接入系统返回事件、网络状态及前后台事件；切入后台停止录音和播报。

## 页面开发和检查

Node.js 22.12+，PowerShell：

```powershell
cd D:\AIsteroid_hw
npm --prefix patient-app ci
npm --prefix doctor-app ci
npm run dev:patient
# 另一终端：npm run dev:doctor
```

两个预览端口为 5173、5174，默认 `/api` 代理到 3001。浏览器预览只用于页面与业务调试，不代表鸿蒙设备验证。

```powershell
npm run lint
npm test
npm run build
node scripts/verify-project.mjs
```

`npm run build` 构建 HTTPS 正式资源并自动同步到两端 `harmony/entry/src/main/resources/rawfile/web`；每次修改页面后都需重新运行。`output/web-resources.json` 记录同步模式与资源哈希。

## 打开、编译和安装 HAP

1. 安装 [华为 DevEco Studio](https://developer.huawei.com/consumer/cn/deveco-studio/)，并在 SDK 管理器安装支持本工程的 HarmonyOS SDK。工程当前按 **API 12 / 5.0.0(12)** 配置，Hvigor 配置版本为 5.0.0；如 IDE 提示迁移工程版本，按已安装 SDK 完成同步后重新编译验证。
2. 分别打开 `D:\AIsteroid_hw\patient-app\harmony` 和 `D:\AIsteroid_hw\doctor-app\harmony`，等待依赖同步完成。
3. 在工程的 Signing Configs 中登录华为开发者账号并为各自 bundleName 配置调试签名和测试设备。签名凭据由本人配置，本项目不包含证书。
4. 连接已启用开发者模式及 USB 调试的鸿蒙真机，在 IDE 中分别 Run；也可执行 Build Hap(s)。
5. 在真机验证登录恢复、四项游戏、医患难度同步、中文语音、权限拒绝、返回键、后台停止录音及网络中断。

命令行辅助构建（先完成 IDE 的 SDK、依赖及签名配置）：

```powershell
cd D:\AIsteroid_hw
$env:DEVECO_HOME='C:\实际路径\DevEco Studio'
npm run harmony:doctor
npm run hap:patient
npm run hap:doctor
# 正式资源与 release 构建：
npm run hap:patient -- release
npm run hap:doctor -- release
```

成功后脚本将 Hvigor 生成的 HAP 及 SHA-256 复制到根目录 `output`。没有工具链时脚本明确报错，不生成假 HAP。未签名包不可直接作为可安装包使用。

## 后端连接

两端连接同一后端，可继续使用安卓版本已有服务。后端数据不会因换客户端而迁移或复制。首次打开在连接设置输入后端地址；正式资源只接受 HTTPS。

局域网开发可先运行 `npm run build:debug`，再在 IDE 编译 **debug** HAP。调试版仅允许本机及私有局域网 HTTP；手机应填写电脑可达的局域网 IP，不能使用安卓模拟器专属地址。发布前必须重新运行 `npm run build` 或通过上述 release 命令构建，以同时更新页面和原生网络策略。

随附后端启动方法见 [后端说明](server/README.md)；AI 密钥只配置在后端。原项目的内部版注册与医患关联规则保持一致，没有新增医生审核或患者确认流程。

## 回归测试

双端联调使用临时 SQLite 数据库和模拟 AI，不修改已有数据库。需先安装后端依赖并生成 Prisma Client：

```powershell
npm --prefix server ci
npm --prefix server run db:generate
npm run build:debug
npm run test:split
# 同一业务链路经过浏览器模拟的鸿蒙桥，仍不等于原生测试：
$env:HARMONY_BRIDGE_MOCK='1'
npm run test:split
Remove-Item Env:HARMONY_BRIDGE_MOCK
# 交付/发布前恢复正式资源：
npm run build
```

默认使用本机 Chrome，可通过 `CHROME_PATH` 指定路径。`AISTERIOD_SERVER_ROOT` 可指向已安装依赖的后端源码。

## 接口参考

- [ArkWeb 本地页面加载](https://developer.huawei.com/consumer/cn/doc/harmonyos-guides/web-page-loading)
- [OpenHarmony Web JSBridge 通信说明](https://github.com/openharmony/docs/blob/master/en/application-dev/faqs/faqs-arkui-web.md)
- [NetworkKit HTTP API](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/js-apis-http)
- [Core Speech Kit 语音识别](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/hms-ai-speechrecognizer)
- [Core Speech Kit 文本转语音](https://developer.huawei.com/consumer/cn/doc/harmonyos-references/hms-ai-texttospeech)
