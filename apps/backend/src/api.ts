import { Router } from 'express';
import { z } from 'zod';
import  prisma  from '@repo/db';
import { config } from './config.js';
import { HttpError } from './http.js';
import { requireSession } from './auth.js';
import { listInstallations, listInstallationRepos, requireWritableRepo } from './github.js';

const githubId = z.string().regex(/^[1-9][0-9]{0,19}$/);
const pageInput = z.coerce.number().int().min(1).max(10_000).default(1);
const runListFields = {
  id: true,
  prompt: true,
  status: true,
  progressMessage: true,
  assistantReply: true,
  branchName: true,
  prNumber: true,
  prUrl: true,
  errorMessage: true,
  createdAt: true,
  finishedAt: true,
} as const;
const publicRepoFields = {
  id: true,
  githubRepoId: true,
  owner: true,
  name: true,
} as const;
const chatOwner = (userId: string) => ({ repositoryConnection: { userId } });

export const api = Router();

api.get('/me', async (req, res) => {
  const { userId } = await requireSession(req);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, githubLogin: true },
  });
  if (!user) throw new HttpError(401, 'Sign in with GitHub again');
  res.json(user);
});

api.get('/github/install-url', async (req, res) => {
  await requireSession(req);
  res.json({ url: 'https://github.com/apps/' + config.GITHUB_APP_SLUG + '/installations/new' });
});

api.get('/github/installations', async (req, res) => {
  const { githubToken } = await requireSession(req);
  const page = pageInput.parse(req.query.page);
  const result = await listInstallations(githubToken, page);
  res.json({
    installations: result.installations,
    nextPage: page * 50 < result.total_count ? page + 1 : null,
  });
});

api.get('/github/installations/:installationId/repositories', async (req, res) => {
  const { githubToken } = await requireSession(req);
  const installationId = githubId.parse(req.params.installationId);
  res.json(await listInstallationRepos(githubToken, installationId, pageInput.parse(req.query.page)));
});

api.get('/repositories', async (req, res) => {
  const { userId } = await requireSession(req);
  res.json(await prisma.repositoryConnection.findMany({
    where: { userId },
    select: publicRepoFields,
    orderBy: [{ owner: 'asc' }, { name: 'asc' }],
  }));
});

api.post('/repositories', async (req, res) => {
  const { userId, githubToken } = await requireSession(req);
  const { installationId, githubRepoId } = z.object({
    installationId: githubId,
    githubRepoId: githubId,
  }).parse(req.body);
  const repo = await requireWritableRepo(githubToken, installationId, githubRepoId);
  const verified = { installationId, owner: repo.owner, name: repo.name };
  const connection = await prisma.repositoryConnection.upsert({
    where: { userId_githubRepoId: { userId, githubRepoId } },
    create: { userId, githubRepoId, ...verified },
    update: verified,
    select: publicRepoFields,
  });
  res.json(connection);
});

api.get('/chats', async (req, res) => {
  const { userId } = await requireSession(req);
  const page = pageInput.parse(req.query.page);
  const chats = await prisma.chat.findMany({
    where: chatOwner(userId),
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * 50,
    take: 51,
    include: { repositoryConnection: { select: publicRepoFields } },
  });
  res.json({ chats: chats.slice(0, 50), nextPage: chats.length > 50 ? page + 1 : null });
});

api.post('/chats', async (req, res) => {
  const { userId, githubToken } = await requireSession(req);
  const { repositoryConnectionId } = z.object({
    repositoryConnectionId: z.uuid(),
  }).parse(req.body);
  const connection = await prisma.repositoryConnection.findFirst({
    where: { id: repositoryConnectionId, userId },
  });
  if (!connection) throw new HttpError(404, 'Repository connection not found');

  const repo = await requireWritableRepo(githubToken, connection.installationId, connection.githubRepoId);
  const chat = await prisma.chat.create({
    data: { repositoryConnectionId, baseBranch: repo.defaultBranch },
  });
  res.status(201).json(chat);
});

api.get('/chats/:chatId', async (req, res) => {
  const { userId } = await requireSession(req);
  const chatId = z.uuid().parse(req.params.chatId);
  const page = pageInput.parse(req.query.page);
  const chat = await prisma.chat.findFirst({
    where: { id: chatId, ...chatOwner(userId) },
    include: {
      repositoryConnection: { select: publicRepoFields },
      runs: {
        select: runListFields,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * 30,
        take: 31,
      },
    },
  });
  if (!chat) throw new HttpError(404, 'Chat not found');
  res.json({ ...chat, runs: chat.runs.slice(0, 30).reverse(), nextPage: chat.runs.length > 30 ? page + 1 : null });
});

api.post('/chats/:chatId/runs', async (req, res) => {
  const { userId, githubToken } = await requireSession(req);
  const chatId = z.uuid().parse(req.params.chatId);
  const { prompt, requestId } = z.object({
    prompt: z.string().trim().min(1).max(20_000),
    requestId: z.uuid().optional(),
  }).parse(req.body);
  const chat = await prisma.chat.findFirst({
    where: { id: chatId, ...chatOwner(userId) },
    include: { repositoryConnection: true },
  });
  if (!chat) throw new HttpError(404, 'Chat not found');

  const connection = chat.repositoryConnection;
  const repo = await requireWritableRepo(githubToken, connection.installationId, connection.githubRepoId);
  const run = await prisma.$transaction(async (tx) => {
    // The chat row serializes submissions for this conversation across API processes.
    await tx.$queryRaw`SELECT id FROM "Chat" WHERE id = ${chatId}::uuid FOR UPDATE`;
    if (requestId) {
      const existing = await tx.run.findUnique({ where: { id: requestId } });
      if (existing) {
        if (existing.chatId !== chatId || existing.prompt !== prompt) {
          throw new HttpError(409, 'This request ID is already in use');
        }
        return existing;
      }
    }

    const active = await tx.run.findFirst({
      where: { chatId, status: { in: ['QUEUED', 'RUNNING'] } },
      select: { id: true },
    });
    if (active) throw new HttpError(409, 'This chat already has an active run');

    const refreshed = await tx.repositoryConnection.updateMany({
      where: { id: connection.id, installationId: connection.installationId, userId },
      data: { owner: repo.owner, name: repo.name },
    });
    if (!refreshed.count) throw new HttpError(409, 'Repository connection changed; submit again');

    await tx.chat.update({
      where: { id: chatId },
      data: {
        updatedAt: new Date(),
        ...(chat.title === 'New chat' ? { title: prompt.replace(/\s+/g, ' ').slice(0, 80) } : {}),
      },
    });
    return tx.run.create({ data: { ...(requestId ? { id: requestId } : {}), chatId, prompt } });
  });

  res.status(202).json({ runId: run.id, status: run.status });
});

api.get('/runs/:runId', async (req, res) => {
  const { userId } = await requireSession(req);
  const runId = z.uuid().parse(req.params.runId);
  const run = await prisma.run.findFirst({ where: { id: runId, chat: chatOwner(userId) } });
  if (!run) throw new HttpError(404, 'Run not found');
  res.json(run);
});
