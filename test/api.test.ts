import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import type { RetroView, TeamView } from '../shared/types.ts'
import { type Server, startServer, type User } from './harness.ts'

let server: Server
let ada: User
let bo: User
let cy: User

beforeAll(async () => {
  server = await startServer()
  ;[ada, bo, cy] = await Promise.all([server.signIn('ada'), server.signIn('bo'), server.signIn('cy')])
})
afterAll(() => server?.stop())

async function team() {
  const { id } = (await ada.call('POST', '/teams', { name: 'Platform' })).body
  const { inviteCode } = (await ada.call('GET', `/teams/${id}`)).body
  expect((await bo.call('POST', `/invites/${inviteCode}`)).status).toBe(200)
  return id as string
}

async function retro(teamId: string) {
  const columns = [{ title: 'Went well' }, { title: 'Went wrong' }, { title: 'Do better' }]
  return (await ada.call('POST', `/teams/${teamId}/retros`, { title: 'Sprint 1', columns })).body.id as string
}

const view = async (user: User, id: string) => (await user.call('GET', `/retros/${id}`)).body as RetroView
const start = (id: string, columnId: string) => ada.call('POST', `/retros/${id}/step`, { phase: 'discussing', columnId })

describe('signing in', () => {
  it('returns people to the page they came from, but never to another site', async () => {
    expect(ada.redirectedTo).toBe('/teams/x')
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', '/\t/evil.example']) {
      const reply = await server.app.inject(`/auth/github?returnTo=${encodeURIComponent(bad)}`)
      expect(reply.cookies[0]!.value).toMatch(/\|\/$/)
    }
  })

  it("refuses a callback whose state isn't this browser's", async () => {
    const reply = await server.app.inject({ url: '/auth/github/callback?code=x&state=y', cookies: { state: 'z|/' } })
    expect(reply.headers.location).toBe('/?signIn=failed')
    expect(reply.cookies.some((cookie) => cookie.name === 'session')).toBe(false)
  })

  it('needs a session, and refuses writes from other sites', async () => {
    expect((await server.app.inject('/api/me')).statusCode).toBe(401)
    for (const headers of [{ origin: 'https://evil.example' }, {}]) {
      const reply = await server.app.inject({ method: 'POST', url: '/api/teams', payload: { name: 'x' }, cookies: { session: ada.session }, headers })
      expect(reply.statusCode).toBe(403)
    }
  })

  it('ends the session on sign out', async () => {
    const other = await server.signIn('ada')
    expect((await other.call('POST', '/sign-out')).status).toBe(200)
    expect((await other.call('GET', '/me')).status).toBe(401)
    expect((await ada.call('GET', '/me')).status).toBe(200)
  })

  it('keeps GitHub tokens encrypted', async () => {
    const [row] = await server.sql`select access_token from users where id = ${ada.id}`
    expect(row!.accessToken).not.toContain('token_')
  })
})

