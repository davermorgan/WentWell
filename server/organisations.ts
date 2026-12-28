import type { FastifyInstance } from 'fastify'
import type { TransactionSql } from 'postgres'
import { z } from 'zod'
import type { OrganisationSummary, OrganisationView } from '../shared/types.ts'
import { requireOrganisationAdmin } from './access.ts'
import { type Context, HttpError, idFrom, parse } from './http.ts'
import { githubLogin, newInviteCode, personFields } from './teams.ts'

const name = z.string().trim().min(1).max(80)

export function organisationRoutes(app: FastifyInstance, { sql, live, github }: Context) {
  /** The user's organisations, each with the teams they can open. */
  app.get('/api/organisations', async (request) => {
    const me = request.user.id
    return sql<OrganisationSummary[]>`
      select o.id, o.name, a.user_id is not null as can_manage,
        coalesce(json_agg(json_build_object('id', t.id, 'name', t.name) order by lower(t.name), t.id)
          filter (where t.id is not null), '[]') as teams
      from organisations o
      left join organisation_admins a on a.organisation_id = o.id and a.user_id = ${me}
      left join teams t on t.organisation_id = o.id
        and (a.user_id is not null or exists (select from team_members where team_id = t.id and user_id = ${me}))
      where a.user_id is not null or t.id is not null
      group by o.id, a.user_id order by lower(o.name), o.id`
  })

  app.post('/api/organisations', async (request) => {
    if (!request.user.canCreateOrganisations) {
      throw new HttpError(403, 'not_allowed', 'You can’t create organisations here. Ask an admin to add you to a team.')
    }
    const input = parse(z.object({ name }), request.body)
    return sql.begin(async (tx) => {
      const [organisation] = await tx<{ id: string }[]>`insert into organisations ${tx(input)} returning id`
      await tx`insert into organisation_admins ${tx({ organisationId: organisation!.id, userId: request.user.id })}`
      return organisation!
    })
  })

  app.get('/api/organisations/:id', async (request): Promise<OrganisationView> => {
    const id = idFrom(request)
    await requireOrganisationAdmin(sql, id, request.user.id)
    const [[organisation], teams, people] = await Promise.all([
      sql<{ id: string; name: string }[]>`select id, name from organisations where id = ${id}`,
      sql<OrganisationView['teams']>`
        select t.id, t.name, (select count(*)::int from team_members where team_id = t.id) as member_count
        from teams t where t.organisation_id = ${id} order by lower(t.name), t.id`,
      sql<OrganisationView['people']>`
        select ${personFields(sql)}, a.user_id is not null as is_admin,
          (select coalesce(json_agg(t.name order by lower(t.name)), '[]') from team_members m join teams t on t.id = m.team_id
            where m.user_id = u.id and t.organisation_id = ${id}) as teams
        from users u
        left join organisation_admins a on a.user_id = u.id and a.organisation_id = ${id}
        where a.user_id is not null or exists (
          select from team_members m join teams t on t.id = m.team_id
          where m.user_id = u.id and t.organisation_id = ${id})
        order by lower(u.name), u.id`,
    ])
    return { ...organisation!, teams, people }
  })

  app.post('/api/organisations/:id/teams', async (request) => {
    const organisationId = idFrom(request)
    await requireOrganisationAdmin(sql, organisationId, request.user.id)
    const input = parse(z.object({ name, join: z.boolean() }), request.body)
    return sql.begin(async (tx) => {
      const [team] = await tx<{ id: string }[]>`
        insert into teams ${tx({ organisationId, name: input.name, inviteCode: newInviteCode() })} returning id`
      if (input.join) {
        await tx`insert into team_members ${tx({ teamId: team!.id, userId: request.user.id, role: 'admin' })}`
      }
      return team!
    })
  })

  app.post('/api/organisations/:id/admins', async (request) => {
    const organisationId = idFrom(request)
    await requireOrganisationAdmin(sql, organisationId, request.user.id)
    const { login } = parse(z.object({ login: githubLogin }), request.body)
    const userId = await github.findUser(request.user.id, login)
    await sql`insert into organisation_admins ${sql({ organisationId, userId })} on conflict do nothing`
    return {}
  })

  /** For someone already in the organisation. */
  app.put('/api/organisations/:id/admins/:userId', async (request) => {
    const id = idFrom(request)
    const userId = idFrom(request, 'userId')
    await requireOrganisationAdmin(sql, id, request.user.id)
    await sql`
      insert into organisation_admins (organisation_id, user_id)
      select distinct t.organisation_id, m.user_id from team_members m join teams t on t.id = m.team_id
      where t.organisation_id = ${id} and m.user_id = ${userId}
      on conflict do nothing`
    return {}
  })

  app.delete('/api/organisations/:id/admins/:userId', async (request) => {
    const id = idFrom(request)
    const userId = idFrom(request, 'userId')
    await requireOrganisationAdmin(sql, id, request.user.id)
    await sql.begin((tx) => removeAdmin(tx, id, userId))
    return {}
  })

  /** Takes someone out of every team, and stops them being an admin. */
  app.delete('/api/organisations/:id/people/:userId', async (request) => {
    const id = idFrom(request)
    const userId = idFrom(request, 'userId')
    await requireOrganisationAdmin(sql, id, request.user.id)
    const left = await sql.begin(async (tx) => {
      await removeAdmin(tx, id, userId)
      const teams = await tx<{ teamId: string }[]>`
        delete from team_members m using teams t
        where t.id = m.team_id and t.organisation_id = ${id} and m.user_id = ${userId} returning m.team_id`
      for (const { teamId } of teams) await tx`update teams set invite_code = ${newInviteCode()} where id = ${teamId}`
      return teams
    })
    for (const { teamId } of left) await live.changed(teamId)
    return {}
  })
}

/** Keeps at least one admin. */
async function removeAdmin(tx: TransactionSql, id: string, userId: string) {
  // A write that changes nothing, so that two admins removing each other at once clash, and one fails.
  await tx`update organisations set name = name where id = ${id}`
  await tx`delete from organisation_admins where organisation_id = ${id} and user_id = ${userId}`
  const [left] = await tx`select from organisation_admins where organisation_id = ${id} limit 1`
  if (!left) throw new HttpError(409, 'last_admin', 'An organisation needs at least one admin. Add another first.')
}
