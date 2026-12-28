# WentWell

Retrospectives for your team. Everyone comments beforehand, the team steps through the comments together, and what you agree becomes learnings, actions and, if you like, GitHub issues.

Organisations have teams, and teams have members. Admins add and remove people, by GitHub username or an invite link. The full rules are in [docs/design-rules.md](docs/design-rules.md).

- **Before:** create a retro from a template or your own columns. Comments stay hidden from everyone else until the meeting starts.
- **During:** a facilitator moves everyone through the columns, live. Anyone can capture learnings and actions, with an owner and a due date.
- **After:** a summary of what was said and agreed. Open actions carry over to the team's next retro.

## Run it locally

You need Node 22.18 or later, pnpm and Docker.

```sh
cp .env.example .env
docker compose up -d
pnpm install
pnpm dev
```

Open <http://localhost:5183>. Sign-in goes to a stand-in for GitHub (`dev/fake-github.ts`) where you can be any of three people. Use a private window to be two at once.

Ports are chosen to stay clear of other projects: 5183 for the web app, 3100 for the server, 5433 for Postgres and 4010 for the stand-in.

| Command | What it does |
| --- | --- |
| `pnpm typecheck` | Checks types |
| `pnpm test` | API and Lambda tests, against the local Postgres (each file makes its own database) |
| `pnpm e2e` | A whole retro with two people in real browsers |

## Set up GitHub

WentWell signs people in, and creates issues as them, with a [GitHub App](https://github.com/settings/apps/new):

1. **Callback URL:** `https://<your address>/auth/github/callback`
2. **Webhook:** turn it off.
3. **Repository permissions:** Issues, read and write. Nothing else.
4. **Where can it be installed:** any account, if your teams or repos are outside your own.
5. Create a client secret, and install the app on the repos that should get issues.

## Where it runs

On AWS, without any servers that are always on: see [docs/architecture.md](docs/architecture.md). `pnpm build:lambda` puts everything the Lambda functions need in `build/lambda`, and [docs/deploying.md](docs/deploying.md) says how it's deployed.

| Variable | |
| --- | --- |
| `APP_URL` | The address people use, e.g. `https://wentwell.app`. Has to be HTTPS outside development |
| `DATABASE_URL` or `DSQL_HOST` | A Postgres connection string, or an Aurora DSQL cluster's address |
| `LIVE_URL`, `LIVE_CALLBACK_URL` | On AWS: the WebSocket API's public `wss://` address, and its address for sending to connections |
| `SECRETS_PATH` | On AWS: where in Parameter Store to find the variables that are secret |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | From the GitHub App |
| `GITHUB_APP_SLUG` | The app's name in its GitHub address |
| `TOKEN_KEY` | Encrypts GitHub tokens in the database: `openssl rand -base64 32`. Changing it means everyone signs in again |
| `ORGANISATION_CREATORS` | GitHub logins that may create organisations, comma separated, or `*` for anyone with a GitHub account |

## About anonymous comments

WentWell never sends the author of an anonymous comment to anyone's browser, including the facilitator's. The database does record it, so that authors can edit their own, which means that whoever runs the database could look it up.
