import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import type { Me, OrganisationSummary } from '../../shared/types.ts'
import { api, useAct } from './api.ts'
import { Button, ErrorNote, Field, inputClass, usePageTitle } from './ui.tsx'

export function Home({ me }: { me: Me }) {
  usePageTitle('Your teams')
  const { data: organisations, error } = useQuery({ queryKey: ['organisations'], queryFn: () => api<OrganisationSummary[]>('/organisations') })
  const [name, setName] = useState('')
  const navigate = useNavigate()
  const act = useAct()

  return (
    <div className="max-w-xl space-y-10">
      <h1 className="text-3xl font-extrabold">Your teams</h1>
      <ErrorNote error={error} />
      {organisations?.length === 0 && (
        <p className="text-muted">
          You're not in a team yet. {me.canCreateOrganisations ? 'Create an organisation, then add teams to it, or ask' : 'Ask'} an admin to add you to theirs. Your GitHub username is {me.login}.
        </p>
      )}
      {organisations?.map((organisation) => (
        <section key={organisation.id} aria-label={organisation.name}>
          <div className="mb-3 flex items-baseline justify-between gap-4">
            <h2 className="text-xl font-bold break-words">{organisation.name}</h2>
            {organisation.canManage && (
              <Link to={`/organisations/${organisation.id}`} className="text-sm font-semibold whitespace-nowrap underline underline-offset-4">
                Manage teams and people
              </Link>
            )}
          </div>
          {organisation.teams.length === 0 && <p className="text-muted">No teams yet.</p>}
          <ul className="space-y-2">
            {organisation.teams.map((team) => (
              <li key={team.id}>
                <Link to={`/teams/${team.id}`} className="block rounded-xl border border-line bg-white px-5 py-4 text-lg font-bold hover:border-ink">
                  {team.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {organisations && me.canCreateOrganisations && (
        <form
          className="space-y-3"
          onSubmit={async (event) => {
            event.preventDefault()
            const organisation = await act.run(() => api<{ id: string }>('/organisations', 'POST', { name }))
            if (organisation) navigate(`/organisations/${organisation.id}`)
          }}
        >
          <Field label="New organisation's name">
            <input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} className={inputClass} />
          </Field>
          <ErrorNote error={act.error} />
          <Button type="submit" disabled={act.busy}>Create organisation</Button>
        </form>
      )}
    </div>
  )
}
