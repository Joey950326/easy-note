import path from 'node:path'
import { execFileSync, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)

function resolveElectronBinary() {
  const packageJson = require.resolve('electron/package.json')
  return path.join(path.dirname(packageJson), 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron')
}

function runNoteRunLoadRunner(timeoutMs: number): Promise<{ exitCode: number | null; output: string }> {
  const electronBinary = resolveElectronBinary()
  const runnerPath = path.resolve(import.meta.dirname, 'note-run-load-runner.cjs')
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }

  return new Promise((resolve, reject) => {
    const child = spawn(electronBinary, [runnerPath], { cwd: process.cwd(), env, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', (chunk) => { output += chunk.toString() })
    child.stderr.on('data', (chunk) => { output += chunk.toString() })
    child.on('error', reject)

    const timer = setTimeout(() => {
      child.kill()
      reject(new Error(`note-run load runner timed out after ${timeoutMs}ms`))
    }, timeoutMs)

    child.on('close', (exitCode) => {
      clearTimeout(timer)
      resolve({ exitCode, output })
    })
  })
}

describe('主进程 note-run 模块加载', () => {
  it('主进程加载笔记运行模块时不再因为 TypeScript 参数属性失败', async () => {
    execFileSync(process.execPath, [path.resolve('scripts/bundle-note-run.mjs')], { cwd: process.cwd(), stdio: 'pipe' })
    const { exitCode, output } = await runNoteRunLoadRunner(20_000)
    expect(exitCode).toBe(0)
    expect(output).toContain('NOTE_RUN_MODULE_OK')
    expect(output).not.toMatch(/ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX/)
  }, 25_000)
})