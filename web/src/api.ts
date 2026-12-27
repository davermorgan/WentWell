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

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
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
    let socket: WebSocket
    let timer: number | undefined
    let failures = 0
    let stopped = false
    const refresh = () => client.invalidateQueries()

    const connect = () => {
      socket = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/teams/${teamId}/live`)
      socket.onopen = () => {
        failures = 0
        setConnected(true)
        refresh() // For anything missed while disconnected.
      }
      socket.onmessage = refresh
      socket.onclose = () => {
        if (stopped) return
        failures++
        if (failures > 1) setConnected(false)
        timer = window.setTimeout(connect, Math.min(500 * 2 ** failures, 15_000))
      }
    }
    connect()
    return () => {
      stopped = true
      window.clearTimeout(timer)
      socket.close()
    }
  }, [teamId, client])

  return connected
}
