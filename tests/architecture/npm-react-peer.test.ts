// @vitest-environment node
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = join(import.meta.dirname, '../..')
const packageJson = JSON.parse(
  readFileSync(join(repoRoot, 'package.json'), 'utf8'),
) as { dependencies?: Record<string, string> }

/** @earendil-works/chord@1.5.x 声明 peer react 19.3.0；CI 的 npm ci 在 latest 漂移时会 ERESOLVE。 */
const CHORD_REACT_PEER = '19.3.0'

describe('React 版本与 Chord peer 对齐', () => {
  it('react / react-dom 固定为 Chord 要求的版本，而非 latest', () => {
    expect(packageJson.dependencies?.react).toBe(CHORD_REACT_PEER)
    expect(packageJson.dependencies?.['react-dom']).toBe(CHORD_REACT_PEER)
  })
})