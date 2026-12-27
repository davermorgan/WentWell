import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import type { ColumnView, Me, RetroView } from '../../shared/types.ts'
import { api, isGone, useAct, useLive } from './api.ts'
import { CommentCard, CommentForm } from './Comments.tsx'
import { emptyOutcome, OutcomeForm, OutcomeItem } from './Outcomes.tsx'
import { Button, Dialog, ErrorNote, Field, formatMeeting, fromLocalInput, hue, inputClass, SavedCheckbox, toLocalInput, usePageTitle } from './ui.tsx'

export function Retro({ me }: { me: Me }) {
  const { id } = useParams()
  const { data: retro, error } = useQuery({ queryKey: ['retro', id], queryFn: () => api<RetroView>(`/retros/${id}`) })
  const connected = useLive(retro?.team.id)
  usePageTitle(retro?.title)
  if (!retro || isGone(error)) return <ErrorNote error={error} />

  const facilitating = retro.canTakePart && retro.facilitatorId === me.id
  return (
    <>
      {(!connected || error) && (
        <p role="status" className="mb-4 rounded-lg bg-now px-3 py-2 font-medium">
          {error ? error.message : 'Connection lost. Reconnecting…'}
        </p>
      )}
      <Top retro={retro} facilitating={facilitating} />
      {!retro.canTakePart && (
        <p className="mb-4 rounded-lg bg-white px-3 py-2">
          You can read this as an admin of the organisation. To take part, <Link to={`/teams/${retro.team.id}`} className="underline">add yourself to the team</Link>.
        </p>
      )}
      {retro.phase === 'collecting' && <Collecting retro={retro} facilitating={facilitating} />}
      {retro.phase === 'discussing' && <Discussing retro={retro} facilitating={facilitating} />}
      {retro.phase === 'closed' && <Summary retro={retro} />}
    </>
  )
}

const step = (retro: RetroView, to: { phase: 'discussing'; columnId: string } | { phase: 'closed' }) => () =>
  api(`/retros/${retro.id}/step`, 'POST', to)

function Top({ retro, facilitating }: { retro: RetroView; facilitating: boolean }) {
  const act = useAct()
  const [editing, setEditing] = useState(false)
  const facilitator = retro.members.find(({ id }) => id === retro.facilitatorId)
  const first = retro.columns[0]

  return (
    <div className="mb-6">
      <Link to={`/teams/${retro.team.id}`} className="text-sm font-semibold text-muted hover:underline">{retro.team.name}</Link>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h1 className="text-3xl font-extrabold break-words">{retro.title}</h1>
        {facilitating && retro.phase === 'collecting' && first && (
          <Button
            look="main"
            disabled={act.busy}
            onClick={() => confirm("Start the meeting? Everyone's comments will be shown, and can't be hidden again.") && act.run(step(retro, { phase: 'discussing', columnId: first.id }))}
          >
            Start meeting
          </Button>
        )}
        {facilitating && retro.phase === 'closed' && first && (
          <Button disabled={act.busy} onClick={() => act.run(step(retro, { phase: 'discussing', columnId: first.id }))}>Reopen</Button>
        )}
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 text-muted">
        {retro.meetingAt && <span>{formatMeeting(retro.meetingAt)}</span>}
        <span>{facilitating ? "You're facilitating" : `Facilitated by ${facilitator?.name ?? 'someone who has left'}`}</span>
        {facilitating ? (
          <Button look="quiet" onClick={() => setEditing(true)}>Edit retro</Button>
        ) : retro.canTakePart && (
          <Button look="quiet" disabled={act.busy} onClick={() => confirm('Take over as facilitator?') && act.run(() => api(`/retros/${retro.id}/facilitate`, 'POST'))}>
            Take over
          </Button>
        )}
      </p>
      <ErrorNote error={act.error} />
      {editing && <EditRetro retro={retro} onClose={() => setEditing(false)} />}
    </div>
  )
}

