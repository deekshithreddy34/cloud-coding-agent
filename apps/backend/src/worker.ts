import { createHash, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import  prisma  from '@repo/db';
import { config } from './config.js';
import { HttpError } from './http.js';

const digest = (value: string) => createHash('sha256').update(value).digest();
const workerKey = digest('Bearer ' + config.WORKER_API_KEY);
const prUrl = z.url().refine((value) => {
  const url = new URL(value);
  return url.origin === 'https://github.com' && /^\/[^/]+\/[^/]+\/pull\/[1-9][0-9]*$/.test(url.pathname);
}, 'Use the HTTPS GitHub pull request URL');

const outcome = z.object({
  status: z.enum(['COMPLETED', 'FAILED']),
  assistantReply: z.string().trim().min(1).max(40_000).optional(),
  diff: z.string().max(750_000).optional(),
  startCommitSha: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/).optional(),
  branchName: z.string().min(1).max(255).optional(),
  prNumber: z.number().int().positive().max(2_147_483_647).optional(),
  prUrl: prUrl.optional(),
  errorMessage: z.string().trim().min(1).max(4000).optional(),
}).superRefine((value, ctx) => {
  if (value.status === 'FAILED' && !value.errorMessage) {
    ctx.addIssue({ code: 'custom', path: ['errorMessage'], message: 'Required when a run fails' });
  }
  if (value.status === 'COMPLETED' && !value.assistantReply) {
    ctx.addIssue({ code: 'custom', path: ['assistantReply'], message: 'Required for a completed run' });
  }
  if (value.prNumber || value.prUrl) {
    if (!value.branchName || !value.prNumber || !value.prUrl || !value.prUrl.endsWith('/' + value.prNumber)) {
      ctx.addIssue({ code: 'custom', path: ['prUrl'], message: 'Provide the matching PR number, URL, and branch' });
    }
  }
});

export const worker = Router();

worker.use((req, _res, next) => {
  if (!timingSafeEqual(digest(req.get('authorization') ?? ''), workerKey)) {
    throw new HttpError(401, 'Worker authentication required');
  }
  next();
});

worker.post('/runs/claim', async (_req, res) => {
  const job = await prisma.$transaction(async (tx) => {
    const [candidate] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "Run"
      WHERE status = 'QUEUED'
      ORDER BY "createdAt", id
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    `;
    if (!candidate) return null;

    const run = await tx.run.update({
      where: { id: candidate.id },
      data: { status: 'RUNNING', progressMessage: 'Starting the agent' },
      include: { chat: { include: { repositoryConnection: true } } },
    });

    const history = await tx.run.findMany({
      where: {
        chatId: run.chatId,
        id: { not: run.id },
        status: { in: ['COMPLETED', 'FAILED'] },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 12,
      select: { prompt: true, assistantReply: true, status: true, errorMessage: true },
    });

    const previousPullRequest = await tx.run.findFirst({
      where: {
        chatId: run.chatId,
        id: { not: run.id },
        prNumber: { not: null },
        branchName: { not: null },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { prNumber: true, branchName: true },
    });

    const { githubRepoId, installationId, owner, name } = run.chat.repositoryConnection;
    return {
      runId: run.id,
      chatId: run.chatId,
      prompt: run.prompt,
      baseBranch: run.chat.baseBranch,
      repository: { githubRepoId, installationId, owner, name },
      history: history.reverse(),
      previousPullRequest,
    };
  }, { timeout: 10_000 });

  if (!job) {
    res.status(204).end();
    return;
  }
  res.json(job);
});

worker.patch('/runs/:runId/progress', async (req, res) => {
  const runId = z.uuid().parse(req.params.runId);
  const { progressMessage } = z.object({
    progressMessage: z.string().trim().min(1).max(500),
  }).parse(req.body);
  const result = await prisma.run.updateMany({
    where: { id: runId, status: 'RUNNING' },
    data: { progressMessage },
  });
  if (!result.count) throw new HttpError(409, 'Run is not active');
  res.status(204).end();
});

worker.put('/runs/:runId/result', async (req, res) => {
  const runId = z.uuid().parse(req.params.runId);
  const data = outcome.parse(req.body);
  await prisma.$transaction(async (tx) => {
    const result = await tx.run.updateMany({
      where: { id: runId, status: 'RUNNING' },
      data: { ...data, finishedAt: new Date(), progressMessage: null },
    });
    const run = await tx.run.findUnique({ where: { id: runId } });
    if (!run) throw new HttpError(404, 'Run not found');

    if (result.count) {
      await tx.chat.update({ where: { id: run.chatId }, data: { updatedAt: new Date() } });
      return;
    }

    // A worker can resend the same outcome if the first HTTP response was lost.
    const sameResult = Object.entries(data).every(
      ([field, value]) => run[field as keyof typeof data] === value,
    );
    if (!sameResult) throw new HttpError(409, 'Run already has another result or was not claimed');
  });
  res.status(204).end();
});
