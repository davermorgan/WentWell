import { z } from 'zod'

const schema = z
  .object({
  APP_URL: z.url().transform((url) => new URL(url).origin),
  PORT: z.coerce.number().int().default(3000),
  /** One or the other: Postgres, or Aurora DSQL's address. */
  DATABASE_URL: z.string().min(1).optional(),
  DSQL_HOST: z.string().min(1).optional(),
  /** On AWS: the WebSocket API's public address, and the one for sending to its connections. */
  LIVE_URL: z.string().startsWith('wss://').optional(),
  LIVE_CALLBACK_URL: z.url().optional(),
  GITHUB_CLIENT_ID: z.string().min(1),
  GITHUB_CLIENT_SECRET: z.string().min(1),
  GITHUB_APP_SLUG: z.string().min(1),
  GITHUB_URL: z.url().default('https://github.com'),
  GITHUB_API_URL: z.url().default('https://api.github.com'),
  TOKEN_KEY: z
    .string()
    .transform((key) => Buffer.from(key, 'base64'))
    .refine((key) => key.length === 32, 'must be 32 bytes in base64: openssl rand -base64 32'),
  ORGANISATION_CREATORS: z
    .string()
    .min(1)
    .transform((list) => list.split(',').map((login) => login.trim().toLowerCase())),
})
  .transform(({ DATABASE_URL, DSQL_HOST, ...config }, context) => {
    if (DSQL_HOST) return { ...config, database: { dsqlHost: DSQL_HOST } }
    if (DATABASE_URL) return { ...config, database: { url: DATABASE_URL } }
    context.addIssue('Set DATABASE_URL or DSQL_HOST')
    return z.NEVER
  })

export type Config = z.infer<typeof schema>

export function loadConfig(env: Record<string, string | undefined>): Config {
  const result = schema.safeParse(env)
  if (!result.success) throw new Error(`Bad configuration:\n${z.prettifyError(result.error)}`)
  return result.data
}