describe('teams', () => {
  it('are invisible to people outside them', async () => {
    const teamId = await team()
    const retroId = await retro(teamId)
    const { columns } = await view(ada, retroId)
    await start(retroId, columns[0]!.id)
    const outcome = (await ada.call('POST', `/retros/${retroId}/outcomes`, { kind: 'action', body: 'x' })).body.id
    await ada.call('POST', `/columns/${columns[0]!.id}/comments`, { body: 'x' })
    const comment = (await view(ada, retroId)).columns[0]!.comments[0]!.id
    const calls: Parameters<User['call']>[] = [
      ['GET', `/teams/${teamId}`],
      ['GET', `/teams/${teamId}/repos`],
      ['POST', `/teams/${teamId}/invite`],
      ['POST', `/teams/${teamId}/retros`, { title: 'x', columns: [{ title: 'x' }] }],
      ['DELETE', `/teams/${teamId}/members/${bo.id}`],
      ['GET', `/retros/${retroId}`],
      ['PATCH', `/retros/${retroId}`, { title: 'x', meetingAt: null }],
      ['DELETE', `/retros/${retroId}`],
      ['POST', `/retros/${retroId}/facilitate`],
      ['POST', `/retros/${retroId}/step`, { phase: 'closed' }],
      ['POST', `/retros/${retroId}/columns`, { title: 'x' }],
      ['PUT', `/retros/${retroId}/columns/order`, { ids: [] }],
      ['POST', `/retros/${retroId}/outcomes`, { kind: 'learning', body: 'x' }],
      ['PATCH', `/columns/${columns[0]!.id}`, { title: 'x' }],
      ['DELETE', `/columns/${columns[0]!.id}`],
      ['POST', `/columns/${columns[0]!.id}/comments`, { body: 'x' }],
      ['PATCH', `/comments/${comment}`, { body: 'x' }],
      ['PUT', `/comments/${comment}/discussed`, { discussed: true }],
      ['DELETE', `/comments/${comment}`],
      ['PATCH', `/outcomes/${outcome}`, { kind: 'learning', body: 'x' }],
      ['PUT', `/outcomes/${outcome}/done`, { done: true }],
      ['DELETE', `/outcomes/${outcome}`],
      ['POST', `/outcomes/${outcome}/issue`, { repo: 'acme/website', title: 'x', body: '' }],
    ]
    for (const call of calls) expect([call[0], call[1], (await cy.call(...call)).status]).toEqual([call[0], call[1], 404])
    expect((await cy.call('GET', '/teams')).body).toEqual([])
  })

  it('only show the invite to admins, and old links stop working', async () => {
    const id = await team()
    expect(((await bo.call('GET', `/teams/${id}`)).body as TeamView).inviteCode).toBeNull()
    expect((await bo.call('POST', `/teams/${id}/invite`)).status).toBe(403)
    const old = (await ada.call('GET', `/teams/${id}`)).body.inviteCode
    await ada.call('POST', `/teams/${id}/invite`)
    expect((await cy.call('POST', `/invites/${old}`)).status).toBe(404)
  })

  it('let people leave, and admins remove them, but keep an admin', async () => {
    const id = await team()
    expect((await bo.call('DELETE', `/teams/${id}/members/${ada.id}`)).status).toBe(403)
    expect((await ada.call('DELETE', `/teams/${id}/members/${ada.id}`)).status).toBe(409)
    expect((await bo.call('DELETE', `/teams/${id}/members/${bo.id}`)).status).toBe(200)
    expect((await bo.call('GET', `/teams/${id}`)).status).toBe(404)
  })
})

