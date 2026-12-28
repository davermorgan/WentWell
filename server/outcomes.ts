import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import type { Phase, RepoList } from '../shared/types.ts'
import { requireMember } from './access.ts'
import { retry } from './db.ts'
import { type Context, HttpError, idFrom, notFound, parse } from './http.ts'

const details = z.object({
  kind: z.enum(['learning', 'action']),
  body: z.string().trim().min(1).max(2000),
  ownerId: z.uuid().nullable().default(null),
  dueOn: z.iso.date().nullable().default(null),
})

// Owner and name can't be "." or "..", which would change the path of GitHub's API.
const repoName = z.string().regex(/^[A-Za-z0-9-]+\/(?!\.{1,2}$)[\w.-]+$/, 'must look like owner/name')

export function outcomeRoutes(app: FastifyInstance, { sql, live, github }: Context) {
  /** The outcome's team, for someone in it. */
  async function teamOf(userId: string, outcomeId: string) {
    const [row] = await sql<{ teamId: string }[]>`
      select r.team_id from outcomes o join retros r on r.id = o.retro_id where o.id = ${outcomeId}`
    if (!row) throw notFound()
    await requireMember(sql, row.teamId, userId)
    return row.teamId
  }

  /** Learnings have no owner or due date. */
  async function detailsFrom(input: unknown, teamId: string) {
    const outcome = parse(details, input)
    if (outcome.kind === 'learning') return { ...outcome, ownerId: null, dueOn: null }
    if (outcome.ownerId) {
      await requireMember(sql, teamId, outcome.ownerId).catch(() => {
        throw new HttpError(400, 'invalid', 'The owner has to be in the team.')
      })
    }
    return outcome
  }

  app.post('/api/retros/:id/outcomes', async (request) => {
    const retroId = idFrom(request)
    const [retro] = await sql<{ teamId: string; phase: Phase }[]>`
      select team_id, phase from retros where id = ${retroId}`
    if (!retro) throw notFound()
    await requireMember(sql, retro.teamId, request.user.id)
    if (retro.phase === 'collecting') throw new HttpError(409, 'not_started', "The meeting hasn't started yet.")
    const { columnId } = parse(z.object({ columnId: z.uuid().nullable().default(null) }), request.body)
    if (columnId) {
      const [column] = await sql`select from columns where id = ${columnId} and retro_id = ${retroId}`
      if (!column) throw notFound()
    }
    const outcome = await detailsFrom(request.body, retro.teamId)
    const [row] = await sql<{ id: string }[]>`
      insert into outcomes ${sql({ ...outcome, retroId, columnId })} returning id`
    await live.changed(retro.teamId)
    return row
  })

  app.patch('/api/outcomes/:id', async (request) => {
    const id = idFrom(request)
    const teamId = await teamOf(request.user.id, id)
    await sql`update outcomes set ${sql(await detailsFrom(request.body, teamId))} where id = ${id}`
    await live.changed(teamId)
    return {}
  })

  app.put('/api/outcomes/:id/done', async (request) => {
    const id = idFrom(request)
    const teamId = await teamOf(request.user.id, id)
    await sql`update outcomes set ${sql(parse(z.object({ done: z.boolean() }), request.body))} where id = ${id}`
    await live.changed(teamId)
    return {}
  })

  app.delete('/api/outcomes/:id', async (request) => {
    const id = idFrom(request)
    const teamId = await teamOf(request.user.id, id)
    await sql`delete from outcomes where id = ${id}`
    await live.changed(teamId)
    return {}
  })

  app.get('/api/teams/:id/repos', async (request): Promise<RepoList> => {
    const id = idFrom(request)
    await requireMember(sql, id, request.user.id)
    const [team] = await sql<{ issueRepo: string | null }[]>`select issue_repo from teams where id = ${id}`
    return {
      repos: await github.repos(request.user.id),
      lastUsed: team?.issueRepo ?? null,
      installUrl: github.installUrl(),
    }
  })

  /** Creates the issue as the person asking, once per outcome. */
  app.post('/api/outcomes/:id/issue', async (request) => {
    const id = idFrom(request)
    const teamId = await teamOf(request.user.id, id)
    const { repo, ...issue } = parse(
      z.object({ repo: repoName, title: z.string().trim().min(1).max(256), body: z.string().max(10_000) }),
      request.body,
    )
    // Claimed before asking GitHub, so two people can't both create one. A claim
    // runs out, in case this stops before it can let go.
    const claimed = await sql`
      update outcomes set issue_claimed_at = now()
      where id = ${id} and issue_url is null
        and (issue_claimed_at is null or issue_claimed_at < now() - interval '1 minute')`
    if (claimed.count === 0) throw new HttpError(409, 'has_issue', 'Someone has already created an issue for this.')
    let created
    try {
      created = await github.createIssue(request.user.id, repo, issue)
    } catch (error) {
      await retry(() => sql`update outcomes set issue_claimed_at = null where id = ${id}`)
      throw error
    }
    const saved = { issueUrl: created.html_url, issueNumber: created.number, issueRepo: repo }
    await retry(() => sql`update outcomes set ${sql(saved)} where id = ${id}`)
    await retry(() => sql`update teams set issue_repo = ${repo} where id = ${teamId}`)
    await live.changed(teamId)
    return {}
  })
}
