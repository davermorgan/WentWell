import { type ReactNode, useState } from 'react'
import type { ColumnView, CommentView } from '../../shared/types.ts'
import { api, useAct } from './api.ts'
import { Avatar, Button, ErrorNote, inputClass } from './ui.tsx'

export function CommentForm({ column }: { column: ColumnView }) {
  const act = useAct()
  const [body, setBody] = useState('')
  const [anonymous, setAnonymous] = useState(false)

  return (
    <form
      className="space-y-2"
      onSubmit={async (event) => {
        event.preventDefault()
        if (await act.run(() => api(`/columns/${column.id}/comments`, 'POST', { body, anonymous }))) setBody('')
      }}
    >
      <textarea
        required
        maxLength={2000}
        rows={2}
        aria-label={`Comment on ${column.title}`}
        placeholder="Add a comment"
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit()
        }}
        className={inputClass}
      />
      <ErrorNote error={act.error} />
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={anonymous} onChange={(event) => setAnonymous(event.target.checked)} className="size-4 accent-ink" />
          Anonymous
        </label>
        <Button type="submit" disabled={act.busy}>Add</Button>
      </div>
    </form>
  )
}

export function CommentCard({ comment, editable, children }: { comment: CommentView; editable: boolean; children?: ReactNode }) {
  const act = useAct()
  const [draft, setDraft] = useState<string>()

  return (
    <li className={`rounded-lg border border-line bg-white p-3 ${comment.discussed ? 'opacity-60' : ''}`}>
      {draft === undefined ? (
        <p className="break-words whitespace-pre-wrap">{comment.body}</p>
      ) : (
        <form
          className="space-y-2"
          onSubmit={async (event) => {
            event.preventDefault()
            if (await act.run(() => api(`/comments/${comment.id}`, 'PATCH', { body: draft }))) setDraft(undefined)
          }}
        >
          <textarea required maxLength={2000} rows={3} aria-label="Your comment" value={draft} onChange={(event) => setDraft(event.target.value)} className={inputClass} />
          <div className="flex gap-2">
            <Button type="submit" disabled={act.busy}>Save</Button>
            <Button look="quiet" onClick={() => setDraft(undefined)}>Cancel</Button>
          </div>
        </form>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
        {comment.author ? (
          <span className="flex items-center gap-1.5"><Avatar person={comment.author} /> {comment.author.name}</span>
        ) : (
          <span>Anonymous{comment.mine && ' (you)'}</span>
        )}
        {editable && comment.mine && draft === undefined && (
          <>
            <Button look="quiet" onClick={() => setDraft(comment.body)}>Edit</Button>
            <Button look="quiet" disabled={act.busy} onClick={() => confirm('Delete your comment?') && act.run(() => api(`/comments/${comment.id}`, 'DELETE'))}>Delete</Button>
          </>
        )}
        {children}
      </div>
      <ErrorNote error={act.error} />
    </li>
  )
}
