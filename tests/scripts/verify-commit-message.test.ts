import { describe, expect, it } from 'vitest'
import {
  MAX_COMMIT_MESSAGE_LENGTH,
  validateCommitMessage,
} from '../../scripts/verify-commit-message.mjs'

describe('validateCommitMessage', () => {
  it('accepts a valid subject', () => {
    expect(validateCommitMessage('feat: 新增系统托盘')).toBeNull()
    expect(validateCommitMessage('fix: 修复首页高度')).toBeNull()
    expect(validateCommitMessage('docs: 补充提交规范')).toBeNull()
    expect(validateCommitMessage('styles: 统一工作区配色')).toBeNull()
  })

  it('rejects invalid prefix or format', () => {
    expect(validateCommitMessage('[feat]: 带方括号前缀')).not.toBeNull()
    expect(validateCommitMessage('wip: 未知类型')).not.toBeNull()
    expect(validateCommitMessage('feat 缺少冒号')).not.toBeNull()
  })

  it('rejects empty body and overlong body', () => {
    expect(validateCommitMessage('feat: ')).not.toBeNull()
    expect(validateCommitMessage('feat:   ')).not.toBeNull()
    const long = 'x'.repeat(MAX_COMMIT_MESSAGE_LENGTH + 1)
    expect(validateCommitMessage(`chore: ${long}`)).not.toBeNull()
  })
})