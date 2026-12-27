import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from 'react'
import type { Person } from '../../shared/types.ts'

const looks = {
  main: 'bg-ink text-white hover:bg-ink/85',
  plain: 'border border-line bg-white hover:border-ink',
  quiet: 'text-muted underline-offset-4 hover:text-ink hover:underline',
}

export function buttonClass(look: keyof typeof looks = 'plain') {
  const size = look === 'quiet' ? 'px-1 py-1 text-sm' : 'px-4 py-2'
  return `inline-flex items-center justify-center gap-2 rounded-lg font-semibold whitespace-nowrap disabled:opacity-50 ${size} ${looks[look]}`
}

export function Button({ look, className = '', ...props }: ComponentProps<'button'> & { look?: keyof typeof looks }) {
  return <button type="button" className={`${buttonClass(look)} ${className}`} {...props} />
}

export const inputClass = 'w-full rounded-lg border border-line bg-white px-3 py-2 placeholder:text-muted/80'

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold">{label}</span>
      {children}
    </label>
  )
}

export function ErrorNote({ error }: { error: Error | null | undefined }) {
  if (!error) return null
  return (
    <p role="alert" className="font-medium text-alarm">
      {error.message}
    </p>
  )
}

export function Avatar({ person }: { person: Person }) {
  const look = 'size-6 shrink-0 rounded-full'
  if (person.avatarUrl) return <img src={person.avatarUrl} alt="" className={look} />
  return (
    <span aria-hidden className={`${look} grid place-items-center bg-ink text-xs font-bold text-white`}>
      {person.name.slice(0, 1).toUpperCase()}
    </span>
  )
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-2xl bg-white p-6 text-ink backdrop:bg-ink/50"
    >
      <h2 className="mb-4 text-xl font-bold">{title}</h2>
      {children}
    </dialog>
  )
}

/** Shows the new state while it's being saved, and goes back if that fails. */
export function SavedCheckbox({ checked, onSave, className = '', ...props }: Omit<ComponentProps<'input'>, 'checked'> & {
  checked: boolean
  onSave: (checked: boolean) => Promise<unknown>
}) {
  const [saving, setSaving] = useState<boolean>()
  return (
    <input
      type="checkbox"
      checked={saving ?? checked}
      onChange={async (event) => {
        if (saving !== undefined) return
        setSaving(event.target.checked)
        await onSave(event.target.checked)
        setSaving(undefined)
      }}
      className={`size-4 shrink-0 accent-ink ${className}`}
      {...props}
    />
  )
}

/** Each column's colour, by its place. */
const hues = ['#4fb286', '#ef7d6b', '#f2bd4b', '#7d8cf0', '#3fb0c9', '#c77dd1']
export const hue = (index: number) => hues[index % hues.length]!

export function usePageTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · WentWell` : 'WentWell'
  }, [title])
}

export const formatMeeting = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export const formatDay = (day: string) =>
  new Date(`${day}T00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** Between an ISO time and what a datetime-local input holds, in the browser's time zone. */
export function toLocalInput(iso: string | null) {
  if (!iso) return ''
  const date = new Date(iso)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
export const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : null)
