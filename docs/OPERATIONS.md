# Operations

After a release, confirm provider deployment status and the deployed Git revision, check HTTPS `/health` and `/ready`, load and refresh the frontend, and verify GitHub OAuth and an authenticated browser API request. Check the worker polling logs and database migration status. A paid live model or sandbox test requires separate authorization.

For deployments with a same-origin frontend proxy, run `node scripts/smoke-production.mjs API_ORIGIN FRONTEND_ORIGIN` with the two HTTPS origins. It checks API readiness, frontend HTML, the anonymous session response through the proxy, and the GitHub OAuth redirect and cookie flags. Complete a browser sign-in separately.

Monitor queue age, stuck running jobs, worker claim failures, provider rate limits and cleanup failures, database readiness and API error rates.

The [Production smoke workflow](../.github/workflows/production-smoke.yml) probes the public API, Neon readiness, frontend, and OAuth redirect every four hours once it is on the default branch. It uses anonymous requests and three bounded attempts to allow for transient readiness failures. It does not run the coding agent or require any provider credentials. Configure failed-run notifications under the GitHub account's notification settings. Scheduled checks consume the repository's GitHub Actions allowance.

On EC2, inspect service status with `sudo docker ps --filter name=cloud-coding`. Use `sudo docker logs --tail 100 cloud-coding-backend`, `cloud-coding-worker`, or `cloud-coding-proxy` for the relevant container. Docker starts at boot. The containers use `unless-stopped`, and the worker has a 20-minute stop timeout to let an active job drain.

If release health regresses, stop new worker claims and let the current job finish if possible. On EC2, replace the API and worker with the last verified compatible image tags and corresponding verified runtime settings. Select the last compatible production deployment in Vercel and run the public smoke checks. Confirm the restored binaries can use the current Neon schema. Restore data only after verifying backups and obtaining approval for destructive changes.

The live read-only run `6adec90e-a4ec-4433-ba5c-4911d236d274` completed after GitHub sign-in, checkout, and model execution. The dedicated write run `1fd5e354-4084-4280-8a4e-3b69712288ab` also completed. GitHub showed exactly one pull request, authored by the GitHub App and targeting `main`. Its entire diff was one added line in `README.md`. [Live test pull request](https://github.com/deekshithreddy34/test_repo/pull/1)

A local Docker rollback rehearsal used a disposable database with both migrations applied. The known-good API returned readiness HTTP 200, a candidate with an invalid port exited with code 1, and restarting the known-good container again returned readiness HTTP 200. The rehearsal used fixture credentials and did not touch EC2, Vercel, or Neon.

An interrupted worker can leave a run in `RUNNING`. Before manual recovery, check the stored run, worker logs and GitHub for an existing branch or pull request. Automatic replay can repeat publishing side effects. Record any manual database repair and obtain approval before modifying production data.
