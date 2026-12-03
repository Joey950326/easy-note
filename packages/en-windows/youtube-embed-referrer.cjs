// YouTube requires an HTTPS Referer identifying desktop clients without a web origin.
// This host matches electron-builder's registered application ID (com.easynote.app).
const appReferrer = 'https://com.easynote.app/'

function installYouTubeEmbedReferrer(session, applicationUrl, getMainContents) {
  session.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube.com/embed/*'] }, (details, callback) => {
    const headers = details.requestHeaders
    const contents = getMainContents()
    const parent = details.frame?.parent
    if (
      contents && !contents.isDestroyed?.()
      && details.webContentsId === contents.id
      && details.resourceType === 'subFrame'
      && details.url.startsWith('https://www.youtube.com/embed/')
      && parent === contents.mainFrame && parent?.url === applicationUrl
      && !Object.keys(headers).some((name) => name.toLowerCase() === 'referer')
    ) {
      callback({ requestHeaders: { ...headers, Referer: appReferrer } })
      return
    }
    callback({ requestHeaders: headers })
  })
}

module.exports = { installYouTubeEmbedReferrer }
