function closeWindowMediaHandles(mediaHandleOwners, sender, mediaBridge) {
  const closers = []
  for (const [handle, owner] of mediaHandleOwners) {
    if (owner.sender !== sender) continue
    mediaHandleOwners.delete(handle)
    closers.push(Promise.resolve(mediaBridge.close(handle)).catch(() => undefined))
  }
  return Promise.all(closers)
}

module.exports = { closeWindowMediaHandles }
