# AIsteroid 手表端 V1

新增独立 ArkUI Stage 工程 `harmony`，bundleName 为 `com.aisteriod.hw.watch`，设备目标为 `wearable`。采用手表直接 HTTPS 联网，手机负责确认绑定；不是手机页面投屏，也不是 Lite Wearable 安装包。

当前交付为源码与业务回归测试，**没有通过 SDK 编译、签名或真机验收，未生成 HAP，不宣称任何具体型号已兼容**。工程沿用现有 API 12 / Hvigor 5.0 配置作为起点，需在支持目标智能穿戴设备的 DevEco SDK 中同步、迁移并编译；不能根据配置版本推断设备兼容性。

本轮优化与官方多指标能力矩阵见 [能力说明](../docs/WATCH_CAPABILITIES.md)。首批按 WATCH 6 / WATCH 6 Pro 验证，尚未开通 Health Service Kit。

## 实现范围

| 部分 | 当前实现 |
| --- | --- |
| 账号 | 手表生成 8 位绑定码，手机患者登录后确认；10 分钟过期；设备凭证仅能操作本设备的会话；手机可撤销 |
| 界面 | 原生深色圆屏安全区域、48–56 vp 主按钮、少量状态文字、音量滑块、可滚动回复 |
| 语音 | 复用 Core Speech Kit 中文 ASR/TTS；点击说话、说好了、重新说、停止回复、结束会话；不保存原始录音 |
| 会话 | 复用后端 AI、患者账号及持久化会话；请求 ID 保持稳定，失败可重试；迟到结果不触发播报 |
| 记忆 | 手机与手表共用最近一次**已结束且记忆生成成功**的患者会话摘要；尚未结束的手机会话不自动合并 |
| 心率 | 用户授权后订阅 HEART_RATE；可用时订阅 WEAR_DETECTION；记录接收时的 UTC 时间、有效性与佩戴状态 |
| 缺失 | 区分 VALID / NOT_WORN / NO_READING / PERMISSION_DENIED / UNSUPPORTED；缺失 bpm 为 null；无佩戴接口记 UNKNOWN，不以无心率推断未佩戴 |
| 同步 | 前台约每 15 秒上传，最多 50 条一批；样本 ID 去重；本地 Preferences 保存待传队列与会话，结束前先上传 |
| 活动 | 独立佩戴记录与 PEDOMETER 采集段增量，ACTIVITY_MOTION 单独授权；不代表今日步数 |
| 手机 | 患者首页“我的手表”：确认绑定、设备最近联网时间、撤销绑定、最近 30 次对话及带时间的心率表 |

心率采样回调最多约每 5 秒记一条，实际频率由设备决定。有效读数超过 15 秒未更新则显示无读数。每次会话的本地待传队列上限 2000 条，满后暂停采集并提示联网，不静默删除旧样本。切后台、结束会话或销毁页面立即停止录音、播报和传感器订阅；回前台需要主动点击继续。没有后台全天采集、血氧、HRV、ECG、睡眠、历史健康数据或手机中转。

等待 AI 时点击“停止回复”会向服务端取消本轮生成，并阻止迟到结果写入新助手发言；已完成保存的发言保留。取消未确认时显示错误并可重试。播报时停止则立即回到可说话状态。断网结束会保留会话与样本并显示“重试保存并结束”。凭证失效时可显式确认重置本机绑定；重置会丢弃未上传记录，已上传数据保留，旧设备应在手机撤销。

心率只作为 AI 的可选交流背景：后端只读取本次会话最近 30 秒内的最新样本，不把过期读数当作当前值；活动背景另外包含最近 30 秒的计步/佩戴观测；原心率样本的 activity 字段保持 UNKNOWN，不据步数推断静息。提示词明确禁止由心率推断焦虑或做医学诊断。AI 请求不依赖体征上传成功。

## 启动与部署

1. 后端安装依赖并生成客户端：`npm --prefix server ci`、`npm --prefix server run db:generate`。
2. 在实际部署环境配置 `DATABASE_URL` 和原有 AI 服务后，从 `server` 目录运行 `npx prisma migrate deploy`，应用 `20261022000000_add_watch` 与 `20261022010000_companion_optimization` 迁移。先按原有运维方式备份数据库。本次开发只在临时测试库应用过迁移，没有改动部署数据库。
3. 按 `server/README.md` 启动后端，提供可从手机与手表访问、证书有效的 HTTPS origin，例如 `https://api.example.com`。手表地址不包含 `/api`，首版不开放明文 HTTP。
4. 根目录运行 `npm run build`，重新构建患者端 HAP；进入“我的手表”。医生端不用增加手表权限。
5. 用 DevEco 打开 `watch-app/harmony`，同步 SDK/依赖，配置本人开发者账号、独立 bundleName 签名及目标设备。在 IDE Build/Run。配置好 `DEVECO_HOME` 后也可运行 `npm run hap:watch -- release`。此脚本缺工具链时会失败，不生成占位 HAP。
6. 手表输入同一后端 HTTPS origin → 生成绑定码 → 手机输入码并确认 → 手表点击“手机已确认” → 点击开始说话并授予权限。

