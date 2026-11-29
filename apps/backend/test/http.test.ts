import { afterAll, beforeAll, expect, test } from 'bun:test';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

let server: Server;
let origin: string;

beforeAll(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://test:test@127.0.0.1:1/cloud_agent_test?connect_timeout=1',
    BACKEND_ORIGIN: 'http://localhost:4000',
    FRONTEND_ORIGIN: 'http://localhost:5173',
    GITHUB_APP_SLUG: 'test-app',
    GITHUB_CLIENT_ID: 'test-client',
    GITHUB_CLIENT_SECRET: 'test-secret',
    SESSION_KEY_HEX: '0'.repeat(64),
    WORKER_API_KEY: 'test-worker-key'.repeat(3),
  });
  const { app } = await import('../src/app.js');
  await new Promise<void>((resolve, reject) => {
    server = app.listen(0, '127.0.0.1', (error) => error ? reject(error) : resolve());
  });
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
});

afterAll(() => {
  if (server?.listening) return new Promise<void>((resolve) => server.close(() => resolve()));
});

test('liveness works when the database is unavailable', async () => {
  expect((await fetch(origin + '/health')).status).toBe(200);
  expect((await fetch(origin + '/ready')).status).toBe(503);
});

test('OAuth rejects unsolicited callbacks', async () => {
  const start = await fetch(origin + '/api/auth/github', { redirect: 'manual' });
  expect(start.status).toBe(302);
  expect(new URL(start.headers.get('location')!).searchParams.get('state')).toBeTruthy();
  expect(start.headers.get('set-cookie')).toContain('HttpOnly');
  expect((await fetch(origin + '/api/auth/github/callback?code=test&state=invalid')).status).toBe(400);
});

test('worker claims require authorization', async () => {
  expect((await fetch(origin + '/internal/runs/claim', { method: 'POST' })).status).toBe(401);
});

test('mutations reject untrusted origins', async () => {
  const response = await fetch(origin + '/api/auth/logout', {
    method: 'POST',
    headers: { Origin: 'https://untrusted.example' },
  });
  expect(response.status).toBe(403);
});
