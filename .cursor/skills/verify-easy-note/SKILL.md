---
name: verify-easy-note
description: Drive the Easy Note Electron/React workspace like a user — login, load video, subtitles, playback. Use when proving UI behavior, after player/subtitle fixes, or when /diagnosing-bugs needs a HITL-adjacent harness on the real renderer.
---

# Verify Easy Note

Easy Note is a **desktop Electron** app with a **Vite React** renderer (`127.0.0.1:5173` in dev). The verification harness drives the **same renderer** in a browser tab via **cursor-ide-browser** MCP (ARIA roles and accessible names). Binding-only flows (Bilibili/YouTube session webview, opaque media bridge) require the **Electron** window started by `npm run dev`; those are marked optional in the feature map.

## Launch

**Dev stack (canonical):** from repo root:

```powershell
npm run dev
```

**Ready when:** Vite logs `Local: http://127.0.0.1:5173/` and Electron has started (second `concurrently` process). HTTP `GET http://127.0.0.1:5173/` returns 200.

**Agent-owned launch** (avoid clobbering the user's interactive session):

```powershell
$env:VERIFY_RUN_ID = [Guid]::NewGuid().ToString('n')
node scripts/verify-easy-note/launch.mjs
```

Writes `.scratch/verify-easy-note/<RUN_ID>/launcher.json` with the npm parent PID. Prisma runs inside Electron on first open; no separate migration command.

**Teardown:** only the instance this run started:

```powershell
node scripts/verify-easy-note/cleanup.mjs --run-id $env:VERIFY_RUN_ID
```

## Doctor

Read-only gate before driving:

```powershell
node scripts/verify-easy-note/doctor.mjs
```

Requires:

- Repo `package.json` name `easy-note`
- `http://127.0.0.1:5173` responds with HTTP 200
- Response body includes `Easy Note` or the root mount (`#root`)

If doctor fails, launch (above) or ask the user to start `npm run dev`. **Do not** attach to a random process on 5173; confirm it is this repo's Vite output.

## Drive

**Harness:** `cursor-ide-browser` — `browser_navigate` → `http://127.0.0.1:5173`, then `browser_snapshot` for refs, `browser_click` / `browser_type` / `browser_fill` by ref.

**Stable handles** (from tests and `App.tsx`):

| Intent | Handle |
|--------|--------|
| Login username | label `用户名` |
| Login password | label `密码` |
| Login submit | button `登录` |
| Video URL | textbox `视频 URL` |
| Load video | button `加载视频` |
| Workspace region | region `视频工作区` |
| Player toggle | `视频播放画面` (role=button) |
| Progress | slider `播放进度` |
| Subtitles tab | tab `字幕` |
| Cue jump | button matching cue text / time (e.g. `00:10`) |
| Highlights tab | tab `视频看点` |

**Default credentials:** `user` / `123456` (see `defaultUsername` / `defaultPassword` in `packages/en-ui/renderer/App.tsx`). Not secrets for local dev; do not commit captured passwords in artifacts (redact if logging forms).

**Isolate:** One dev server per machine on **5173**. If the user already runs `npm run dev`, use **browser-only** verification and **skip** agent launch/cleanup. Never start a second `npm run dev` without cleaning the first.

**Electron-only:** Session login, native Bilibili video, YouTube iframe + proxy — verify manually in the desktop window or extend this skill later; browser harness cannot see Electron `webview` partitions.

## Evidence

Artifacts live under:

`.scratch/verify-easy-note/evidence/<RUN_ID>/`

For each proof:

1. `doctor.txt` — stdout from doctor
2. `aria-login.txt` — `browser_snapshot` after successful login
3. `screenshot-login.png` — `browser_take_screenshot` with `视频工作区` visible
4. `proof.json` — `{ "feature": "...", "runId", "url", "timestamp" }`

**Standards:** Follow a user path from the feature map; assert visible state and at least one side effect (heading title, `当前时间：`, tab content). Do not call test-only APIs or inject via DevTools. Unit tests (`npm test`) complement but do not replace UI proof for harness changes.

## Cleanup

1. `node scripts/verify-easy-note/cleanup.mjs --run-id <RUN_ID>` if this run called `launch.mjs`
2. Leave `.scratch/verify-easy-note/evidence/<RUN_ID>/` intact
3. Do **not** `taskkill /IM electron.exe` or kill by port without the launcher PID

## Helpers

| Script | Purpose |
|--------|---------|
| `node scripts/verify-easy-note/doctor.mjs` | Doctor |
| `node scripts/verify-easy-note/launch.mjs` | Start `npm run dev`, write PID file |
| `node scripts/verify-easy-note/cleanup.mjs --run-id <id>` | Stop only that launch |

## Feature map

Read [features/README.md](./features/README.md) before driving. Start with **login-workspace**, then **load-video** when network/platform fixtures are available.

## Maintenance

Re-run `/maintain-verification-skill` when routes, labels, or dev ports change.
