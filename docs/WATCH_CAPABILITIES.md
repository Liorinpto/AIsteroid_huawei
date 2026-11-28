# 手表数据能力与本次优化

核对日期：2026-10-22。首批验证对象由用户指定为 WATCH 6、WATCH 6 Pro；尚未开通华为开发者服务。这里区分 API 声明、服务数据类型和实际设备兼容性。

## 当前代码的能力

| 指标 | 官方技术入口 | 当前实现 | 限制 |
| --- | --- | --- | --- |
| 心率 | Sensor Service `HEART_RATE`，`READ_HEALTH_DATA` | 聊天期间订阅、有效性、时间、断网队列 | 待两款目标表真机验证；不保证频率 |
| 佩戴状态 | `WEAR_DETECTION` | 独立记录 0/1/缺失；不依赖心率授权成功 | 无此传感器时保持未知 |
| 活动步数 | `PEDOMETER`，`ACTIVITY_MOTION` | 首个计数建立基线，每段记录增量；计数回退开启新段 | 传感器原始值是重启后累计步数，不是今日步数；后台不采集 |
| 迈步事件 | `PEDOMETER_DETECTION` | 目录列为未接入 | 官方接口存在不代表每款表开放 |
| 血氧、静息心率、压力、皮肤温度、体温、呼吸率、HRV | Health Service Kit 数据类型 | 目录显示开通条件，当前不采集、不接受伪装上传 | 需逐项申请、授权、验证数据来源和读取时效 |
| 睡眠、心电记录 | Health Service Kit 记录类型 | 未接入 | 记录读取不是连续睡眠监测或原始 ECG 波形实时订阅 |

前三项是已有采集源码，**不是已完成真机验收**。步数和佩戴是活动背景，不属于新增临床诊断指标。通用 Sensor API 中的环境温度不能当作人体体温；也没有用推算值填充血氧、HRV 或压力。

## 官方依据与开放条件

- [官方 Sensor API 声明](https://github.com/openharmony/interface_sdk-js/blob/master/api/@ohos.sensor.d.ts)：核对心率、佩戴、计步器、迈步事件、权限与回调字段。该声明提供接口依据，商用 Huawei 设备仍须检查安装的 HarmonyOS SDK 和 `getSingleSensor` 的结果。
- [华为智能穿戴开发](https://developer.huawei.com/consumer/cn/multidevice/wearables/smart/)与[穿戴总览](https://developer.huawei.com/consumer/cn/multidevice/wearables/)：智能穿戴和轻量级智能穿戴分开评估；GT、FIT、手环不能仅按系统版本承诺安装本包。
- [Health Service Kit 概览](https://developer.huawei.com/consumer/cn/sdk/health-service-kit/)：健康数据开放是单独服务，需要服务申请及用户授权。
- [穿戴 SamplePoint 官方示例](https://developer.huawei.com/consumer/en/doc/harmonyos-guides/health-wearable-samplepoint-manage)：有 `healthStore.readData` 和 `samplePointHelper.bodyTemperature.DATA_TYPE` 的体温读取示例。示例证明有此读取路径，不能据此声称 WATCH 6/Pro 可实时连续采集体温。
- [穿戴健康记录读取](https://developer.huawei.com/consumer/cn/doc/HarmonyOS-Guides/health-wearable-healthsequence-manage)：相关最新记录能力从 5.1.1(19) 提供，并涉及服务申请、Client ID、初始化和授权；该路径的最新一条记录限制不能推广成任意历史查询。
- [云侧订阅官方文档](https://developer.huawei.com/consumer/cn/doc/hmscore-guides/subscription-0000001078496860)：列出 `com.huawei.instantaneous.spo2`、`heart_rate`、`resting_heart_rate`、`stress`、皮肤/身体温度、呼吸率、HRV，以及睡眠、ECG 记录等类型。云侧通知表示健康云数据变更，应用随后读取数据，**不等于手表传感器实时订阅**。该云侧订阅能力要求企业开发者，不支持个人开发者；部分告警另有限制。

目前没有账号、获批范围、目标 SDK 或真实设备连接，因此没有硬编码猜测的 Health Service Kit 授权流程，也没有用演示数据冒充测量结果。后续按获批的具体 SDK 和数据类型编写适配器，并扩展服务器指标白名单；目录项本身不代表已有采集器。

## 已实现的软件优化

- 手机新增“陪伴记录与记忆”：最近 50 次手机/手表会话统一入口、来源、发言/游戏数、详情、共享称呼与交流偏好、跨会话记忆开关、清除历史记忆。
- 清除记忆会清掉会话记忆及复制的记忆快照，保留原始对话与医生记录。关闭开关禁止历史记忆使用并停止当前会话生成记忆；重新开启只允许新会话生成记忆。
- 手机选择某个话题、手表选择最近话题，可将最近六条发言作为新会话背景。不会迁移设备凭证或让两台设备共写一个会话。手机自动恢复活跃会话时排除手表会话，回到手机聊天页时恢复已保存发言。
- 体征和活动使用统一详情格式，包含指标、单位、来源、采集时间、接收时间、有效状态、步数采集段。手机和有授权关系的医生都能查看；未接入指标显示原因。
- 停止回复增加服务端取消标记与模型请求 AbortSignal，取消后到达的结果不能保存为新助手发言；已经完成并保存的回复仍保留。网络无法确认取消时允许再次取消，不把失败当成功。
- 手表保留独立心率/活动待传队列，批量幂等上传，记录满后暂停；体征上传失败不阻止语音对话。
- 默认和旧版患者提示词都应用体征辅助规则：不凭心率、步数、压力或血氧诊断心理状态，不把缺少活动读数当静息。

## 新增接口与部署

- `/api/companion/preferences` GET/PATCH：记忆与交流偏好；POST `/forget`：清除记忆。
- GET `/api/companion/timeline`、GET `/sessions/:id`：本人记录；POST `/continue/:id`：带上话题创建新会话。
- 手表 POST `/api/watch/recent`：最近可接续话题；POST `/sessions` 可传 `continueFrom`。
- 手表 POST `/api/watch/sessions/:id/metrics`：按既定白名单上传活动/佩戴样本；POST `/cancel`：按 `clientRequestId` 取消回复。
- 新迁移 `20261022010000_companion_optimization` 添加指标表、偏好表和会话记忆控制字段。部署前备份后应用所有迁移并重新生成 Prisma Client；当前仅在临时测试数据库验证。

没有全天监测、手机中转、健康服务历史导入、医生跟进任务/处方版本管理或后台异常告警。本次先交付数据与会话闭环；这些扩展仍需独立实现和验收。

## 真机验收增项

每款表分别记录 SDK/API、系统版本、签名与实际结果：拒绝健康权限但允许活动权限；拒绝活动权限但允许语音；佩戴接口不可用；计步累计值、计数重置、切后台再返回的采集分段；断网后恢复及进程重启；取消生成时重新发言；手机/手表接续话题；关闭/清除记忆；有效数据与手机、医生记录逐条核对。模拟测试不能替代这些项目。
