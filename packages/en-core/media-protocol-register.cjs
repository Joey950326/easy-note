const { createMediaProtocolHandler } = require('./media-protocol.cjs')

function registerMediaProtocol({ session, appRendererPartition, mediaBridge, mediaHandleOwners, isAuthorizedRequest }) {
  const appProtocol = session.fromPartition(appRendererPartition).protocol
  if (!appProtocol || typeof appProtocol.handle !== 'function') return
  const handler = createMediaProtocolHandler({
    bridge: mediaBridge,
    owners: mediaHandleOwners,
    isAuthorizedRequest,
  })
  appProtocol.handle('easy-note-media', handler)
}

module.exports = { registerMediaProtocol }