import { defineConfig } from '@playwright/test'

const url = 'http://localhost:4173'

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  use: { baseURL: url, actionTimeout: 5_000, trace: 'retain-on-failure' },
  webServer: [
    { command: 'node dev/fake-github.ts', url: 'http://127.0.0.1:4010/login/oauth/authorize?redirect_uri=http://x&state=x' },
    {
      command: 'node server/index.ts',
      url: `${url}/healthz`,
      env: {
        APP_URL: url,
        PORT: '4173',
        DATABASE_URL: process.env.E2E_DATABASE_URL ?? 'postgres://wentwell:wentwell@localhost:5432/wentwell',
        GITHUB_CLIENT_ID: 'e2e',
        GITHUB_CLIENT_SECRET: 'e2e',
        GITHUB_APP_SLUG: 'wentwell',
        GITHUB_URL: 'http://127.0.0.1:4010',
        GITHUB_API_URL: 'http://127.0.0.1:4010/api',
        TOKEN_KEY: Buffer.alloc(32, 7).toString('base64'),
        ORGANISATION_CREATORS: '*',
      },
    },
  ],
})
