# Note conversation

On the 视频笔记 tab, the video note is a collapsed entry at the top of one thread. The composer sits at the bottom. Enter sends a question. The note stays collapsed until the user opens it.

## Sub-features

- `note-entry-collapsed` — the thread shows the video title and one-sentence summary; the overview stays hidden until the entry is expanded.
- `enter-sends` — Enter in 向 AI 提问 sends the question; the question appears in the thread.

## How to get to it (user POV)

- Log in to the workspace.
- Open a video that already has a generated 视频笔记, or load one and wait until analysis finishes.
- Select the 视频笔记 tab.

## Driving it with cursor-ide-browser

Preconditions:

- Logged-in workspace (see login-workspace).
- The 视频笔记 tab is reachable and analysis has produced a note entry. If analysis cannot finish, stop and record that gap. Do not treat another screen as this feature.

- **Open the tab.** Click tab `视频笔记`. Wait until `笔记条目` is present and the status overlay `正在分析视频…` is gone.
- **Collapsed note.** Snapshot shows the video title and the summary line inside `笔记条目`. The overview heading `概览` is absent.
- **Expand.** Activate the button inside `笔记条目` that exposes `aria-expanded`. Snapshot then shows `概览`.
- **Enter sends.** Focus textbox `向 AI 提问`, type a short question, press Enter. The question text appears in `视频笔记线程`. If the model is not configured, an error under the composer still counts only when the question itself is visible in the thread.
- **Proof.** Screenshot of the 视频笔记 tab after the question is in the thread.

## Gotchas

- Needs a real analysis result. The browser harness does not stub `ApplicationServices`.
- Sending a question needs the configured AI service. A missing key is a stop, not a pass.
- Bilibili playback inside a webview is Electron-only and is not part of this proof.
