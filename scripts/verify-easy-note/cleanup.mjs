import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const runId = process.argv.includes('--run-id')
  ? process.argv[process.argv.indexOf('--run-id') + 1]
  : process.env.VERIFY_RUN_ID

if (!runId) {
  console.error('cleanup: pass --run-id <id> or set VERIFY_RUN_ID')
  process.exit(1)
}

const launcherPath = path.join(root, '.scratch/verify-easy-note', runId, 'launcher.json')
if (!fs.existsSync(launcherPath)) {
  console.error('cleanup: no launcher for run', runId)
  process.exit(1)
}

const launcher = JSON.parse(fs.readFileSync(launcherPath, 'utf8'))
const pid = launcher.pid
if (!pid) {
  console.error('cleanup: launcher missing pid')
  process.exit(1)
}

try {
  if (process.platform === 'win32') {
    execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' })
  } else {
    process.kill(-pid, 'SIGTERM')
  }
  console.log('cleanup: stopped pid', pid, 'run', runId)
} catch {
  console.error('cleanup: could not stop pid', pid, '(already exited?)')
}
