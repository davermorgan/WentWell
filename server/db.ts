import { readdir, readFile } from 'node:fs/promises'
import postgres from 'postgres'

export function connect(url: string) {
  return postgres(url, { transform: postgres.camel, onnotice: () => {} })
}

export type Sql = ReturnType<typeof connect>

const directory = new URL('./migrations/', import.meta.url)

/** Runs migrations that haven't run yet, one server at a time. Tests can stop at one with `upTo`. */
export async function migrate(sql: Sql, upTo = '~') {
  const files = (await readdir(directory)).filter((file) => file.endsWith('.sql')).sort()
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(7236001)`
    await tx`create table if not exists migrations (name text primary key, ran_at timestamptz not null default now())`
    const done = new Set((await tx<{ name: string }[]>`select name from migrations`).map((row) => row.name))
    for (const file of files) {
      if (done.has(file) || file > upTo) continue
      await tx.unsafe(await readFile(new URL(file, directory), 'utf8'))
      await tx`insert into migrations (name) values (${file})`
    }
  })
}
