import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { Me, OrganisationView } from '../../shared/types.ts'
import { api, isGone, useAct } from './api.ts'
import { AddByUsername, PersonName } from './People.tsx'
import { Button, ErrorNote, Field, inputClass, usePageTitle } from './ui.tsx'

export function Organisation({ me }: { me: Me }) {
  const { id } = useParams()
  const path = `/organisations/${id}`
  const { data: organisation, error } = useQuery({ queryKey: ['organisation', id], queryFn: () => api<OrganisationView>(path) })
  usePageTitle(organisation?.name)
  if (!organisation || isGone(error)) return <ErrorNote error={error} />

  return (
    <>
      <h1 className="mb-8 text-3xl font-extrabold break-words">{organisation.name}</h1>
      <div className="grid gap-10 lg:grid-cols-2">
        <Teams organisation={organisation} path={path} />
        <Everyone organisation={organisation} path={path} me={me} />
      </div>
    </>
  )
}

function Teams({ organisation, path }: { organisation: OrganisationView; path: string }) {
  const act = useAct()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [join, setJoin] = useState(true)
  return (
    <section>
      <h2 className="mb-3 text-xl font-bold">Teams</h2>
      <ul className="mb-6 space-y-2">
        {organisation.teams.map((team) => (
          <li key={team.id}>
            <Link to={`/teams/${team.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white px-5 py-4 hover:border-ink">
              <span className="text-lg font-bold break-words">{team.name}</span>
              <span className="text-sm whitespace-nowrap text-muted">{team.memberCount} {team.memberCount === 1 ? 'member' : 'members'}</span>
            </Link>
          </li>
        ))}
      </ul>
      <form
        className="space-y-3"
        onSubmit={async (event) => {
          event.preventDefault()
          const team = await act.run(() => api<{ id: string }>(`${path}/teams`, 'POST', { name, join }))
          if (team) navigate(`/teams/${team.id}`)
        }}
      >
        <Field label="New team's name">
          <input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} className={inputClass} />
        </Field>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={join} onChange={(event) => setJoin(event.target.checked)} className="size-4 accent-ink" />
          I'm in this team
        </label>
        <ErrorNote error={act.error} />
        <Button type="submit" disabled={act.busy}>Create team</Button>
      </form>
    </section>
  )
}

function Everyone({ organisation, path, me }: { organisation: OrganisationView; path: string; me: Me }) {
  const act = useAct()
  const adding = useAct()
  const navigate = useNavigate()
  const [login, setLogin] = useState('')
  return (
    <section>
      <h2 className="mb-1 text-xl font-bold">People</h2>
      <p className="mb-3 text-sm text-muted">Organisation admins manage every team and can read its retros. Add members on their team's page.</p>
      <ul className="mb-6 space-y-3">
        {organisation.people.map((person) => (
          <li key={person.id} className="flex flex-wrap items-center gap-x-2">
            <PersonName person={person} note={[person.isAdmin && 'organisation admin', ...person.teams].filter(Boolean).join(', ')} />
            <Button
              look="quiet"
              disabled={act.busy}
              aria-label={person.isAdmin ? `Stop ${person.name} being an organisation admin` : `Make ${person.name} an organisation admin`}
              onClick={async () => {
                const stepDown = person.id === me.id
                if (stepDown && !confirm(`Stop being an admin of ${organisation.name}?`)) return
                const done = await act.run(() =>
                  api(`${path}/admins/${person.id}`, person.isAdmin ? 'DELETE' : 'PUT'),
                )
                if (done && stepDown) navigate('/')
              }}
            >
              {person.isAdmin ? 'Remove admin' : 'Make admin'}
            </Button>
            {person.id !== me.id && (
              <Button
                look="quiet"
                disabled={act.busy}
                aria-label={`Remove ${person.name} from ${organisation.name}`}
                onClick={() =>
                  confirm(`Remove ${person.name} from ${organisation.name} and all its teams? What they wrote stays, and those teams' invite links will change.`) &&
                  act.run(() => api(`${path}/people/${person.id}`, 'DELETE'))
                }
              >
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      <div className="space-y-2">
        <ErrorNote error={act.error} />
        <AddByUsername
          label="Add an organisation admin by GitHub username"
          busy={adding.busy}
          login={login}
          setLogin={setLogin}
          onAdd={(username) => adding.run(() => api(`${path}/admins`, 'POST', { login: username }))}
        />
        <ErrorNote error={adding.error} />
      </div>
    </section>
  )
}
