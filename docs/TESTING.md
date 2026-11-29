# Testing

Install with Node 24.22.2 and Bun 1.3.14, then generate the workspace Prisma client.

```sh
bun install --frozen-lockfile
node node_modules/prisma/build/index.js generate --schema packages/db/prisma/schema.prisma
bun run lint
bun run check-types
bun run test
bun run build
```

The unit and HTTP tests cover worker claim responses, authorization, OAuth callback rejection, origin checks, liveness and readiness when PostgreSQL is unavailable. They use a loopback HTTP listener and fixture credentials. They make no provider calls.

The PostgreSQL integration suite uses a fresh local database named `cloud_agent_test`. Set `TEST_DATABASE_URL` to that database, set `DATABASE_URL` to the same value for the migration command, then run:

```sh
node node_modules/prisma/build/index.js migrate deploy --schema packages/db/prisma/schema.prisma
bun test apps/backend/integration
```

GitHub Actions creates an isolated PostgreSQL service for the integration suite.

From `apps/web`, install Chromium with `bun x playwright install chromium`, then run `bun run test:e2e`. These browser tests cover repository selection, prompt submission, run progress and completion, and retry after a rejected submission. Playwright intercepts API requests in the browser. Successful live GitHub OAuth, sandbox execution, and PR publishing still need live verification.
