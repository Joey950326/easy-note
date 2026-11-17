import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  assertRegistryInvokeChannelsMatch,
  loadBundledInvokeChannels,
  missingRegistryChannels,
  readMainInvokeChannels,
  readPreloadInvokeChannels,
  registryInvokeChannels,
} from '../helpers/ipc-consistency'

const root = path.resolve(import.meta.dirname, '../..')

describe('IPC 契约一致性（electron 接缝）', () => {
  const invokeChannels = loadBundledInvokeChannels(root)

  it('注册表 invoke 通道与 preload 暴露能力一致', () => {
    const preloadChannels = readPreloadInvokeChannels(root, invokeChannels)
    assertRegistryInvokeChannelsMatch(preloadChannels, 'preload')
    expect(preloadChannels).toEqual(registryInvokeChannels())
  })

  it('注册表 invoke 通道与主进程 handler 注册一致（en-core + en-windows）', () => {
    const mainChannels = readMainInvokeChannels(root, invokeChannels)
    assertRegistryInvokeChannelsMatch(mainChannels, 'ipcMain 注册')
    expect(mainChannels).toEqual(registryInvokeChannels())
  })

  it('漏登记任一注册表通道时一致性检查失败', () => {
    const registry = registryInvokeChannels()
    const incomplete = registry.filter((_, index) => index !== 0)

    expect(missingRegistryChannels(registry, incomplete)).toEqual([registry[0]])
    expect(() => assertRegistryInvokeChannelsMatch(incomplete, 'fixture')).toThrow(/缺失:/)
  })
})