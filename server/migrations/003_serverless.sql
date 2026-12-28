-- Set while GitHub is creating the issue, so two people can't both create one.
alter table outcomes add column issue_claimed_at timestamptz;

-- Who is looking at what, when API Gateway holds the live connections.
create table connections (
  id text primary key,
  team_id uuid not null references teams on delete cascade,
  expires_at timestamptz not null
);
create index async on connections (team_id);
