# en-app

应用内核：ports、用例（含 note-run）、IPC 契约注册表。见 `docs/adr/0011-six-repository-packages.md`。

出厂默认常量由 `npm run generate:factory-defaults` 从 `packages/en-envs/defaults.json` 生成到 `factory-defaults.ts`（勿手改）。