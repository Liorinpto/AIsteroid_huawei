# 星语相伴·医生端（HarmonyOS NEXT）

bundleName：`com.aisteriod.hw.doctor`，版本 0.3.0。

`src` 为沿用并适配的 React 页面；`harmony` 为 DevEco Studio 原生 Stage 工程，包含 ArkWeb 本地容器及 NetworkKit 桥。保留患者管理、训练难度、训练记录和对话记录。医生端无麦克风权限。

在根目录执行 `npm run build` 同步页面资源，然后用 DevEco Studio 打开本目录下的 `harmony`。本次未运行 ArkTS 编译，尚无可安装 HAP。

开发、签名、打包和验证边界见 [总说明](../README.md) 与 [验证记录](../docs/VALIDATION.md)。
