# Cloud Coding Agent Monorepo

Autonomous, full-stack cloud coding agent platform powered by Bun workspaces, Turborepo, Express 5, Prisma with PostgreSQL, E2B execution sandboxes, OpenRouter LLMs, and a React 19 + Vite 7 workspace interface.

> **Notice**: This repository was populated through a staged reconstruction of an existing local project. Commit dates reflect the import, not the original implementation timeline.

---

## Architecture Overview

The [production app](https://cloud-coding-agent-theta.vercel.app) serves the frontend from Vercel. Vercel forwards browser API requests to Caddy on EC2. Express and the worker share a private Docker network on the instance, and Express connects to Neon.

```mermaid
flowchart LR
  Browser --> Vercel
  Vercel -->|HTTPS API| Caddy
  Caddy --> Express
  Worker -->|Private Docker network| Express
  Express --> Neon
  Express --> GitHub
  Worker --> GitHub
  Worker --> E2B
  Worker --> OpenRouter
```

See the [deployment guide](docs/DEPLOYMENT.md), [operations runbook](docs/OPERATIONS.md), and [testing guide](docs/TESTING.md).

```
cloud-coding-agent/
├── apps/
│   ├── backend/         # Express 5 HTTP API, GitHub OAuth, repo connections & worker queue
│   ├── agent/           # Autonomous coding worker (E2B sandbox + OpenRouter LLM loop)
│   └── web/             # React 19 + Vite SPA (repository picker, chat workspace, diff viewer)
└── packages/
    ├── db/              # Shared Prisma client, schema, PostgreSQL migrations
    ├── ui/              # Shared React component library
    ├── eslint-config/   # Shared ESLint configurations
    └── typescript-config/# Shared tsconfig configurations
```

### System Flow
1. **Authentication & Authorization**:
   - User signs in with GitHub via GitHub OAuth on Express (`apps/backend`).
   - GitHub App integration enables repository installation selection and verified write authorization.
2. **Chat & Run Lifecycle**:
   - Web application (`apps/web`) communicates with backend using secure HTTP-only cookies.
   - User creates a chat tied to a repository and submits prompts.
   - Prompts are queued as `Run` records in PostgreSQL.
3. **Agent Worker & Isolated Execution**:
   - Worker service (`apps/agent`) polls `/internal/runs/claim` with `WORKER_API_KEY`.
   - On claiming a run, worker spins up an isolated E2B cloud sandbox.
   - Clones repository using short-lived read credentials and starts the agent LLM tool execution loop (`bash`, `read_file`, `sub_agent`).
   - Generates unified patches, runs verification, pushes branch changes, opens or updates GitHub Pull Requests, and reports results/diffs back to the backend.

---

## Prerequisites

- **Bun**: v1.3.14 or higher (or Node.js v24+)
- **PostgreSQL**: v14+ (local or hosted database)
- **GitHub App**: Configured with Contents and Pull Requests read/write permissions
- **OpenRouter API Key**: For model inferencing
- **E2B API Key**: For sandbox execution

---

## Environment Variables

Each application and package includes an `.env.example` template with placeholder values:

### `packages/db/.env`
- `DATABASE_URL`: PostgreSQL connection string (e.g. `postgresql://user:password@localhost:5432/agentdb?schema=public`)

### `apps/backend/.env`
- `PORT`: HTTP server port (default `4000`)
- `NODE_ENV`: Runtime environment (`development` | `production` | `test`)
- `BACKEND_ORIGIN`: Canonical API origin (e.g. `http://localhost:4000`)
- `FRONTEND_ORIGIN`: Allowed Web application origin (e.g. `http://localhost:3000`)
- `GITHUB_APP_SLUG`: GitHub App URL slug
- `GITHUB_CLIENT_ID`: GitHub OAuth app client ID
- `GITHUB_CLIENT_SECRET`: GitHub OAuth app client secret
- `SESSION_KEY_HEX`: 64-character hex key for encrypting session JWTs (`openssl rand -hex 32`)
- `WORKER_API_KEY`: Secret Bearer token for worker internal endpoints (min 32 chars)

### `apps/agent/.env`
- `BACKEND_ORIGIN`: Express backend URL (e.g. `http://localhost:4000`)
- `WORKER_API_KEY`: Matching secret Bearer token configured in backend
- `OPENROUTER_API_KEY`: API key for OpenRouter
- `OPENROUTER_MODEL`: Model identifier (default `google/gemini-3-flash-preview`)
- `E2B_API_KEY`: API key for E2B sandboxes
- `GITHUB_APP_ID`: GitHub App numerical ID
- `GITHUB_APP_PRIVATE_KEY_PATH`: Absolute or relative path to GitHub App private key PEM file

### `apps/web/.env`
- `VITE_API_ORIGIN`: Target backend origin (default `http://localhost:4000`)

---

## Local Development & Setup

### 1. Install Dependencies
```sh
bun install --frozen-lockfile
```

### 2. Configure Database & Prisma
```sh
# Generate the Prisma client
bunx prisma generate --schema packages/db/prisma/schema.prisma

# Apply database migrations
bunx prisma migrate deploy --schema packages/db/prisma/schema.prisma
```

### 3. Run Type Checking
```sh
bun run check-types
```

### 4. Start Services
To run all apps simultaneously via Turborepo:
```sh
bun run dev
```

Or start individual services:
```sh
# Start Backend API
bun --filter @repo/backend dev

# Start Agent Worker
bun --filter @repo/agent dev

# Start Web Frontend (Vite)
bun --filter @repo/web dev
```

### 5. Build for Production
```sh
bun run build
# Or build web specifically:
bun --filter @repo/web build
```

---

## License & Attribution

This project incorporates architectural patterns from Turborepo. See individual packages for licensing specifics.
