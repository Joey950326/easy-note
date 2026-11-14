const { loadNoteRunModule } = require('../../electron/note-run-bridge.cjs')
loadNoteRunModule().then((mod) => {
  if (typeof mod.NoteRunService !== 'function') {
    console.error('NOTE_RUN_MODULE_MISSING')
    process.exit(1)
  }
  console.log('NOTE_RUN_MODULE_OK')
}).catch((error) => {
  console.error(error && error.stack || error)
  process.exit(1)
})