import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { ICON_PATHS } = require('../packages/en-envs/icon-paths.cjs')

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const svg = path.join(root, ICON_PATHS.svgSource)
const png = path.join(root, ICON_PATHS.png)
const ico = path.join(root, ICON_PATHS.ico)
const publicSvg = path.join(root, ICON_PATHS.publicSvg)

if (!fs.existsSync(svg)) throw new Error(`Missing ${svg}`)

execFileSync('npx', ['--yes', 'sharp-cli', '-i', svg, '-o', png, 'resize', '512', '512'], { cwd: root, stdio: 'inherit', shell: true })
const pngBuffer = fs.readFileSync(png)
fs.writeFileSync(ico, execFileSync('npx', ['--yes', 'png-to-ico', png], { cwd: root, encoding: 'buffer', shell: true }))
fs.copyFileSync(svg, publicSvg)
console.log(`Wrote ${png}, ${ico}, refreshed ${publicSvg}`)
