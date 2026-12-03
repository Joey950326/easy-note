// @vitest-environment node
import { PassThrough, Writable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import {
  packageWindows,
  parseVersionFromTag,
  resolvePackageVersion,
} from '../../scripts/package-win.mjs'

function start(
  branch: string,
  lines = '',
  interactive = true,
  env: NodeJS.ProcessEnv = {},
) {
  const input = Object.assign(new PassThrough(), { isTTY: interactive })
  let outputText = ''
  const output = Object.assign(new Writable({
    write(chunk, _encoding, done) { outputText += String(chunk); done() },
  }), { isTTY: interactive })
  const readBranch = vi.fn(() => branch)
  const run = vi.fn<(program: string, args: string[]) => void>()
  const pending = packageWindows({ input, output, readBranch, run, env })
  input.end(lines)
  return { pending, output: () => outputText, readBranch, run }
}

describe('Windows 打包版本确认', () => {
  it.each([['release/v1.1', '1.1.0'], ['release/v1.1.2', '1.1.2']])('从 %s 提示默认版本，回车确认', async (branch, version) => {
    const task = start(branch, '\n')
    await task.pending
    expect(task.output()).toContain(`默认 ${version}`)
    expect(task.run.mock.calls).toEqual([
      ['npm', ['run', 'build']],
      ['electron-builder', ['--win', '--x64', `--config.extraMetadata.version=${version}`, '--publish', 'never']],
      ['npm', ['run', 'check:packaged-prisma']],
    ])
  })

  it('允许用户覆盖 release 默认版本', async () => {
    const task = start('release/v1.1', '2.5.8\n')
    await task.pending
    expect(task.output()).toContain('默认 1.1.0')
    expect(task.run).toHaveBeenNthCalledWith(2, 'electron-builder', ['--win', '--x64', '--config.extraMetadata.version=2.5.8', '--publish', 'never'])
  })

  it.each(['main', '', 'release/v1.1-beta', 'release/v1.01', 'release/v1.65536'])('分支 %s 不提供合法默认版本，空输入后重新询问', async (branch) => {
    const task = start(branch, '\n2.5.0\n')
    await task.pending
    expect(task.output()).not.toContain('默认')
    expect(task.output()).toContain('请输入有效版本号')
    expect(task.run).toHaveBeenNthCalledWith(2, 'electron-builder', ['--win', '--x64', '--config.extraMetadata.version=2.5.0', '--publish', 'never'])
  })

  it('非法输入不能触发打包，重新询问直至合法', async () => {
    const task = start('release/v1.1', '1.2\n1.2.3-beta\n01.2.3\n1.2.65536\n1.2.3\n')
    await task.pending
    expect(task.output().match(/请输入有效版本号/g)).toHaveLength(4)
    expect(task.run).toHaveBeenCalledTimes(3)
    expect(task.run).toHaveBeenNthCalledWith(2, 'electron-builder', ['--win', '--x64', '--config.extraMetadata.version=1.2.3', '--publish', 'never'])
  })

  it('非交互且未提供版本时失败，即使有 release 分支默认值', async () => {
    const task = start('release/v1.1', '1.2.3\n', false)
    await expect(task.pending).rejects.toThrow('CI 请设置')
    expect(task.run).not.toHaveBeenCalled()
  })

  it('非交互时可用 GITHUB_REF tag 推导版本并打包', async () => {
    const task = start('main', '', false, { GITHUB_REF: 'refs/tags/v1.1.0' })
    await task.pending
    expect(task.run).toHaveBeenNthCalledWith(
      2,
      'electron-builder',
      ['--win', '--x64', '--config.extraMetadata.version=1.1.0', '--publish', 'never'],
    )
  })

  it('非交互时可用 EASY_NOTE_PACKAGE_VERSION 覆盖', async () => {
    const task = start('release/v1.1', '', false, { EASY_NOTE_PACKAGE_VERSION: '2.0.1' })
    await task.pending
    expect(task.run).toHaveBeenNthCalledWith(
      2,
      'electron-builder',
      ['--win', '--x64', '--config.extraMetadata.version=2.0.1', '--publish', 'never'],
    )
  })

  it('在确认前收到 EOF 时取消，不接受默认值', async () => {
    const task = start('release/v1.1')
    await expect(task.pending).rejects.toThrow('未确认打包版本')
    expect(task.run).not.toHaveBeenCalled()
  })

  it('构建失败时不继续生成安装器', async () => {
    const task = start('release/v1.1', '\n')
    task.run.mockImplementationOnce(() => { throw new Error('build failed') })
    await expect(task.pending).rejects.toThrow('build failed')
    expect(task.run).toHaveBeenCalledTimes(1)
  })
})

describe('resolvePackageVersion', () => {
  it('从 tag 解析语义化版本', () => {
    expect(parseVersionFromTag('v1.1.0')).toBe('1.1.0')
    expect(parseVersionFromTag('refs/tags/v2.3.4')).toBe('2.3.4')
    expect(parseVersionFromTag('refs/tags/v1.01.0')).toBe('')
  })

  it('优先级为 EASY_NOTE_PACKAGE_VERSION，其次 GITHUB_REF', () => {
    expect(
      resolvePackageVersion({
        env: {
          EASY_NOTE_PACKAGE_VERSION: '9.9.9',
          GITHUB_REF: 'refs/tags/v1.0.0',
        },
      }),
    ).toBe('9.9.9')
    expect(resolvePackageVersion({ env: { GITHUB_REF: 'refs/tags/v1.1.0' } })).toBe('1.1.0')
  })
})
