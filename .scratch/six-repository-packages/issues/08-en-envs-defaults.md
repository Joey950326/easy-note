# 08: en-envs 出厂默认与静态资产

Status: resolved

## What to build

非敏感出厂默认（默认服务根地址、模型名、YouTube 代理端口模板等）与应用图标等静态资产集中在 `packages/en-envs`。**不含 API Key**（ADR 0004）。en-core 与构建流程从 en-envs 读取默认，用户保存在 userData 的 AI 配置与代理仍优先于环境变量与出厂默认的组合规则不变。

## Blocked by

01（六包目录骨架与构建别名）

## Acceptance criteria

- [x] 默认配置与图标集中管理；仓库内无真实 API Key
- [x] AI 配置 precedence 仍只在 en-app 实现一份
- [x] 打包与 dev 仍能正确引用图标与默认常量
- [x] 既有 ai-config 相关测试通过
- [x] 既有完整 `npm test` 全绿