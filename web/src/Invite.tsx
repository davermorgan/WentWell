import { useQuery } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router'
import type { TeamSummary } from '../../shared/types.ts'
import { api, useAct } from './api.ts'
import { Button, ErrorNote, usePageTitle } from './ui.tsx'

export function Invite() {
  usePageTitle('Join a team')
  const path = `/invites/${encodeURIComponent(useParams().code!)}`
  const { data: team, error } = useQuery({ queryKey: ['invite', path], queryFn: () => api<TeamSummary>(path) })
  const navigate = useNavigate()
  const act = useAct()

  if (!team) return <ErrorNote error={error} />
  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold">Join {team.name}</h1>
      <p className="text-muted">You'll be able to see the team's retros and comment on them.</p>
      <ErrorNote error={act.error} />
      <Button
        look="main"
        disabled={act.busy}
        onClick={async () => {
          if (await act.run(() => api(path, 'POST'))) navigate(`/teams/${team.id}`, { replace: true })
        }}
      >
        Join team
      </Button>
    </div>
  )
}
