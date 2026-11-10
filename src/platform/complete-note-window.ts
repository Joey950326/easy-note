import type { CompleteNoteWindowBoundary, CompleteNoteWindowInput } from '../application/ports'

export interface ElectronCompleteNoteWindowBridge {
  open(input: CompleteNoteWindowInput): Promise<void>
}

/** 渲染层只请求独立完整笔记窗口；窗口内的复制和导出由其安全 preload 提供。 */
export class ElectronCompleteNoteWindow implements CompleteNoteWindowBoundary {
  constructor(private readonly bridge: ElectronCompleteNoteWindowBridge) {}

  open(input: CompleteNoteWindowInput) {
    return this.bridge.open(input)
  }
}