describe('retros', () => {
  let teamId: string
  let id: string
  let columns: string[]

  beforeEach(async () => {
    teamId = await team()
    id = await retro(teamId)
    columns = (await view(ada, id)).columns.map((column) => column.id)
  })

  it('hide comments from everyone else until the meeting starts', async () => {
    await bo.call('POST', `/columns/${columns[0]}/comments`, { body: 'Good pairing' })
    expect((await view(bo, id)).columns[0]).toMatchObject({ hiddenCount: 0, comments: [{ body: 'Good pairing', mine: true }] })
    expect((await view(ada, id)).columns[0]).toMatchObject({ hiddenCount: 1, comments: [] })
    const comment = (await view(bo, id)).columns[0]!.comments[0]!.id
    expect((await ada.call('PATCH', `/comments/${comment}`, { body: 'x' })).status).toBe(404)

    await start(id, columns[0]!)
    expect((await view(ada, id)).columns[0]).toMatchObject({ hiddenCount: 0, comments: [{ mine: false, author: { login: 'bo' } }] })
    expect((await ada.call('PATCH', `/comments/${comment}`, { body: 'x' })).status).toBe(403)
    expect((await ada.call('DELETE', `/comments/${comment}`)).status).toBe(403)
  })

  it('never say who wrote an anonymous comment', async () => {
    await bo.call('POST', `/columns/${columns[1]}/comments`, { body: 'Too many meetings', anonymous: true })
    await start(id, columns[1]!)
    const seen = (await view(ada, id)).columns[1]!
    expect(seen.comments[0]).toMatchObject({ body: 'Too many meetings', anonymous: true, author: null, mine: false })
    expect(JSON.stringify(seen)).not.toContain(bo.id)
    expect((await view(bo, id)).columns[1]!.comments[0]).toMatchObject({ author: null, mine: true })
  })

  it('are stepped through by the facilitator only, who can change', async () => {
    expect((await bo.call('POST', `/retros/${id}/step`, { phase: 'discussing', columnId: columns[0] })).status).toBe(403)
    expect((await ada.call('POST', `/retros/${id}/step`, { phase: 'closed' })).status).toBe(409)
    expect((await bo.call('POST', `/retros/${id}/facilitate`)).status).toBe(200)
    expect((await start(id, columns[0]!)).status).toBe(403)
    expect((await bo.call('POST', `/retros/${id}/step`, { phase: 'discussing', columnId: columns[2] })).status).toBe(200)
    expect(await view(ada, id)).toMatchObject({ phase: 'discussing', currentColumnId: columns[2], facilitatorId: bo.id })
    const other = (await view(ada, await retro(teamId))).columns[0]!.id
    expect((await bo.call('POST', `/retros/${id}/step`, { phase: 'discussing', columnId: other })).status).toBe(404)
  })

  it('have columns that can be added, renamed, reordered and removed', async () => {
    await ada.call('POST', `/retros/${id}/columns`, { title: 'Kudos', prompt: 'Who helped?' })
    await ada.call('PATCH', `/columns/${columns[0]}`, { title: 'Highlights', prompt: '' })
    const added = (await view(ada, id)).columns[3]!.id
    await ada.call('PUT', `/retros/${id}/columns/order`, { ids: [added, columns[2], columns[1], columns[0]] })
    expect((await view(ada, id)).columns.map((column) => column.title)).toEqual(['Kudos', 'Do better', 'Went wrong', 'Highlights'])

    await bo.call('POST', `/columns/${columns[1]}/comments`, { body: 'x' })
    expect((await ada.call('DELETE', `/columns/${columns[1]}`)).status).toBe(409)
    expect((await ada.call('DELETE', `/columns/${added}`)).status).toBe(200)
    expect((await bo.call('DELETE', `/columns/${columns[2]}`)).status).toBe(403)
  })

  it('stop taking comments once finished, until reopened', async () => {
    await start(id, columns[0]!)
    await ada.call('POST', `/retros/${id}/step`, { phase: 'closed' })
    expect((await bo.call('POST', `/columns/${columns[0]}/comments`, { body: 'late' })).status).toBe(409)
    await start(id, columns[0]!)
    expect((await bo.call('POST', `/columns/${columns[0]}/comments`, { body: 'late' })).status).toBe(200)
  })

  it('refuse bad input', async () => {
    expect((await ada.call('POST', `/teams/${teamId}/retros`, { title: 'x', columns: [] })).status).toBe(400)
    expect((await bo.call('POST', `/columns/${columns[0]}/comments`, { body: '   ' })).status).toBe(400)
    expect((await ada.call('GET', '/retros/nope')).status).toBe(404)
  })

  it('capture learnings and actions, and carry open actions into the next one', async () => {
    const action = { kind: 'action', body: 'Fix the build', ownerId: bo.id, dueOn: '2027-03-28', columnId: columns[1] }
    expect((await bo.call('POST', `/retros/${id}/outcomes`, action)).status).toBe(409)
    await start(id, columns[1]!)
    expect((await bo.call('POST', `/retros/${id}/outcomes`, { ...action, ownerId: cy.id })).status).toBe(400)
    const outcomeId = (await bo.call('POST', `/retros/${id}/outcomes`, action)).body.id
    await bo.call('POST', `/retros/${id}/outcomes`, { kind: 'learning', body: 'Ship smaller', ownerId: bo.id })
    expect((await view(ada, id)).outcomes).toMatchObject([
      { body: 'Fix the build', ownerId: bo.id, dueOn: '2027-03-28', done: false },
      { body: 'Ship smaller', ownerId: null },
    ])

    const next = await retro(teamId)
    expect((await view(ada, next)).carriedOver).toMatchObject([{ id: outcomeId, retroTitle: 'Sprint 1' }])
    expect((await view(ada, id)).carriedOver).toEqual([])
    await ada.call('PUT', `/outcomes/${outcomeId}/done`, { done: true })
    expect((await view(ada, next)).carriedOver).toEqual([])
    expect((await ada.call('GET', `/teams/${teamId}`)).body.openActions).toEqual([])
  })
})

