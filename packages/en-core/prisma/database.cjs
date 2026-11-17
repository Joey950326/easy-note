function createPrismaDatabase({ fs, path, PrismaClient, resolveDatabaseFile, resolveMigrationRoots }) {
  let databasePromise

  async function database() {
    if (!databasePromise) {
      const client = new PrismaClient({ datasources: { db: { url: `file:${resolveDatabaseFile()}` } } })
      databasePromise = initializeDatabase(client).then(() => client)
    }
    return databasePromise
  }

  async function initializeDatabase(client) {
    await client.$connect()
    await client.$executeRawUnsafe(
      'CREATE TABLE IF NOT EXISTS "_easy_note_migrations" ("name" TEXT NOT NULL PRIMARY KEY, "appliedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)',
    )
    const migrationRoot = resolveMigrationRoots().find((candidate) => fs.existsSync(candidate))
    if (!migrationRoot) throw new Error('Prisma migration files not found')
    const migrations = fs
      .readdirSync(migrationRoot)
      .filter((name) => name !== 'migration_lock.toml')
      .sort()
    for (const name of migrations) {
      const applied = await client.$queryRawUnsafe('SELECT "name" FROM "_easy_note_migrations" WHERE "name" = ?', name)
      if (applied.length) continue
      const sql = fs.readFileSync(path.join(migrationRoot, name, 'migration.sql'), 'utf8')
      for (const statement of sql
        .split(/;\s*(?:\r?\n|$)/)
        .map((value) => value.replace(/--[^\n]*/g, '').trim())
        .filter(Boolean)) {
        await client.$executeRawUnsafe(statement)
      }
      await client.$executeRawUnsafe('INSERT INTO "_easy_note_migrations" ("name") VALUES (?)', name)
    }
  }

  return { database }
}

module.exports = { createPrismaDatabase }