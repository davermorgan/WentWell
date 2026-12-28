/** Puts everything the Lambda functions need in build/lambda. Run after `vite build`. */
import { cp, rm } from 'node:fs/promises'
import { build } from 'esbuild'

const out = 'build/lambda'
await rm(out, { recursive: true, force: true })
await build({
  entryPoints: ['server/lambda.ts'],
  outfile: `${out}/server/index.mjs`,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  // Some packages still use require().
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
})
await cp('server/migrations', `${out}/server/migrations`, { recursive: true })
await cp('dist', `${out}/dist`, { recursive: true })
