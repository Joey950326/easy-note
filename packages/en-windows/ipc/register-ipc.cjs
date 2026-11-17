const { registerCoreHandlers } = require('../../en-core/ipc/register-core-handlers.cjs')
const { registerWindowHandlers } = require('./register-window-handlers.cjs')

function registerIpcHandlers({ coreDeps, windowDeps }) {
  registerCoreHandlers(coreDeps)
  registerWindowHandlers(windowDeps)
}

module.exports = { registerIpcHandlers }