describe('GitHub issues', () => {
  let teamId: string
  let outcomeId: string

  beforeEach(async () => {
    teamId = await team()
    const id = await retro(teamId)
    await start(id, (await view(ada, id)).columns[0]!.id)
    outcomeId = (await ada.call('POST', `/retros/${id}/outcomes`, { kind: 'action', body: 'Fix the build' })).body.id
    server.fake.issues.length = 0
  })

  const issue = { repo: 'acme/website', title: 'Fix the build', body: 'From a retro' }

  it('offer repos that can have issues', async () => {
    expect((await ada.call('GET', `/teams/${teamId}/repos`)).body).toMatchObject({
      repos: [{ fullName: 'acme/handbook', private: false }, { fullName: 'acme/website', private: true }],
      lastUsed: null,
    })
  })

  it('are created once, as the person asking, and the repo is remembered', async () => {
    const replies = await Promise.all([bo.call('POST', `/outcomes/${outcomeId}/issue`, issue), bo.call('POST', `/outcomes/${outcomeId}/issue`, issue)])
    expect(replies.map(({ status }) => status).sort()).toEqual([200, 409])
    expect(server.fake.issues).toEqual([{ ...issue, by: 'bo' }])
    expect((await ada.call('GET', `/teams/${teamId}`)).body.openActions[0]).toMatchObject({
      issueUrl: 'https://github.com/acme/website/issues/1',
      issueRepo: 'acme/website',
      issueNumber: 1,
    })
    expect((await ada.call('GET', `/teams/${teamId}/repos`)).body.lastUsed).toBe('acme/website')
  })

  it("say so when GitHub refuses, and can't be sent elsewhere in its API", async () => {
    const refused = await ada.call('POST', `/outcomes/${outcomeId}/issue`, { ...issue, repo: 'acme/secret' })
    expect(refused).toMatchObject({ status: 409, body: { code: 'github_refused' } })
    for (const repo of ['acme/..', 'acme/website/issues', '../user', 'acme/a?b']) {
      expect((await ada.call('POST', `/outcomes/${outcomeId}/issue`, { ...issue, repo })).status).toBe(400)
    }
    expect((await ada.call('POST', `/outcomes/${outcomeId}/issue`, issue)).status).toBe(200)
  })
})

describe('live updates', () => {
  it('reach the team, and nobody else', async () => {
    const teamId = await team()
    await server.app.ready()
    const headers = (user: User) => ({ headers: { cookie: `session=${user.session}`, origin: 'http://localhost:5173' } })
    const socket: WebSocket = await server.app.injectWS(`/api/teams/${teamId}/live`, headers(bo))
    const message = new Promise((resolve) => socket.once('message', (data) => resolve(String(data))))
    await retro(teamId)
    expect(await message).toBe('changed')
    socket.terminate()
    await expect(server.app.injectWS(`/api/teams/${teamId}/live`, headers(cy))).rejects.toThrow('404')
    await expect(
      server.app.injectWS(`/api/teams/${teamId}/live`, { headers: { cookie: `session=${bo.session}`, origin: 'https://evil.example' } }),
    ).rejects.toThrow('403')
  })
})
