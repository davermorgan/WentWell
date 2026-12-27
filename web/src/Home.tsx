import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import type { Me, TeamSummary } from '../../shared/types.ts'
import { api, useAct } from './api.ts'
import { Button, ErrorNote, Field, inputClass, usePageTitle } from './ui.tsx'

export function Home({ me }: { me: Me }) {
  usePageTitle('Your teams')
  const { data: teams, error } = useQuery({ queryKey: ['teams'], queryFn: () => api<TeamSummary[]>('/teams') })
  const [name, setName] = useState('')
  const navigate = useNavigate()
  const act = useAct()

  return (
    <div className="max-w-xl">
      <h1 className="mb-6 text-3xl font-extrabold">Your teams</h1>
      <ErrorNote error={error} />
      {teams?.length === 0 && (
        <p className="mb-6 text-muted">
          You're not in a team yet. {me.canCreateTeams ? 'Create one, then invite people to it.' : 'Ask a team admin for an invite link.'}
        </p>
      )}
      <ul className="mb-10 space-y-2">
        {teams?.map((team) => (
          <li key={team.id}>
            <Link to={`/teams/${team.id}`} className="block rounded-xl border border-line bg-white px-5 py-4 text-lg font-bold hover:border-ink">
              {team.name}
            </Link>
          </li>
        ))}
      </ul>
      {me.canCreateTeams && (
        <form
          className="space-y-3"
          onSubmit={async (event) => {
            event.preventDefault()
            const team = await act.run(() => api<{ id: string }>('/teams', 'POST', { name }))
            if (team) navigate(`/teams/${team.id}`)
          }}
        >
          <Field label="New team's name">
            <input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} className={inputClass} />
          </Field>
          <ErrorNote error={act.error} />
          <Button type="submit" disabled={act.busy}>Create team</Button>
        </form>
      )}
    </div>
  )
}
