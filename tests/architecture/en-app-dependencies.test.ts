import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(import.meta.dirname, '../..')
const enAppDir = path.join(root, 'packages/en-app')

function readTsSources(dir: string): string[] {
  const out: string[] = []
  for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, name.name)
    if (name.isDirectory()) out.push(...readTsSources(full))
    else if (name.name.endsWith('.ts')) out.push(fs.readFileSync(full, 'utf8'))
  }
  return out
}

describe('en-app 包依赖方向', () => {
  it('不 import 其它 en-* 包', () => {
    const sources = readTsSources(enAppDir).join('\n')
    expect(sources).not.toMatch(/from ['"]@en-(ui|platform|core|windows|envs)/)
  })
})