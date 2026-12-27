export type Phase = 'collecting' | 'discussing' | 'closed'
export type OutcomeKind = 'learning' | 'action'

export type Role = 'admin' | 'member'

export interface Person {
  id: string
  login: string
  name: string
  avatarUrl: string | null
}

export interface Me extends Person {
  canCreateOrganisations: boolean
}

export interface Member extends Person {
  role: Role
  /** False for people added by username who haven't been here yet. */
  signedIn: boolean
}

export interface OrganisationSummary {
  id: string
  name: string
  canManage: boolean
  teams: TeamSummary[]
}

/** Only for the organisation's admins. */
export interface OrganisationView {
  id: string
  name: string
  teams: (TeamSummary & { memberCount: number })[]
  people: (Person & { signedIn: boolean; isAdmin: boolean; teams: string[] })[]
}

export interface TeamSummary {
  id: string
  name: string
}

export interface RetroSummary {
  id: string
  title: string
  phase: Phase
  meetingAt: string | null
  createdAt: string
}

export interface Outcome {
  id: string
  retroId: string
  retroTitle: string
  columnId: string | null
  kind: OutcomeKind
  body: string
  ownerId: string | null
  /** YYYY-MM-DD */
  dueOn: string | null
  done: boolean
  issueUrl: string | null
  issueRepo: string | null
  issueNumber: number | null
}

export interface TeamView extends TeamSummary {
  organisation: { id: string; name: string }
  canManage: boolean
  /** False for organisation admins who aren't in the team. */
  canTakePart: boolean
  /** Only sent to admins. */
  inviteCode: string | null
  members: Member[]
  retros: RetroSummary[]
  openActions: Outcome[]
}

export interface CommentView {
  id: string
  body: string
  mine: boolean
  anonymous: boolean
  /** Null when the comment is anonymous, even to the facilitator. */
  author: Person | null
  discussed: boolean
}

export interface ColumnView {
  id: string
  title: string
  prompt: string
  comments: CommentView[]
  /** Comments by others that stay hidden until the meeting starts. */
  hiddenCount: number
}

export interface RetroView extends RetroSummary {
  team: TeamSummary
  canTakePart: boolean
  facilitatorId: string
  currentColumnId: string | null
  members: Member[]
  columns: ColumnView[]
  outcomes: Outcome[]
  /** Open actions from the team's earlier retros. */
  carriedOver: Outcome[]
}

export interface Repo {
  fullName: string
  private: boolean
}

export interface RepoList {
  repos: Repo[]
  /** The repo this team last created an issue in. */
  lastUsed: string | null
  /** Where to give WentWell access to more repos. */
  installUrl: string
}
