import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import zhTranslation from './locales/zh-CN/translation.json'
import enTranslation from './locales/en/translation.json'
import { detectInitialLocale, readStoredUiLocale, type UiLocale, writeStoredUiLocale } from './locale'

export { UI_LOCALE_STORAGE_KEY, detectInitialLocale, readStoredUiLocale, writeStoredUiLocale, type UiLocale }

export async function initI18n(options?: { readonly lng?: UiLocale }): Promise<typeof i18n> {
  const lng = options?.lng ?? readStoredUiLocale() ?? detectInitialLocale()

  if (!i18n.isInitialized) {
    await i18n.use(initReactI18next).init({
      resources: {
        'zh-CN': { translation: zhTranslation },
        en: { translation: enTranslation },
      },
      lng,
      fallbackLng: 'zh-CN',
      supportedLngs: ['zh-CN', 'en'],
      interpolation: { escapeValue: false },
    })
    return i18n
  }

  if (i18n.language !== lng) {
    await i18n.changeLanguage(lng)
  }
  return i18n
}

export function changeUiLocale(locale: UiLocale): Promise<void> {
  writeStoredUiLocale(locale)
  return i18n.changeLanguage(locale)
}

export default i18n