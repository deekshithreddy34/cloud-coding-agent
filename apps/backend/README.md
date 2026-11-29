# Express backend

Copy this directory into `apps/backend` in the Turborepo. The package uses Express 5, TypeScript, and your existing PostgreSQL database through `packages/db`.

## Connect the database package

This example assumes pnpm and a database package named `@repo/db` with a named export called `prisma`. Point the dependency and imports to your package name if it differs. The import should resolve to the client instance your database package already initializes.

The backend uses the four existing models, including `Chat.baseBranch String` and `Run.startCommitSha String?`. If chats already exist, add the branch column as nullable first and backfill each row from its repository before making it required. The queue queries use the default Prisma PostgreSQL table names `Chat` and `Run` and UUID IDs.

From the repository root:

```sh
pnpm install
pnpm --filter @repo/backend check-types
pnpm --filter @repo/backend dev
```

Copy `.env.example` to `.env` in this directory for local development and set the variables. Generate independent values for `SESSION_KEY_HEX` and `WORKER_API_KEY` with `openssl rand -hex 32`. The database package must also receive its usual database environment variables.

For a production deployment, set `NODE_ENV=production` and use HTTPS for the frontend and API. This setup uses an HTTP-only, SameSite Lax cookie, so serve the frontend and API on the same site, for example `app.example.com` and `api.example.com`. The frontend sends `credentials: 'include'` for API calls. Locally, use the same hostname, such as `localhost`, on both ports.

## Configure the GitHub App

Set the GitHub App's client ID and client secret in the backend. These are the OAuth credentials. The GitHub App ID and PEM used by your existing `github.ts` belong in the worker environment.

| GitHub App setting | Local value |
| --- | --- |
| Callback URL | `http://localhost:4000/api/auth/github/callback` |
| Setup URL | `http://localhost:4000/api/auth/github/setup` |
| Request user authorization during installation | Off. The setup endpoint starts the authorization flow after installation. |
| Repository permissions | Contents read and write, Pull requests read and write |

The session lasts up to four hours. The frontend should send users back through GitHub sign-in when a request returns `401`. Repository access is checked again at prompt submission before a run can be queued.

## Frontend routes

| Request | Result |
| --- | --- |
| `GET /api/auth/github` | Start sign-in with a browser redirect. |
| `GET /api/me` | Get the signed-in user. |
| `POST /api/auth/logout` | Clear the session cookie. |
| `GET /api/github/install-url` | Get the URL for users to install the GitHub App. |
| `GET /api/github/installations?page=1` | List installations available to the signed-in GitHub user. |
| `GET /api/github/installations/:installationId/repositories?page=1` | List writable repositories from that installation. |
| `POST /api/repositories` | Save a verified repo connection. Send `{ "installationId": "123", "githubRepoId": "456" }`. |
| `GET /api/repositories` | List the user's saved repository connections. |
| `POST /api/chats` | Create a chat. Send `{ "repositoryConnectionId": "..." }`. |
| `GET /api/chats?page=1` | List recent chats for the sidebar. |
| `GET /api/chats/:chatId?page=1` | Load the newest 30 runs in chronological order. Use `nextPage` to load older turns. |
| `POST /api/chats/:chatId/runs` | Queue a prompt. Send `{ "prompt": "Update the README" }`. Optionally send a stable UUID in `requestId` for a retry of the same submission. |
| `GET /api/runs/:runId` | Poll for the latest progress, reply, diff, and PR. |

## Worker contract

Every worker request sends `Authorization: Bearer <WORKER_API_KEY>`. Keep that key on the worker host.

1. `POST /internal/runs/claim` returns one queued job, or `204` if the queue is empty. The job includes the verified repository details, base branch, prompt, up to twelve earlier turns, and the most recent PR and branch recorded for that chat.
2. Replace the worker script's fixed repo, installation ID, and prompt with fields from the job. Check the PR's current state before resuming its branch. If there is no open PR to continue, start from the chat's base branch. Use the worker's GitHub App credentials to mint the installation token for that repository.
3. `PATCH /internal/runs/:runId/progress` accepts `{ "progressMessage": "Running tests" }`.
4. `PUT /internal/runs/:runId/result` saves the final outcome. Report the patch relative to the worker's starting commit, and include changes to newly created files.

```json
{
  "status": "COMPLETED",
  "assistantReply": "Updated the README with setup instructions.",
  "startCommitSha": "0123456789abcdef0123456789abcdef01234567",
  "diff": "diff --git a/README.md b/README.md\n...",
  "branchName": "agent/readme-setup",
  "prNumber": 42,
  "prUrl": "https://github.com/owner/repo/pull/42"
}
```

If publishing fails, send `status: "FAILED"` and an `errorMessage`. Include the diff if it was generated. Save the outcome before tearing down the sandbox.

The API allows one queued or running job per chat and atomically claims each run for a worker. A worker that exits abruptly after a claim leaves that job marked running. Automatic lease recovery would need a claim expiry and a way to reconcile any branch or PR the worker published before it exited.
