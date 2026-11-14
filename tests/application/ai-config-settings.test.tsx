import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_AI_BASE_URL, DEFAULT_AI_MODEL } from '../../src/application/ai-config'
import { AiConfigSettingsPage, type AiConfigBridge } from '../../src/renderer/ai-config-settings'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function bridgeWith(overrides: Partial<AiConfigBridge> = {}): AiConfigBridge {
  return {
    get: vi.fn(async () => ({
      saved: true,
      hasApiKey: true,
      baseUrl: DEFAULT_AI_BASE_URL,
      model: DEFAULT_AI_MODEL,
    })),
    save: vi.fn(async () => ({
      saved: true,
      hasApiKey: true,
      baseUrl: DEFAULT_AI_BASE_URL,
      model: DEFAULT_AI_MODEL,
    })),
    ...overrides,
  }
}

describe('AI 配置设置组件', () => {
  it('已有密钥时显示已配置占位', async () => {
    render(<AiConfigSettingsPage bridge={bridgeWith()} />)
    await waitFor(() => expect(screen.getByLabelText('API Key')).toHaveAttribute('placeholder', '已配置'))
    expect(screen.getByText(/已配置密钥/)).toBeVisible()
  })

  it('留空保存时向主进程传递空 apiKey 字符串', async () => {
    const bridge = bridgeWith()
    render(<AiConfigSettingsPage bridge={bridge} />)
    await waitFor(() => expect(screen.getByLabelText('服务根地址')).toHaveValue(DEFAULT_AI_BASE_URL))
    fireEvent.click(screen.getByRole('button', { name: '保存 AI 配置' }))
    await waitFor(() => expect(bridge.save).toHaveBeenCalledWith({
      apiKey: '',
      baseUrl: DEFAULT_AI_BASE_URL,
      model: DEFAULT_AI_MODEL,
    }))
  })

  it('非法地址保存失败且不误报成功', async () => {
    const bridge = bridgeWith({
      save: vi.fn(async () => {
        throw new Error('服务根地址无效，请填写以 http:// 或 https:// 开头且不带查询参数或用户信息的地址。')
      }),
    })
    render(<AiConfigSettingsPage bridge={bridge} />)
    await waitFor(() => expect(screen.getByLabelText('服务根地址')).toBeEnabled())
    fireEvent.change(screen.getByLabelText('服务根地址'), { target: { value: 'not-a-url' } })
    fireEvent.click(screen.getByRole('button', { name: '保存 AI 配置' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('服务根地址无效')
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
