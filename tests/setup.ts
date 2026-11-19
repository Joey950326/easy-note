import '@testing-library/jest-dom/vitest'
import { initI18n } from '@en-i18n'

await initI18n({ lng: 'zh-CN' })

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

Object.defineProperty(globalThis, 'ResizeObserver', {
  writable: true,
  configurable: true,
  value: ResizeObserverMock,
})
