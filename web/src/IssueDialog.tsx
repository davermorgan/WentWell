import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import type { Member, Outcome, RepoList } from '../../shared/types.ts'
import { api, useAct } from './api.ts'
import { Button, Dialog, ErrorNote, Field, formatDay, inputClass } from './ui.tsx'

/** The first line, cut at a word if it's long. */
function titleFrom(body: string) {
  const line = body.split('\n')[0]!
  return line.length <= 100 ? line : `${line.slice(0, 100).replace(/\s+\S*$/, '')}…`
}

export function IssueDialog({ outcome, owner, teamId, onClose }: { outcome: Outcome; owner?: Member; teamId: string; onClose: () => void }) {
  const { data, error } = useQuery({ queryKey: ['repos', teamId], queryFn: () => api<RepoList>(`/teams/${teamId}/repos`), staleTime: 60_000 })
  const act = useAct()
  const [chosen, setChosen] = useState<string>()
  const [title, setTitle] = useState(titleFrom(outcome.body))
  const [body, setBody] = useState(
    [
      outcome.body,
      owner && `Owner: ${owner.name}`,
      outcome.dueOn && `Due: ${formatDay(outcome.dueOn)}`,
      `From the retro [${outcome.retroTitle}](${location.origin}/retros/${outcome.retroId}).`,
    ]
      .filter(Boolean)
      .join('\n\n'),
  )
  const names = data?.repos.map(({ fullName }) => fullName) ?? []
  const repo = chosen ?? (data?.lastUsed && names.includes(data.lastUsed) ? data.lastUsed : '')
  const isPublic = data?.repos.find(({ fullName }) => fullName === repo)?.private === false

  return (
    <Dialog title="Create GitHub issue" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={async (event) => {
          event.preventDefault()
          if (await act.run(() => api(`/outcomes/${outcome.id}/issue`, 'POST', { repo, title, body }))) onClose()
        }}
      >
        <Field label="Repo">
          <select required disabled={!data} value={repo} onChange={(event) => setChosen(event.target.value)} className={inputClass}>
            <option value="">{data || error ? 'Choose a repo' : 'Loading your repos…'}</option>
            {data?.repos.map(({ fullName, private: isPrivate }) => (
              <option key={fullName} value={fullName}>{fullName}{isPrivate ? '' : ' (public)'}</option>
            ))}
          </select>
        </Field>
        <ErrorNote error={error} />
        {data && (
          <p className="text-sm text-muted">
            Repo missing?{' '}
            <a href={data.installUrl} target="_blank" rel="noreferrer" className="underline">Give WentWell access to it on GitHub</a>, then reload.
          </p>
        )}
        {isPublic && <p className="rounded-lg bg-now px-3 py-2 font-medium">This repo is public, so anyone will be able to read the issue.</p>}
        <Field label="Title">
          <input required maxLength={256} value={title} onChange={(event) => setTitle(event.target.value)} className={inputClass} />
        </Field>
        <Field label="Description">
          <textarea rows={7} maxLength={10000} value={body} onChange={(event) => setBody(event.target.value)} className={inputClass} />
        </Field>
        <ErrorNote error={act.error} />
        <div className="flex gap-2">
          <Button type="submit" look="main" disabled={act.busy || !data}>{act.busy ? 'Creating…' : 'Create issue'}</Button>
          <Button onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Dialog>
  )
}
