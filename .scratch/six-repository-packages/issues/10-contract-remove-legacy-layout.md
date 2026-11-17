# 10: 收缩旧布局（delete 阶段）

Status: resolved

## What to build

在 03–09 全部完成后，删除已迁走的旧目录与 re-export  shim（如原 `src/application`、`src/platform`、`src/renderer` 残留、臃肿 `electron/main` 单文件等），仅保留 packages 布局与根构建入口。本地用户行为无额外变化；仓库结构与新 ADR 一致。

## Blocked by

05（迁入 en-ui）  
06（抽出 en-core）  
07（en-windows 装配）  
08（en-envs 出厂默认）  
09（IPC 一致性验收）

## Acceptance criteria

- [x] 无对已删除路径的引用；import 走 packages 别名
- [x] 既有完整 `npm test` 与 `npm run build` 全绿
- [x] `npm run dev` 可启动工作区
- [ ] 可选：依赖方向检查脚本（若本 ticket 未做，记入 Further notes 不阻塞）