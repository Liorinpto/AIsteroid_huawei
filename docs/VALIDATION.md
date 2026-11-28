# 鸿蒙迁移验证记录

## 首次 DevEco 原生编译（2026-10-23）

- 已安装 DevEco Studio 26.0.0，内置 SDK API 26，Hvigor / hvigor-ohos-plugin 6.26.8。
- 按华为官方文档创建此前不存在的用户级 `.npmrc`，配置华为云 npm 源和 `@ohos` 专用源；依赖下载成功。
- 三端 Hvigor 依赖更新为 6.26.8，移除显式 compileSdkVersion，使用 IDE 自带 SDK 编译；compatibleSdkVersion/targetSdkVersion 仍保留原值，不能据此推断旧设备兼容。
- 修复手机工程的 NetConnection 注册/注销回调签名、返回事件对象类型、语音异常抛出类型；共享修复同步至对应工程。
- **患者端 ArkTS 编译与 assembleHap 成功**，仍有异常处理提示和未配置签名警告。产物 `output/AIsteroid-patient-debug-unsigned.hap`，原始产物位于患者工程 `entry/build/default/outputs/default`。此包为原生 debug 构建，内置网页沿用此前 release HTTPS 资源。
- 客户端 30 项测试和三端结构检查通过。医生端、手表端尚未进行本轮 SDK 编译；患者端尚未签名、安装或真机运行。
- 日志：`output/studio-patient-build.log`、`output/studio-client-tests.log`。下方 2026-10-22 的“未编译/无 HAP”描述是当时状态，患者端现以上述结果为准。

日期：2026-10-22。目标目录：`D:\AIsteroid_hw`。

## 多指标与陪伴优化增量验证（2026-10-22）

- 完整实现与官方数据能力边界见 [WATCH_CAPABILITIES.md](WATCH_CAPABILITIES.md)。首批目标 WATCH 6、WATCH 6 Pro，尚无已兼容设备声明。
- 后端 **49 项通过**：新增活动指标单位/数值/采集段/时间校验、去重、跨账号/跨设备隔离、跨设备话题接续、记忆开关与清除、取消先于请求的情况，以及真实服务流程中的延迟模型响应取消竞态。模型响应使用测试替身，不消费真实服务。
- Node 客户端 **30 项通过**：增加实际 MotionService 源码的计步基线、计数回退分段、停止后的回调丢弃，以及手机恢复会话时排除手表会话。仍是硬件边界模拟，不是 ArkTS 编译。
- 双端 ESLint、Vite 构建与三端结构检查通过；最终交付 rawfile 使用 release HTTPS 模式。
- 临时 SQLite + Express + Chrome 联调通过：绑定、多指标上传后的手机展示、统一时间线、保存偏好、原有双端身份/训练/难度同步流程、320/390px 无页面横向溢出。
- 手机体征和陪伴记录截图在 `docs/screenshots/patient-watch.png`、`patient-companion.png`；均为测试数据。医生详情复用相同观测格式，并在服务端医患关系鉴权后读取。
- 新增迁移仅在临时测试数据库执行，未修改现有部署数据库。未安装 SDK、签名、生成 HAP，也未接入 Health Service Kit；健康云数据类型只作为接入目录，当前不采集血氧、体温、HRV、压力、睡眠或 ECG。

日志：`output/optimization-server-tests.log`、`optimization-client-tests.log`、`optimization-lint.log`、`optimization-browser-tests.log`、`optimization-release-build.log`。

## 手表 V1 增量验证（2026-10-22）

