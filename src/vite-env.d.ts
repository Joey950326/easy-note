/// <reference types="vite/client" />

import type { AnalysisInput, AnalysisResult } from './application/ports'
import type { PlatformSessionSecureBridge } from './application/persistence'

declare global {
  interface Window {
    readonly easyNote?: {
      readonly ai: {
        analyze(input: AnalysisInput): Promise<AnalysisResult>
      }
      readonly platformSession?: PlatformSessionSecureBridge
      readonly noteExport?: {
        exportMarkdown(filename: string, content: string): Promise<void>
      }
    }
  }
}

export {}
