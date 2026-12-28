/** WentWell on AWS: `http` answers API Gateway, `live` its WebSocket API, and `migrate` each deploy. */
import awsLambdaFastify from '@fastify/aws-lambda'
import { GetParametersByPathCommand, SSMClient } from '@aws-sdk/client-ssm'
import { buildApp } from './app.ts'
import { loadConfig } from './config.ts'
import { connect, migrate as migratePostgres, migrateDsql } from './db.ts'
import { GatewayLive, type SocketEvent } from './live-gateway.ts'

/** Secrets are kept in Parameter Store, named after the variable they set. */
async function secrets(path: string | undefined) {
  if (!path) return {}
  const { Parameters = [] } = await new SSMClient().send(new GetParametersByPathCommand({ Path: path, WithDecryption: true }))
  return Object.fromEntries(Parameters.map(({ Name, Value }) => [Name!.split('/').at(-1)!, Value]))
}

const config = loadConfig({ ...process.env, ...(await secrets(process.env.SECRETS_PATH)) })
const sql = connect(config.database)
const gateway = new GatewayLive(config, sql)
const app = await buildApp(config, sql, { live: gateway })

// Lambda would otherwise hold each reply until the event loop is empty, which the database's connections never let it be.
export const http = awsLambdaFastify(app, { binaryMimeTypes: ['font/woff2'], callbackWaitsForEmptyEventLoop: false })
await app.ready()

export const live = (event: SocketEvent) => gateway.handle(event)

export const migrate = async () => {
  if ('dsqlHost' in config.database) return { ran: await migrateDsql(sql) }
  await migratePostgres(sql)
  return {}
}
