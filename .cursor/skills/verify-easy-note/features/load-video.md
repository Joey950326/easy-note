# Load video

The user pastes a Bilibili or YouTube URL, submits **加载视频**, and sees the current video title and player chrome.

## Sub-features

- `load-metadata` — heading matches returned title, 来源 line visible.
- `load-disabled-while-pending` — 加载中… disables repeat submit.
- `player-surface` — `视频播放画面` and slider `播放进度` appear when duration is reliable.

## How to get to it (user POV)

- Log in to the workspace.
- Paste a URL into **视频 URL** and click **加载视频**.

## Driving it with cursor-ide-browser

Preconditions:

- Logged-in workspace (see login-workspace).

- **URL entry.** `browser_fill` textbox `视频 URL` with a URL the environment can resolve (e.g. a Bilibili link the operator provides; offline CI may skip and report).
- **Submit.** Click `加载视频`.
- **Wait for title.** Snapshot contains `heading` with the video title (not `准备开始`).
- **Proof.** Screenshot shows `当前视频` region and `播放进度` enabled when duration is available.

## Gotchas

- Requires network and platform APIs; browser-only harness does not stub `ApplicationServices`.
- Binding Bilibili/YouTube playback may still need the Electron desktop window even when metadata loads in the tab.
