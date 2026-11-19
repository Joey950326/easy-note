import i18n from './init'
import { UI_LOCALE_STORAGE_KEY, normalizeUiLocale } from './locale'

/** Sync locale when another renderer entry writes the same storage key (e.g. complete note window). */
export function subscribeUiLocaleSync(): () => void {
  function onStorage(event: StorageEvent) {
    if (event.key !== UI_LOCALE_STORAGE_KEY || !event.newValue) return
    const locale = normalizeUiLocale(event.newValue)
    if (locale && i18n.language !== locale) {
      void i18n.changeLanguage(locale)
    }
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}