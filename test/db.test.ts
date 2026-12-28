import { expect, it } from 'vitest'
import { connect, migrate, migrateDsql, retry, type Sql, split } from '../server/db.ts'
import { withDatabase } from './harness.ts'

/** Postgres that refuses what Aurora DSQL would: more than one statement at once, and blocking index builds. */
function likeDsql(sql: Sql, failOnce: { on: RegExp; code: string }[] = []) {
  const ran: string[] = []
  const unsafe = async (statement: string) => {
    ran.push(statement)
    const failure = failOnce.findIndex(({ on }) => on.test(statement))
    if (failure >= 0) throw Object.assign(new Error('made up'), failOnce.splice(failure, 1)[0])
    expect(split(statement)).toHaveLength(1)
    if (/^create (unique )?index/i.test(statement)) expect(statement).toMatch(/index async/)
    await sql.unsafe(statement.replace('index async', 'index if not exists x_' + ran.length))
  }
  const like = ((...args: Parameters<Sql>) => sql(...args)) as unknown as Sql
  return { sql: Object.assign(like, { unsafe }) as Sql, ran }
}

const tables = (sql: Sql) => sql`
  select table_name, column_name, data_type, is_nullable from information_schema.columns
  where table_schema = 'public' order by 1, 2`

it('makes the same tables on DSQL as on Postgres, one statement at a time', async () => {
  await withDatabase(async (postgresUrl) => {
    await withDatabase(async (dsqlUrl) => {
      const [postgres, other] = [connect({ url: postgresUrl }), connect({ url: dsqlUrl })]
      try {
        await migrate(postgres)
        await migrate(postgres) // Nothing left to do.
        const dsql = likeDsql(other, [{ on: /create table teams/, code: '40001' }])
        expect(await migrateDsql(dsql.sql)).toEqual(['001_init.sql', '003_serverless.sql'])
        expect(await migrateDsql(dsql.sql)).toEqual([])
        expect([...(await tables(other))]).toEqual([...(await tables(postgres))])
      } finally {
        await Promise.all([postgres.end(), other.end()])
      }
    })
  })
})

it('picks up a DSQL migration that stopped part-way', async () => {
  await withDatabase(async (url) => {
    const sql = connect({ url })
    try {
      await expect(migrateDsql(likeDsql(sql, [{ on: /create table retros/, code: 'XX000' }]).sql)).rejects.toThrow('made up')
      expect(await migrateDsql(likeDsql(sql).sql)).toEqual(['001_init.sql', '003_serverless.sql'])
    } finally {
      await sql.end()
    }
  })
})

it('tries again after a conflict, and only then', async () => {
  let runs = 0
  const failing = (code: string, times: number) => async () => {
    if (++runs <= times) throw Object.assign(new Error('no'), { code })
    return runs
  }
  expect(await retry(failing('40001', 2))).toBe(3)
  runs = 0
  await expect(retry(failing('23505', 2))).rejects.toThrow('no')
  expect(runs).toBe(1)
})
