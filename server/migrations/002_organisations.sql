create table organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

-- Everyone else in an organisation is there through its teams.
create table organisation_admins (
  organisation_id uuid not null references organisations on delete cascade,
  user_id uuid not null references users on delete cascade,
  primary key (organisation_id, user_id)
);
create index on organisation_admins (user_id);

-- Each team from before gets an organisation of its own, run by the team's admins.
insert into organisations (id, name) select id, name from teams;
insert into organisation_admins select team_id, user_id from team_members where role = 'admin';

alter table teams add organisation_id uuid references organisations on delete cascade;
update teams set organisation_id = id;
alter table teams alter organisation_id set not null;
create index on teams (organisation_id);
