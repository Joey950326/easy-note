import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  isYouTubeHomepage,
  isYouTubeLoginAuxiliaryUrl,
  partitionForWorkspaceBrowseUrl,
  platformForBrowseUrl,
  preferYouTubeSingleLoadUrl,
} from '@en-app/browse-address'
import type { SupportedPlatform } from '@en-app/ports'

export type WorkspaceBrowseHistory = {
  readonly canGoBack: boolean
  readonly canGoForward: boolean
}

export type WorkspaceBrowseControls = {
  goBack: () => void
  goForward: () => void
  navigate: (url: string) => void
  reload: () => void
}

type WorkspaceWebview = HTMLElement & {
  src: string
  partition?: string
  addEventListener(type: string, listener: EventListener): void
  removeEventListener(type: string, listener: EventListener): void
  getURL?: () => string
  loadURL?: (url: string, options?: { extraHeaders: string }) => Promise<void>
  goBack?: () => void
  goForward?: () => void
  reload?: () => void
  clearHistory?: () => void
  canGoBack?: () => boolean
  canGoForward?: () => boolean
  isAudioMuted?: () => boolean
  setAudioMuted?: (muted: boolean) => void
}

type BrowseLoadPhase = 'loading' | 'ready' | 'failed'

const appPartition = 'persist:easy-note-app'
const guestBootstrapUrl = 'about:blank#easy-note-home'

function currentWebviewUrl(element: WorkspaceWebview): string {
  return element.getURL?.() || element.src
}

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
  onLoadPhase: (phase: BrowseLoadPhase) => void,
  onBootstrapReady: () => void,
): () => void {
  let documentReady = false
  let clearBootstrapHistory = false
  const updateUrl = () => {
    const next = currentWebviewUrl(element)
    if (!next || next === guestBootstrapUrl) return
    if (clearBootstrapHistory) {
      clearBootstrapHistory = false
      // The internal blank page is not a user-visible back destination.
      element.clearHistory?.()
    }
    onNavigate(next)
    reportHistory()
  }
  const markLoading = () => {
    if (documentReady) return
    onLoadPhase('loading')
  }
  const markReady = () => {
    if (currentWebviewUrl(element) === guestBootstrapUrl) {
      clearBootstrapHistory = true
      onBootstrapReady()
      return
    }
    documentReady = true
    onLoadPhase('ready')
    updateUrl()
  }
  const markFailed = (event: Event) => {
    const errorCode = 'errorCode' in event ? Number((event as Event & { errorCode?: number }).errorCode) : Number.NaN
    // Chromium -3 ERR_ABORTED：这次导航被下一次导航取消，不是页面打不开。
    if (errorCode === -3) return
    documentReady = false
    onLoadPhase('failed')
  }

  element.addEventListener('did-navigate', updateUrl)
  element.addEventListener('did-navigate-in-page', updateUrl)
  element.addEventListener('did-start-loading', markLoading)
  element.addEventListener('dom-ready', markReady)
  element.addEventListener('did-fail-load', markFailed)
  return () => {
    element.removeEventListener('did-navigate', updateUrl)
    element.removeEventListener('did-navigate-in-page', updateUrl)
    element.removeEventListener('did-start-loading', markLoading)
    element.removeEventListener('dom-ready', markReady)
    element.removeEventListener('did-fail-load', markFailed)
  }
}

function createWebview(
  onNavigate: (nextUrl: string) => void,
  reportHistory: () => void,
  onLoadPhase: (phase: BrowseLoadPhase) => void,
  onBootstrapReady: () => void,
): {
  element: WorkspaceWebview
  detach: () => void
} {
  const element = document.createElement('webview') as unknown as WorkspaceWebview
  element.className = 'workspace-webview'
  element.setAttribute('allowpopups', 'true')
  const detach = attachBrowseListeners(element, onNavigate, reportHistory, onLoadPhase, onBootstrapReady)
  return { element, detach }
}

function syncControlsRef(
  controlsRef: { current: WorkspaceBrowseControls | null } | undefined,
  element: WorkspaceWebview | null,
  reportHistory: () => void,
  navigate: WorkspaceBrowseControls['navigate'],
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
    navigate,
    reload: () => {
      const current = currentWebviewUrl(element)
      if (!current || current === guestBootstrapUrl) return
      const next = preferYouTubeSingleLoadUrl(current)
      if (next !== current && typeof element.loadURL === 'function') void element.loadURL(next).catch(() => undefined)
      else if (typeof element.reload === 'function') element.reload()
      reportHistory()
    },
  }
}

