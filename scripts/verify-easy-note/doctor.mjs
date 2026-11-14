import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
if (pkg.name !== 'easy-note') {
  console.error('doctor: unexpected package name', pkg.name)
  process.exit(1)
}

const url = process.env.EASY_NOTE_VERIFY_URL ?? 'http://127.0.0.1:5173/'
let res
try {
  res = await fetch(url, { redirect: 'follow' })
} catch (cause) {
  console.error('doctor: cannot reach', url, cause?.message ?? cause)
  process.exit(1)
}

if (!res.ok) {
  console.error('doctor: HTTP', res.status, url)
  process.exit(1)
}

const body = await res.text()
if (!body.includes('root') && !body.toLowerCase().includes('easy')) {
  console.error('doctor: response does not look like Easy Note renderer')
  process.exit(1)
}

console.log('doctor: ok', url, 'package', pkg.name)
