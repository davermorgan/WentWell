import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { Me, Phase, TeamView } from '../../shared/types.ts'
import { api, isGone, useAct, useLive } from './api.ts'
import { OutcomeItem } from './Outcomes.tsx'
import { AddByUsername, PersonName } from './People.tsx'
import { Button, buttonClass, ErrorNote, formatDay, formatMeeting, inputClass, usePageTitle } from './ui.tsx'

const phases: Record<Phase, string> = {
  collecting: 'Open for comments',
  discussing: 'Meeting in progress',
  closed: 'Finished',
}

export function Team({ me }: { me: Me }) {
  const { id } = useParams()
  const { data: team, error } = useQuery({ queryKey: ['team', id], queryFn: () => api<TeamView>(`/teams/${id}`) })
  useLive(team?.id)
  usePageTitle(team?.name)
  if (!team || isGone(error)) return <ErrorNote error={error} />

  return (
    <>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-muted">{team.organisation.name}</p>
          <h1 className="text-3xl font-extrabold">{team.name}</h1>
        </div>
        {team.canTakePart && <Link to={`/teams/${team.id}/new`} className={buttonClass('main')}>New retro</Link>}
      </div>
      <div className="grid gap-10 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-10">
          <section>
            <h2 className="mb-3 text-xl font-bold">Retros</h2>
            {team.retros.length === 0 && <p className="text-muted">No retros yet. Create one, and the team can start commenting straight away.</p>}
            <ul className="space-y-2">
              {team.retros.map((retro) => (
                <li key={retro.id}>
                  <Link to={`/retros/${retro.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white px-5 py-4 hover:border-ink">
                    <span>
                      <span className="block text-lg font-bold">{retro.title}</span>
                      <span className="text-sm text-muted">
                        {retro.meetingAt ? formatMeeting(retro.meetingAt) : `Created ${formatDay(retro.createdAt.slice(0, 10))}`}
                      </span>
                    </span>
                    <span className={`rounded-md px-2 py-1 text-sm font-semibold ${retro.phase === 'discussing' ? 'bg-now' : 'bg-ground'}`}>
                      {phases[retro.phase]}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2 className="mb-3 text-xl font-bold">Open actions</h2>
            {team.openActions.length === 0 && <p className="text-muted">Nothing outstanding.</p>}
            <ul className="space-y-2">
              {team.openActions.map((outcome) => (
                <OutcomeItem key={outcome.id} outcome={outcome} members={team.members} teamId={team.id} editable={team.canTakePart} showRetro />
              ))}
            </ul>
          </section>
        </div>
        <People team={team} me={me} />
      </div>
    </>
  )
}

function People({ team, me }: { team: TeamView; me: Me }) {
  const act = useAct()
  const adding = useAct()
  const navigate = useNavigate()
  const [copied, setCopied] = useState(false)
  const [login, setLogin] = useState('')
  const link = `${location.origin}/invite/${team.inviteCode}`
  const add = (username: string) => adding.run(() => api(`/teams/${team.id}/members`, 'POST', { login: username }))

  return (
    <section>
      <h2 className="mb-3 text-xl font-bold">Members</h2>
      {team.members.length === 0 && <p className="mb-3 text-muted">Nobody yet.</p>}
      <ul className="mb-6 space-y-3">
        {team.members.map((person) => {
          const isMe = person.id === me.id
          const path = `/teams/${team.id}/members/${person.id}`
          return (
            <li key={person.id} className="flex flex-wrap items-center gap-x-2">
              <PersonName person={person} note={person.role === 'admin' ? 'admin' : undefined} />
              {team.canManage && (
                <Button
                  look="quiet"
                  disabled={act.busy}
                  aria-label={person.role === 'admin' ? `Stop ${person.name} being an admin` : `Make ${person.name} an admin`}
                  onClick={() => act.run(() => api(path, 'PATCH', { role: person.role === 'admin' ? 'member' : 'admin' }))}
                >
                  {person.role === 'admin' ? 'Remove admin' : 'Make admin'}
                </Button>
              )}
              {(team.canManage || isMe) && (
                <Button
                  look="quiet"
                  disabled={act.busy}
                  aria-label={isMe ? `Leave ${team.name}` : `Remove ${person.name}`}
                  onClick={async () => {
                    if (!confirm(isMe ? `Leave ${team.name}?` : `Remove ${person.name} from ${team.name}? What they wrote stays, and the invite link will change.`)) return
                    if ((await act.run(() => api(path, 'DELETE'))) && isMe) navigate('/')
                  }}
                >
                  {isMe ? 'Leave' : 'Remove'}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
      <ErrorNote error={act.error} />
      {team.canManage && (
        <div className="space-y-6">
          <div className="space-y-2">
            <AddByUsername busy={adding.busy} label="Add a member by GitHub username" login={login} setLogin={setLogin} onAdd={add} />
            {!team.canTakePart && <Button disabled={adding.busy} onClick={() => add(me.login)}>Add yourself</Button>}
            <ErrorNote error={adding.error} />
          </div>
          <div className="space-y-2">
            <h3 className="font-bold">Or share a link</h3>
            <p className="text-sm text-muted">Anyone with this link can join the team.</p>
            <input readOnly aria-label="Invite link" value={link} onFocus={(event) => event.target.select()} className={`${inputClass} text-sm`} />
            <div className="flex items-center gap-3">
              <Button
                onClick={() =>
                  navigator.clipboard.writeText(link).then(() => {
                    setCopied(true)
                    setTimeout(() => setCopied(false), 2000)
                  })
                }
              >
                {copied ? 'Copied' : 'Copy link'}
              </Button>
              <Button
                look="quiet"
                disabled={act.busy}
                onClick={() => confirm('Make a new link? The current one will stop working.') && act.run(() => api(`/teams/${team.id}/invite`, 'POST'))}
              >
                Make a new link
              </Button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
