import { type FormEvent, useEffect, useState } from 'react'
import type { AiConfigPublicView, AiConfigSaveInput } from '../application/ai-config'
import { Button } from '../components/ui/button'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'

export type AiConfigBridge = {
  get(): Promise<AiConfigPublicView>
  save(input: AiConfigSaveInput): Promise<AiConfigPublicView>
}

export type AiConfigSettingsPageProps = {
  readonly bridge?: AiConfigBridge
}

export function AiConfigSettingsPage({ bridge = window.easyNote?.aiConfig }: AiConfigSettingsPageProps) {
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
      setError('仅桌面应用可配置 AI 连接')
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
      setError('加载 AI 配置失败')
      setReady(true)
    })
    return () => { active = false }
  }, [bridge])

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
      setFeedback('AI 配置已保存')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'AI 配置保存失败')
    } finally {
      setSaving(false)
    }
  }

  return <section className="px-5 py-4" aria-label="AI 配置">
    <p className="mb-1 text-[11px] font-medium uppercase tracking-widest text-muted-foreground">应用设置</p>
    <h2 className="m-0 text-lg font-semibold">AI 配置</h2>
    <p className="text-xs text-muted-foreground">视频分析与笔记对话共用此连接。密钥仅保存在本机主进程，不会显示完整内容。</p>
    <form className="mt-4 grid gap-4" onSubmit={(event) => { void save(event) }}>
      <div className="grid gap-1.5">
        <Label htmlFor="ai-config-api-key" className="text-xs text-muted-foreground">API Key</Label>
        <Input
          id="ai-config-api-key"
          type="password"
          name="ai-config-api-key"
          autoComplete="off"
          placeholder={hasStoredKey ? '已配置' : '填写 DeepSeek 或兼容服务的 API Key'}
          value={apiKeyInput}
          disabled={!ready || saving || !bridge}
          onChange={(event) => { setApiKeyInput(event.target.value); setFeedback('') }}
        />
        {hasStoredKey && !apiKeyInput && <p className="text-xs text-muted-foreground">已配置密钥；留空保存将沿用当前密钥。</p>}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="ai-config-base-url" className="text-xs text-muted-foreground">服务根地址</Label>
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
        <Label htmlFor="ai-config-model" className="text-xs text-muted-foreground">模型名称</Label>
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
      <Button type="submit" disabled={!ready || saving || !bridge}>保存 AI 配置</Button>
    </form>
    {feedback && <p role="status">{feedback}</p>}
    {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
  </section>
}
