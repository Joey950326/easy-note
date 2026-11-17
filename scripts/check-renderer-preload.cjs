/**
 * Verifies the main renderer sees window.easyNote.platformBrowser after preload runs.
 * Usage: start Vite (or set ELECTRON_RENDERER_URL), then `node scripts/check-renderer-preload.cjs`
 */
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const repoRoot = path.join(__dirname, '..')
const preloadPath = path.join(repoRoot, 'packages', 'en-windows', 'preload', 'index.cjs')
const rendererUrl = process.env.ELECTRON_RENDERER_URL || 'http://127.0.0.1:5173/'
const probeMain = path.join(repoRoot, '.scratch', 'preload-probe-main.cjs')

const mainSource = `
const { app, BrowserWindow } = require('electron');
const path = require('path');

app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async () => {
  const preload = ${JSON.stringify(preloadPath)};
  const url = ${JSON.stringify(rendererUrl)};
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
`

require('node:fs').mkdirSync(path.dirname(probeMain), { recursive: true })
require('node:fs').writeFileSync(probeMain, mainSource, 'utf8')

const env = { ...process.env, ELECTRON_RENDERER_URL: rendererUrl }
delete env.ELECTRON_RUN_AS_NODE
const result = spawnSync(require('electron'), [probeMain], { cwd: repoRoot, env, encoding: 'utf8', timeout: 45000 })
const out = `${result.stdout || ''}${result.stderr || ''}`.trim()
if (out) process.stdout.write(`${out}\n`)
process.exit(result.status ?? 1)