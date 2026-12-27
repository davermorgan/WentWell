import { buildApp } from './app.ts'
import { loadConfig } from './config.ts'
import { connect, migrate } from './db.ts'

const config = loadConfig(process.env)
const sql = connect(config.DATABASE_URL)
await migrate(sql)
const app = await buildApp(config, sql)
await app.listen({ port: config.PORT, host: '0.0.0.0' })

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close()
    await sql.end({ timeout: 5 })
    process.exit(0)
  })
}
