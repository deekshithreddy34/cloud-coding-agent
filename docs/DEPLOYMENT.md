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

### Active deployment on Amazon EC2

The live release was deployed manually from revision `ef8dee00d3132402ef2eda1362eae5cf37f00e4b`, which [passed CI](https://github.com/deekshithreddy34/cloud-coding-agent/actions/runs/46263787934). The API image and worker image were built on Amazon Linux 2023. The [Vercel production frontend](https://cloud-coding-agent-theta.vercel.app) was uploaded as static build output and routes `/api/:path*` to `https://32.236.47.14/api/:path*`. A slash as the frontend build value of `VITE_API_ORIGIN` selects same-origin requests. The GitHub App's production callback is the Vercel origin plus `/api/auth/github/callback`.

| Component | Runtime configuration |
| --- | --- |
| API | `cloud-coding-backend:ef8dee0`, Docker network alias `backend`, runtime file `~/deployment-secrets/backend.next.env`. Use the Vercel origin for both `BACKEND_ORIGIN` and `FRONTEND_ORIGIN`. |
| Worker | `cloud-coding-worker:ef8dee0`, runtime file `~/deployment-secrets/worker.free-model.env`, `BACKEND_ORIGIN=http://backend:4000`, model `nvidia/nemotron-3-ultra-550b-a55b:free`. |
| GitHub App key | `~/deployment-secrets/github-app.pem`, mounted read-only as `/run/secrets/github-app.pem` in the worker. |
| Reverse proxy | `caddy:2.10.2-alpine`, [EC2 Caddyfile](../deploy/ec2/Caddyfile), IP-address certificate renewed by Caddy. The EC2 security group permits TCP 80 and 443 and restricts SSH to the administrator's IP. |
| Database | Dedicated Neon PostgreSQL database. Both checked-in migrations applied. The API is the only service with a database connection string. |

The API, worker, and proxy use `cloud-agent-production`. Only Caddy publishes ports. Runtime secret names are listed in the [deployment inventory](DEPLOYMENT_INVENTORY.md) and the app environment examples. The backend and worker use the same `WORKER_API_KEY`. Runtime files and the PEM stay outside the checkout with mode `600`.

GitHub Actions currently verifies code and builds images. Before a manual release, run `node scripts/verify-release.mjs FULL_COMMIT_SHA` from a shell authenticated to GitHub CLI. It accepts only the current remote `main` commit with a successful push-triggered CI run and all four expected jobs. Use that exact revision for the API, worker, and frontend. Recheck immediately before the release if other changes may have reached `main`. The EC2 container replacement and Vercel upload remain manual. A protected production environment and a network path from the release runner to EC2 are still needed for unattended deployments.

### Continuous deployment prerequisites

- Keep the repository private and configure a protected GitHub `production` environment that restricts deployment to `main`. Confirm the GitHub plan supports the required protections before activating it. Keep deployment credentials scoped to that environment.
- Use AWS Systems Manager for the release runner's connection to EC2. This preserves the current SSH source restriction. The instance has an active SSM Agent and responds to the IAM instance-profile metadata check. Verify that Systems Manager lists it as online, then configure a narrowly scoped GitHub OIDC role and confirm the runner can connect only to this instance.
- Keep the existing CLI-based Vercel release path and verify that the Vercel project has no competing Git deployment trigger. Enable the automated path only after one protected release has successfully completed migration, EC2 health checks, and the public Vercel smoke checks.

References: [GitHub environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments), [AWS Systems Manager instance profiles](https://docs.aws.amazon.com/systems-manager/latest/userguide/session-manager-getting-started-instance-profile.html).

### Oracle Cloud Always Free

Use an Always Free-eligible Ubuntu VM in the tenancy's home region with a stable public address and a hostname pointing to it. Install Docker Engine and its Compose plugin. Allow inbound TCP 80 and 443 for certificate issuance and HTTPS. Restrict SSH to the administrator's source address. The API and worker ports stay on the Docker network, and Caddy forwards only health and browser API paths.

Keep the API and worker environment files outside the checkout, readable only by the deployment administrator. Set `BACKEND_ENV_FILE` and `WORKER_ENV_FILE` to those files. Enter the rotated Neon URL only in the API environment file after confirming the database is dedicated to this deployment. Set both API origin variables to the canonical Vercel origin when Vercel proxies browser API traffic. Keep the same worker API key in both environments. Set `API_HOSTNAME` to the VM's public DNS hostname, without the scheme.

From an isolated checkout of the exact CI-validated revision, set `RELEASE_SHA` to its full Git SHA and run:

```sh
docker compose -f compose.production.yaml config --quiet
docker compose -f compose.production.yaml build backend agent
docker compose -f compose.production.yaml run --rm --no-deps -w /app backend node node_modules/prisma/build/index.js migrate status --schema packages/db/prisma/schema.prisma
docker compose -f compose.production.yaml run --rm --no-deps -w /app backend node node_modules/prisma/build/index.js migrate deploy --schema packages/db/prisma/schema.prisma
docker compose -f compose.production.yaml up -d --wait --no-build
```

Review migration status and confirm the target and backups before applying migrations. Pending migrations on a fresh database are expected. Use the same Compose project name for subsequent releases so the services and TLS volumes remain stable. Keep the previous validated image tags for rollback.

Configure Vercel to proxy `/api/:path*` to the VM's HTTPS origin before the SPA fallback. Build the frontend with an empty `VITE_API_ORIGIN` to use the browser's current origin. Set the GitHub App callback to the Vercel origin plus `/api/auth/github/callback`. Run the HTTPS checks in [Operations](OPERATIONS.md) after the frontend and API are live.

### Original Railway topology

- Railway needs an approved project, separate backend and worker services, and an isolated production PostgreSQL database. Confirm the database owner, backups and migration history before running `prisma migrate deploy`.
- Use the repository root as the Docker context. Set `RAILWAY_DOCKERFILE_PATH` to `Dockerfile.backend` for the API and `Dockerfile.agent` for the worker. Configure `/ready` as the API health check. Start with one worker replica and no public worker domain.
- Configure backend and worker secrets through their respective service settings. See the [deployment inventory](DEPLOYMENT_INVENTORY.md) and environment examples for names. The worker accepts a multiline PEM through `GITHUB_APP_PRIVATE_KEY` or a file mounted at `GITHUB_APP_PRIVATE_KEY_PATH`.
- On Vercel, use `apps/web` as the Vite project root, `bun run build` as the build command and `dist` as the output directory. Set the public `VITE_API_ORIGIN` for the final browser-facing API address and configure SPA navigation fallback.
- Set the GitHub App OAuth callback to the browser-facing API origin plus `/api/auth/github/callback`. Verify GitHub App setup URL, session cookies and exact frontend origin together. An API on Railway's default domain and a frontend on Vercel's default domain need a verified same-origin proxy or same-site custom domains for the existing session cookies to work.
- Check GitHub, Railway and Vercel deployment triggers before enabling CD. Release only a validated main commit through a single gated trigger. Confirm production account permissions and environment protection first.

Provider documentation: [Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles), [Railway CLI deployments](https://docs.railway.com/cli/deploying), [Vercel CLI deployments](https://vercel.com/docs/cli/deploy).
