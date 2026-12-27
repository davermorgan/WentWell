import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const server = 'http://localhost:3000'

export default defineConfig({
  root: 'web',
  plugins: [react(), tailwindcss()],
  // Inlined assets would need a looser content security policy.
  build: { outDir: '../dist', emptyOutDir: true, assetsInlineLimit: 0 },
  server: { port: 5173, strictPort: true, proxy: { '/api': { target: server, ws: true }, '/auth': server } },
})
