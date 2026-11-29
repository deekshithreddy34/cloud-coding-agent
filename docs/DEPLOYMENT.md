# Deployment

## Local containers

Copy the app `.env.example` files to local `.env` files if needed. The backend requires a 64-character hex session key and at least 32 characters for its worker key. Compose supplies the disposable PostgreSQL URL for the API and migration job. Start the worker only when its provider configuration is available and any queued work is intended.

```sh
docker compose -p cloud-agent-local build backend
docker compose -p cloud-agent-local run --rm migrate
docker compose -p cloud-agent-local up -d --wait backend
curl --fail http://localhost:4000/health
curl --fail http://localhost:4000/ready
docker compose -p cloud-agent-local down
```

`docker compose -p cloud-agent-local --profile worker up -d agent` starts the worker with no published ports. The database volume survives `down`.

## Production prerequisites

- Railway needs an approved project, separate backend and worker services, and an isolated production PostgreSQL database. Confirm the database owner, backups and migration history before running `prisma migrate deploy`.
- Use the repository root as the Docker context. Set `RAILWAY_DOCKERFILE_PATH` to `Dockerfile.backend` for the API and `Dockerfile.agent` for the worker. Configure `/ready` as the API health check. Start with one worker replica and no public worker domain.
- Configure backend and worker secrets through their respective service settings. See the [deployment inventory](DEPLOYMENT_INVENTORY.md) and environment examples for names. The worker accepts a multiline PEM through `GITHUB_APP_PRIVATE_KEY` or a file mounted at `GITHUB_APP_PRIVATE_KEY_PATH`.
- On Vercel, use `apps/web` as the Vite project root, `bun run build` as the build command and `dist` as the output directory. Set the public `VITE_API_ORIGIN` for the final browser-facing API address and configure SPA navigation fallback.
- Set the GitHub App OAuth callback to the browser-facing API origin plus `/api/auth/github/callback`. Verify GitHub App setup URL, session cookies and exact frontend origin together. An API on Railway's default domain and a frontend on Vercel's default domain need a verified same-origin proxy or same-site custom domains for the existing session cookies to work.
- Check GitHub, Railway and Vercel deployment triggers before enabling CD. Release only a validated main commit through a single gated trigger. Confirm production account permissions and environment protection first.

Provider documentation: [Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles), [Railway CLI deployments](https://docs.railway.com/cli/deploying), [Vercel CLI deployments](https://vercel.com/docs/cli/deploy).
