export const UI_LOCALE_STORAGE_KEY = 'easy-note.ui-locale'

export const SUPPORTED_UI_LOCALES = ['zh-CN', 'en'] as const
export type UiLocale = (typeof SUPPORTED_UI_LOCALES)[number]

export function normalizeUiLocale(value: unknown): UiLocale | null {
  if (value === 'zh-CN' || value === 'en') return value
  return null
}

export function detectInitialLocale(navigatorLanguage = typeof navigator !== 'undefined' ? navigator.language : 'zh-CN'): UiLocale {
  const lower = navigatorLanguage.toLowerCase()
  if (lower.startsWith('zh')) return 'zh-CN'
  if (lower.startsWith('en')) return 'en'
  return 'zh-CN'
}

export function readStoredUiLocale(storage: Pick<Storage, 'getItem'> = globalThis.localStorage): UiLocale | null {
  try {
    return normalizeUiLocale(storage.getItem(UI_LOCALE_STORAGE_KEY))
  } catch {
    return null
  }
}

export function writeStoredUiLocale(locale: UiLocale, storage: Pick<Storage, 'setItem'> = globalThis.localStorage): void {
  storage.setItem(UI_LOCALE_STORAGE_KEY, locale)
}