import { useEffect, useRef } from 'react'
import { partitionForBrowseUrl } from '../application/browse-address'

export type WorkspaceBrowseHistory = {
  readonly canGoBack: boolean
  readonly canGoForward: boolean
}

export type WorkspaceBrowseControls = {
  goBack: () => void
  goForward: () => void
  reload: () => void
}

type WorkspaceWebview = HTMLElement & {
  src: string
  partition?: string
  addEventListener(type: string, listener: EventListener): void
  removeEventListener(type: string, listener: EventListener): void
  getURL?: () => string
  goBack?: () => void
  goForward?: () => void
  reload?: () => void
  canGoBack?: () => boolean
  canGoForward?: () => boolean
}

const appPartition = 'persist:easy-note-app'

function readBrowseHistory(element: WorkspaceWebview): WorkspaceBrowseHistory {
  return {
    canGoBack: typeof element.canGoBack === 'function' ? element.canGoBack() : false,
    canGoForward: typeof element.canGoForward === 'function' ? element.canGoForward() : false,
  }
}

function attachBrowseListeners(
  element: WorkspaceWebview,
  onNavigate: (nextUrl: string) => void,
  reportHistory: () => void,
): () => void {
  const updateUrl = () => {
    const next = typeof element.getURL === 'function' ? element.getURL() : element.src
    if (next) onNavigate(next)
    reportHistory()
  }
  element.addEventListener('did-navigate', updateUrl)
  element.addEventListener('did-navigate-in-page', updateUrl)
  element.addEventListener('dom-ready', updateUrl)
  return () => {
    element.removeEventListener('did-navigate', updateUrl)
    element.removeEventListener('did-navigate-in-page', updateUrl)
    element.removeEventListener('dom-ready', updateUrl)
  }
}

function createWebview(
  onNavigate: (nextUrl: string) => void,
  reportHistory: () => void,
): {
  element: WorkspaceWebview
  detach: () => void
} {
  const element = document.createElement('webview') as unknown as WorkspaceWebview
  element.className = 'workspace-webview'
  element.setAttribute('allowpopups', 'true')
  const detach = attachBrowseListeners(element, onNavigate, reportHistory)
  return { element, detach }
}

function syncControlsRef(
  controlsRef: { current: WorkspaceBrowseControls | null } | undefined,
  element: WorkspaceWebview | null,
  reportHistory: () => void,
): void {
  if (!controlsRef) return
  if (!element) {
    controlsRef.current = null
    return
  }
  controlsRef.current = {
    goBack: () => {
      if (typeof element.goBack === 'function') element.goBack()
      reportHistory()
    },
    goForward: () => {
      if (typeof element.goForward === 'function') element.goForward()
      reportHistory()
    },
    reload: () => {
      if (typeof element.reload === 'function') element.reload()
      reportHistory()
    },
  }
}

export function WorkspaceWebBrowse({
  url,
  onNavigate,
  onHistoryChange,
  controlsRef,
}: {
  readonly url: string
  readonly onNavigate: (nextUrl: string) => void
  readonly onHistoryChange?: (history: WorkspaceBrowseHistory) => void
  readonly controlsRef?: { current: WorkspaceBrowseControls | null }
}) {
  const mountRef = useRef<HTMLDivElement>(null)
  const webviewRef = useRef<WorkspaceWebview | null>(null)
  const detachRef = useRef<(() => void) | null>(null)
  const partitionRef = useRef<string | null>(null)
  const onNavigateRef = useRef(onNavigate)
  onNavigateRef.current = onNavigate
  const onHistoryChangeRef = useRef(onHistoryChange)
  onHistoryChangeRef.current = onHistoryChange
  const controlsRefRef = useRef(controlsRef)
  controlsRefRef.current = controlsRef

  const reportHistory = () => {
    const element = webviewRef.current
    if (!element) {
      onHistoryChangeRef.current?.({ canGoBack: false, canGoForward: false })
      return
    }
    onHistoryChangeRef.current?.(readBrowseHistory(element))
  }

  const clearBrowseControls = () => {
    if (controlsRefRef.current) controlsRefRef.current.current = null
    onHistoryChangeRef.current?.({ canGoBack: false, canGoForward: false })
  }

  const destroyWebview = () => {
    detachRef.current?.()
    detachRef.current = null
    if (webviewRef.current?.isConnected) webviewRef.current.remove()
    webviewRef.current = null
    partitionRef.current = null
    clearBrowseControls()
  }

  useEffect(() => () => destroyWebview(), [])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount || !url) return

    const nextPartition = partitionForBrowseUrl(url, appPartition)
    const needsNewWebview =
      !webviewRef.current || partitionRef.current !== nextPartition

    if (needsNewWebview) {
      destroyWebview()
      const { element, detach } = createWebview(
        (nextUrl) => onNavigateRef.current(nextUrl),
        reportHistory,
      )
      detachRef.current = detach
      webviewRef.current = element
      mount.appendChild(element)
    }

    const element = webviewRef.current
    if (!element) return

    partitionRef.current = nextPartition
    element.partition = nextPartition
    element.setAttribute('partition', nextPartition)
    if (element.src !== url) element.src = url

    syncControlsRef(controlsRefRef.current, element, reportHistory)
  }, [url])

  return <div ref={mountRef} className="flex h-full min-h-0 w-full flex-1 overflow-hidden rounded-md border border-border bg-card" aria-label="网页浏览" />
}