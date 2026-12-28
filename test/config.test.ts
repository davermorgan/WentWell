import { expect, it } from 'vitest'
import { createTeam, startServer } from './harness.ts'

it('lets only the people listed create organisations', async () => {
  const server = await startServer({ creators: 'Ada, someone-else' })
  try {
    const [ada, bo] = await Promise.all([server.signIn('ada'), server.signIn('bo')])
    expect((await ada.call('POST', '/organisations', { name: 'x' })).status).toBe(200)
    expect((await bo.call('POST', '/organisations', { name: 'x' })).status).toBe(403)
  } finally {
    await server.stop()
  }
})

it('refreshes GitHub tokens that have run out, even for requests at once', async () => {
  const server = await startServer({ tokensExpireIn: 1 })
  try {
    const ada = await server.signIn('ada')
    const team = await createTeam(ada)
    const replies = await Promise.all([1, 2, 3].map(() => ada.call('GET', `/teams/${team}/repos`)))
    expect(replies.map(({ status }) => status)).toEqual([200, 200, 200])
  } finally {
    await server.stop()
  }
})
