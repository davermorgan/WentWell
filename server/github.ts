import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Repo } from '../shared/types.ts'
import type { Config } from './config.ts'
import { retry, type Sql } from './db.ts'
import { HttpError } from './http.ts'

interface Profile {
  id: number
  login: string
  name: string | null
  avatar_url: string | null
  type: string
}

interface Tokens {
  accessToken: string
  refreshToken: string | null
  expiresAt: Date | null
}

interface TokenRow {
  accessToken: string | null
  refreshToken: string | null
  tokenExpiresAt: Date | null
}

const reconnect = () =>
  new HttpError(409, 'github_reconnect', 'Your GitHub connection has ended. Sign out, then sign in again.')

const unavailable = () => new HttpError(502, 'github_unavailable', "GitHub didn't answer. Try again in a moment.")

export class GitHub {
  private config: Config
  private sql: Sql

  constructor(config: Config, sql: Sql) {
    this.config = config
    this.sql = sql
  }

  authorizeUrl(state: string) {
    const url = new URL(`${this.config.GITHUB_URL}/login/oauth/authorize`)
    url.searchParams.set('client_id', this.config.GITHUB_CLIENT_ID)
    url.searchParams.set('redirect_uri', `${this.config.APP_URL}/auth/github/callback`)
    url.searchParams.set('state', state)
    return url.href
  }

  installUrl() {
    return `${this.config.GITHUB_URL}/apps/${this.config.GITHUB_APP_SLUG}/installations/new`
  }

  /** Swaps the code from GitHub's sign-in for a session's user, creating or updating them. */
  async signIn(code: string): Promise<string> {
    const tokens = await this.requestTokens({ code })
    if (!tokens) throw new HttpError(400, 'sign_in_failed', 'GitHub sign-in expired. Try again.')
    const profile = await this.call<Profile>(tokens.accessToken, '/user')
    return this.save({ ...this.userFrom(profile), ...this.encrypted(tokens) })
  }

  /** The WentWell user with a GitHub username, made if they've never signed in. */
  async findUser(askerId: string, login: string): Promise<string> {
    const missing = new HttpError(404, 'no_such_user', `There's nobody on GitHub with the username ${login}.`)
    const token = await this.tokenFor(askerId)
    const profile = await this.call<Profile>(token, `/users/${login}`, { missing })
    if (profile.type !== 'User') throw missing
    return this.save(this.userFrom(profile))
  }

  private userFrom(profile: Profile) {
    return {
      // Permanent, unlike the username.
      githubId: profile.id,
      login: profile.login,
      name: profile.name || profile.login,
      avatarUrl: profile.avatar_url,
    }
  }

  private async save(user: ReturnType<GitHub['userFrom']> & Partial<ReturnType<GitHub['encrypted']>>) {
    const [row] = await retry(() => this.sql<{ id: string }[]>`
      insert into users ${this.sql(user)}
      on conflict (github_id) do update set ${this.sql(user)}
      returning id`)
    return row!.id
  }

  /** Every repo that the user can reach and WentWell is installed on. */
  async repos(userId: string): Promise<Repo[]> {
    const token = await this.tokenFor(userId)
    const installations = await this.pages<{ id: number }>(token, '/user/installations', 'installations')
    const lists = await Promise.all(
      installations.map(({ id }) =>
        this.pages<{ full_name: string; private: boolean; has_issues: boolean; archived: boolean }>(
          token,
          `/user/installations/${id}/repositories`,
          'repositories',
        ),
      ),
    )
    return lists
      .flat()
      .filter((repo) => repo.has_issues && !repo.archived)
      .map((repo) => ({ fullName: repo.full_name, private: repo.private }))
      .sort((a, b) => a.fullName.localeCompare(b.fullName))
  }

  async createIssue(userId: string, repo: string, issue: { title: string; body: string }) {
    const token = await this.tokenFor(userId)
    return this.call<{ number: number; html_url: string }>(token, `/repos/${repo}/issues`, { body: issue })
  }

