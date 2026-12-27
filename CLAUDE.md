# CLAUDE.md

WentWell: team retrospectives. See README.md for what it does and how to run it, and docs/design-rules.md for who is who and who can do what: follow those rules, and change them there first.

- `server/`: Fastify, run by Node directly as TypeScript (no build, so only erasable syntax and `.ts` in imports). SQL through postgres.js, always as tagged templates.
- `web/`: React, TanStack Query, Tailwind. Built by Vite into `dist/`, which the server serves.
- `shared/`: types and templates used by both.
- `dev/fake-github.ts`: stands in for GitHub in development and tests. Never deployed.

Rules:

- Every route on a team's data goes through `server/access.ts` (`requireReader`, `requireMember` to take part, `requireManager` for people), and is added to the "invisible to people outside them" test.
- Never send a hidden comment, or the author of an anonymous one, to a browser. The API decides this, not the page.
- After a change, call `live.changed(teamId)`: browsers then refetch their own view.
- Migrations in `server/migrations` run on start, in order. Add new files; never edit one that has shipped.
- Changes ship with tests: `pnpm typecheck && pnpm test && pnpm e2e`.
