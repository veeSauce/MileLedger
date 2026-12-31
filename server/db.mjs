import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import pg from 'pg'
import { postgresConnectionConfig, postgresPoolConfig } from './pgConfig.mjs'

const cache = globalThis
const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations')

export const SCAN_CACHE_SQL = `
create table if not exists scan_cache (
  file_hash text not null,
  document_kind text not null default '',
  payload_json jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (file_hash, document_kind)
);
create index if not exists scan_cache_expires_at_idx on scan_cache (expires_at);
`

async function migrationFiles() {
  return (await readdir(migrationsDir).catch(() => [])).filter((file) => file.endsWith('.sql')).sort()
}

async function startLocal() {
  const db = new PGlite(process.env.NODE_ENV === 'production' ? undefined : '.pglite')
  try {
    await db.exec('create table if not exists schema_migrations (name text primary key)')
    const done = new Set((await db.query('select name from schema_migrations')).rows.map((row) => row.name))
    const files = await migrationFiles()
    for (const file of files.filter((name) => !done.has(name))) {
      const migration = await readFile(join(migrationsDir, file), 'utf8')
      await db.transaction(async (tx) => {
        await tx.exec(migration)
        await tx.query('insert into schema_migrations (name) values ($1)', [file])
      })
    }
    await db.exec(SCAN_CACHE_SQL)
    return db
  } catch (error) {
    await db.close().catch(() => undefined)
    throw error
  }
}

async function applyMigrations(query, exec) {
  await query('create table if not exists schema_migrations (name text primary key)')
  const done = new Set((await query('select name from schema_migrations')).rows.map((row) => row.name))
  const files = await migrationFiles()
  for (const file of files.filter((name) => !done.has(name))) {
    const migration = await readFile(join(migrationsDir, file), 'utf8')
    await exec(migration)
    await query('insert into schema_migrations (name) values ($1)', [file])
  }
  await query(SCAN_CACHE_SQL)
}

function migrationConnectionString(databaseUrl) {
  return process.env.DATABASE_URL_UNPOOLED?.trim() || databaseUrl
}

async function ensurePostgresSchema(databaseUrl) {
  cache.dbSchema ??= (async () => {
    const client = new pg.Client(postgresConnectionConfig(migrationConnectionString(databaseUrl)))
    await client.connect()
    try {
      await client.query("set lock_timeout = '60s'")
      await client.query('select pg_advisory_lock(7272741)')
      await applyMigrations(
        (text, params = []) => client.query(text, params),
        async (migration) => {
          await client.query('begin')
          try {
            await client.query(migration)
            await client.query('commit')
          } catch (error) {
            await client.query('rollback')
            throw error
          }
        },
      )
    } finally {
      await client.query('select pg_advisory_unlock(7272741)').catch(() => undefined)
      await client.end().catch(() => undefined)
    }
  })().catch((error) => {
    cache.dbSchema = undefined
    throw error
  })
  await cache.dbSchema
}

export async function sql(text, params = []) {
  const databaseUrl = process.env.DATABASE_URL?.trim() ?? ''
  if (databaseUrl !== '') {
    cache.dbPool ??= new pg.Pool(postgresPoolConfig(databaseUrl))
    await ensurePostgresSchema(databaseUrl)
    return (await cache.dbPool.query(text, params)).rows
  }
  const published =
    (process.env.CURSOR_APP_ID?.trim() ?? '') !== '' || (process.env.VERCEL?.trim() ?? '') !== ''
  const building =
    process.env.npm_lifecycle_event === 'build' || process.env.NEXT_PHASE === 'phase-production-build'
  if (published && !building) {
    throw new Error('DATABASE_URL is not set')
  }
  cache.dbLocal ??= startLocal().catch((error) => {
    cache.dbLocal = undefined
    throw error
  })
  return (await (await cache.dbLocal).query(text, params)).rows
}

export async function closeDb() {
  if (cache.dbPool) {
    const pool = cache.dbPool
    cache.dbPool = undefined
    await pool.end()
  }
  if (cache.dbLocal) {
    const pending = cache.dbLocal
    cache.dbLocal = undefined
    const db = await pending.catch(() => null)
    await db?.close?.()
  }
}
