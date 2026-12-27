import { useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { type ColumnDraft, templates } from '../../shared/templates.ts'
import { api, useAct } from './api.ts'
import { Button, ErrorNote, Field, fromLocalInput, hue, inputClass, usePageTitle } from './ui.tsx'

type Draft = ColumnDraft & { key: number }

export function NewRetro() {
  usePageTitle('New retro')
  const { id: teamId } = useParams()
  const navigate = useNavigate()
  const act = useAct()
  const nextKey = useRef(0)
  const withKeys = (columns: ColumnDraft[]): Draft[] => columns.map((column) => ({ ...column, key: nextKey.current++ }))
  const [title, setTitle] = useState('')
  const [meetingAt, setMeetingAt] = useState('')
  const [template, setTemplate] = useState(templates[0].id)
  const [columns, setColumns] = useState<Draft[]>(() => withKeys(templates[0].columns))

  const change = (key: number, part: Partial<ColumnDraft>) =>
    setColumns(columns.map((column) => (column.key === key ? { ...column, ...part } : column)))
  const move = (index: number, by: number) => {
    const next = [...columns]
    next.splice(index + by, 0, ...next.splice(index, 1))
    setColumns(next)
  }

  return (
    <form
      className="max-w-3xl space-y-6"
      onSubmit={async (event) => {
        event.preventDefault()
        const retro = await act.run(() =>
          api<{ id: string }>(`/teams/${teamId}/retros`, 'POST', {
            title,
            meetingAt: fromLocalInput(meetingAt),
            columns: columns.map(({ title, prompt }) => ({ title, prompt })),
          }),
        )
        if (retro) navigate(`/retros/${retro.id}`, { replace: true })
      }}
    >
      <h1 className="text-3xl font-extrabold">New retro</h1>
      <div className="grid gap-4 sm:grid-cols-[1fr_16rem]">
        <Field label="Title">
          <input required maxLength={120} placeholder="Sprint 12" value={title} onChange={(event) => setTitle(event.target.value)} className={inputClass} />
        </Field>
        <Field label="Meeting (optional)">
          <input type="datetime-local" value={meetingAt} onChange={(event) => setMeetingAt(event.target.value)} className={inputClass} />
        </Field>
      </div>
      <Field label="Start from">
        <select
          value={template}
          onChange={(event) => {
            setTemplate(event.target.value)
            setColumns(withKeys(templates.find(({ id }) => id === event.target.value)!.columns))
          }}
          className={inputClass}
        >
          {templates.map(({ id, name }) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </select>
      </Field>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Columns</legend>
        <ol className="space-y-2">
          {columns.map((column, index) => (
            <li key={column.key} className="grid items-center gap-2 rounded-lg border-l-8 bg-white p-3 sm:grid-cols-[1fr_1.3fr_auto]" style={{ borderColor: hue(index) }}>
              <input required maxLength={80} aria-label={`Column ${index + 1} title`} placeholder="Title" value={column.title} onChange={(event) => change(column.key, { title: event.target.value })} className={inputClass} />
              <input maxLength={200} aria-label={`Column ${index + 1} question`} placeholder="Question to prompt people (optional)" value={column.prompt} onChange={(event) => change(column.key, { prompt: event.target.value })} className={inputClass} />
              <span className="flex gap-1">
                <Button look="quiet" aria-label={`Move column ${index + 1} earlier`} disabled={index === 0} onClick={() => move(index, -1)}>↑</Button>
                <Button look="quiet" aria-label={`Move column ${index + 1} later`} disabled={index === columns.length - 1} onClick={() => move(index, 1)}>↓</Button>
                <Button look="quiet" aria-label={`Remove column ${index + 1}`} disabled={columns.length === 1} onClick={() => setColumns(columns.filter(({ key }) => key !== column.key))}>Remove</Button>
              </span>
            </li>
          ))}
        </ol>
        <Button className="mt-3" disabled={columns.length >= 12} onClick={() => setColumns([...columns, ...withKeys([{ title: '', prompt: '' }])])}>
          Add column
        </Button>
      </fieldset>
      <ErrorNote error={act.error} />
      <Button type="submit" look="main" disabled={act.busy}>Create retro</Button>
    </form>
  )
}
