import type { FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { Config } from './config.ts'
import type { Sql } from './db.ts'
import type { GitHub } from './github.ts'
import type { Live } from './live.ts'

export interface Context {
  config: Config
  sql: Sql
  github: GitHub
  live: Live
}

/** An error whose message is safe and useful to show to the person. */
export class HttpError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export const notFound = () =>
  new HttpError(404, 'not_found', "This doesn't exist, or you're not in the team it belongs to.")

export function parse<T extends z.ZodType>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  const issue = result.error.issues[0]
  throw new HttpError(400, 'invalid', issue ? `${issue.path.join('.')}: ${issue.message}` : 'Invalid request')
}

/** The UUID in the path, or not found. */
export function idFrom(request: FastifyRequest, name = 'id'): string {
  const value = z.uuid().safeParse((request.params as Record<string, string>)[name])
  if (!value.success) throw notFound()
  return value.data
}
