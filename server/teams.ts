import { randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Member, Outcome, RetroSummary, TeamSummary, TeamView } from '../shared/types.ts'
import type { Sql } from './db.ts'
import { type Context, HttpError, idFrom, notFound, parse } from './http.ts'

const newInviteCode = () => randomBytes(18).toString('base64url')

/** Throws unless the user is in the team. Every route goes through this. */
export async function requireMember(sql: Sql, teamId: string, userId: string): Promise<Member['role']> {
  const [row] = await sql<{ role: Member['role'] }[]>`
    select role from team_members where team_id = ${teamId} and user_id = ${userId}`
  if (!row) throw notFound()
  return row.role
}

async function requireAdmin(sql: Sql, teamId: string, userId: string) {
  if ((await requireMember(sql, teamId, userId)) !== 'admin') {
    throw new HttpError(403, 'admins_only', 'Only team admins can do this.')
  }
}

export function membersOf(sql: Sql, teamId: string) {
  return sql<Member[]>`
    select u.id, u.login, u.name, u.avatar_url, m.role
    from team_members m join users u on u.id = m.user_id
    where m.team_id = ${teamId} order by u.name, u.id`
}

export const outcomeFields = (sql: Sql) => sql`
  o.id, o.retro_id, r.title as retro_title, o.column_id, o.kind, o.body, o.owner_id,
  o.due_on::text as due_on, o.done, o.issue_url, o.issue_repo, o.issue_number`

export function teamRoutes(app: FastifyInstance, { sql, live }: Context) {
  app.get('/api/teams', async (request) => {
    return sql<TeamSummary[]>`
      select t.id, t.name from teams t join team_members m on m.team_id = t.id
      where m.user_id = ${request.user.id} order by t.name, t.id`
  })

  app.post('/api/teams', async (request) => {
    if (!request.user.canCreateTeams) {
      throw new HttpError(403, 'invite_only', 'Ask a team admin for an invite link.')
    }
    const { name } = parse(z.object({ name: z.string().trim().min(1).max(80) }), request.body)
    return sql.begin(async (tx) => {
      const [team] = await tx<{ id: string }[]>`
        insert into teams ${tx({ name, inviteCode: newInviteCode() })} returning id`
      await tx`insert into team_members ${tx({ teamId: team!.id, userId: request.user.id, role: 'admin' })}`
      return team!
    })
  })

  app.get('/api/teams/:id', async (request): Promise<TeamView> => {
    const id = idFrom(request)
    const role = await requireMember(sql, id, request.user.id)
    const [[team], members, retros, openActions] = await Promise.all([
      sql<{ id: string; name: string; inviteCode: string }[]>`
        select id, name, invite_code from teams where id = ${id}`,
      membersOf(sql, id),
      sql<(Omit<RetroSummary, 'meetingAt' | 'createdAt'> & { meetingAt: Date | null; createdAt: Date })[]>`
        select id, title, phase, meeting_at, created_at from retros
        where team_id = ${id} order by created_at desc, id`,
      sql<Outcome[]>`
        select ${outcomeFields(sql)} from outcomes o join retros r on r.id = o.retro_id
        where r.team_id = ${id} and o.kind = 'action' and not o.done
        order by o.due_on nulls last, o.created_at`,
    ])
    if (!team) throw notFound()
    return {
      ...team,
      inviteCode: role === 'admin' ? team.inviteCode : null,
      members,
      retros: retros.map((retro) => ({
        ...retro,
        meetingAt: retro.meetingAt?.toISOString() ?? null,
        createdAt: retro.createdAt.toISOString(),
      })),
      openActions,
    }
  })

  app.post('/api/teams/:id/invite', async (request) => {
    const id = idFrom(request)
    await requireAdmin(sql, id, request.user.id)
    await sql`update teams set invite_code = ${newInviteCode()} where id = ${id}`
    live.changed(id)
    return {}
  })

  app.delete('/api/teams/:id/members/:userId', async (request) => {
    const id = idFrom(request)
    const userId = idFrom(request, 'userId')
    if (userId === request.user.id) await requireMember(sql, id, userId)
    else await requireAdmin(sql, id, request.user.id)
    await sql.begin(async (tx) => {
      const admins = await tx<{ userId: string }[]>`
        select user_id from team_members where team_id = ${id} and role = 'admin' for update`
      if (admins.length === 1 && admins[0]!.userId === userId) {
        throw new HttpError(409, 'last_admin', 'You are the only admin, so you can’t leave the team.')
      }
      await tx`delete from team_members where team_id = ${id} and user_id = ${userId}`
    })
    live.changed(id)
    return {}
  })

  const invited = async (code: unknown) => {
    const [team] = await sql<TeamSummary[]>`select id, name from teams where invite_code = ${String(code)}`
    if (!team) throw new HttpError(404, 'bad_invite', 'This invite link no longer works. Ask for a new one.')
    return team
  }

  app.get<{ Params: { code: string } }>('/api/invites/:code', async (request) => invited(request.params.code))

  app.post<{ Params: { code: string } }>('/api/invites/:code', async (request) => {
    const team = await invited(request.params.code)
    await sql`
      insert into team_members ${sql({ teamId: team.id, userId: request.user.id, role: 'member' })}
      on conflict do nothing`
    live.changed(team.id)
    return team
  })

  app.get(
    '/api/teams/:id/live',
    { websocket: true, preValidation: async (request) => void (await requireMember(sql, idFrom(request), request.user.id)) },
    (socket, request) => live.join(idFrom(request), socket),
  )

}
