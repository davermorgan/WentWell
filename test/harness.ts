import { startFakeGitHub } from '../dev/fake-github.ts'
import { buildApp } from '../server/app.ts'
import { loadConfig } from '../server/config.ts'
import { connect, migrate } from '../server/db.ts'

const DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://wentwell:wentwell@localhost:5433/wentwell'
const origin = 'http://localhost:5183'

/** Runs something with an empty database of its own. */
export async function withDatabase(use: (url: string) => Promise<void>) {
  const database = await createDatabase()
  try {
    await use(database.url)
  } finally {
    await database.drop()
  }
}

async function createDatabase() {
  const name = `wentwell_test_${crypto.randomUUID().replaceAll('-', '')}`
  const admin = connect({ url: DATABASE_URL })
  await admin.unsafe(`create database ${name}`)
  // Clashing writes fail rather than wait their turn, as on Aurora DSQL.
  await admin.unsafe(`alter database ${name} set default_transaction_isolation = 'repeatable read'`)
  const url = new URL(DATABASE_URL)
  url.pathname = name
  return {
    url: url.href,
    async drop() {
      await admin.unsafe(`drop database ${name} with (force)`)
      await admin.end()
    },
  }
}

/** A team in an organisation of its own, both run by its creator. */
export async function createTeam(user: User, name = 'Platform') {
  const organisation = (await user.call('POST', '/organisations', { name: 'Acme' })).body.id
  return (await user.call('POST', `/organisations/${organisation}/teams`, { name, join: true })).body.id as string
}

/** A server on an empty database of its own, with a stand-in for GitHub. */
export async function startServer(options: { creators?: string; tokensExpireIn?: number } = {}) {
  const database = await createDatabase()
  const sql = connect({ url: database.url })
  await migrate(sql)
  const fake = await startFakeGitHub(0, { expiresIn: options.tokensExpireIn })
  const env = {
    APP_URL: origin,
    DATABASE_URL: database.url,
    GITHUB_CLIENT_ID: 'test',
    GITHUB_CLIENT_SECRET: 'test',
    GITHUB_APP_SLUG: 'wentwell',
    GITHUB_URL: fake.url,
    GITHUB_API_URL: `${fake.url}/api`,
    TOKEN_KEY: Buffer.alloc(32, 7).toString('base64'),
    ORGANISATION_CREATORS: options.creators ?? '*',
  }
  const config = loadConfig(env)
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
    env,
    sql,
    fake,
    signIn,
    async stop() {
      await app.close()
      await sql.end()
      await fake.close()
      await database.drop()
    },
  }
}

export type Server = Awaited<ReturnType<typeof startServer>>
export type User = Awaited<ReturnType<Server['signIn']>>
