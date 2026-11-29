# Coding worker

Copy this package to `apps/agent` in the same Turborepo as `apps/backend` and `apps/web`. The worker uses the Express run endpoints. Express continues to own database access through `packages/db`.

## Local setup

Copy `.env.example` to `.env` in `apps/agent`. Use the same `WORKER_API_KEY` as the backend, your OpenRouter and E2B API keys, and your GitHub App ID and new PEM file. The PEM path can be absolute. On Windows, for example, use `GITHUB_APP_PRIVATE_KEY_PATH="C:/Users/you/keys/your-app.private-key.pem"`. Keep the PEM outside the repo.

The worker requires a GitHub App installation with **Contents** and **Pull requests** set to **Read and write**. Express provides the verified repository and installation ID in each job. If your chosen model changes, set `OPENROUTER_MODEL` to its OpenRouter model ID.

From the repo root:

```sh
bun install
cd apps/agent
bun run check-types
bun run dev
```

Start Express and the web app separately. Submit a prompt from a repository chat. The worker reports progress as it picks up the run, works on the repo, collects the patch, and publishes changes.

## Job flow

1. The worker claims a queued run and receives the prompt, repository, base branch, and prior chat turns.
2. It checks whether the previous pull request is still open and matches the recorded repo and branch. Follow-up requests start at that head when applicable.
3. The coding agent runs in an E2B sandbox. A read-only installation token is used for cloning and revoked before the agent runs.
4. The worker captures changes relative to the starting commit. If there are changes, a separate sandbox applies the patch and pushes the branch with a short-lived write token. The worker opens a PR or updates the existing one by pushing to its branch. The push is non-forcing.
5. Express receives the reply, diff, starting commit, and PR details. A run with no edits completes without opening a PR. A publish failure is reported with the captured diff when available. Patches over 750 KB are rejected rather than published partially.

If the source branch moves during a run, the worker preserves the diff and reports the failure. The same result request is retried on transient backend failures. The current Express claim API has no automatic lease recovery, so an abrupt worker exit can leave a run marked running. A normal Ctrl+C allows the current run to finish.
