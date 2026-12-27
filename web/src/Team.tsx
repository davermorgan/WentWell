import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { Me, Phase, TeamView } from '../../shared/types.ts'
import { api, useAct, useLive } from './api.ts'
import { OutcomeItem } from './Outcomes.tsx'
import { Avatar, Button, buttonClass, ErrorNote, formatDay, formatMeeting, inputClass, usePageTitle } from './ui.tsx'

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
  if (!team) return <ErrorNote error={error} />

  return (
    <>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-extrabold">{team.name}</h1>
        <Link to={`/teams/${team.id}/new`} className={buttonClass('main')}>New retro</Link>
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
                <OutcomeItem key={outcome.id} outcome={outcome} members={team.members} teamId={team.id} showRetro />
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
  const navigate = useNavigate()
  const [copied, setCopied] = useState(false)
  const isAdmin = team.inviteCode !== null
  const link = `${location.origin}/invite/${team.inviteCode}`

  return (
    <section>
      <h2 className="mb-3 text-xl font-bold">People</h2>
      <ul className="mb-6 space-y-2">
        {team.members.map((person) => (
          <li key={person.id} className="flex items-center gap-2">
            <Avatar person={person} />
            <span className="min-w-0 flex-1 truncate">
              {person.name} {person.role === 'admin' && <span className="text-sm text-muted">admin</span>}
            </span>
            {(isAdmin || person.id === me.id) && (
              <Button
                look="quiet"
                disabled={act.busy}
                aria-label={person.id === me.id ? `Leave ${team.name}` : `Remove ${person.name}`}
                onClick={async () => {
                  const leaving = person.id === me.id
                  if (!confirm(leaving ? `Leave ${team.name}?` : `Remove ${person.name} from ${team.name}? If they have the invite link, make a new one too.`)) return
                  const done = await act.run(() => api(`/teams/${team.id}/members/${person.id}`, 'DELETE'))
                  if (done && leaving) navigate('/')
                }}
              >
                {person.id === me.id ? 'Leave' : 'Remove'}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <ErrorNote error={act.error} />
      {isAdmin && (
        <div className="space-y-2">
          <h3 className="font-bold">Invite people</h3>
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
      )}
    </section>
  )
}
