import { execFileSync, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { createInterface } from 'node:readline'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repo = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(import.meta.url)
const versionPart = '(0|[1-9][0-9]{0,4})'
const releaseBranchPattern = new RegExp(`^release/v${versionPart}\\.${versionPart}(?:\\.${versionPart})?$`)
const versionPattern = new RegExp(`^${versionPart}\\.${versionPart}\\.${versionPart}$`)

export function isWindowsVersion(version) {
  return versionPattern.test(version) && version.split('.').every(part => Number(part) <= 65535)
}

/** @param {string} tag refs/tags/v1.2.3 或 v1.2.3 */
export function parseVersionFromTag(tag) {
  const trimmed = tag.replace(/^refs\/tags\//, '').trim()
  const match = /^v?(\d+\.\d+\.\d+)$/.exec(trimmed)
  const version = match?.[1] ?? ''
  return version && isWindowsVersion(version) ? version : ''
}

/** CI / 非交互：仅从环境变量或 tag 解析，不读分支名。 */
export function resolvePackageVersion({ env = process.env } = {}) {
  const fromEnv = env.EASY_NOTE_PACKAGE_VERSION?.trim() ?? ''
  if (fromEnv && isWindowsVersion(fromEnv)) return fromEnv

  const ref = env.GITHUB_REF?.trim() ?? ''
  if (ref.startsWith('refs/tags/')) {
    const fromTag = parseVersionFromTag(ref)
    if (fromTag) return fromTag
  }

  return ''
}

function defaultVersionFor(branch) {
  const match = releaseBranchPattern.exec(branch)
  if (!match) return ''
  const version = `${match[1]}.${match[2]}.${match[3] ?? '0'}`
  return isWindowsVersion(version) ? version : ''
}

function currentBranch() {
  return execFileSync('git', ['branch', '--show-current'], { cwd: repo, encoding: 'utf8' }).trim()
}

async function confirmVersion(input, output, preferred) {
  const terminal = createInterface({ input, output })
  let interrupted = false
  terminal.on('SIGINT', () => {
    interrupted = true
    terminal.close()
  })
  terminal.setPrompt(preferred ? `请输入打包版本号（默认 ${preferred}）：` : '请输入打包版本号（例如 1.2.3）：')
  try {
    terminal.prompt()
    for await (const line of terminal) {
      if (interrupted) break
      const version = line.trim() || preferred
      if (isWindowsVersion(version)) return version
      output.write('请输入有效版本号：三段数字（如 1.2.3），每段 0–65535，不能有前导零。\n')
      terminal.prompt()
    }
  } finally {
    terminal.close()
  }
  throw new Error('未确认打包版本，已取消。')
}

function runCommand(program, args) {
  const executable = program === 'npm' ? process.env.npm_execpath : require.resolve('electron-builder/cli.js')
  if (!executable) throw new Error('请通过 npm run package:win 执行。')
  const result = spawnSync(process.execPath, [executable, ...args], { cwd: repo, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${program} ${args.join(' ')} 执行失败（${result.signal ?? result.status}）。`)
}

export async function packageWindows({
  input = process.stdin,
  output = process.stdout,
  readBranch = currentBranch,
  run = runCommand,
  env = process.env,
} = {}) {
  let version = resolvePackageVersion({ env })
  if (!version) {
    if (!input.isTTY || !output.isTTY) {
      throw new Error(
        '请在交互式终端运行 npm run package:win 并确认版本；CI 请设置 GITHUB_REF（tag）或 EASY_NOTE_PACKAGE_VERSION。',
      )
    }
    version = await confirmVersion(input, output, defaultVersionFor(readBranch()))
  }
  output.write(`开始打包 Easy Note ${version}（Windows x64）。\n`)
  run('npm', ['run', 'build'])
  // electron-builder merges extraMetadata before deriving the app and NSIS versions.
  run('electron-builder', [
    '--win',
    '--x64',
    `--config.extraMetadata.version=${version}`,
    '--publish',
    'never',
  ])
  run('npm', ['run', 'check:packaged-prisma'])
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  packageWindows().catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
