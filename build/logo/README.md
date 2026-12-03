# Easy Note Logo 与 Electron 图标包

## 设计说明

- **符号语义**：白笔记页 + 黑播放三角（两形合成，无装饰线）
- **色彩**：仅 Space Black `#000000` 与 Spectral White `#F0F0FA`
- **造型**：圆角方块应用图标；图形留足边距，16px 仍可识别

## 文件清单

| 文件 | 用途 |
|------|------|
| `logo.svg` | **主应用图标源**（黑底圆角，electron-builder / 桌面图标） |
| `logo-mark.svg` | 透明底符号，可嵌 UI / 关于页 |
| `logo-light.svg` | 浅色背景 / 文档封面 |
| `logo-tray.svg` | 托盘矢量源（实心色块、播放镂空） |
| `logo-wordmark.svg` | 可选横排字标 |
| `icon.png` | 1024×1024 主位图 |
| `icon-512.png` | 512×512 |
| `icon.ico` | Windows 多尺寸 ICO（16–256） |
| `png/icon-{16…1024}.png` | 各边长位图 |
| `tray.ico` | 深色任务栏：Open Design 原始白色 ICO（16/20/24/32/48/64 px） |
| `tray-dark.ico` | 浅色任务栏：由原始黑色 PNG 无缩放封装（16/20/24/32 px） |
| `png/tray-*.png` | Open Design 单尺寸托盘位图（`-dark` 表示黑色图标） |
| `png/icon-light-512.png` | 浅色 512 |

## 接入 easy-note（Electron）

当前工程惯例（`build/icon.*`、`public/icon.svg`）：

1. 将 `logo.svg` 复制为 `build/icon.svg` 与 `public/icon.svg`
2. 将 `icon.ico` 复制为 `build/icon.ico`
3. 将 `icon-512.png` 或 `icon.png` 复制为 `build/icon.png`
4. 若使用 `scripts/generate-app-icon.mjs`，可把 SVG 源改成本包 `logo.svg` 后重跑生成

`package.json` / electron-builder 常见字段：

```json
"build": {
  "appId": "com.easynote.app",
  "productName": "Easy Note",
  "win": {
    "icon": "build/icon.ico"
  },
  "linux": {
    "icon": "build/icon.png"
  }
}
```

BrowserWindow：

```js
icon: path.join(__dirname, '../build/icon.png') // 或 icon.ico on Windows
```

Windows Tray 按系统任务栏主题使用白色或黑色 ICO，保留各像素档，不在 Electron 中统一缩到 16 px。打包时通过 `extraResources` 将 ICO 放在 ASAR 外，供 Windows 原生加载。其他平台保留 16 px PNG。

macOS：本包未生成 `.icns`。可用 `iconutil` 或 electron-icon-builder，以 `png/icon-1024.png` 为源制作。

## 预览

打开同目录上级的 `logo-preview.html` 查看主标与尺寸对照。
