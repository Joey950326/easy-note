import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(import.meta.dirname, '../..')
const packages = ['en-app', 'en-ui', 'en-platform', 'en-core', 'en-windows', 'en-envs'] as const

describe('six-repository-packages skeleton', () => {
  it.each(packages)('has packages/%s directory', (name) => {
    expect(fs.existsSync(path.join(root, 'packages', name))).toBe(true)
  })
})