export function WorkspaceWebBrowse({
  url,
  hidden = false,
  muteAudio = false,
  onNavigate,
  onHistoryChange,
  controlsRef,
}: {
  readonly url: string
  readonly hidden?: boolean
  readonly muteAudio?: boolean
  readonly onNavigate: (nextUrl: string) => void
  readonly onHistoryChange?: (history: WorkspaceBrowseHistory) => void
  readonly controlsRef?: { current: WorkspaceBrowseControls | null }
}) {
  const { t } = useTranslation()
  const [loadPhase, setLoadPhase] = useState<BrowseLoadPhase>('loading')
  const mountRef = useRef<HTMLDivElement>(null)
  const webviewRef = useRef<WorkspaceWebview | null>(null)
  const visibleAudioMuted = useRef<boolean | null>(null)
  const pendingInitialUrlRef = useRef<string | null>(null)
  const requestedUrlRef = useRef<string | null>(null)
  const detachRef = useRef<(() => void) | null>(null)
  const partitionRef = useRef<string | null>(null)
  const stickyPlatformRef = useRef<SupportedPlatform | null>(null)
  const onNavigateRef = useRef(onNavigate)
  onNavigateRef.current = onNavigate
  const onHistoryChangeRef = useRef(onHistoryChange)
  onHistoryChangeRef.current = onHistoryChange
  const controlsRefRef = useRef(controlsRef)
  controlsRefRef.current = controlsRef
  const onLoadPhaseRef = useRef(setLoadPhase)
  onLoadPhaseRef.current = setLoadPhase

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
    visibleAudioMuted.current = null
    pendingInitialUrlRef.current = null
    requestedUrlRef.current = null
    partitionRef.current = null
    clearBrowseControls()
  }

  useEffect(() => () => {
    destroyWebview()
    stickyPlatformRef.current = null
  }, [])

  useEffect(() => {
    const mount = mountRef.current
    if (!mount || !url) return

    const browsePlatform = platformForBrowseUrl(url)
    if (browsePlatform) {
      stickyPlatformRef.current = browsePlatform
    } else if (!isYouTubeLoginAuxiliaryUrl(url)) {
      stickyPlatformRef.current = null
    }

    const loadUrl = preferYouTubeSingleLoadUrl(url)
    const nextPartition = partitionForWorkspaceBrowseUrl(url, appPartition, stickyPlatformRef.current)
    const needsNewWebview =
      !webviewRef.current || partitionRef.current !== nextPartition

    if (needsNewWebview) {
      destroyWebview()
      onLoadPhaseRef.current('loading')
      const { element, detach } = createWebview(
        (nextUrl) => onNavigateRef.current(nextUrl),
        reportHistory,
        (phase) => onLoadPhaseRef.current(phase),
        () => {
          const initialUrl = pendingInitialUrlRef.current
          if (!initialUrl || webviewRef.current !== element || !element.isConnected) return
          pendingInitialUrlRef.current = null
          void element.loadURL?.(initialUrl).catch(() => undefined)
        },
      )
      detachRef.current = detach
      webviewRef.current = element
      element.partition = nextPartition
      element.setAttribute('partition', nextPartition)
      // Let Electron attach the guest before its first network navigation. A cancelled
      // YouTube homepage navigation can hold Chromium's cache lock for 20 seconds.
      if (isYouTubeHomepage(url) && typeof element.loadURL === 'function') {
        pendingInitialUrlRef.current = loadUrl
        element.src = guestBootstrapUrl
      } else {
        element.src = loadUrl
      }
      mount.appendChild(element)
    }

    const element = webviewRef.current
    if (!element) return

    partitionRef.current = nextPartition
    const navigateExisting = (next: string) => {
      if (pendingInitialUrlRef.current) pendingInitialUrlRef.current = next
      else if (currentWebviewUrl(element) !== next) {
        onLoadPhaseRef.current('loading')
        // When an in-page navigation left src unchanged, assigning it again may
        // be a no-op. Use exactly one navigation either way.
        if (element.src === next && element.loadURL) void element.loadURL(next).catch(() => undefined)
        else element.src = next
      }
    }
    const reportRequestedUrl = (next: string) => {
      requestedUrlRef.current = next
      // Outside Electron the plain DOM element has no guest or navigation events.
      if (typeof element.getURL !== 'function') onNavigateRef.current(next)
    }
    if (requestedUrlRef.current !== loadUrl) {
      if (!needsNewWebview) navigateExisting(loadUrl)
      reportRequestedUrl(loadUrl)
    }

    syncControlsRef(controlsRefRef.current, element, reportHistory, (address) => {
      const next = preferYouTubeSingleLoadUrl(address)
      if (currentWebviewUrl(element) === next) {
        onNavigateRef.current(next)
        return
      }
      navigateExisting(next)
      reportRequestedUrl(next)
    })
  }, [url])

  useEffect(() => {
    const element = webviewRef.current
    if (!element?.setAudioMuted || !element.isAudioMuted) return
    const shouldMute = hidden || muteAudio
    try {
      if (shouldMute && visibleAudioMuted.current === null) {
        const muted = element.isAudioMuted()
        element.setAudioMuted(true)
        visibleAudioMuted.current = muted
      } else if (!shouldMute && visibleAudioMuted.current !== null) {
        element.setAudioMuted(visibleAudioMuted.current)
        visibleAudioMuted.current = null
      }
    } catch {
      // Electron can reject guest calls before dom-ready; retry when the load phase changes.
    }
  }, [hidden, muteAudio, loadPhase, url])

  const showOverlay = loadPhase !== 'ready'

  return (
    <div
      ref={mountRef}
      hidden={hidden}
      className={`relative h-full min-h-0 w-full flex-1 flex-col overflow-hidden rounded-md border border-border bg-card ${hidden ? 'hidden' : 'flex'}`}
      aria-label="网页浏览"
    >
      {showOverlay && (
        <div
          className="pointer-events-none absolute inset-0 z-[1] grid place-items-center bg-card text-xs text-muted-foreground"
          role={loadPhase === 'failed' ? 'alert' : 'status'}
          aria-live="polite"
        >
          {loadPhase === 'failed' ? t('workspace.browse.pageLoadFailed') : t('workspace.browse.pageLoading')}
        </div>
      )}
    </div>
  )
}