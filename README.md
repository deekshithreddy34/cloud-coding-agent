# Cloud Coding Agent

Autonomous cloud coding agent monorepo powered by Bun, Turborepo, Express, Prisma, and React.

> **Notice**: This repository was populated through a staged reconstruction of an existing local project. Commit dates reflect the import, not the original implementation timeline.

## Overview
This monorepo contains:
- `apps/backend`: Express 5 API handling GitHub OAuth, repository connections, and agent job queues.
- `apps/agent`: Coding agent worker utilizing OpenRouter models and E2B execution sandboxes.
- `apps/web`: React 19 + Vite 7 frontend application.
- `packages/db`: Shared Prisma persistence layer with PostgreSQL.
- `packages/ui`: Shared React UI component library.
- `packages/eslint-config` & `packages/typescript-config`: Shared configurations.
