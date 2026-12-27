import type { Person } from '../../shared/types.ts'
import { Avatar, Button, Field, inputClass } from './ui.tsx'

export function PersonName({ person, note }: { person: Person & { signedIn: boolean }; note?: string }) {
  const notes = [note, !person.signedIn && "hasn't signed in yet"].filter(Boolean).join(', ')
  return (
    <>
      <Avatar person={person} />
      <span className="min-w-0 flex-1 break-words">
        {person.name} {notes && <span className="text-sm text-muted">{notes}</span>}
      </span>
    </>
  )
}

export function AddByUsername(props: {
  label: string
  login: string
  setLogin: (login: string) => void
  busy: boolean
  onAdd: (login: string) => Promise<unknown>
}) {
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={async (event) => {
        event.preventDefault()
        if (await props.onAdd(props.login)) props.setLogin('')
      }}
    >
      <div className="flex-1">
        <Field label={props.label}>
          <input required maxLength={40} autoCapitalize="none" autoComplete="off" spellCheck={false} value={props.login} onChange={(event) => props.setLogin(event.target.value)} className={inputClass} />
        </Field>
      </div>
      <Button type="submit" disabled={props.busy}>Add</Button>
    </form>
  )
}
