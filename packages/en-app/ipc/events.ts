import type { IpcDomain } from './domains'
import { toIpcConstantKey } from './channel-keys'

export type IpcEventRegistration = {
  readonly channel: string
  readonly domain: IpcDomain
}

/** 主进程 → 渲染进程推送通道（非 invoke）。 */
export const IPC_EVENT_CHANNELS = [
  { channel: 'easy-note:platform-session:expired', domain: 'platform' },
] as const satisfies readonly IpcEventRegistration[]

export type IpcEventChannel = (typeof IPC_EVENT_CHANNELS)[number]['channel']

export const EVENT_CHANNELS = Object.freeze(
  Object.fromEntries(IPC_EVENT_CHANNELS.map((entry) => [toIpcConstantKey(entry.channel), entry.channel])),
) as Record<string, IpcEventChannel>