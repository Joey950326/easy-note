import type { ApplicationServices } from '@en-app/ports'
import { ElectronPlatformBrowser, type PlatformBrowserBoundary } from '@en-platform/common/platform-browser'

/** 与 sessionStoreFor 一致：优先使用 preload 注入的主进程边界，避免启动时快照落到 WindowPlatformBrowser。 */
export function platformBrowserFor(services: ApplicationServices): PlatformBrowserBoundary | undefined {
  const bridge = typeof window !== 'undefined' ? window.easyNote?.platformBrowser : undefined
  if (bridge) return new ElectronPlatformBrowser(bridge)
  return services.platformBrowser
}