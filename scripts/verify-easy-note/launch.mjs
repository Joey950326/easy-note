import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const runId = process.env.VERIFY_RUN_ID ?? `verify-${Date.now()}`
const scratch = path.join(root, '.scratch/verify-easy-note', runId)
fs.mkdirSync(scratch, { recursive: true })

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const child = spawn(npmCmd, ['run', 'dev'], {
  cwd: root,
  detached: true,
  stdio: 'ignore',
  shell: process.platform === 'win32',
})
child.unref()

const launcher = {
  runId,
  pid: child.pid,
  startedAt: new Date().toISOString(),
  command: 'npm run dev',
  url: 'http://127.0.0.1:5173/',
}
fs.writeFileSync(path.join(scratch, 'launcher.json'), JSON.stringify(launcher, null, 2))

console.log('launch: started', JSON.stringify(launcher))
