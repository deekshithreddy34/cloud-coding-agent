import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';

const database = process.env.TEST_DATABASE_URL;
const url = database ? new URL(database) : undefined;
if (!url || !['127.0.0.1', 'localhost'].includes(url.hostname) || url.pathname !== '/cloud_agent_test') {
  throw new Error('TEST_DATABASE_URL must point to the disposable local cloud_agent_test database');
}

const workerKey = 'test-worker-key'.repeat(3);
let server: Server;
let origin: string;
let prisma: typeof import('@repo/db').default;

beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: database,
    BACKEND_ORIGIN: 'http://localhost:4000',
    FRONTEND_ORIGIN: 'http://localhost:5173',
    GITHUB_APP_SLUG: 'test-app',
    GITHUB_CLIENT_ID: 'test-client',
    GITHUB_CLIENT_SECRET: 'test-secret',
    SESSION_KEY_HEX: '0'.repeat(64),
    WORKER_API_KEY: workerKey,
  });
  prisma = (await import('@repo/db')).default;
  const { app } = await import('../src/app.js');
  await new Promise<void>((resolve, reject) => {
    server = app.listen(0, '127.0.0.1', (error) => error ? reject(error) : resolve());
  });
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
});

afterAll(async () => {
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma?.$disconnect();
});

test('only one worker claims the queued run', async () => {
  expect((await fetch(origin + '/ready')).status).toBe(200);
  expect(await prisma.run.count()).toBe(0);
  const user = await prisma.user.create({
    data: { githubUserId: randomUUID(), githubLogin: 'test-user' },
  });
  const repo = await prisma.repositoryConnection.create({
    data: { userId: user.id, githubRepoId: '1', installationId: '1', owner: 'test', name: 'repo' },
  });
  const chat = await prisma.chat.create({
    data: { repositoryConnectionId: repo.id, baseBranch: 'main' },
  });
  const run = await prisma.run.create({ data: { chatId: chat.id, prompt: 'Test claim' } });
  try {
    const claim = () => fetch(origin + '/internal/runs/claim', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + workerKey },
    });
    const responses = await Promise.all([claim(), claim()]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 204]);
    expect(await responses.find((response) => response.status === 200)!.json())
      .toMatchObject({ runId: run.id, chatId: chat.id });
    expect((await prisma.run.findUniqueOrThrow({ where: { id: run.id } })).status).toBe('RUNNING');
  } finally {
    await prisma.run.delete({ where: { id: run.id } });
    await prisma.chat.delete({ where: { id: chat.id } });
    await prisma.repositoryConnection.delete({ where: { id: repo.id } });
    await prisma.user.delete({ where: { id: user.id } });
  }
});
