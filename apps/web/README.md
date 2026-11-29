# Agent workspace frontend

Copy `apps/web` into the same Turborepo as `apps/backend` and `packages/db`. This is a React and TypeScript frontend built with Vite.

1. Copy `apps/web/.env.example` to `apps/web/.env`. The default API origin is `http://localhost:4000`.
2. In the backend environment, use `FRONTEND_ORIGIN=http://localhost:3000` and configure the GitHub App according to the backend README.
3. Run `pnpm install` at the repo root and start both apps.

```sh
pnpm --filter @repo/backend dev
pnpm --filter @repo/web dev
```

Open `http://localhost:3000`. Use the same local hostname for both apps so the browser can send the backend session cookie. GitHub sign-in redirects through the backend. The frontend sends cookies with API requests and never uses a GitHub App private key, installation token, or worker API key.

## Chat and changes

- **New chat** opens the repo picker. Choose a previously connected repo or select one from a verified GitHub App installation.
- The chat URL is `/chats/:chatId`. The page shows recent turns from the backend, with a **Load earlier messages** control for older turns.
- Submitting a prompt queues a run on that chat. The app polls the chat about every two seconds while a run is queued or running. One chat can have one active run at a time. A prompt can be drafted while the agent works.
- **View changes** loads the run detail and shows its diff by file. The UI also links to the PR when the worker reports one. A follow-up submits another run in the same chat.

The frontend is ready for the existing worker API contract. Until a worker claims jobs and reports their results, prompts stay queued and there is no patch to display.

## Build

```sh
pnpm --filter @repo/web build
```

Serve `apps/web/dist` with an SPA fallback to `index.html` so direct chat URLs work. Use HTTPS and same-site origins in production, such as `app.example.com` and `api.example.com`. Set `VITE_API_ORIGIN` when building the frontend and the matching `FRONTEND_ORIGIN` on Express.
