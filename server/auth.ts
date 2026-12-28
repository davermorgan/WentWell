import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Me } from '../shared/types.ts'
import { retry } from './db.ts'
import { type Context, HttpError } from './http.ts'

declare module 'fastify' {
  interface FastifyRequest {
    user: Me
  }
}

const SESSION_DAYS = 30

const hash = (value: string) => createHash('sha256').update(value).digest('hex')

const same = (a: string, b: string) => timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)))

export function authRoutes(app: FastifyInstance, { config, sql, github }: Context) {
  const secure = config.APP_URL.startsWith('https:')
  // __Host- stops other subdomains from setting these cookies.
  const sessionCookie = secure ? '__Host-session' : 'session'
  const stateCookie = secure ? '__Host-state' : 'state'
  const cookie = { path: '/', httpOnly: true, sameSite: 'lax', secure } as const

  /** Only paths in WentWell, so sign-in links can't send people elsewhere. */
  const safePath = (path: unknown) => {
    if (typeof path !== 'string' || !path.startsWith('/')) return '/'
    const url = URL.parse(path, config.APP_URL)
    return url?.origin === config.APP_URL ? url.pathname + url.search : '/'
  }

  async function currentUser(request: FastifyRequest): Promise<Me | null> {
    const session = request.cookies[sessionCookie]
    if (!session) return null
    const [user] = await sql<Omit<Me, 'canCreateOrganisations'>[]>`
      select u.id, u.login, u.name, u.avatar_url
      from sessions s join users u on u.id = s.user_id
      where s.id = ${hash(session)} and s.expires_at > now()`
    if (!user) return null
    const creators = config.ORGANISATION_CREATORS
    return { ...user, canCreateOrganisations: creators.includes('*') || creators.includes(user.login.toLowerCase()) }
  }

  app.addHook('onRequest', async (request) => {
    if (!request.url.startsWith('/api/')) return
    // Browsers send Origin on every write and WebSocket: refuse other sites'.
    const origin = request.headers.origin
    const reads = request.method === 'GET' && !request.headers.upgrade
    if (origin ? origin !== config.APP_URL : !reads) {
      throw new HttpError(403, 'wrong_origin', "This request didn't come from WentWell.")
    }
    const user = await currentUser(request)
    if (!user) throw new HttpError(401, 'signed_out', 'Sign in to continue.')
    request.user = user
  })

  app.get('/auth/github', async (request, reply) => {
    const state = randomBytes(24).toString('base64url')
    const returnTo = safePath((request.query as { returnTo?: string }).returnTo)
    reply.setCookie(stateCookie, `${state}|${returnTo}`, { ...cookie, maxAge: 600 })
    return reply.redirect(github.authorizeUrl(state))
  })

  app.get('/auth/github/callback', async (request, reply) => {
    const { code, state } = request.query as { code?: string; state?: string }
    const [expected, returnTo] = (request.cookies[stateCookie] ?? '').split('|')
    reply.clearCookie(stateCookie, cookie)
    if (typeof code !== 'string' || typeof state !== 'string' || !expected || !same(state, expected)) {
      return reply.redirect('/?signIn=failed')
    }
    let userId
    try {
      userId = await github.signIn(code)
    } catch (error) {
      request.log.warn(error, 'sign-in failed')
      return reply.redirect('/?signIn=failed')
    }
    const session = randomBytes(32).toString('base64url')
    const maxAge = SESSION_DAYS * 24 * 60 * 60
    const row = { id: hash(session), userId, expiresAt: new Date(Date.now() + maxAge * 1000) }
    await retry(() => sql`delete from sessions where expires_at < now()`)
    await retry(() => sql`insert into sessions ${sql(row)}`)
    reply.setCookie(sessionCookie, session, { ...cookie, maxAge })
    return reply.redirect(safePath(returnTo))
  })

  app.get('/api/me', async (request) => request.user)

  app.post('/api/sign-out', async (request, reply) => {
    await sql`delete from sessions where id = ${hash(request.cookies[sessionCookie] ?? '')}`
    reply.clearCookie(sessionCookie, cookie)
    return {}
  })
}
