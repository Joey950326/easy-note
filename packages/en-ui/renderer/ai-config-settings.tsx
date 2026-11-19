import { type FormEvent, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AiConfigPublicView, AiConfigSaveInput } from '@en-app/ai-config'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import { translateKnownErrorMessage } from './known-error-messages'

export type AiConfigBridge = {
  get(): Promise<AiConfigPublicView>
  save(input: AiConfigSaveInput): Promise<AiConfigPublicView>
}

export type AiConfigSettingsPageProps = {
  readonly bridge?: AiConfigBridge
}

export function AiConfigSettingsPage({ bridge = window.easyNote?.aiConfig }: AiConfigSettingsPageProps) {
  const { t } = useTranslation()
  const [baseUrl, setBaseUrl] = useState('')
  const [model, setModel] = useState('')
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [hasStoredKey, setHasStoredKey] = useState(false)
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    if (!bridge) {
      setReady(true)
      setError(t('settings.aiConfig.desktopOnly'))
      return () => { active = false }
    }
    void bridge.get().then((loaded) => {
      if (!active) return
      setBaseUrl(loaded.baseUrl)
      setModel(loaded.model)
      setHasStoredKey(loaded.hasApiKey)
      setApiKeyInput('')
      setReady(true)
    }).catch(() => {
      if (!active) return
      setError(t('settings.aiConfig.loadFailed'))
      setReady(true)
    })
    return () => { active = false }
  }, [bridge, t])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!bridge) return
    setSaving(true)
    setFeedback('')
    setError('')
    try {
      const saved = await bridge.save({
        apiKey: apiKeyInput,
        baseUrl,
        model,
      })
      setBaseUrl(saved.baseUrl)
      setModel(saved.model)
      setHasStoredKey(saved.hasApiKey)
      setApiKeyInput('')
      setFeedback(t('settings.aiConfig.saved'))
    } catch (cause) {
      const raw = cause instanceof Error ? cause.message : t('settings.aiConfig.saveFailed')
      setError(translateKnownErrorMessage(raw, t))
    } finally {
      setSaving(false)
    }
  }

  return <section className="px-5 py-4" aria-label={t('settings.aiConfig.ariaLabel')}>
    <p className="mb-1 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">{t('settings.common.eyebrow')}</p>
    <h2 className="m-0 text-lg font-semibold">{t('settings.aiConfig.title')}</h2>
    <p className="text-xs text-muted-foreground">{t('settings.aiConfig.description')}</p>
    <form className="mt-4 grid gap-4" onSubmit={(event) => { void save(event) }}>
      <div className="grid gap-1.5">
        <Label htmlFor="ai-config-api-key" className="text-xs text-muted-foreground">{t('settings.aiConfig.apiKeyLabel')}</Label>
        <Input
          id="ai-config-api-key"
          type="password"
          name="ai-config-api-key"
          autoComplete="off"
          placeholder={hasStoredKey ? t('settings.aiConfig.placeholderConfigured') : t('settings.aiConfig.placeholderApiKey')}
          value={apiKeyInput}
          disabled={!ready || saving || !bridge}
          onChange={(event) => { setApiKeyInput(event.target.value); setFeedback('') }}
        />
        {hasStoredKey && !apiKeyInput && <p className="text-xs text-muted-foreground">{t('settings.aiConfig.hintKeepKey')}</p>}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="ai-config-base-url" className="text-xs text-muted-foreground">{t('settings.aiConfig.baseUrlLabel')}</Label>
        <Input
          id="ai-config-base-url"
          type="text"
          name="ai-config-base-url"
          autoComplete="off"
          value={baseUrl}
          disabled={!ready || saving || !bridge}
          onChange={(event) => { setBaseUrl(event.target.value); setFeedback('') }}
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="ai-config-model" className="text-xs text-muted-foreground">{t('settings.aiConfig.modelLabel')}</Label>
        <Input
          id="ai-config-model"
          type="text"
          name="ai-config-model"
          autoComplete="off"
          value={model}
          disabled={!ready || saving || !bridge}
          onChange={(event) => { setModel(event.target.value); setFeedback('') }}
        />
      </div>
      <Button type="submit" disabled={!ready || saving || !bridge}>{t('settings.aiConfig.save')}</Button>
    </form>
    {feedback && <p role="status">{feedback}</p>}
    {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
  </section>
}