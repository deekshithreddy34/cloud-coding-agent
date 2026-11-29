# Deployment inventory

Baseline: `8a5ce42` on `main`, matching the GitHub remote. The working tree already contained three deleted app environment examples and untracked deployment plans.

| Workspace | Runtime | Entry point and dependencies |
| --- | --- | --- |
| Web | React/Vite on Node 24 for builds | `apps/web/src/main.tsx`; calls the API through `VITE_API_ORIGIN`; emits `apps/web/dist`. |
| API | Express 5 on Node 24 via tsx | `apps/backend/src/index.ts`; defaults to port 4000; only app with direct PostgreSQL access through `@repo/db`. |
| Worker | Bun 1.3.14 | `apps/agent/src/index.ts`; calls the internal API, GitHub App APIs, OpenRouter and E2B. |
| Database | PostgreSQL with Prisma 5 workspace client | `packages/db/prisma/schema.prisma`, two checked-in migrations, generated client under node_modules. |

Public endpoints include health, GitHub OAuth and installation setup, account, repository selection, chats and runs. Internal worker endpoints use bearer authentication, atomic PostgreSQL row locking for claims and idempotent result updates. The worker revokes GitHub installation tokens and kills sandboxes during cleanup. An interrupted worker can leave a run in RUNNING.

| Scope | Environment variable names |
| --- | --- |
| API | PORT, NODE_ENV, DATABASE_URL, BACKEND_ORIGIN, FRONTEND_ORIGIN, GITHUB_APP_SLUG, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET, SESSION_KEY_HEX, WORKER_API_KEY |
| Worker | BACKEND_ORIGIN, WORKER_API_KEY, OPENROUTER_API_KEY, OPENROUTER_MODEL, E2B_API_KEY, GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY_PATH |
| Web | VITE_API_ORIGIN |

| Baseline command | Result |
| --- | --- |
| bun install --frozen-lockfile | Passed with Bun 1.3.14 and Node 24.22.2. |
| bun run check-types | Four tasks passed, one cached. |
| bun run build | Vite build passed. Turbo expects Next.js output paths. |
| bun run lint | UI lint failed resolving @babel/preset-typescript. |
| bun run test | Root test script missing. |
| docker info | Docker engine unavailable. |
| gh auth status | Active profile reported invalid under the restricted session. |
| vercel whoami | Account access verified as deekshithreddy34 with network permission. |

No GitHub Actions workflow was present locally. Verify provider Git triggers before pushing deployment changes. The existing SameSite=Lax session cookie requires same-site deployment or a verified same-origin proxy.
