import { describe, expect, it } from 'vitest'
import { LocalStorageSubtitlePreferences, loadSubtitlePreference, subtitlePreferenceKey } from '../../src/application/subtitle-preferences'

function storageFixture() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
}

describe('非敏感本机字幕偏好存储', () => {
  it('缺省中文，保存后新 adapter 实例恢复，不写工作区或认证键', async () => {
    const storage = storageFixture()
    storage.setItem('easy-note.workspace-snapshot', 'untouched workspace')
    const first = new LocalStorageSubtitlePreferences(storage)
    expect(await first.load()).toBe('zh-CN')
    await first.save('en')
    expect(await new LocalStorageSubtitlePreferences(storage).load()).toBe('en')
    await first.save('platform-default')
    expect(await new LocalStorageSubtitlePreferences(storage).load()).toBe('platform-default')
    expect(storage.getItem('easy-note.workspace-snapshot')).toBe('untouched workspace')
  })

  it.each(['', 'unknown', '{broken json', 'ja', 'null'])('旧版本/损坏值 %s 回退中文', async (value) => {
    const storage = storageFixture()
    storage.setItem(subtitlePreferenceKey, value)
    expect(await new LocalStorageSubtitlePreferences(storage).load()).toBe('zh-CN')
  })

  it('无 adapter 或读取失败默认中文；写入失败必须拒绝而非宣称成功', async () => {
    const preferences = new LocalStorageSubtitlePreferences({
      getItem: () => { throw new Error('storage denied') },
      setItem: () => { throw new Error('storage full') },
    })
    expect(await loadSubtitlePreference()).toBe('zh-CN')
    expect(await loadSubtitlePreference(preferences)).toBe('zh-CN')
    await expect(preferences.save('en')).rejects.toThrow('storage full')
  })
})
