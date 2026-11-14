# Subtitle navigation

With a loaded video and transcript, the user opens the **字幕** tab and clicks cue buttons to jump time without starting playback (when paused).

## Sub-features

- `subtitle-tab` — shows cue list.
- `cue-seek-paused` — `当前时间` updates; player stays paused if it was paused.
- `burst-cues` — repeated cue clicks still allow play afterward (regression for seek queue).

## How to get to it (user POV)

- Load a video that has subtitles.
- Tab **字幕** → click a cue timestamp button.

## Driving it with cursor-ide-browser

Preconditions:

- Video loaded with subtitle language line visible (e.g. `字幕语言：…`).
- Player paused (click `视频播放画面` if needed).

- **Open tab.** Click tab `字幕`.
- **Jump.** Click button matching cue text (e.g. `/00:10/`).
- **Proof.** Snapshot text `当前时间：` matches cue; optional: click play and confirm `播放状态` is not stuck on `seeking`.

## Gotchas

- Cue buttons are `transcript-cue` buttons; name includes time and text.
- Rapid clicks queue seeks; wait for `当前时间` before toggling play when automating.
