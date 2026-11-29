import { afterEach, expect, mock, test } from 'bun:test';
import { createBackend, isWorkerAuthError } from '../src/backend.js';

const realFetch = globalThis.fetch;
const client = createBackend('https://backend.example', 'test-key');

afterEach(() => {
  globalThis.fetch = realFetch;
});

test('an empty claim returns null and uses bearer authorization', async () => {
  const fetch = mock(async () => new Response(null, { status: 204 }));
  globalThis.fetch = fetch as unknown as typeof globalThis.fetch;
  expect(await client.claim()).toBeNull();
  expect(fetch).toHaveBeenCalledWith('https://backend.example/internal/runs/claim',
    expect.objectContaining({ method: 'POST', headers: { Authorization: 'Bearer test-key' } }),
  );
});

test('an unauthorized claim fails with a classified error', async () => {
  globalThis.fetch = mock(async () => new Response(null, { status: 401 })) as unknown as typeof globalThis.fetch;
  expect(isWorkerAuthError(await client.claim().catch((error) => error))).toBe(true);
});

test('invalid jobs fail validation', async () => {
  globalThis.fetch = mock(async () => Response.json({ runId: 'invalid' })) as unknown as typeof globalThis.fetch;
  await expect(client.claim()).rejects.toThrow();
});
