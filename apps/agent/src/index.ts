import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { OpenRouter } from '@openrouter/sdk';
import { Sandbox } from 'e2b';
import { z } from 'zod';
import { runCodingAgent } from './agent.js';
import { createBackend, isWorkerAuthError, type Job, type Outcome } from './backend.js';
import { createGitHub, type PullRequest } from './github.js';
import { capturePatch, cloneBranch, pushPatch } from './workspace.js';

const parsed = z.object({
  BACKEND_ORIGIN: z.url().refine((value) => {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
  }, 'Use an HTTP(S) origin without a trailing slash'),
  WORKER_API_KEY: z.string().min(32),
  OPENROUTER_API_KEY: z.string().min(1),
  OPENROUTER_MODEL: z.string().min(1).default('google/gemini-3-flash-preview'),
  E2B_API_KEY: z.string().min(1),
  GITHUB_APP_ID: z.string().regex(/^[1-9]\d*$/),
  GITHUB_APP_PRIVATE_KEY_PATH: z.string().optional(),
  GITHUB_APP_PRIVATE_KEY: z.string().optional(),
}).refine((env) => Boolean(env.GITHUB_APP_PRIVATE_KEY || env.GITHUB_APP_PRIVATE_KEY_PATH), {
  path: ['GITHUB_APP_PRIVATE_KEY'],
}).safeParse(process.env);

if (!parsed.success) {
  const fields = parsed.error.issues.map((issue) => issue.path.join('.'));
  throw new Error('Invalid worker configuration: ' + fields.join(', '));
}

const config = parsed.data;
const privateKey = config.GITHUB_APP_PRIVATE_KEY || await readFile(
  config.GITHUB_APP_PRIVATE_KEY_PATH!, 'utf8',
).catch(() => {
  throw new Error('Could not read GitHub App private key file');
});
const backend = createBackend(config.BACKEND_ORIGIN, config.WORKER_API_KEY);
const github = createGitHub(config.GITHUB_APP_ID, privateKey);
const openrouter = new OpenRouter({ apiKey: config.OPENROUTER_API_KEY });
const sandboxOptions = { apiKey: config.E2B_API_KEY, timeoutMs: 15 * 60_000 };

let stopping = false;

function stopAfterCurrentRun() {
  if (!stopping) console.log('Worker will stop after the current run.');
  stopping = true;
}

process.on('SIGINT', stopAfterCurrentRun);
process.on('SIGTERM', stopAfterCurrentRun);

function canResume(job: Job, pr: PullRequest | null, defaultBranch: string): pr is PullRequest {
  const previous = job.previousPullRequest;

  return Boolean(
    previous &&
    pr &&
    pr.state === 'open' &&
    pr.head.ref === previous.branchName &&
    String(pr.head.repo?.id) === job.repository.githubRepoId &&
    pr.head.ref !== job.baseBranch &&
    pr.head.ref !== defaultBranch &&
    pr.base.ref === job.baseBranch,
  );
}

