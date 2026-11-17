
const { app, BrowserWindow } = require('electron');
const path = require('path');

app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async () => {
  const preload = "C:\\Users\\Joey\\code\\projects\\easy-note\\packages\\en-windows\\preload\\index.cjs";
  const url = "http://127.0.0.1:5173/";
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
      partition: 'persist:easy-note-app',
      preload,
    },
  });
  const logs = [];
  window.webContents.on('console-message', (_e, _level, message) => logs.push(String(message)));
  window.webContents.on('preload-error', (_e, _path, error) => {
    console.error('PRELOAD_ERROR:', error?.message || error);
    app.exit(2);
  });
  try {
    await window.loadURL(url);
    const snapshot = await window.webContents.executeJavaScript(
      "(() => ({ hasEasyNote: Boolean(window.easyNote), keys: window.easyNote ? Object.keys(window.easyNote) : [], hasPlatformBrowser: Boolean(window.easyNote && window.easyNote.platformBrowser) }))()",
      true,
    );
    console.log('PRELOAD_PROBE:', JSON.stringify(snapshot));
    if (logs.length) console.log('RENDERER_CONSOLE:', logs.slice(0, 20).join(' | '));
    app.exit(snapshot.hasPlatformBrowser ? 0 : 1);
  } catch (error) {
    console.error('PROBE_FAILED:', error.message || error);
    app.exit(3);
  }
});
