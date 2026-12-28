import type { WebSocket } from 'ws'
import type { Config } from './config.ts'

/**
 * Tells everyone looking at a team that something changed. Only that: what each
 * person may see differs, so browsers fetch their own view through the API.
 */
export interface Live {
  /** Never fails: a missed update isn't a reason to refuse the change. */
  changed(teamId: string): Promise<void>
  /** Where a browser connects to hear about a team it may read. */
  url(teamId: string): string
  close(): void
}

/** Holds the connections itself, for the one server that development and tests run. */
export class LocalLive implements Live {
  private config: Config
  private teams = new Map<string, Set<WebSocket>>()

  constructor(config: Config) {
    this.config = config
  }

  url(teamId: string) {
    return `${this.config.APP_URL.replace(/^http/, 'ws')}/api/teams/${teamId}/socket`
  }

  join(teamId: string, socket: WebSocket) {
    const sockets = this.teams.get(teamId) ?? new Set()
    this.teams.set(teamId, sockets.add(socket))
    socket.on('error', () => socket.terminate())
    socket.on('close', () => sockets.delete(socket))
  }

  async changed(teamId: string) {
    for (const socket of this.teams.get(teamId) ?? []) socket.send('changed')
  }

  close() {
    for (const socket of [...this.teams.values()].flatMap((sockets) => [...sockets])) socket.terminate()
  }
}
