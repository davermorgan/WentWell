import { createHmac, timingSafeEqual } from 'node:crypto'
import {
  ApiGatewayManagementApiClient,
  GoneException,
  PostToConnectionCommand,
} from '@aws-sdk/client-apigatewaymanagementapi'
import { z } from 'zod'
import type { Config } from './config.ts'
import { retry, type Sql } from './db.ts'
import type { Live } from './live.ts'

/** What API Gateway sends when a browser connects, disconnects or says something. */
export interface SocketEvent {
  requestContext: { routeKey: string; connectionId: string }
  queryStringParameters?: Record<string, string>
  headers?: Record<string, string>
}

const TICKET_SECONDS = 60
const CONNECTION_HOURS = 2 // API Gateway ends them then, and browsers connect again.

type Post = (connectionId: string, data: string) => Promise<unknown>

/** On AWS, API Gateway holds the connections and the database says who is where. */
export class GatewayLive implements Live {
  private config: Config
  private sql: Sql
  private post: Post

  constructor(config: Config, sql: Sql, post?: Post) {
    this.config = config
    this.sql = sql
    const client = new ApiGatewayManagementApiClient({ endpoint: config.LIVE_CALLBACK_URL, maxAttempts: 2 })
    this.post = post ?? ((id, data) => client.send(new PostToConnectionCommand({ ConnectionId: id, Data: data })))
  }

  /** The address is another subdomain, which doesn't get the session cookie, so it carries a short-lived ticket. */
  url(teamId: string) {
    const claim = `${teamId}.${Math.floor(Date.now() / 1000) + TICKET_SECONDS}`
    return `${this.config.LIVE_URL}?ticket=${claim}.${this.sign(claim).toString('base64url')}`
  }

  private sign(claim: string) {
    return createHmac('sha256', this.config.TOKEN_KEY).update(`live-ticket:${claim}`).digest()
  }

  /** The ticket's team, if we made it and it hasn't run out. */
  private teamFrom(ticket: string | undefined) {
    const [teamId, expires, signature] = (ticket ?? '').split('.')
    if (!z.uuid().safeParse(teamId).success || !expires || !signature) return null
    const given = Buffer.from(signature, 'base64url')
    const expected = this.sign(`${teamId}.${expires}`)
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
    return Number(expires) > Date.now() / 1000 ? teamId! : null
  }

  async handle({ requestContext: { routeKey, connectionId: id }, queryStringParameters }: SocketEvent) {
    if (routeKey === '$connect') {
      const teamId = this.teamFrom(queryStringParameters?.ticket)
      if (!teamId) return { statusCode: 403 }
      const expiresAt = new Date(Date.now() + CONNECTION_HOURS * 60 * 60_000)
      await retry(() => this.sql`insert into connections ${this.sql({ id, teamId, expiresAt })}`)
    } else if (routeKey === '$disconnect') {
      await this.forget(id)
    }
    // Anything else is a browser keeping its connection open.
    return { statusCode: 200 }
  }

  async changed(teamId: string) {
    try {
      const connections = await this.sql<{ id: string; expired: boolean }[]>`
        select id, expires_at < now() as expired from connections where team_id = ${teamId}`
      await Promise.all(
        connections.map(async ({ id, expired }) => {
          // Disconnections aren't always reported, so tidy up here too.
          if (expired) return this.forget(id)
          await this.post(id, 'changed').catch((error) => {
            if (error instanceof GoneException) return this.forget(id)
            throw error
          })
        }),
      )
    } catch (error) {
      console.error(JSON.stringify({ msg: 'live update failed', error: String(error) }))
    }
  }

  private forget(id: string) {
    return retry(() => this.sql`delete from connections where id = ${id}`)
  }

  close() {}
}
