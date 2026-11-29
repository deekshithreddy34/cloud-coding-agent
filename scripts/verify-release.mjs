import { execFileSync } from 'node:child_process';

const repository = 'deekshithreddy34/cloud-coding-agent';
const checks = ['Monorepo checks', 'PostgreSQL integration', 'Build backend image', 'Build agent image'];
const [sha] = process.argv.slice(2);

if (!/^[a-f0-9]{40}$/.test(sha ?? '')) {
  console.error('Usage: node scripts/verify-release.mjs FULL_COMMIT_SHA');
  process.exit(1);
}

function github(args) {
  return JSON.parse(execFileSync('gh', args, { encoding: 'utf8', timeout: 30_000 }));
}

function requireMainHead() {
  const branch = github(['api', 'repos/' + repository + '/branches/main']);
  if (branch.commit.sha !== sha) throw new Error('Release SHA is not the current remote main commit');
}

try {
  requireMainHead();
  const [run] = github([
    'run', 'list', '--repo', repository, '--workflow', 'ci.yml', '--branch', 'main',
    '--event', 'push', '--commit', sha, '--limit', '1',
    '--json', 'databaseId,headSha,headBranch,event,status,conclusion,url',
  ]);
  if (!run || run.headSha !== sha || run.headBranch !== 'main' || run.event !== 'push'
    || run.status !== 'completed' || run.conclusion !== 'success') {
    throw new Error('The newest matching trusted CI run must have completed successfully');
  }
  const { jobs } = github([
    'run', 'view', String(run.databaseId), '--repo', repository, '--json', 'jobs',
  ]);
  for (const name of checks) {
    if (!jobs.some((job) => job.name === name && job.conclusion === 'success')) {
      throw new Error('Missing successful CI job: ' + name);
    }
  }
  requireMainHead();
  console.log('Release verified:', sha);
  console.log(run.url);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
