/**
 * A stand-in for the parts of GitHub that WentWell uses, for development and tests.
 * Its sign-in page lets you be anyone in `people`, with no password. Never deploy it.
 */
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

const people = [
  { id: 1, login: 'ada', name: 'Ada Osei' },
  { id: 2, login: 'bo', name: 'Bo Lindqvist' },
  { id: 3, login: 'cy', name: 'Cy Marlow' },
]

const repos = [
  { full_name: 'acme/website', private: true, has_issues: true, archived: false },
  { full_name: 'acme/handbook', private: false, has_issues: true, archived: false },
  { full_name: 'acme/old-thing', private: true, has_issues: true, archived: true },
]

export interface FakeIssue {
  repo: string
  by: string
  title: string
  body: string
}

export async function startFakeGitHub(port = 0, { expiresIn = 28_800 } = {}) {
  const issues: FakeIssue[] = []
  /** Codes, access tokens and refresh tokens, each to a login. */
  const grants = new Map<string, string>()
  const grant = (kind: string, login: string) => {
    const value = `${kind}_${randomUUID()}`
    grants.set(value, login)
    return value
  }

  const server = createServer(async (request, response) => {
    let text = ''
    for await (const chunk of request) text += chunk
    const input = text ? JSON.parse(text) : {}
    const url = new URL(request.url!, 'http://localhost')
    const json = (value: unknown, status = 200) => {
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    }

    if (url.pathname === '/login/oauth/authorize') {
      const links = people.map((person) => {
        const back = new URL(url.searchParams.get('redirect_uri')!)
        back.searchParams.set('code', grant('code', person.login))
        back.searchParams.set('state', url.searchParams.get('state')!)
        return `<p><a href="${back.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}">Sign in as ${person.name}</a></p>`
      })
      response.writeHead(200, { 'content-type': 'text/html' }).end(`<h1>Stand-in for GitHub</h1>${links.join('')}`)
      return
    }

    if (url.pathname === '/login/oauth/access_token') {
      const key = input.code ?? input.refresh_token
      const login = grants.get(key)
      if (!login) return json({ error: 'bad_verification_code' })
      grants.delete(key)
      return json({ access_token: grant('token', login), refresh_token: grant('refresh', login), expires_in: expiresIn })
    }

    const login = grants.get(request.headers.authorization?.replace('Bearer ', '') ?? '')
    if (!login) return json({ message: 'Bad credentials' }, 401)
    const path = url.pathname.replace(/^\/api/, '')
    const username = path === '/user' ? login : /^\/users\/(.+)$/.exec(path)?.[1]?.toLowerCase()
    const person = people.find((known) => known.login === username)
    if (person) return json({ ...person, avatar_url: null, type: 'User' })
    if (username === 'acme') return json({ id: 9, login: 'acme', name: 'Acme', avatar_url: null, type: 'Organization' })
    if (path === '/user/installations') return json({ installations: [{ id: 1 }] })
    if (path === '/user/installations/1/repositories') return json({ repositories: repos })
    const repo = /^\/repos\/(.+)\/issues$/.exec(path)?.[1]
    if (repo && repos.some((known) => known.full_name === repo)) {
      issues.push({ repo, by: login, title: input.title, body: input.body })
      return json({ number: issues.length, html_url: `https://github.com/${repo}/issues/${issues.length}` }, 201)
    }
    return json({ message: 'Not Found' }, 404)
  })

  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
  return {
    issues,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

if (import.meta.main) {
  const { url } = await startFakeGitHub(Number(process.argv[2] ?? 4010))
  console.log(`Stand-in for GitHub on ${url}`)
}
