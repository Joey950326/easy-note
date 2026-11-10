/// <reference types="vite/client" />

import type { AnalysisInput, AnalysisResult } from './application/ports'

declare global {
  interface Window {
    readonly easyNote?: {
      readonly ai: {
        analyze(input: AnalysisInput): Promise<AnalysisResult>
      }
    }
  }
}

export {}
