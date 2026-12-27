import { useQuery } from '@tanstack/react-query'
import { Link, Route, Routes, useLocation } from 'react-router'
import type { Me } from '../../shared/types.ts'
import { ApiError, api, useAct } from './api.ts'
import { Home } from './Home.tsx'
import { Invite } from './Invite.tsx'
import { NewRetro } from './NewRetro.tsx'
import { Organisation } from './Organisation.tsx'
import { Retro } from './Retro.tsx'
import { Team } from './Team.tsx'
import { Avatar, Button, buttonClass, ErrorNote, hue, usePageTitle } from './ui.tsx'

export function App() {
  const { data: me, error } = useQuery({
    queryKey: ['me'],
    queryFn: () =>
      api<Me>('/me').catch((reason) => {
        if (reason instanceof ApiError && reason.code === 'signed_out') return null
        throw reason
      }),
  })

  if (me === undefined) return <main className="p-8">{error ? <ErrorNote error={error} /> : null}</main>
  if (!me) return <SignIn />
  return (
    <>
      <Header me={me} />
      <main className="mx-auto max-w-7xl px-4 pt-6 pb-20 sm:px-6">
        <Routes>
          <Route path="/" element={<Home me={me} />} />
          <Route path="/organisations/:id" element={<Organisation me={me} />} />
          <Route path="/teams/:id" element={<Team me={me} />} />
          <Route path="/teams/:id/new" element={<NewRetro />} />
          <Route path="/retros/:id" element={<Retro me={me} />} />
          <Route path="/invite/:code" element={<Invite />} />
          <Route path="*" element={<p>There's no page here. <Link to="/" className="underline">Go to your teams</Link></p>} />
        </Routes>
      </main>
    </>
  )
}

function Header({ me }: { me: Me }) {
  const act = useAct()
  return (
    <header className="flex items-center justify-between border-b border-line bg-white px-4 py-3 sm:px-6">
      <Link to="/" className="flex items-center gap-2 text-lg font-extrabold">
        <img src="/icon.svg" alt="" className="size-7" /> WentWell
      </Link>
      <div className="flex items-center gap-3 text-sm">
        <Avatar person={me} />
        <span className="hidden sm:inline">{me.name}</span>
        <Button look="quiet" disabled={act.busy} onClick={() => act.run(() => api('/sign-out', 'POST'))}>
          Sign out
        </Button>
      </div>
    </header>
  )
}

function SignIn() {
  usePageTitle(undefined)
  const { pathname, search } = useLocation()
  const failed = new URLSearchParams(search).get('signIn') === 'failed'
  const returnTo = failed ? '/' : pathname + search
  return (
    <main className="mx-auto grid min-h-screen max-w-5xl items-center gap-12 px-6 py-12 md:grid-cols-2">
      <div>
        <p className="mb-6 flex items-center gap-2 text-lg font-extrabold">
          <img src="/icon.svg" alt="" className="size-7" /> WentWell
        </p>
        <h1 className="mb-4 text-4xl leading-tight font-extrabold sm:text-5xl">Retros your team leaves with a plan</h1>
        <p className="mb-8 text-lg text-muted">
          Everyone comments beforehand. Step through it together, and turn what you agree into learnings, actions and GitHub issues.
        </p>
        {pathname.startsWith('/invite/') && <p className="mb-4 font-semibold">You've been invited to a team. Sign in to join it.</p>}
        {failed && (
          <p role="alert" className="mb-4 font-medium text-alarm">
            Sign-in didn't finish. Try again.
          </p>
        )}
        <a href={`/auth/github?returnTo=${encodeURIComponent(returnTo)}`} className={buttonClass('main')}>
          Sign in with GitHub
        </a>
      </div>
      <div aria-hidden className="flex h-80 gap-4">
        {[[60, 90, 50], [80, 50], [50, 70, 60, 40]].map((notes, index) => (
          <div key={index} className="flex-1 space-y-3 rounded-xl border-t-8 bg-white p-3" style={{ borderColor: hue(index) }}>
            {notes.map((width, note) => (
              <div key={note} className="rounded-md bg-ground p-3">
                <div className="h-2 rounded bg-ink/25" style={{ width: `${width}%` }} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </main>
  )
}
