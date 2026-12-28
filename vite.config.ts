import { readdir, readFile, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { brotliCompress } from 'node:zlib'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const server = 'http://localhost:3100'

/** Nothing in front of the server compresses, so it sends these instead to browsers that take them. */
const compress: Plugin = {
  name: 'compress',
  apply: 'build',
  async writeBundle({ dir }) {
    for (const file of await readdir(dir!, { recursive: true })) {
      if (!/\.(js|css|html|svg)$/.test(file)) continue
      const path = `${dir}/${file}`
      await writeFile(`${path}.br`, await promisify(brotliCompress)(await readFile(path)))
    }
  },
}

export default defineConfig({
  root: 'web',
  plugins: [react(), tailwindcss(), compress],
  // Inlined assets would need a looser content security policy.
  build: { outDir: '../dist', emptyOutDir: true, assetsInlineLimit: 0 },
  server: { port: 5183, strictPort: true, proxy: { '/api': { target: server, ws: true }, '/auth': server } },
})
