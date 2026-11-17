import { IPC_INVOKE_CHANNELS } from './channels'

function toConstantKey(channel: string): string {
  return channel
    .slice('easy-note:'.length)
    .replace(/:/g, '_')
    .replace(/-/g, '_')
    .toUpperCase()
}

/** CJS 侧 handler 注册使用的 channel 常量表（源自 IPC 注册表，无第二份列表）。 */
export const INVOKE_CHANNELS = Object.freeze(
  Object.fromEntries(IPC_INVOKE_CHANNELS.map((entry) => [toConstantKey(entry.channel), entry.channel])),
) as Record<string, (typeof IPC_INVOKE_CHANNELS)[number]['channel']>