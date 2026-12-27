import type { WebSocket } from 'ws'

/**
 * Tells everyone looking at a team that something changed. Only that: what each
 * person may see differs, so browsers fetch their own view through the API.
 * Held in memory, so WentWell runs as one server process.
 */
export class Live {
  private teams = new Map<string, Set<WebSocket>>()
  private answered = new WeakSet<WebSocket>()
  private timer = setInterval(() => this.ping(), 30_000).unref()

  join(teamId: string, socket: WebSocket) {
    const sockets = this.teams.get(teamId) ?? new Set()
    this.teams.set(teamId, sockets.add(socket))
    this.answered.add(socket)
    socket.on('pong', () => this.answered.add(socket))
    socket.on('error', () => socket.terminate())
    socket.on('close', () => {
      sockets.delete(socket)
      if (sockets.size === 0 && this.teams.get(teamId) === sockets) this.teams.delete(teamId)
    })
  }

  changed(teamId: string) {
    for (const socket of this.teams.get(teamId) ?? []) socket.send('changed')
  }

  /** Keeps connections open through proxies, and drops dead ones. */
  private ping() {
    for (const socket of [...this.teams.values()].flatMap((sockets) => [...sockets])) {
      if (!this.answered.delete(socket)) socket.terminate()
      else socket.ping()
    }
  }

  close() {
    clearInterval(this.timer)
  }
}
