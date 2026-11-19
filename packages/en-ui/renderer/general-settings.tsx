import type { ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Label } from '@/components/ui/label'
import { changeUiLocale } from '@en-i18n'

export function GeneralSettingsPage() {
  const { t, i18n } = useTranslation()

  function onLocaleChange(event: ChangeEvent<HTMLSelectElement>) {
    const next = event.target.value === 'en' ? 'en' : 'zh-CN'
    void changeUiLocale(next)
  }

  return (
    <section className="grid gap-3 p-4">
      <h3 className="m-0 text-sm font-semibold">{t('settings.sections.general')}</h3>
      <label className="grid max-w-xs gap-1.5">
        <Label className="text-xs text-muted-foreground">{t('settings.general.uiLocaleLabel')}</Label>
        <select
          className="rounded-md border border-border bg-input px-2 py-1.5 text-sm text-foreground"
          aria-label={t('settings.general.uiLocaleLabel')}
          value={i18n.language === 'en' ? 'en' : 'zh-CN'}
          onChange={onLocaleChange}
        >
          <option value="zh-CN">{t('settings.general.uiLocaleOptionZh')}</option>
          <option value="en">{t('settings.general.uiLocaleOptionEn')}</option>
        </select>
      </label>
    </section>
  )
}