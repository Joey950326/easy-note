export function toIpcConstantKey(channel: string): string {
  return channel
    .slice('easy-note:'.length)
    .replace(/:/g, '_')
    .replace(/-/g, '_')
    .toUpperCase()
}