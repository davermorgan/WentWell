import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import cookie from '@fastify/cookie'
import files from '@fastify/static'
import websocket from '@fastify/websocket'
import fastify from 'fastify'
import { authRoutes } from './auth.ts'
import type { Config } from './config.ts'
import { isConflict, type Sql } from './db.ts'
import { GitHub } from './github.ts'
import { HttpError } from './http.ts'
import { type Live, LocalLive } from './live.ts'
import { organisationRoutes } from './organisations.ts'
import { outcomeRoutes } from './outcomes.ts'
import { retroRoutes } from './retros.ts'
import { teamRoutes } from './teams.ts'

const dist = fileURLToPath(new URL('../dist', import.meta.url))

export async function buildApp(config: Config, sql: Sql, { logger = true, live = new LocalLive(config) as Live } = {}) {
  const app = fastify({
    logger: logger && {
      // Paths only: the sign-in callback's query holds a code, and invite paths hold the invite.
      serializers: {
        req: (request: { method: string; url: string }) => ({
          method: request.method,
          path: request.url.split('?')[0]!.replace(/(invites?)\/[^/]+/, '$1/...'),
        }),
      },
    },
  })
  app.addHook('onClose', async () => live.close())

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) {
      return reply.status(error.status).send({ code: error.code, message: error.message })
    }
    if (isConflict(error)) {
      return reply.status(409).send({ code: 'busy', message: 'Someone else changed this at the same moment. Try again.' })
    }
    const status = (error as { statusCode?: number }).statusCode ?? 500
    if (status < 500) return reply.status(status).send({ code: 'invalid', message: (error as Error).message })
    request.log.error(error)
    return reply.status(500).send({ code: 'failed', message: 'Something went wrong. Try again.' })
  })

  app.addHook('onSend', async (request, reply) => {
    reply.header('x-content-type-options', 'nosniff')
    reply.header('referrer-policy', 'same-origin')
    reply.header(
      'content-security-policy',
      `default-src 'self'; connect-src 'self' ${config.LIVE_URL ?? ''}; ` +
        "img-src 'self' data: https://avatars.githubusercontent.com; " +
        "style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    )
    if (request.url.startsWith('/api/')) reply.header('cache-control', 'no-store')
  })

  await app.register(cookie)
  if (live instanceof LocalLive) await app.register(websocket, { options: { maxPayload: 1024 } })

  const context = { config, sql, live, github: new GitHub(config, sql) }
  await app.register(async (routes) => {
    authRoutes(routes, context)
    organisationRoutes(routes, context)
    teamRoutes(routes, context)
    retroRoutes(routes, context)
    outcomeRoutes(routes, context)
  })

  app.get('/healthz', async () => {
    await sql`select 1`
    return { ok: true }
  })

  // The web app, once built. In development Vite serves it.
  if (existsSync(dist)) await app.register(files, {
    root: dist,
    preCompressed: true,
    cacheControl: false,
    // Everything in assets has its contents' hash in its name.
    setHeaders: (reply, path) =>
      void reply.header('cache-control', path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'),
  })
  app.setNotFoundHandler((request, reply) => {
    const page = request.method === 'GET' && !/^\/(api|auth|assets)\//.test(request.url)
    if (page && existsSync(dist)) return reply.sendFile('index.html')
    return reply.status(404).send({ code: 'not_found', message: 'Not found' })
  })

  return app
}
