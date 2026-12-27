import { useState } from 'react'
import type { Member, Outcome, OutcomeKind } from '../../shared/types.ts'
import { api, useAct } from './api.ts'
import { IssueDialog } from './IssueDialog.tsx'
import { Button, ErrorNote, Field, formatDay, inputClass, SavedCheckbox } from './ui.tsx'

export interface OutcomeDraft {
  kind: OutcomeKind
  body: string
  ownerId: string | null
  dueOn: string | null
}

export const emptyOutcome: OutcomeDraft = { kind: 'action', body: '', ownerId: null, dueOn: null }

export function OutcomeForm(props: {
  members: Member[]
  initial: OutcomeDraft
  submitLabel: string
  /** Gives false when it wasn't saved. */
  onSubmit: (draft: OutcomeDraft) => Promise<boolean>
  onCancel?: () => void
  error: Error | null
  busy: boolean
}) {
  // Someone who has left the team can't be chosen again.
  const known = props.members.some(({ id }) => id === props.initial.ownerId)
  const [draft, setDraft] = useState({ ...props.initial, ownerId: known ? props.initial.ownerId : null })
  const change = (part: Partial<OutcomeDraft>) => setDraft((current) => ({ ...current, ...part }))

  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault()
        if (await props.onSubmit(draft)) setDraft({ ...emptyOutcome, kind: draft.kind })
      }}
    >
      <div role="group" aria-label="Kind" className="grid grid-cols-2 gap-1 rounded-lg bg-ground p-1">
        {(['action', 'learning'] as const).map((kind) => (
          <button key={kind} type="button" aria-pressed={draft.kind === kind} onClick={() => change({ kind })} className="rounded-md py-1.5 font-semibold aria-pressed:bg-ink aria-pressed:text-white">
            {kind === 'action' ? 'Action' : 'Learning'}
          </button>
        ))}
      </div>
      <Field label={draft.kind === 'action' ? 'What will we do?' : 'What did we learn?'}>
        <textarea required maxLength={2000} rows={3} value={draft.body} onChange={(event) => change({ body: event.target.value })} className={inputClass} />
      </Field>
      {draft.kind === 'action' && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Owner">
            <select value={draft.ownerId ?? ''} onChange={(event) => change({ ownerId: event.target.value || null })} className={inputClass}>
              <option value="">Nobody yet</option>
              {props.members.map((person) => (
                <option key={person.id} value={person.id}>{person.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Due">
            <input type="date" value={draft.dueOn ?? ''} onChange={(event) => change({ dueOn: event.target.value || null })} className={inputClass} />
          </Field>
        </div>
      )}
      <ErrorNote error={props.error} />
      <div className="flex gap-2">
        <Button type="submit" look="main" disabled={props.busy}>{props.submitLabel}</Button>
        {props.onCancel && <Button onClick={props.onCancel}>Cancel</Button>}
      </div>
    </form>
  )
}

export function OutcomeItem({ outcome, members, teamId, editable, showRetro }: { outcome: Outcome; members: Member[]; teamId: string; editable: boolean; showRetro?: boolean }) {
  const act = useAct()
  const [editing, setEditing] = useState(false)
  const [creatingIssue, setCreatingIssue] = useState(false)
  const owner = members.find(({ id }) => id === outcome.ownerId)
  const facts = [owner?.name, outcome.dueOn && `due ${formatDay(outcome.dueOn)}`, showRetro && `from ${outcome.retroTitle}`].filter(Boolean)

  if (editing) {
    return (
      <li className="rounded-xl bg-white p-4">
        <OutcomeForm
          members={members}
          initial={outcome}
          submitLabel="Save"
          error={act.error}
          busy={act.busy}
          onCancel={() => setEditing(false)}
          onSubmit={async ({ kind, body, ownerId, dueOn }) => {
            const saved = await act.run(() => api(`/outcomes/${outcome.id}`, 'PATCH', { kind, body, ownerId, dueOn }))
            if (saved) setEditing(false)
            return false
          }}
        />
      </li>
    )
  }

  return (
    <li className="flex gap-3 rounded-xl bg-white p-4">
      {outcome.kind === 'action' && (
        <SavedCheckbox
          aria-label={`Done: ${outcome.body}`}
          checked={outcome.done}
          disabled={!editable}
          onSave={(done) => act.run(() => api(`/outcomes/${outcome.id}/done`, 'PUT', { done }))}
          className="mt-1"
        />
      )}
      <div className="min-w-0 flex-1">
        <p className={`break-words whitespace-pre-wrap ${outcome.done ? 'text-muted line-through' : ''}`}>{outcome.body}</p>
        {facts.length > 0 && <p className="text-sm text-muted">{facts.join(', ')}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-x-3">
          {outcome.issueUrl ? (
            <a href={outcome.issueUrl} target="_blank" rel="noreferrer" className="text-sm font-semibold underline underline-offset-4">
              {outcome.issueRepo}#{outcome.issueNumber}
            </a>
          ) : editable && (
            <Button look="quiet" onClick={() => setCreatingIssue(true)}>Create GitHub issue</Button>
          )}
          {editable && <>
          <Button look="quiet" onClick={() => setEditing(true)}>Edit</Button>
          <Button look="quiet" disabled={act.busy} onClick={() => confirm('Delete this? A GitHub issue made from it stays.') && act.run(() => api(`/outcomes/${outcome.id}`, 'DELETE'))}>
            Delete
          </Button>
          </>}
        </div>
        <ErrorNote error={act.error} />
      </div>
      {creatingIssue && <IssueDialog outcome={outcome} owner={owner} teamId={teamId} onClose={() => setCreatingIssue(false)} />}
    </li>
  )
}
