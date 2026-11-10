import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('视频作者持久化回归', () => {
  it('Prisma Video 和 Electron 工作区恢复契约包含作者字段', () => {
    const schema = readFileSync('prisma/schema.prisma', 'utf8')
    const migration = readFileSync('prisma/migrations/20261111120000_add_video_author/migration.sql', 'utf8')
    const main = readFileSync('electron/main.cjs', 'utf8')

    expect(schema).toMatch(/model Video \{[\s\S]*author\s+String\?/)
    expect(migration).toContain('ALTER TABLE "Video" ADD COLUMN "author" TEXT')
    expect(main).toMatch(/create:\s*\{[^}]*author:/s)
    expect(main).toMatch(/update:\s*\{[^}]*author:/s)
    expect(main).toMatch(/function videoReference\(video\)[\s\S]*author:/)
  })
})
