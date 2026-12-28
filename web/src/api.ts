import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

export class ApiError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

/** It was deleted, or this person lost access: don't go on showing the copy from before. */
export const isGone = (error: Error | null) => error instanceof ApiError && error.code === 'not_found'

/** `busy` means someone else changed the same thing at the same moment and nothing was saved, so it's safe to try again. */
export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await request<T>(path, method, body)
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'busy' || attempt === 4) throw error
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 100 * 2 ** attempt))
    }
  }
}

async function request<T>(path: string, method: string, body: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new ApiError('offline', "Couldn't reach WentWell. Check your connection and try again.")
  })
  const result = await response.json().catch(() => null)
  if (!response.ok) throw new ApiError(result?.code ?? 'failed', result?.message ?? 'Something went wrong. Try again.')
  return result as T
}

/** Makes a change, then refreshes what's on the page. `run` gives undefined if it failed, and `error` says why. */
export function useAct() {
  const client = useQueryClient()
  const mutation = useMutation({
    mutationFn: (change: () => Promise<unknown>) => change(),
    onSuccess: () => client.invalidateQueries(),
  })
  return {
    busy: mutation.isPending,
    error: mutation.error,
    run: <T>(change: () => Promise<T>) => mutation.mutateAsync(change).then((result) => result as T, () => undefined),
  }
}

/** Refreshes the page whenever someone changes something in the team. False while disconnected. */
export function useLive(teamId: string | undefined) {
  const client = useQueryClient()
  const [connected, setConnected] = useState(true)

  useEffect(() => {
    if (!teamId) return
    let socket: WebSocket | undefined
    let timer: number | undefined
    let failures = 0
    let stopped = false
    const refresh = () => client.invalidateQueries()

    const failed = () => {
      if (stopped) return
      failures++
      if (failures > 1) setConnected(false)
      timer = window.setTimeout(connect, Math.min(500 * 2 ** failures, 15_000))
    }

    const connect = async () => {
      const live = await api<{ url: string }>(`/teams/${teamId}/live`).catch(() => null)
      if (stopped) return
      if (!live) return failed()
      socket = new WebSocket(live.url)
      socket.onopen = () => {
        failures = 0
        setConnected(true)
        refresh() // For anything missed while disconnected.
      }
      socket.onmessage = refresh
      socket.onclose = failed
    }
    void connect()
    // API Gateway closes connections that are quiet for 10 minutes.
    const awake = window.setInterval(() => {
      if (socket?.readyState === WebSocket.OPEN) socket.send('awake')
    }, 5 * 60_000)
    return () => {
      stopped = true
      window.clearTimeout(timer)
      window.clearInterval(awake)
      socket?.close()
    }
  }, [teamId, client])

  return connected
}
