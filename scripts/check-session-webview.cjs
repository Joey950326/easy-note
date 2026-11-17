const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { build } = require('rolldown')

// Exercise the real player against an actual Electron webview, without platform/network dependencies.
;(async () => {
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'easy-note-webview-lifecycle-'))
try {
  const bundle = await build({ input: path.resolve(process.argv[2] || 'packages/en-platform/common/electron-session-player.ts'), output: { format: 'cjs' }, write: false })
  const compiled = bundle.output.find(item => item.type === 'chunk').code
  const renderer = `
    const { ipcRenderer } = require('electron');
    const Player = (() => { const exports = {}; ${compiled}; return exports.ElectronSessionPlayer; })();
    (async () => {
      const player = new Player();
      await player.load({ platform: 'Bilibili', title: 'Local lifecycle check', duration: 90,
        url: 'data:text/html,<video></video>' }, { platform: 'Bilibili', partition: 'persist:easy-note-platform-bilibili' });
      if (await player.currentTime() !== 0 || await player.duration() !== 90) throw new Error('Pre-mount metadata unavailable');
      const container = document.getElementById('player');
      const unmount = player.mount(container);
      const guest = container.querySelector('webview');
      await new Promise((resolve, reject) => {
        guest.addEventListener('dom-ready', resolve, { once: true });
        guest.addEventListener('did-fail-load', () => reject(new Error('Local guest failed to load')), { once: true });
      });
      await guest.executeJavaScript("Object.defineProperty(document.querySelector('video'), 'duration', {get: () => 90}); document.querySelector('video').currentTime = 12;");
      if (await player.currentTime() !== 12 || await player.duration() !== 90) throw new Error('Ready guest media state unavailable');
      await player.pause();
      unmount();
      if (await player.currentTime() !== 0) throw new Error('Detached guest was queried');
      ipcRenderer.send('result', { passed: true });
    })().catch(error => ipcRenderer.send('result', { passed: false, message: error.message }));
  `
  fs.writeFileSync(path.join(directory, 'renderer.cjs'), renderer)
  fs.writeFileSync(path.join(directory, 'index.html'), '<div id="player"></div><script>require("./renderer.cjs")</script>')
  fs.writeFileSync(path.join(directory, 'main.cjs'), `
    const { app, BrowserWindow, ipcMain } = require('electron');
    app.setPath('userData', require('node:path').join(__dirname, 'profile'));
    const timeout = setTimeout(() => { console.error('FAIL: WebView lifecycle check timed out'); app.exit(1); }, 15000);
    ipcMain.on('result', (_event, result) => {
      clearTimeout(timeout);
      console.log(result.passed ? 'PASS: real Electron WebView mounts, becomes ready and reads media state without lifecycle errors' : 'FAIL: ' + result.message);
      app.exit(result.passed ? 0 : 1);
    });
    app.whenReady().then(() => {
      const window = new BrowserWindow({ show: false, webPreferences: { webviewTag: true, nodeIntegration: true, contextIsolation: false, sandbox: false } });
      window.webContents.on('console-message', (_event, ...args) => { console.error('RENDERER:', ...args); });
      window.loadFile(require('node:path').join(__dirname, 'index.html'));
    });
  `)
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const result = spawnSync(require('electron'), [path.join(directory, 'main.cjs')], { env, encoding: 'utf8', timeout: 20000 })
  const signal = (result.stdout || '').split(/\r?\n/).filter(line => /^(PASS|FAIL):/.test(line)).join('\n')
  if (signal) console.log(signal)
  if (result.status !== 0 && result.stderr) process.stderr.write(result.stderr)
  if (result.error) throw result.error
  assert.equal(result.status, 0, 'Real Electron WebView lifecycle must succeed')
  assert.match(signal, /^PASS:/)
} finally {
  fs.rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
})().catch(error => { console.error(error.message); process.exitCode = 1 })
