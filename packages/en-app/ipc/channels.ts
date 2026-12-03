import type { IpcDomain } from './domains'

export type IpcChannelRegistration = {
  readonly channel: string
  readonly domain: IpcDomain
}

/** 全部 preload 侧 `ipcRenderer.invoke` 通道（单一真相来源）。 */
export const IPC_INVOKE_CHANNELS = [
  { channel: 'easy-note:deepseek-analyze', domain: 'ai' },
  { channel: 'easy-note:deepseek-ask', domain: 'ai' },
  { channel: 'easy-note:note-tidy', domain: 'ai' },
  { channel: 'easy-note:subtitle-translate', domain: 'ai' },
  { channel: 'easy-note:note-run-cancel', domain: 'ai' },
  { channel: 'easy-note:platform-session:get', domain: 'platform' },
  { channel: 'easy-note:platform-session:save', domain: 'platform' },
  { channel: 'easy-note:platform-session:remove', domain: 'platform' },
  { channel: 'easy-note:platform-fetch', domain: 'platform' },
  { channel: 'easy-note:platform-browser:open', domain: 'platform-browser' },
  { channel: 'easy-note:platform-browser:login', domain: 'platform-browser' },
  { channel: 'easy-note:platform-browser:select', domain: 'platform-browser' },
  { channel: 'easy-note:platform-browser:get-session', domain: 'platform-browser' },
  { channel: 'easy-note:platform-browser:unbind', domain: 'platform-browser' },
  { channel: 'easy-note:media:open', domain: 'media' },
  { channel: 'easy-note:media:close', domain: 'media' },
  { channel: 'easy-note:markdown-export', domain: 'export' },
  { channel: 'easy-note:complete-note:open', domain: 'complete-note' },
  { channel: 'easy-note:complete-note:read', domain: 'complete-note' },
  { channel: 'easy-note:complete-note:copy', domain: 'complete-note' },
  { channel: 'easy-note:complete-note:export', domain: 'complete-note' },
  { channel: 'easy-note:complete-note:open-link', domain: 'complete-note' },
  { channel: 'easy-note:youtube-proxy:get', domain: 'settings' },
  { channel: 'easy-note:youtube-proxy:save', domain: 'settings' },
  { channel: 'easy-note:ai-config:get', domain: 'settings' },
  { channel: 'easy-note:ai-config:save', domain: 'settings' },
  { channel: 'easy-note:workspace:save', domain: 'workspace' },
  { channel: 'easy-note:workspace:load', domain: 'workspace' },
  { channel: 'easy-note:analysis:save', domain: 'workspace' },
  { channel: 'easy-note:conversation:save', domain: 'workspace' },
  { channel: 'easy-note:data:clear', domain: 'workspace' },
] as const satisfies readonly IpcChannelRegistration[]

export type IpcInvokeChannel = (typeof IPC_INVOKE_CHANNELS)[number]['channel']

const channelSet = new Set<string>(IPC_INVOKE_CHANNELS.map((entry) => entry.channel))

export function assertKnownInvokeChannel(channel: string): asserts channel is IpcInvokeChannel {
  if (!channelSet.has(channel)) throw new Error(`未知 IPC invoke 通道: ${channel}`)
}

export function channelsByDomain(domain: IpcDomain): readonly string[] {
  return IPC_INVOKE_CHANNELS.filter((entry) => entry.domain === domain).map((entry) => entry.channel)
}