function EditRetro({ retro, onClose }: { retro: RetroView; onClose: () => void }) {
  const act = useAct()
  const navigate = useNavigate()
  const [title, setTitle] = useState(retro.title)
  const [meetingAt, setMeetingAt] = useState(toLocalInput(retro.meetingAt))
  return (
    <Dialog title="Edit retro" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={async (event) => {
          event.preventDefault()
          if (await act.run(() => api(`/retros/${retro.id}`, 'PATCH', { title, meetingAt: fromLocalInput(meetingAt) }))) onClose()
        }}
      >
        <Field label="Title"><input required maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} className={inputClass} /></Field>
        <Field label="Meeting (optional)"><input type="datetime-local" value={meetingAt} onChange={(event) => setMeetingAt(event.target.value)} className={inputClass} /></Field>
        <ErrorNote error={act.error} />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" look="main" disabled={act.busy}>Save</Button>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            look="quiet"
            className="ml-auto"
            disabled={act.busy}
            onClick={async () => {
              if (!confirm(`Delete ${retro.title}, with its comments, learnings and actions? This can't be undone.`)) return
              if (await act.run(() => api(`/retros/${retro.id}`, 'DELETE'))) navigate(`/teams/${retro.team.id}`, { replace: true })
            }}
          >
            Delete retro
          </Button>
        </div>
      </form>
    </Dialog>
  )
}

/** The columns side by side, each scrolled to sideways when they don't fit. */
const board = 'grid auto-cols-[minmax(17rem,1fr)] grid-flow-col gap-4 overflow-x-auto pb-4'

function Collecting({ retro, facilitating }: { retro: RetroView; facilitating: boolean }) {
  const [adding, setAdding] = useState(false)
  return (
    <>
      <p className="mb-4 text-muted">Add your comments before the meeting. Nobody else can read them until it starts. After that, your team and the organisation's admins can.</p>
      <div className={board}>
        {retro.columns.map((column, index) => (
          <section key={column.id} aria-label={column.title} className="flex flex-col gap-3 rounded-xl border-t-8 bg-white/60 p-4" style={{ borderColor: hue(index) }}>
            <ColumnHead retro={retro} column={column} index={index} facilitating={facilitating} />
            {retro.canTakePart && <CommentForm column={column} />}
            <ul className="space-y-2">
              {column.comments.map((comment) => <CommentCard key={comment.id} comment={comment} editable />)}
            </ul>
            {column.hiddenCount > 0 && (
              <p className="rounded-lg border border-dashed border-muted/50 p-3 text-sm text-muted">
                {column.hiddenCount} {column.hiddenCount === 1 ? 'comment' : 'comments'} from others
              </p>
            )}
          </section>
        ))}
      </div>
      {facilitating && retro.columns.length < 12 && <Button onClick={() => setAdding(true)}>Add column</Button>}
      {adding && <ColumnDialog retro={retro} onClose={() => setAdding(false)} />}
    </>
  )
}

function ColumnHead({ retro, column, index, facilitating }: { retro: RetroView; column: ColumnView; index: number; facilitating: boolean }) {
  const act = useAct()
  const [editing, setEditing] = useState(false)
  const move = (by: number) => {
    const ids = retro.columns.map(({ id }) => id)
    ids.splice(index + by, 0, ...ids.splice(index, 1))
    return act.run(() => api(`/retros/${retro.id}/columns/order`, 'PUT', { ids }))
  }
  return (
    <header>
      <h2 className="text-lg font-bold break-words">{column.title}</h2>
      {column.prompt && <p className="text-sm text-muted">{column.prompt}</p>}
      {facilitating && (
        <div className="mt-1 -ml-1 flex gap-1">
          <Button look="quiet" aria-label={`Move ${column.title} earlier`} disabled={act.busy || index === 0} onClick={() => move(-1)}>←</Button>
          <Button look="quiet" aria-label={`Move ${column.title} later`} disabled={act.busy || index === retro.columns.length - 1} onClick={() => move(1)}>→</Button>
          <Button look="quiet" aria-label={`Edit ${column.title}`} onClick={() => setEditing(true)}>Edit</Button>
          <Button look="quiet" aria-label={`Remove ${column.title}`} disabled={act.busy} onClick={() => act.run(() => api(`/columns/${column.id}`, 'DELETE'))}>Remove</Button>
        </div>
      )}
      <ErrorNote error={act.error} />
      {editing && <ColumnDialog retro={retro} column={column} onClose={() => setEditing(false)} />}
    </header>
  )
}

