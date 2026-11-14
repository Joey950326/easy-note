# Playback controls

The user toggles play/pause via the video surface and sees time/state labels update.

## Sub-features

- `surface-toggle` — click `视频播放画面` alternates play/pause.
- `transport-bar` — group `播放控制` below progress: `倒退 1 分钟`, `倒退 10 秒`, `开始播放`/`暂停播放`, `前进 10 秒`, `前进 1 分钟`.
- `progress-readout` — `当前时间` and `播放状态` labels update.
- `slider-seek` — dragging or changing slider `播放进度` updates time (when enabled).

## How to get to it (user POV)

- Loaded video with reliable duration.
- Click the large video surface or use the progress slider.

## Driving it with cursor-ide-browser

Preconditions:

- Video loaded; slider `播放进度` enabled.

- **Transport.** Click `前进 10 秒`; snapshot `当前时间` advances. Click `开始播放` then `暂停播放`; `播放状态` toggles.
- **Play.** Click `视频播放画面`; snapshot shows `播放状态：playing` (label uses English token in UI).
- **Pause.** Click again → `播放状态：paused`.
- **Seek (optional).** `browser` change slider to a new value; wait for `当前时间` text.

## Gotchas

- In dev with session player, actual audio/video may require Electron; browser tab still proves control state wiring.
- Space/Enter on the player container also toggles when focus is on the controlled player wrapper.
