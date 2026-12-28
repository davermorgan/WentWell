import { randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Member, Outcome, RetroSummary, TeamSummary, TeamView } from '../shared/types.ts'
import { requireManager, requireMember, requireReader } from './access.ts'
import type { Sql } from './db.ts'
import { LocalLive } from './live.ts'
import { type Context, HttpError, idFrom, notFound, parse } from './http.ts'

export const newInviteCode = () => randomBytes(18).toString('base64url')

export const githubLogin = z
  .string()
  .trim()
  .transform((login) => login.replace(/^@/, ''))
  .refine((login) => /^[A-Za-z0-9-]{1,39}$/.test(login), "that isn't a GitHub username")

export const personFields = (sql: Sql) => sql`
  u.id, u.login, u.name, u.avatar_url, u.access_token is not null as signed_in`

export function membersOf(sql: Sql, teamId: string) {
  return sql<Member[]>`
    select ${personFields(sql)}, m.role
    from team_members m join users u on u.id = m.user_id
    where m.team_id = ${teamId} order by lower(u.name), u.id`
}

export const outcomeFields = (sql: Sql) => sql`
  o.id, o.retro_id, r.title as retro_title, o.column_id, o.kind, o.body, o.owner_id,
  o.due_on::text as due_on, o.done, o.issue_url, o.issue_repo, o.issue_number`

export function teamRoutes(app: FastifyInstance, { sql, live, github }: Context) {
  app.get('/api/teams/:id', async (request): Promise<TeamView> => {
    const id = idFrom(request)
    const { role, canManage } = await requireReader(sql, id, request.user.id)
    const [[team], members, retros, openActions] = await Promise.all([
      sql<{ id: string; name: string; inviteCode: string; organisation: TeamView['organisation'] }[]>`
        select t.id, t.name, t.invite_code, json_build_object('id', o.id, 'name', o.name) as organisation
        from teams t join organisations o on o.id = t.organisation_id where t.id = ${id}`,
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
      canManage,
      canTakePart: role !== null,
      inviteCode: canManage ? team.inviteCode : null,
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
    await requireManager(sql, id, request.user.id)
    await sql`update teams set invite_code = ${newInviteCode()} where id = ${id}`
    await live.changed(id)
    return {}
  })

  app.post('/api/teams/:id/members', async (request) => {
    const teamId = idFrom(request)
    await requireManager(sql, teamId, request.user.id)
    const { login } = parse(z.object({ login: githubLogin }), request.body)
    const userId = await github.findUser(request.user.id, login)
    const added = await sql`
      insert into team_members ${sql({ teamId, userId, role: 'member' })} on conflict do nothing`
    if (added.count === 0) throw new HttpError(409, 'already_in', `${login} is already in the team.`)
    await live.changed(teamId)
    return {}
  })

  app.patch('/api/teams/:id/members/:userId', async (request) => {
    const id = idFrom(request)
    await requireManager(sql, id, request.user.id)
    const { role } = parse(z.object({ role: z.enum(['admin', 'member']) }), request.body)
    await sql`update team_members set role = ${role} where team_id = ${id} and user_id = ${idFrom(request, 'userId')}`
    await live.changed(id)
    return {}
  })

  /** Anyone can leave. Admins can remove others, which replaces the invite link they may have. */
  app.delete('/api/teams/:id/members/:userId', async (request) => {
    const id = idFrom(request)
    const userId = idFrom(request, 'userId')
    const leaving = userId === request.user.id
    if (leaving) await requireMember(sql, id, userId)
    else await requireManager(sql, id, request.user.id)
    await sql.begin(async (tx) => {
      await tx`delete from team_members where team_id = ${id} and user_id = ${userId}`
      if (!leaving) await tx`update teams set invite_code = ${newInviteCode()} where id = ${id}`
    })
    await live.changed(id)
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
    await live.changed(team.id)
    return team
  })

  app.get('/api/teams/:id/live', async (request) => {
    const id = idFrom(request)
    await requireReader(sql, id, request.user.id)
    return { url: live.url(id) }
  })

  if (!(live instanceof LocalLive)) return
  app.get(
    '/api/teams/:id/socket',
    { websocket: true, preValidation: async (request) => void (await requireReader(sql, idFrom(request), request.user.id)) },
    (socket, request) => live.join(idFrom(request), socket),
  )

}
