const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// Run outside the repository so development dependencies cannot hide missing packaged modules.
const resources = path.resolve(process.argv[2] || 'release/win-unpacked/resources')
const isolated = fs.mkdtempSync(path.join(os.tmpdir(), 'easy-note-packaged-prisma-'))
try {
  fs.cpSync(path.join(resources, 'node_modules'), path.join(isolated, 'node_modules'), { recursive: true })
  const program = `
    const { PrismaClient } = require('./node_modules/.prisma/client/default.js');
    const client = new PrismaClient({ datasources: { db: { url: 'file:./smoke.sqlite' } } });
    (async () => {
      try {
        const rows = await client.$queryRawUnsafe('SELECT 1 AS value');
        if (Number(rows[0].value) !== 1) throw new Error('Packaged database query failed');
        console.log('PASS: packaged Prisma client loads and queries SQLite in isolation');
      } finally { await client.$disconnect(); }
    })().catch(error => { console.error(error.message); process.exitCode = 1; });
  `
  const result = spawnSync(process.execPath, ['-e', program], {
    cwd: isolated,
    env: { ...process.env, NODE_PATH: '', PRISMA_QUERY_ENGINE_LIBRARY: path.join(resources, 'prisma-engine/query_engine-windows.dll.node') },
    encoding: 'utf8',
    timeout: 15000,
  })
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  if (result.error) throw result.error
  assert.equal(result.status, 0, 'Packaged Prisma runtime must load without repository dependencies')
} finally {
  fs.rmSync(isolated, { recursive: true, force: true })
}