function ColumnDialog({ retro, column, onClose }: { retro: RetroView; column?: ColumnView; onClose: () => void }) {
  const act = useAct()
  const [title, setTitle] = useState(column?.title ?? '')
  const [prompt, setPrompt] = useState(column?.prompt ?? '')
  return (
    <Dialog title={column ? 'Edit column' : 'Add column'} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={async (event) => {
          event.preventDefault()
          const saved = await act.run(() =>
            column ? api(`/columns/${column.id}`, 'PATCH', { title, prompt }) : api(`/retros/${retro.id}/columns`, 'POST', { title, prompt }),
          )
          if (saved) onClose()
        }}
      >
        <Field label="Title"><input required maxLength={80} value={title} onChange={(event) => setTitle(event.target.value)} className={inputClass} /></Field>
        <Field label="Question to prompt people (optional)"><input maxLength={200} value={prompt} onChange={(event) => setPrompt(event.target.value)} className={inputClass} /></Field>
        <ErrorNote error={act.error} />
        <div className="flex gap-2">
          <Button type="submit" look="main" disabled={act.busy}>Save</Button>
          <Button onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Dialog>
  )
}

function Discussing({ retro, facilitating }: { retro: RetroView; facilitating: boolean }) {
  const act = useAct()
  const capture = useAct()
  /** What to fill the capture form with, and a key that remakes the form when it changes. */
  const [prefill, setPrefill] = useState({ key: 0, body: '' })
  const index = Math.max(0, retro.columns.findIndex(({ id }) => id === retro.currentColumnId))
  const column = retro.columns[index]
  if (!column) return null
  const previous = retro.columns[index - 1]
  const next = retro.columns[index + 1]
  const goTo = (columnId: string) => act.run(step(retro, { phase: 'discussing', columnId }))

  return (
    <>
      <ol aria-label="Columns" className="mb-6 flex gap-2 overflow-x-auto p-0.5 pb-2">
        {retro.columns.map((each, position) => {
          const current = position === index
          return (
            <li key={each.id} className="min-w-40 flex-1">
              <button
                type="button"
                disabled={!facilitating || act.busy}
                aria-current={current ? 'step' : undefined}
                onClick={() => goTo(each.id)}
                className={`h-full w-full rounded-lg border-t-8 px-3 py-2 text-left font-semibold ${current ? 'bg-now' : 'bg-white text-muted'}`}
                style={{ borderColor: hue(position) }}
              >
                {each.title}
                <span className="block text-sm font-normal">
                  {each.comments.filter(({ discussed }) => discussed).length} of {each.comments.length} discussed
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      <ErrorNote error={act.error} />
      <div className="grid items-start gap-8 lg:grid-cols-[1fr_24rem]">
        <section aria-label={column.title} className="space-y-4">
          <header>
            <h2 className="text-2xl font-bold break-words">{column.title}</h2>
            {column.prompt && <p className="text-muted">{column.prompt}</p>}
          </header>
          {column.comments.length === 0 && <p className="text-muted">No comments here. Anything to add?</p>}
          <ul className="space-y-3 text-lg">
            {column.comments.map((comment) => (
              <CommentCard key={comment.id} comment={comment} editable={retro.canTakePart}>
                {retro.canTakePart && <>
                <label className="flex items-center gap-1.5">
                  <SavedCheckbox
                    checked={comment.discussed}
                    onSave={(discussed) => act.run(() => api(`/comments/${comment.id}/discussed`, 'PUT', { discussed }))}
                  />
                  Discussed
                </label>
                <Button look="quiet" onClick={() => setPrefill({ key: prefill.key + 1, body: comment.body })}>Capture this</Button>
                </>}
              </CommentCard>
            ))}
          </ul>
          {retro.canTakePart && <CommentForm key={column.id} column={column} />}
          {facilitating && (
            <div className="flex justify-between border-t border-line pt-4">
              <Button disabled={!previous || act.busy} onClick={() => previous && goTo(previous.id)}>Back</Button>
              {next ? (
                <Button look="main" disabled={act.busy} onClick={() => goTo(next.id)}>Next: {next.title}</Button>
              ) : (
                <Button look="main" disabled={act.busy} onClick={() => confirm('Finish the retro?') && act.run(step(retro, { phase: 'closed' }))}>Finish retro</Button>
              )}
            </div>
          )}
        </section>
        <aside className="space-y-6">
          {retro.canTakePart && <section className="rounded-xl bg-white p-4">
            <h2 className="mb-3 text-lg font-bold">Capture</h2>
            <OutcomeForm
              key={prefill.key}
              members={retro.members}
              initial={{ ...emptyOutcome, body: prefill.body }}
              submitLabel="Capture"
              error={capture.error}
              busy={capture.busy}
              onSubmit={async (draft) =>
                Boolean(await capture.run(() => api(`/retros/${retro.id}/outcomes`, 'POST', { ...draft, columnId: column.id })))
              }
            />
          </section>}
          <Outcomes retro={retro} />
          <CarriedOver retro={retro} />
        </aside>
      </div>
    </>
  )
}

function Outcomes({ retro }: { retro: RetroView }) {
  return (['action', 'learning'] as const).map((kind) => {
    const outcomes = retro.outcomes.filter((outcome) => outcome.kind === kind)
    const title = kind === 'action' ? 'Actions' : 'Learnings'
    return (
      <section key={kind} aria-label={title}>
        <h2 className="mb-2 text-lg font-bold">{title}</h2>
        {outcomes.length === 0 && <p className="text-muted">None captured.</p>}
        <ul className="space-y-2">
          {outcomes.map((outcome) => <OutcomeItem key={outcome.id} outcome={outcome} members={retro.members} teamId={retro.team.id} editable={retro.canTakePart} />)}
        </ul>
      </section>
    )
  })
}

function CarriedOver({ retro }: { retro: RetroView }) {
  if (retro.carriedOver.length === 0) return null
  return (
    <section aria-label="Still open from earlier retros">
      <h2 className="mb-2 text-lg font-bold">Still open from earlier retros</h2>
      <ul className="space-y-2">
        {retro.carriedOver.map((outcome) => <OutcomeItem key={outcome.id} outcome={outcome} members={retro.members} teamId={retro.team.id} editable={retro.canTakePart} showRetro />)}
      </ul>
    </section>
  )
}

function Summary({ retro }: { retro: RetroView }) {
  return (
    <div className="space-y-10">
      <div className="grid items-start gap-8 md:grid-cols-2">
        <Outcomes retro={retro} />
      </div>
      <CarriedOver retro={retro} />
      <section>
        <h2 className="mb-3 text-lg font-bold">What was said</h2>
        <div className={board}>
          {retro.columns.map((column, index) => (
            <section key={column.id} aria-label={column.title} className="space-y-3 rounded-xl border-t-8 bg-white/60 p-4" style={{ borderColor: hue(index) }}>
              <h3 className="font-bold break-words">{column.title}</h3>
              {column.comments.length === 0 && <p className="text-sm text-muted">No comments.</p>}
              <ul className="space-y-2">
                {column.comments.map((comment) => <CommentCard key={comment.id} comment={{ ...comment, discussed: false }} editable={false} />)}
              </ul>
            </section>
          ))}
        </div>
      </section>
    </div>
  )
}
