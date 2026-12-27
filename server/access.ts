import type { Role } from '../shared/types.ts'
import type { Sql } from './db.ts'
import { HttpError, notFound } from './http.ts'

/** Who someone is to a team. See docs/design-rules.md. */
interface Access {
  /** Null for organisation admins who aren't in the team: they can read, but not take part. */
  role: Role | null
  canManage: boolean
}

/** Throws unless the user is in the team, or an admin of its organisation. */
export async function requireReader(sql: Sql, teamId: string, userId: string): Promise<Access> {
  const [row] = await sql<{ role: Role | null; runsOrganisation: boolean }[]>`
    select m.role, a.user_id is not null as runs_organisation
    from teams t
    left join team_members m on m.team_id = t.id and m.user_id = ${userId}
    left join organisation_admins a on a.organisation_id = t.organisation_id and a.user_id = ${userId}
    where t.id = ${teamId}`
  if (!row || (!row.role && !row.runsOrganisation)) throw notFound()
  return { role: row.role, canManage: row.role === 'admin' || row.runsOrganisation }
}

/** Throws unless the user is in the team. For everything that takes part in retros. */
export async function requireMember(sql: Sql, teamId: string, userId: string) {
  const { role } = await requireReader(sql, teamId, userId)
  if (!role) throw new HttpError(403, 'members_only', 'Add yourself to the team to take part.')
}

/** Throws unless the user is an admin of the team or its organisation. */
export async function requireManager(sql: Sql, teamId: string, userId: string) {
  const { canManage } = await requireReader(sql, teamId, userId)
  if (!canManage) throw new HttpError(403, 'admins_only', 'Only admins can do this.')
}

export async function requireOrganisationAdmin(sql: Sql, organisationId: string, userId: string) {
  const [row] = await sql`
    select from organisation_admins where organisation_id = ${organisationId} and user_id = ${userId}`
  if (!row) throw notFound()
}
