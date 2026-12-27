create table users (
  id uuid primary key default gen_random_uuid(),
  github_id bigint not null unique,
  login text not null,
  name text not null,
  avatar_url text,
  -- Encrypted with TOKEN_KEY.
  access_token text,
  refresh_token text,
  token_expires_at timestamptz,
  created_at timestamptz not null default now()
);

create table sessions (
  -- SHA-256 of the cookie, so a copy of the database can't be used to sign in.
  id text primary key,
  user_id uuid not null references users on delete cascade,
  expires_at timestamptz not null
);

create table teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  invite_code text not null unique,
  issue_repo text,
  created_at timestamptz not null default now()
);

create table team_members (
  team_id uuid not null references teams on delete cascade,
  user_id uuid not null references users on delete cascade,
  role text not null check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index on team_members (user_id);

create table retros (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams on delete cascade,
  title text not null,
  phase text not null default 'collecting' check (phase in ('collecting', 'discussing', 'closed')),
  meeting_at timestamptz,
  facilitator_id uuid not null references users,
  current_column_id uuid,
  created_at timestamptz not null default now()
);
create index on retros (team_id, created_at desc);

create table columns (
  id uuid primary key default gen_random_uuid(),
  retro_id uuid not null references retros on delete cascade,
  title text not null,
  prompt text not null default '',
  position int not null
);
create index on columns (retro_id, position);

alter table retros add foreign key (current_column_id) references columns on delete set null;

create table comments (
  id uuid primary key default gen_random_uuid(),
  column_id uuid not null references columns on delete cascade,
  author_id uuid not null references users,
  anonymous boolean not null default false,
  body text not null,
  discussed boolean not null default false,
  created_at timestamptz not null default now()
);
create index on comments (column_id, created_at);

create table outcomes (
  id uuid primary key default gen_random_uuid(),
  retro_id uuid not null references retros on delete cascade,
  column_id uuid references columns on delete set null,
  kind text not null check (kind in ('learning', 'action')),
  body text not null,
  owner_id uuid references users,
  due_on date,
  done boolean not null default false,
  issue_url text,
  issue_repo text,
  issue_number int,
  created_at timestamptz not null default now()
);
create index on outcomes (retro_id, created_at);
