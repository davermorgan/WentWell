import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { ColumnView, Outcome, Phase, RetroView } from '../shared/types.ts'
import { requireMember, requireReader } from './access.ts'
import { type Context, HttpError, idFrom, notFound, parse } from './http.ts'
import { membersOf, outcomeFields } from './teams.ts'

const title = z.string().trim().min(1).max(120)
const column = z.object({ title: z.string().trim().min(1).max(80), prompt: z.string().trim().max(200).default('') })
const meetingAt = z.iso.datetime({ offset: true }).nullable()
const body = z.string().trim().min(1).max(2000)

const MAX_COLUMNS = 12

interface RetroRow {
  id: string
  teamId: string
  phase: Phase
  facilitatorId: string
  currentColumnId: string | null
}

export function retroRoutes(app: FastifyInstance, { sql, live }: Context) {
  /** The retro, for someone taking part in it. */
  async function retroFor(userId: string, id: string): Promise<RetroRow> {
    const retro = await findRetro(id)
    await requireMember(sql, retro.teamId, userId)
    return retro
  }

  async function findRetro(id: string): Promise<RetroRow> {
    const [retro] = await sql<RetroRow[]>`
      select id, team_id, phase, facilitator_id, current_column_id from retros where id = ${id}`
    if (!retro) throw notFound()
    return retro
  }

  async function retroOfColumn(userId: string, columnId: string) {
    const [row] = await sql<{ retroId: string }[]>`select retro_id from columns where id = ${columnId}`
    if (!row) throw notFound()
    return retroFor(userId, row.retroId)
  }

  function requireFacilitator(retro: RetroRow, userId: string) {
    if (retro.facilitatorId !== userId) {
      throw new HttpError(403, 'facilitator_only', 'Only the facilitator can do this. You can take over as facilitator.')
    }
  }

  function requireOpen(retro: RetroRow) {
    if (retro.phase === 'closed') throw new HttpError(409, 'closed', 'This retro has finished.')
  }

  app.post('/api/teams/:id/retros', async (request) => {
    const teamId = idFrom(request)
    await requireMember(sql, teamId, request.user.id)
    const input = parse(
      z.object({ title, meetingAt: meetingAt.default(null), columns: z.array(column).min(1).max(MAX_COLUMNS) }),
      request.body,
    )
    const id = await sql.begin(async (tx) => {
      const [retro] = await tx<{ id: string }[]>`
        insert into retros ${tx({ teamId, title: input.title, meetingAt: input.meetingAt, facilitatorId: request.user.id })}
        returning id`
      await tx`insert into columns ${tx(input.columns.map((c, position) => ({ ...c, position, retroId: retro!.id })))}`
      return retro!.id
    })
    await live.changed(teamId)
    return { id }
  })

  app.get('/api/retros/:id', async (request): Promise<RetroView> => {
    const me = request.user.id
    const { id, teamId } = await findRetro(idFrom(request))
    const { role } = await requireReader(sql, teamId, me)
    // The columns query reads the phase itself, so a comment is never sent while it should be hidden.
    const [[retro], columns, members, outcomes, carriedOver] = await Promise.all([
      sql<(RetroRow & { title: string; teamName: string; meetingAt: Date | null; createdAt: Date })[]>`
        select r.*, t.name as team_name from retros r join teams t on t.id = r.team_id where r.id = ${id}`,
      sql<ColumnView[]>`
        select c.id, c.title, c.prompt,
          (select count(*)::int from comments m
            where m.column_id = c.id and r.phase = 'collecting' and m.author_id <> ${me}) as hidden_count,
          coalesce((
            select json_agg(json_build_object(
              'id', m.id, 'body', m.body, 'mine', m.author_id = ${me}, 'anonymous', m.anonymous,
              'discussed', m.discussed,
              'author', case when m.anonymous then null else json_build_object(
                'id', u.id, 'login', u.login, 'name', u.name, 'avatarUrl', u.avatar_url) end
            ) order by m.created_at, m.id)
            from comments m join users u on u.id = m.author_id
            where m.column_id = c.id and (r.phase <> 'collecting' or m.author_id = ${me})
          ), '[]') as comments
        from columns c join retros r on r.id = c.retro_id
        where c.retro_id = ${id} order by c.position, c.id`,
      membersOf(sql, teamId),
      sql<Outcome[]>`
        select ${outcomeFields(sql)} from outcomes o join retros r on r.id = o.retro_id
        where o.retro_id = ${id} order by o.created_at, o.id`,
      sql<Outcome[]>`
        select ${outcomeFields(sql)} from outcomes o join retros r on r.id = o.retro_id
        where r.team_id = ${teamId} and o.kind = 'action' and not o.done
          and r.created_at < (select created_at from retros where id = ${id})
        order by o.due_on nulls last, o.created_at`,
    ])
    if (!retro) throw notFound()
    return {
      id,
      title: retro.title,
      phase: retro.phase,
      meetingAt: retro.meetingAt?.toISOString() ?? null,
      createdAt: retro.createdAt.toISOString(),
      team: { id: teamId, name: retro.teamName },
      canTakePart: role !== null,
      facilitatorId: retro.facilitatorId,
      currentColumnId: retro.currentColumnId,
      members,
      columns,
      outcomes,
      carriedOver,
    }
  })

  app.patch('/api/retros/:id', async (request) => {
    const retro = await retroFor(request.user.id, idFrom(request))
    requireFacilitator(retro, request.user.id)
    const input = parse(z.object({ title, meetingAt }), request.body)
    await sql`update retros set ${sql(input)} where id = ${retro.id}`
    await live.changed(retro.teamId)
    return {}
  })

  app.delete('/api/retros/:id', async (request) => {
    const retro = await retroFor(request.user.id, idFrom(request))
    requireFacilitator(retro, request.user.id)
    await sql`delete from retros where id = ${retro.id}`
    await live.changed(retro.teamId)
    return {}
  })

  app.post('/api/retros/:id/facilitate', async (request) => {
    const retro = await retroFor(request.user.id, idFrom(request))
    await sql`update retros set facilitator_id = ${request.user.id} where id = ${retro.id}`
    await live.changed(retro.teamId)
    return {}
  })

  /** Starts the meeting, moves everyone to a column, finishes, or reopens. */
  app.post('/api/retros/:id/step', async (request) => {
    const retro = await retroFor(request.user.id, idFrom(request))
    requireFacilitator(retro, request.user.id)
    // There's no way back to collecting: comments can't be hidden again once seen.
    const step = parse(
      z.discriminatedUnion('phase', [
        z.object({ phase: z.literal('discussing'), columnId: z.uuid() }),
        z.object({ phase: z.literal('closed') }),
      ]),
      request.body,
    )
    if (step.phase === 'closed') {
      if (retro.phase === 'collecting') throw new HttpError(409, 'not_started', "The meeting hasn't started yet.")
      await sql`update retros set phase = 'closed', current_column_id = null where id = ${retro.id}`
    } else {
      const moved = await sql`
        update retros set phase = 'discussing', current_column_id = ${step.columnId}
        where id = ${retro.id} and exists (select from columns where id = ${step.columnId} and retro_id = ${retro.id})`
      if (moved.count === 0) throw notFound()
    }
    await live.changed(retro.teamId)
    return {}
  })

  app.post('/api/retros/:id/columns', async (request) => {
    const retro = await retroFor(request.user.id, idFrom(request))
    requireFacilitator(retro, request.user.id)
    requireOpen(retro)
    const input = parse(column, request.body)
    const [{ count, next } = { count: 0, next: 0 }] = await sql<{ count: number; next: number }[]>`
      select count(*)::int as count, coalesce(max(position) + 1, 0) as next from columns where retro_id = ${retro.id}`
    if (count >= MAX_COLUMNS) throw new HttpError(409, 'too_many', `A retro can have up to ${MAX_COLUMNS} columns.`)
    await sql`insert into columns ${sql({ ...input, position: next, retroId: retro.id })}`
    await live.changed(retro.teamId)
    return {}
  })

  app.put('/api/retros/:id/columns/order', async (request) => {
    const retro = await retroFor(request.user.id, idFrom(request))
    requireFacilitator(retro, request.user.id)
    requireOpen(retro)
    const { ids } = parse(z.object({ ids: z.array(z.uuid()).max(MAX_COLUMNS) }), request.body)
    await sql.begin(async (tx) => {
      for (const [position, id] of ids.entries()) {
        await tx`update columns set position = ${position} where id = ${id} and retro_id = ${retro.id}`
      }
    })
    await live.changed(retro.teamId)
    return {}
  })

  app.patch('/api/columns/:id', async (request) => {
    const id = idFrom(request)
    const retro = await retroOfColumn(request.user.id, id)
    requireFacilitator(retro, request.user.id)
    requireOpen(retro)
    await sql`update columns set ${sql(parse(column, request.body))} where id = ${id}`
    await live.changed(retro.teamId)
    return {}
  })

  app.delete('/api/columns/:id', async (request) => {
    const id = idFrom(request)
    const retro = await retroOfColumn(request.user.id, id)
    requireFacilitator(retro, request.user.id)
    requireOpen(retro)
    if (retro.currentColumnId === id) throw new HttpError(409, 'current', 'Move to another column before removing this one.')
    const removed = await sql`
      delete from columns c where id = ${id}
        and not exists (select from comments where column_id = c.id)
        and exists (select from columns o where o.retro_id = c.retro_id and o.id <> c.id)`
    if (removed.count === 0) {
      throw new HttpError(409, 'in_use', 'This column has comments, or is the only one, so it can’t be removed. You can rename it.')
    }
    await live.changed(retro.teamId)
    return {}
  })

  app.post('/api/columns/:id/comments', async (request) => {
    const columnId = idFrom(request)
    const retro = await retroOfColumn(request.user.id, columnId)
    requireOpen(retro)
    const input = parse(z.object({ body, anonymous: z.boolean().default(false) }), request.body)
    await sql`insert into comments ${sql({ ...input, columnId, authorId: request.user.id })}`
    await live.changed(retro.teamId)
    return {}
  })

  async function commentFor(userId: string, id: string) {
    const [comment] = await sql<{ authorId: string; columnId: string }[]>`
      select author_id, column_id from comments where id = ${id}`
    if (!comment) throw notFound()
    const retro = await retroOfColumn(userId, comment.columnId)
    const mine = comment.authorId === userId
    // Don't let on that a hidden comment exists.
    if (!mine && retro.phase === 'collecting') throw notFound()
    requireOpen(retro)
    return { retro, mine }
  }

  const notYours = () => new HttpError(403, 'not_yours', 'You can only change your own comments.')

  app.patch('/api/comments/:id', async (request) => {
    const id = idFrom(request)
    const { retro, mine } = await commentFor(request.user.id, id)
    if (!mine) throw notYours()
    await sql`update comments set ${sql(parse(z.object({ body }), request.body))} where id = ${id}`
    await live.changed(retro.teamId)
    return {}
  })

  /** Anyone can tick off a comment during the meeting. */
  app.put('/api/comments/:id/discussed', async (request) => {
    const id = idFrom(request)
    const { retro } = await commentFor(request.user.id, id)
    if (retro.phase !== 'discussing') throw new HttpError(409, 'not_started', "The meeting hasn't started yet.")
    await sql`update comments set ${sql(parse(z.object({ discussed: z.boolean() }), request.body))} where id = ${id}`
    await live.changed(retro.teamId)
    return {}
  })

  app.delete('/api/comments/:id', async (request) => {
    const id = idFrom(request)
    const { retro, mine } = await commentFor(request.user.id, id)
    if (!mine) throw notYours()
    await sql`delete from comments where id = ${id}`
    await live.changed(retro.teamId)
    return {}
  })
}
