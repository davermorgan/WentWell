# CLAUDE.md

WentWell: team retrospectives. See README.md for what it does and how to run it, and docs/design-rules.md for who is who and who can do what: follow those rules, and change them there first. docs/architecture.md says how it runs on AWS, and what to watch for with Aurora DSQL.

- `server/`: Fastify. Node runs the TypeScript directly in development (so only erasable syntax, and `.ts` in imports); esbuild bundles it for Lambda. SQL through postgres.js, always as tagged templates.
- `web/`: React, TanStack Query, Tailwind. Built by Vite into `dist/`, which the server serves.
- `shared/`: types and templates used by both.
- `dev/fake-github.ts`: stands in for GitHub in development and tests. Never deployed.
- `infra/`: Terraform for AWS and Cloudflare. GitHub Actions applies it; see docs/deploying.md.

Rules:

- Every route on a team's data goes through `server/access.ts` (`requireReader`, `requireMember` to take part, `requireManager` for people), and is added to the "invisible to people outside them" test.
- Never send a hidden comment, or the author of an anonymous one, to a browser. The API decides this, not the page.
- After a change, `await live.changed(teamId)` before replying (Lambda stops once it has replied): browsers then refetch their own view.
- Migrations in `server/migrations` run in order. Add new files; never edit one that has shipped. They, and all SQL, have to work on both Postgres and Aurora DSQL.
- Changes ship with tests: `pnpm typecheck && pnpm test && pnpm e2e`.