async function run(job: Job) {
  const { repository } = job;
  let editSandbox: Sandbox | undefined;
  let publishSandbox: Sandbox | undefined;
  let readToken: string | undefined;
  let writeToken: string | undefined;
  let patch: Uint8Array | undefined;
  let failureMessage = 'Could not prepare the repository checkout.';
  const outcome: Outcome = { status: 'FAILED' };

  async function progress(message: string) {
    try {
      await backend.progress(job.runId, message);
    } catch {
      console.warn(`[${job.runId}] Could not report progress`);
    }
  }

  async function cleanup(action: string, fn: () => Promise<unknown>) {
    try {
      await fn();
    } catch {
      console.warn(`[${job.runId}] Cleanup failed: ${action}`);
    }
  }

  try {
    try {
      await progress('Preparing the repository');
      readToken = await github.createInstallationToken(repository, 'read');
      const repoInfo = await github.getRepository(repository, readToken);
      const previous = job.previousPullRequest
        ? await github.getPullRequest(repository, readToken, job.previousPullRequest.prNumber)
        : null;
      const resume = canResume(job, previous, repoInfo.default_branch) ? previous : null;
      const sourceBranch = resume?.head.ref ?? job.baseBranch;

      editSandbox = await Sandbox.create(sandboxOptions);
      const startSha = await cloneBranch(editSandbox, repository, sourceBranch, readToken);
      outcome.startCommitSha = startSha;

      // Revoke clone credentials before handing the editing sandbox to the model.
      await github.revokeInstallationToken(readToken);
      readToken = undefined;

      failureMessage = 'The agent could not finish the coding task.';
      await progress('Working on the repository');
      outcome.assistantReply = (
        await runCodingAgent(openrouter, config.OPENROUTER_MODEL, editSandbox, job, progress)
      ).slice(0, 40_000);

      failureMessage = 'Could not capture the repository diff. The report supports patches up to 750 KB.';
      await progress('Collecting file changes');
      patch = await capturePatch(editSandbox, startSha);

      if (patch.byteLength) {
        outcome.diff = Buffer.from(patch).toString('utf8');
        failureMessage = 'The changes were saved, but the worker could not publish them to GitHub.';
        await progress(resume ? 'Updating the pull request' : 'Publishing the branch');

        writeToken = await github.createInstallationToken(repository, 'write');
        const currentRepo = await github.getRepository(repository, writeToken);
        const branch = resume?.head.ref ?? `agent/${job.chatId}/${job.runId}`;

        if (branch === job.baseBranch || branch === currentRepo.default_branch) {
          throw new Error('Publishing branch is protected');
        }

        if (resume && !canResume(
          job,
          await github.getPullRequest(repository, writeToken, resume.number),
          currentRepo.default_branch,
        )) {
          failureMessage = 'The previous pull request changed during this run. The diff is still available.';
          throw new Error('The previous PR can no longer be updated');
        }

        // Only worker-controlled commands run in this separate publishing sandbox.
        publishSandbox = await Sandbox.create(sandboxOptions);
        const latestSha = await cloneBranch(publishSandbox, repository, sourceBranch, writeToken);

        if (latestSha !== startSha) {
          failureMessage = 'The starting branch changed during this run. Submit the prompt again to work from the latest commit.';
          throw new Error('Starting branch moved');
        }

        const identity = await github.getAppBotIdentity(writeToken);
        const title = job.prompt.replace(/\s+/g, ' ').trim().slice(0, 72) || 'Update repository';

        await pushPatch(publishSandbox, writeToken, branch, patch, identity, title);
        outcome.branchName = branch;

        const pr = resume ?? await github.createPullRequest(
          repository,
          writeToken,
          branch,
          job.baseBranch,
          title,
          outcome.assistantReply.slice(0, 10_000),
        );

        outcome.prNumber = pr.number;
        outcome.prUrl = pr.html_url;
      }

      outcome.status = 'COMPLETED';
    } catch (error) {
      console.error('Agent failure details', {
        runId: job.runId,
        stage: failureMessage,
        model: config.OPENROUTER_MODEL,
        name: error instanceof Error ? error.name : 'UnknownError',

      });

      outcome.errorMessage = failureMessage;

      if (!patch && editSandbox && outcome.startCommitSha) {
        try {
          patch = await capturePatch(editSandbox, outcome.startCommitSha);
          if (patch.byteLength) outcome.diff = Buffer.from(patch).toString('utf8');
        } catch {
          console.warn(`[${job.runId}] Could not recover a partial diff`);
        }
      }
    }

    // Save the result before releasing the sandboxes. A reporting error stops this worker.
    await backend.result(job.runId, outcome);
    console.log(`[${job.runId}] ${outcome.status}`);
  } finally {
    if (writeToken) await cleanup('revoke publish token', () => github.revokeInstallationToken(writeToken!));
    if (readToken) await cleanup('revoke clone token', () => github.revokeInstallationToken(readToken!));
    if (publishSandbox) await cleanup('kill publish sandbox', () => publishSandbox!.kill());
    if (editSandbox) await cleanup('kill editing sandbox', () => editSandbox!.kill());
  }
}

console.log('Worker polling', config.BACKEND_ORIGIN);

while (!stopping) {
  let job: Job | null;

  try {
    job = await backend.claim();
  } catch (error) {
    if (isWorkerAuthError(error) || error instanceof z.ZodError) throw error;
    console.warn('Could not claim a job. Retrying.');
    await delay(5000);
    continue;
  }

  if (!job) {
    await delay(1800);
    continue;
  }

  await run(job);
}
