/** Runs the bundle that's deployed, built by `pnpm test`, with the events that API Gateway sends. */
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { startServer, type Server, createTeam } from './harness.ts'

interface Result {
  statusCode: number
  headers: Record<string, string>
  body: string
  isBase64Encoded?: boolean
}
type Bundle = Record<'http' | 'live' | 'migrate', (event: unknown, context: unknown) => Promise<Result>>

let bundle: Bundle
let server: Server
let session: string
let teamId: string
/** What was sent to connections, and the ones that have gone. */
const sent: string[] = []
const gone = new Set<string>()

const callbacks = createServer((request, response) => {
  const id = decodeURIComponent(request.url!.split('/').at(-1)!)
  if (gone.has(id)) return void response.writeHead(410, { 'x-amzn-errortype': 'GoneException' }).end('{}')
  sent.push(id)
  response.writeHead(200).end()
})

beforeAll(async () => {
  server = await startServer()
  await new Promise<void>((resolve) => callbacks.listen(0, '127.0.0.1', resolve))
  Object.assign(process.env, {
    ...server.env,
    AWS_REGION: 'eu-west-2',
    AWS_ACCESS_KEY_ID: 'test',
    AWS_SECRET_ACCESS_KEY: 'test',
    LIVE_URL: 'wss://live.example',
    LIVE_CALLBACK_URL: `http://127.0.0.1:${(callbacks.address() as AddressInfo).port}`,
  })
  const path = '../build/lambda/server/index.mjs'
  bundle = await import(/* @vite-ignore */ path)
  const ada = await server.signIn('ada')
  session = ada.session
  teamId = await createTeam(ada)
})
afterAll(async () => {
  callbacks.close()
  await server?.stop()
})

function http(method: string, path: string, { body, headers = {} }: { body?: object; headers?: Record<string, string> } = {}) {
  return bundle.http(
    {
      version: '2.0',
      routeKey: '$default',
      rawPath: path,
      rawQueryString: '',
      cookies: [`session=${session}`],
      headers: { 'content-type': 'application/json', origin: 'http://localhost:5183', ...headers },
      requestContext: { http: { method, path }, stage: '$default' },
      body: body && JSON.stringify(body),
      isBase64Encoded: false,
    },
    {},
  )
}

const socket = (routeKey: string, connectionId: string, ticket?: string) =>
  bundle.live({ requestContext: { routeKey, connectionId }, queryStringParameters: ticket ? { ticket } : undefined }, {})

async function ticket() {
  const { url } = JSON.parse((await http('GET', `/api/teams/${teamId}/live`)).body)
  expect(url).toMatch(/^wss:\/\/live\.example\?ticket=/)
  return new URL(url).searchParams.get('ticket')!
}

const makeRetro = () => http('POST', `/api/teams/${teamId}/retros`, { body: { title: 'Sprint 1', columns: [{ title: 'Went well' }] } })

it('migrates', async () => {
  expect(await bundle.migrate({}, {})).toEqual({})
})

it('answers the API and serves the web app, compressed', async () => {
  expect(JSON.parse((await http('GET', '/api/me')).body)).toMatchObject({ login: 'ada' })
  const page = await http('GET', '/teams/anything')
  expect(page).toMatchObject({ statusCode: 200, headers: { 'cache-control': 'no-cache' } })
  expect(page.headers['content-security-policy']).toContain("connect-src 'self' wss://live.example;")
  const script = /src="(\/assets\/[^"]+\.js)"/.exec(page.body)![1]!
  const plain = await http('GET', script)
  const small = await http('GET', script, { headers: { 'accept-encoding': 'gzip, br' } })
  expect(small).toMatchObject({ isBase64Encoded: true, headers: { 'content-encoding': 'br' } })
  expect(small.headers['cache-control']).toContain('immutable')
  expect(small.body.length).toBeLessThan(plain.body.length / 2)
  const font = /url\(([^)]+\.woff2)\)/.exec((await http('GET', /href="(\/assets\/[^"]+\.css)"/.exec(page.body)![1]!)).body)![1]!
  const woff = await http('GET', font)
  expect(Buffer.from(woff.body, woff.isBase64Encoded ? 'base64' : 'utf8').subarray(0, 4).toString()).toBe('wOF2')
})

// Lambda's runtime passes a callback, and holds the reply until the event loop is empty unless told not to.
// The database's open connections never let it empty, so every request would time out.
it('replies without waiting for the database connections to close', async () => {
  const context: { callbackWaitsForEmptyEventLoop?: boolean } = { callbackWaitsForEmptyEventLoop: true }
  const replied = await new Promise<Result>((resolve, reject) => {
    const event = { version: '2.0', routeKey: '$default', rawPath: '/healthz', rawQueryString: '', headers: {}, requestContext: { http: { method: 'GET', path: '/healthz' }, stage: '$default' }, isBase64Encoded: false }
    const handler = bundle.http as (event: unknown, context: unknown, callback: (error: unknown, result: Result) => void) => unknown
    handler(event, context, (error, result) => (error ? reject(error) : resolve(result)))
  })
  expect(replied).toMatchObject({ statusCode: 200 })
  expect(context.callbackWaitsForEmptyEventLoop).toBe(false)
})

it('tells connected browsers about changes, until they go', async () => {
  for (const id of ['one=', 'two=']) expect(await socket('$connect', id, await ticket())).toEqual({ statusCode: 200 })
  expect(await socket('$default', 'one=')).toEqual({ statusCode: 200 })
  gone.add('two=')
  expect((await makeRetro()).statusCode).toBe(200)
  expect(sent).toEqual(['one='])
  expect((await server.sql`select id from connections`).map((row) => row.id)).toEqual(['one='])
  await socket('$disconnect', 'one=')
  await makeRetro()
  expect(sent).toEqual(['one='])
})

it('refuses connections without a good ticket', async () => {
  const good = await ticket()
  const [, expires, signature] = good.split('.')
  const other = crypto.randomUUID()
  for (const bad of [undefined, 'x', `${other}.${expires}.${signature}`, `${teamId}.${Number(expires) + 60}.${signature}`, `${teamId}.${expires}.`]) {
    expect(await socket('$connect', 'x', bad)).toEqual({ statusCode: 403 })
  }
})
