export const IPC_DOMAINS = [
  'ai',
  'platform',
  'platform-browser',
  'media',
  'export',
  'complete-note',
  'settings',
  'workspace',
] as const

export type IpcDomain = (typeof IPC_DOMAINS)[number]