function disableDefaultContentContextMenus(app) {
  app.on('web-contents-created', (_event, contents) => {
    const type = contents.getType()
    if (type !== 'window' && type !== 'webview') return
    // This runs after the page's DOM event, leaving site-owned menus intact.
    contents.on('context-menu', (event) => event.preventDefault())
  })
}

module.exports = { disableDefaultContentContextMenus }
