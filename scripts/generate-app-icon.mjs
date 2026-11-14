import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const svg = path.join(root, 'build', 'icon.svg')
const png = path.join(root, 'build', 'icon.png')
const ico = path.join(root, 'build', 'icon.ico')
const publicSvg = path.join(root, 'public', 'icon.svg')

if (!fs.existsSync(svg)) throw new Error(`Missing ${svg}`)

execFileSync('npx', ['--yes', 'sharp-cli', '-i', svg, '-o', png, 'resize', '512', '512'], { cwd: root, stdio: 'inherit', shell: true })
const pngBuffer = fs.readFileSync(png)
fs.writeFileSync(ico, execFileSync('npx', ['--yes', 'png-to-ico', png], { cwd: root, encoding: 'buffer', shell: true }))
fs.copyFileSync(svg, publicSvg)
console.log(`Wrote ${png}, ${ico}, refreshed ${publicSvg}`)