- 新增独立 `watch-app/harmony` 原生 ArkUI 工程，采用手表 HTTPS 直连；完整范围、接口、部署和逐项真机验收见 [手表说明](../watch-app/README.md)。
- Node 客户端测试总数为 **28 项，通过**。新增测试加载实际手表控制器/传感器适配源码的 TypeScript 子集，并模拟硬件边界，覆盖后台权限回调、迟到识别、停止回复、稳定请求 ID、断网保留样本、先同步再结束、佩戴状态、无效读数和授权拒绝。这不是 ArkTS 编译，也不是硬件测试。
- 后端 **45 项回归通过**，使用临时 SQLite 和 deterministic AI；包括绑定确认、过期/撤销、跨患者及跨设备访问拒绝、重复会话/样本/对话去重、样本时间和有效性校验、缺心率仍可聊天、共享记忆、AI 失败重试。
- 两端 ESLint、Vite 正式构建及三端工程结构检查通过；`output/web-resources.json` 为 `release`，患者页面已同步至原生 rawfile。
- 真实 Express + 临时 SQLite + 无头 Chrome 回归通过，新增手机绑定确认、设备列表、对话及有效/缺失心率展示；原双端流程仍通过，320/390px 无横向溢出。
- 已目视检查 [手机手表记录页截图](screenshots/patient-watch.png)。截图来自模拟 AI/体征测试数据，不能作为真实手表测量证明。
- 修复了随附后端迁移遗留的三处模块引用（seed 的两个数据文件、speechStreamService 的固定语音文本），使本目录后端可独立运行测试。网络下载依赖失败后复制本机原项目的相同依赖，再重新生成本目录 Prisma Client；未读取或修改原项目数据库。
- 本地回环接口在沙箱内报 EACCES；经执行权限审核允许在沙箱外运行临时测试库/浏览器后通过。不是业务接口错误。
- **手表尚未进行 DevEco/Hvigor/ArkTS 编译、签名、HAP 安装或真机验证。** 当前没有任何已兼容型号声明。Core Speech Kit 在目标表上的可用性、真实传感器质量/频率、系统权限、圆屏与表冠体验、耗电均待测。

测试日志：`output/watch-client-tests.log`、`output/watch-server-tests.log`、`output/watch-browser-tests.log`、`output/watch-release-build.log`。

## 已完成的验证

- 两端 React 源码 ESLint 检查通过。
- 21 项 Node 测试通过：桥接响应关联、超时和取消、迟到回调丢弃、二进制音频/中文 JSON、HTTP 状态、HTTPS 策略、两端身份隔离、注册身份固定，以及语音状态机。
- 两端 Vite 调试资源构建通过并同步到鸿蒙 rawfile；交付目录保留正式 HTTPS 资源，局域网测试需重新运行 `npm run build:debug`。
- 真实 Express API + 临时 SQLite + Chrome 双端联调通过：登录、注册、错误身份拒绝与会话撤销、受保护路由、四项训练、AI 对话、医生工作台、患者管理、记录查看、难度设置。
- 医生将关联患者的表情训练改为 4 级后，患者进入训练显示 6 个选项。
- 同一联调再次通过浏览器模拟的鸿蒙原生桥执行；HTTP 桥、退出会话、前后台事件和返回键/关闭退出弹窗通过。
- 320px 和 390px 横向布局检查通过，联调未捕获浏览器异常。首页、医生工作台及同步难度后的患者训练截图已检查，位于 `docs/screenshots`。
- 工程描述文件可解析，两个 bundleName 独立；医生端无麦克风权限；源码无 Capacitor 导入；打包 HTML 的本地入口资源存在。

## 未完成，不能据此声称可安装

- 未运行 Hvigor / ArkTS 编译，尚无 HAP 产物。
- 未验证 HarmonyOS SDK API/ArkTS 严格类型检查是否全部通过。工程需要在安装 SDK 后进行首次编译并按编译器诊断修正。
- 未配置调试/发布签名、设备授权或 AppGallery 发布。
- 未在鸿蒙真机验证 ArkWeb 资源拦截、原生 NetworkKit 会话持久化、Core Speech Kit 中文识别/TTS、系统权限弹窗、键盘、安全区及真实前后台行为。
- 浏览器模拟桥只验证页面使用的协议，不执行 `.ets` 原生代码；语音响应为模拟，AI 为测试后端，不消耗真实模型服务。

## 环境限制

检查未找到 DevEco Studio、Hvigor、OHPM 或 HarmonyOS SDK；用户确认尚未安装 DevEco Studio。环境诊断脚本会明确提示缺失，HAP 构建脚本也会在工具缺失时停止。

最初沙箱内 Chrome 无法启动，获准在沙箱外使用独立临时浏览器目录后完成两轮联调。测试数据库为每次新建的临时数据库，不是原项目的账号库。

## 原项目边界

原安卓项目业务源码保持不变。新项目未复制 Android 工程、APK、Gradle/JDK/SDK 缓存、真实 `.env`、账号数据库或签名凭据。后端源码继续使用原有接口和医患授权规则；可连接现有后端，也可自行部署随附源码。
