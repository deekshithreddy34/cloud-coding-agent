# Operations

After a release, confirm provider deployment status and the deployed Git revision, check HTTPS `/health` and `/ready`, load and refresh the frontend, and verify GitHub OAuth and an authenticated browser API request. Check the worker polling logs and database migration status. A paid live model or sandbox test requires separate authorization.

For deployments with a same-origin frontend proxy, run `node scripts/smoke-production.mjs API_ORIGIN FRONTEND_ORIGIN` with the two HTTPS origins. It checks API readiness, frontend HTML, the anonymous session response through the proxy, and the GitHub OAuth redirect and cookie flags. Complete a browser sign-in separately.

Monitor queue age, stuck running jobs, worker claim failures, provider rate limits and cleanup failures, database readiness and API error rates.

If release health regresses, stop new worker claims, let the current run finish if possible, and restore the last known compatible API, worker and frontend releases in provider dashboards. Confirm the restored API and worker can use the current schema. Restore data only after verifying backups and obtaining approval for destructive changes.

An interrupted worker can leave a run in `RUNNING`. Before manual recovery, check the stored run, worker logs and GitHub for an existing branch or pull request. Automatic replay can repeat publishing side effects. Record any manual database repair and obtain approval before modifying production data.
