const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const md5 = require('md5')

const serviceByConfigKey = new Map()

function noteRunsRoot(app) {
  return path.join(app.getPath('userData'), 'note-runs')
}

async function loadNoteRunModule() {
  const servicePath = path.join(__dirname, '../../electron/note-run-service.mjs')
  if (!fs.existsSync(servicePath)) throw new Error('笔记运行包缺失，请先执行 npm run bundle:note-run')
  return import(pathToFileURL(servicePath).href)
}

async function getService(getEffectiveConfig, fetchTranscript) {
  const key = getEffectiveConfig()?.baseUrl ?? 'default'
  let service = serviceByConfigKey.get(key)
  if (!service) {
    const [{ NoteRunService }, { openNodeJsonlStorage }, { BACKGROUND_CONTEXT }] = await Promise.all([
      loadNoteRunModule(),
      import('@earendil-works/pi-durable/storage/jsonl/node'),
      import('@earendil-works/chord/context'),
    ])
    const { app } = require('electron')
    const root = noteRunsRoot(app)
    fs.mkdirSync(root, { recursive: true })
    service = new NoteRunService({
      getEffectiveConfig,
      storageForVideo: async (videoUrl) => {
        const directory = path.join(root, md5(videoUrl))
        fs.mkdirSync(directory, { recursive: true })
        return openNodeJsonlStorage(directory, BACKGROUND_CONTEXT)
      },
      fetchTranscript,
    })
    serviceByConfigKey.set(key, service)
  }
  return service
}

function createNoteRunBridge({ getEffectiveConfig, fetchTranscript }) {
  return {
    analyze: async (input) => (await getService(getEffectiveConfig, fetchTranscript)).analyze(input),
    ask: async (input) => (await getService(getEffectiveConfig, fetchTranscript)).ask(input),
    tidyNote: async (input) => (await getService(getEffectiveConfig, fetchTranscript)).tidyNote(input),
    translateSubtitles: async (input) => (await loadNoteRunModule()).translateSubtitleBatch(input, getEffectiveConfig()),
    cancel: async (videoUrl) => (await getService(getEffectiveConfig, fetchTranscript)).cancel(videoUrl),
  }
}

module.exports = { createNoteRunBridge, noteRunsRoot, loadNoteRunModule }