  private async pages<T>(token: string, path: string, key: string): Promise<T[]> {
    const items: T[] = []
    for (let page = 1; ; page++) {
      const result = await this.call<Record<string, T[]>>(token, `${path}?per_page=100&page=${page}`)
      const batch = result[key] ?? []
      items.push(...batch)
      if (batch.length < 100) return items
    }
  }

  private async call<T>(token: string, path: string, { body, missing }: { body?: unknown; missing?: HttpError } = {}): Promise<T> {
    const response = await fetch(this.config.GITHUB_API_URL + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'user-agent': 'WentWell',
        'x-github-api-version': '2022-11-28',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    }).catch(() => {
      throw unavailable()
    })
    if (response.status === 401) throw reconnect()
    if (response.status >= 500 || response.status === 429) throw unavailable()
    if (response.status === 404 && missing) throw missing
    if (!response.ok) {
      throw new HttpError(
        409,
        'github_refused',
        `GitHub refused this (${response.status}). Check that WentWell is installed on the repo and that you can create issues there.`,
      )
    }
    return (await response.json()) as T
  }

  /** The user's token, refreshed when it's about to expire. */
  private async tokenFor(userId: string): Promise<string> {
    const row = await this.savedTokens(userId)
    if (!row?.accessToken) throw reconnect()
    if (!row.tokenExpiresAt || row.tokenExpiresAt.getTime() > Date.now() + 60_000) return this.decrypt(row.accessToken)
    if (!row.refreshToken) throw reconnect()

    const tokens = await this.requestTokens({ grant_type: 'refresh_token', refresh_token: this.decrypt(row.refreshToken) })
    if (tokens) {
      await retry(() => this.sql`update users set ${this.sql(this.encrypted(tokens))} where id = ${userId}`)
      return tokens.accessToken
    }
    // A refresh token only works once, so another request may have just used it: wait for what it got.
    for (let wait = 0; wait < 10; wait++) {
      await sleep(200)
      const latest = await this.savedTokens(userId)
      if (latest?.accessToken && latest.refreshToken !== row.refreshToken) return this.decrypt(latest.accessToken)
    }
    throw reconnect()
  }

  private async savedTokens(userId: string) {
    const [row] = await this.sql<TokenRow[]>`
      select access_token, refresh_token, token_expires_at from users where id = ${userId}`
    return row
  }

  /** Null when GitHub says that the code or refresh token is no good. */
  private async requestTokens(params: Record<string, string>): Promise<Tokens | null> {
    const response = await fetch(`${this.config.GITHUB_URL}/login/oauth/access_token`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({
        client_id: this.config.GITHUB_CLIENT_ID,
        client_secret: this.config.GITHUB_CLIENT_SECRET,
        ...params,
      }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => {
      throw unavailable()
    })
    if (!response.ok) throw unavailable()
    const result = (await response.json()) as {
      access_token?: string
      refresh_token?: string
      expires_in?: number
    }
    if (!result.access_token) return null
    return {
      accessToken: result.access_token,
      refreshToken: result.refresh_token ?? null,
      expiresAt: result.expires_in ? new Date(Date.now() + result.expires_in * 1000) : null,
    }
  }

  private encrypted(tokens: Tokens) {
    return {
      accessToken: this.encrypt(tokens.accessToken),
      refreshToken: tokens.refreshToken && this.encrypt(tokens.refreshToken),
      tokenExpiresAt: tokens.expiresAt,
    }
  }

  private encrypt(text: string) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.config.TOKEN_KEY, iv)
    const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
  }

  private decrypt(value: string) {
    const bytes = Buffer.from(value, 'base64')
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.config.TOKEN_KEY, bytes.subarray(0, 12))
      decipher.setAuthTag(bytes.subarray(12, 28))
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
    } catch {
      // TOKEN_KEY has changed since this was saved.
      throw reconnect()
    }
  }
}
