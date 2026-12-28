# Architecture

WentWell is one small app that costs next to nothing when nobody is using it. Teams meet for an hour every week or two, so nothing runs around the clock.

| Part | On AWS (London) | In development and tests |
| --- | --- | --- |
| Web app and API | One Lambda function behind an API Gateway HTTP API (`server/lambda.ts`, `http`) | `server/index.ts` and Vite |
| Live updates | An API Gateway WebSocket API holds the connections, and a function (`live`) notes who is where | The server holds them itself |
| Database | Aurora DSQL | Postgres |
| Schema changes | A function (`migrate`) that each deploy calls before the new version goes live | On start |
| Secrets | Parameter Store, under `SECRETS_PATH` | `.env` |

There are two environments: **dev** on `dev.wentwell.app`, updated by every merge to `main`, and **live** on `wentwell.app`, updated by publishing a GitHub release. The Terraform is in `infra/`, and [deploying.md](deploying.md) says how a deploy goes and how to set one up.

## Live updates

A change sends the word `changed` to everyone looking at the team, and nothing else. Each browser then fetches its own view through the API, which decides what that person may see. Browsers connect to `live.` in front of the app's address, with a ticket that's signed by the API, names one team and lasts a minute.

## Living with Aurora DSQL

DSQL speaks Postgres, with differences that matter here:

- **Nothing waits for a lock.** When two transactions clash, the later one fails and changes nothing. The API answers `busy`, and the web app tries again. Anything that must not be lost, or that follows a call to GitHub, uses `retry` in `server/db.ts`.
- **A rule about several rows needs a write they share.** For example, removing an organisation admin also writes to the organisation, so that two admins can't remove each other at once.
- **One schema change per transaction.** In migrations, end each statement with a semicolon at the end of a line, write `create index async`, and stick to [what DSQL's ALTER TABLE can do](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/alter-table-syntax-support.html). A new column can't be `not null`.
- **Text sorts by byte,** so sort names with `lower()`.

The tests use Postgres's `repeatable read`, where clashing writes fail in the same way. That's close, but not the same database: dev is where a difference would show first.

Migrations run while the previous version is still answering, so each has to work with both.
