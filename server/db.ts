import { readdir, readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { DsqlSigner } from '@aws-sdk/dsql-signer'
import postgres from 'postgres'

/**
 * Postgres in development and tests, Aurora DSQL on AWS. DSQL speaks Postgres, except that:
 * - nothing locks: when two transactions clash, the later one fails with 40001 and has to be
 *   run again. The API turns that into `busy`, which the web app retries; see also `retry`.
 * - it sorts text by byte, so sort names with lower().
 */
export function connect(database: { url: string } | { dsqlHost: string }) {
  const options = {
    transform: postgres.camel,
    onnotice: () => {},
    // Asks for the types of arrays, which we don't use, on each new connection.
    fetch_types: false,
  }
  if ('url' in database) return postgres(database.url, options)
  const host = database.dsqlHost
  // Tokens last 15 minutes and are only checked on connecting, so each connection gets its own.
  const signer = new DsqlSigner({ hostname: host })
  return postgres({
    ...options,
    host,
    username: 'admin',
    database: 'postgres',
    password: () => signer.getDbConnectAdminAuthToken(),
    ssl: 'verify-full',
    max: 2, // Each Lambda instance answers one request at a time.
    max_lifetime: 30 * 60, // DSQL ends connections after an hour.
  })
}

export type Sql = ReturnType<typeof connect>

const codeOf = (error: unknown) => (error as { code?: string } | null)?.code

/** Another transaction got there first, and this one changed nothing. */
export const isConflict = (error: unknown) => codeOf(error) === '40001'

/** Runs again on a conflict. For writes that must not be lost, such as after calling GitHub. */
export async function retry<T>(run: () => PromiseLike<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run()
    } catch (error) {
      if (!isConflict(error) || attempt === 5) throw error
      await sleep(Math.random() * 50 * 2 ** attempt)
    }
  }
}

const directory = new URL('./migrations/', import.meta.url)
const createTable = 'create table if not exists migrations (name text primary key, ran_at timestamptz not null default now())'

async function migrations() {
  const files = (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort()
  return Promise.all(files.map(async (name) => ({ name, statements: split(await readFile(new URL(name, directory), 'utf8')) })))
}

/** Statements end with a semicolon at the end of a line. */
export const split = (text: string) =>
  text
    .replace(/^\s*--.*$/gm, '')
    .split(/;\s*$/m)
    .map((statement) => statement.trim())
    .filter(Boolean)

/** Runs migrations that haven't run yet: each in one transaction, one server at a time. */
export async function migrate(sql: Sql) {
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(7236001)`
    await tx.unsafe(createTable)
    const done = new Set((await tx<{ name: string }[]>`select name from migrations`).map((row) => row.name))
    for (const { name, statements } of await migrations()) {
      if (done.has(name)) continue
      // Postgres builds indexes straight away, and has no word for it.
      for (const statement of statements) await tx.unsafe(statement.replace(/^create (unique )?index async/i, 'create $1index'))
      await tx`insert into migrations (name) values (${name})`
    }
  })
}

const alreadyThere = ['42P07', '42710', '42701'] // Table or index, constraint, column.

/**
 * The same for DSQL, which allows one schema change per transaction and none alongside writes.
 * A migration that stopped part-way is picked up again: what it made already is skipped.
 * Deploys run one at a time, so there's no lock.
 */
export async function migrateDsql(sql: Sql) {
  await retry(() => sql.unsafe(createTable))
  const done = new Set((await retry(() => sql<{ name: string }[]>`select name from migrations`)).map((row) => row.name))
  const ran: string[] = []
  for (const { name, statements } of await migrations()) {
    if (done.has(name)) continue
    for (const statement of statements) {
      try {
        await retry(() => sql.unsafe(statement))
      } catch (error) {
        if (!alreadyThere.includes(codeOf(error) ?? '')) throw error
      }
    }
    await retry(() => sql`insert into migrations (name) values (${name})`)
    ran.push(name)
  }
  return ran
}
