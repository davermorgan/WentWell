import { startFakeGitHub } from '../dev/fake-github.ts'
import { buildApp } from '../server/app.ts'
import { loadConfig } from '../server/config.ts'
import { connect, migrate } from '../server/db.ts'

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://wentwell:wentwell@localhost:5432/wentwell'
const origin = 'http://localhost:5173'

/** A server on an empty database of its own, with a stand-in for GitHub. */
export async function startServer(options: { creators?: string; tokensExpireIn?: number } = {}) {
  const name = `wentwell_test_${crypto.randomUUID().replaceAll('-', '')}`
  const admin = connect(DATABASE_URL)
  await admin.unsafe(`create database ${name}`)
  const url = new URL(DATABASE_URL)
  url.pathname = name
  const sql = connect(url.href)
  await migrate(sql)
  const fake = await startFakeGitHub(0, { expiresIn: options.tokensExpireIn })
  const config = loadConfig({
    APP_URL: origin,
    DATABASE_URL: url.href,
    GITHUB_CLIENT_ID: 'test',
    GITHUB_CLIENT_SECRET: 'test',
    GITHUB_APP_SLUG: 'wentwell',
    GITHUB_URL: fake.url,
    GITHUB_API_URL: `${fake.url}/api`,
    TOKEN_KEY: Buffer.alloc(32, 7).toString('base64'),
    TEAM_CREATORS: options.creators ?? '*',
  })
  const app = await buildApp(config, sql, { logger: false })

  /** Signs in through the whole flow, giving a function that calls the API as them. */
  async function signIn(login: string) {
    const start = await app.inject('/auth/github?returnTo=/teams/x')
    const state = start.cookies[0]!
    const page = await (await fetch(start.headers.location as string)).text()
    const link = [...page.matchAll(/href="([^"]+)">Sign in as (\w+)/g)].find((match) => match[2]!.toLowerCase() === login)![1]!
    const back = new URL(link.replaceAll('&amp;', '&'))
    const done = await app.inject({ url: back.pathname + back.search, cookies: { state: state.value } })
    const session = done.cookies.find((cookie) => cookie.name === 'session')!.value
    const call = async (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, payload?: object) => {
      const response = await app.inject({ method, url: `/api${path}`, payload, cookies: { session }, headers: { origin } })
      return { status: response.statusCode, body: response.json() }
    }
    return { session, redirectedTo: done.headers.location, call, id: (await call('GET', '/me')).body.id as string }
  }

  return {
    app,
    sql,
    fake,
    signIn,
    async stop() {
      await app.close()
      await sql.end()
      await fake.close()
      await admin.unsafe(`drop database ${name}`)
      await admin.end()
    },
  }
}

export type Server = Awaited<ReturnType<typeof startServer>>
export type User = Awaited<ReturnType<Server['signIn']>>
