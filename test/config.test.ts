import { expect, it } from 'vitest'
import { connect, migrate } from '../server/db.ts'
import { createTeam, startServer, withDatabase } from './harness.ts'

it('lets only the people listed create organisations', async () => {
  const server = await startServer({ creators: 'Ada, someone-else' })
  try {
    const [ada, bo] = await Promise.all([server.signIn('ada'), server.signIn('bo')])
    expect((await ada.call('POST', '/organisations', { name: 'x' })).status).toBe(200)
    expect((await bo.call('POST', '/organisations', { name: 'x' })).status).toBe(403)
  } finally {
    await server.stop()
  }
})

it('refreshes GitHub tokens that have run out, even for requests at once', async () => {
  const server = await startServer({ tokensExpireIn: 1 })
  try {
    const ada = await server.signIn('ada')
    const team = await createTeam(ada)
    const replies = await Promise.all([1, 2, 3].map(() => ada.call('GET', `/teams/${team}/repos`)))
    expect(replies.map(({ status }) => status)).toEqual([200, 200, 200])
  } finally {
    await server.stop()
  }
})

it('gives teams from before organisations one of their own, run by their admins', async () => {
  await withDatabase(async (url) => {
    const sql = connect(url)
    try {
      await migrate(sql, '001_init.sql')
      await sql`insert into users (github_id, login, name) values (1, 'ada', 'Ada'), (2, 'bo', 'Bo')`
      await sql`insert into teams (name, invite_code) values ('Platform', 'x')`
      await sql`
        insert into team_members select t.id, u.id, case u.login when 'ada' then 'admin' else 'member' end
        from teams t, users u`
      await migrate(sql)
      const rows = await sql`
        select o.name, u.login from teams t join organisations o on o.id = t.organisation_id
        join organisation_admins a on a.organisation_id = o.id join users u on u.id = a.user_id`
      expect([...rows]).toEqual([{ name: 'Platform', login: 'ada' }])
    } finally {
      await sql.end()
    }
  })
})