设备令牌有效期 90 天，服务器只存哈希；令牌和待同步记录保存在手表应用沙箱 Preferences 中，不写日志、不放在 URL。手机列表显示的是最近一次服务端请求时间，**不是蓝牙在线状态**。绑定后需要刷新手机列表，不是实时推送。

## 主要代码

- `harmony/entry/src/main/ets/pages/Index.ets`：原生手表入口。
- `services/WatchController.ets`：录音、等待、播报、结束与前后台控制。
- `services/HeartRateService.ets`：能力查询、授权、心率与佩戴订阅、超时缺失。
- `services/WatchApi.ets`：HTTPS、设备凭证、沙箱待同步记录。
- `../server/src/routes/watch.js`：绑定、设备权限、体征上传、手机查询、会话复用。
- `../patient-app/src/pages/Watch.jsx`：手机绑定与记录页。

## 接口

前缀 `/api/watch`。手机接口使用原有患者 Cookie；设备接口使用 `Authorization: Bearer <token>`，不会把设备令牌当作通用患者登录令牌。

| 方法/路径 | 用途 |
| --- | --- |
| POST `/pairings` `{name}` | 获取 code、secret、expiresAt |
| POST `/pairings/poll` `{secret}` | 等待确认或取得设备令牌；同 secret 重试返回同令牌 |
| POST `/phone/confirm` `{code}` | 当前患者确认；绑定码不可转绑 |
| GET `/phone/devices` | 本患者设备的安全字段 |
| POST `/phone/devices/:id/revoke` | 撤销设备，保留记录 |
| GET `/phone/sessions` | 最近 30 个手表会话 |
| GET `/phone/sessions/:id` | 对话与按时间排序的样本 |
| POST `/phone/sessions/:id/finish` | 手机结束遗留会话 |
| POST `/sessions` `{clientRequestId}` | 幂等创建本设备会话 |
| POST `/sessions/:id/interactions` `{clientRequestId,userText}` | ASR 文本送到同一 AI 与记忆服务 |
| POST `/sessions/:id/samples` `{samples:[...]}` | 1–50 条体征，按会话和样本 ID 去重 |
| POST `/sessions/:id/finish` | 结束并生成共享记忆；失败可重试 |

样本示例（使用实际时间替换）：

```json
{
  "clientSampleId": "uuid",
  "measuredAt": "2026-10-22T08:00:00.000Z",
  "status": "VALID",
  "bpm": 78,
  "wearState": "WORN",
  "activity": "UNKNOWN"
}
```

无读数必须使用 `bpm:null`；`NOT_WORN` 必须与相同佩戴状态对应。采集时间必须位于会话期间，不允许超前服务器 30 秒以上。允许结束后补传会话期间已采集的数据；不会把收到时间冒充采样时间。手表当前使用传感器回调的系统 UTC 时间，真机须确认设备时钟及传感器延迟。

## 真机验收（全部待执行）

记录设备型号、系统构建号、SDK/API、签名版本及实际结果。WATCH 6 / 6 Pro 仅按需求列为候选，尚未验证；其他完整智能表逐款验证，GT/FIT/手环不在本包承诺范围。

1. 独立点击图标打开；圆屏不裁切主按钮；长回复可滚动；音量含静音可用。
2. 手机确认绑定，同码不能被另一患者确认；到期拒绝；手机撤销后设备无法创建会话或上传。
3. 至少三轮真实中文录音与播报；权限拒绝后能重试；停止播报、重新录音、结束不会串入上一轮音频。
4. 戴上、摘下、松佩戴和传感器无读数；有能力时显示真实未佩戴，无能力时保持未知；授权拒绝不阻断聊天。
5. 聊天时出现真实有效心率；结束后手机看到全部对话、时间和有效/缺失样本。记录的数值须对照设备日志验证，不能用模拟数值代替验收。
6. 断网、恢复、进程重启、结束响应丢失：待同步数据保留，重复请求不重复入库。
7. 后台/熄屏停止采集和麦克风；回前台不自动开麦；记录 10–20 分钟会话耗电与温升。
8. 手机先结束一次有主题的对话，手表能延续；手表结束后手机新会话能延续；AI 缺配置或不可用时显示错误而非伪造成功。

## 官方依据

- [华为智能穿戴开发](https://developer.huawei.com/consumer/cn/multidevice/wearables/smart/)列出独立心率与佩戴状态接口入口。
- [华为心率检测 Codelab 目录](https://developer.huawei.com/consumer/cn/codelabsPortal/serviceTypes?serviceId=43)提供智能穿戴心率订阅示例。
- [传感器 API 官方声明](https://github.com/openharmony/interface_sdk-js/blob/master/api/@ohos.sensor.d.ts)用于核对 HeartRateResponse、WearDetectionResponse 与订阅/取消订阅；实际以安装的 HarmonyOS SDK 与设备开放能力为准。
- [Wear Engine](https://developer.huawei.com/consumer/cn/hms/huawei-wearengine/)中的手机侧心率告警与本项目手表侧传感器采样不同。
