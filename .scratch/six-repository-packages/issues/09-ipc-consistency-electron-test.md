# 09: IPC 一致性自动化验收

Status: resolved

## What to build

自动化测试（或等价脚本）断言：en-app IPC 注册表中的每个 invoke 通道，在 preload 组装结果与主进程注册表中均存在且一致。漏注册或 preload 未暴露时 CI 失败。这是六包重构的主架构接缝，与 spec 中 Testing Decisions 一致。

## Blocked by

07（en-windows 装配）

## Acceptance criteria

- [x] 新增 electron 层（或根脚本）一致性检查，对全部注册 invoke 通道生效
- [x] 故意漏登记时测试失败（可自测或文档说明）
- [x] 既有完整 `npm test` 全绿
- [x] 不重复覆盖已由 application 测试表达的产品语义