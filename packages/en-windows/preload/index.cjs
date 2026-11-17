const path = require('node:path')
const { contextBridge, ipcRenderer } = require('electron')
const { INVOKE_CHANNELS, EVENT_CHANNELS } = require(path.join(__dirname, '../../en-core/generated/invoke-channels.cjs'))
const { invokeWithSafeError } = require('./invoke-with-safe-error.cjs')
const { createAiBridge } = require('./ai.cjs')
const { createPlatformSessionBridge, createPlatformFetchBridge } = require('./platform.cjs')
const { createPlatformBrowserBridge } = require('./platform-browser.cjs')
const { createMediaBridge } = require('./media.cjs')
const { createNoteExportBridge } = require('./export.cjs')
const { createCompleteNoteWindowBridge, createCompleteNoteBridge } = require('./complete-note.cjs')
const { createYoutubeProxyBridge, createAiConfigBridge } = require('./settings.cjs')
const { createWorkspacePersistenceBridge } = require('./workspace.cjs')

contextBridge.exposeInMainWorld('easyNote', {
  ai: createAiBridge(ipcRenderer, INVOKE_CHANNELS),
  platformSession: createPlatformSessionBridge(ipcRenderer, INVOKE_CHANNELS, EVENT_CHANNELS),
  platformFetch: createPlatformFetchBridge(ipcRenderer, INVOKE_CHANNELS, invokeWithSafeError),
  mediaBridge: createMediaBridge(ipcRenderer, INVOKE_CHANNELS, invokeWithSafeError),
  platformBrowser: createPlatformBrowserBridge(ipcRenderer, INVOKE_CHANNELS),
  noteExport: createNoteExportBridge(ipcRenderer, INVOKE_CHANNELS),
  completeNoteWindow: createCompleteNoteWindowBridge(ipcRenderer, INVOKE_CHANNELS),
  completeNote: createCompleteNoteBridge(ipcRenderer, INVOKE_CHANNELS),
  youtubeProxy: createYoutubeProxyBridge(ipcRenderer, INVOKE_CHANNELS),
  aiConfig: createAiConfigBridge(ipcRenderer, INVOKE_CHANNELS),
  workspacePersistence: createWorkspacePersistenceBridge(ipcRenderer, INVOKE_CHANNELS),
})