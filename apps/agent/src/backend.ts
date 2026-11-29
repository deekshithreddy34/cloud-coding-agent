import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';

const githubId = z.string().regex(/^[1-9]\d*$/);
const jobSchema = z.object({
  runId: z.uuid(),
  chatId: z.uuid(),
  prompt: z.string().min(1),
  baseBranch: z.string().min(1).max(255),
  repository: z.object({
    githubRepoId: githubId,
    installationId: githubId,
    owner: z.string().regex(/^[a-z0-9-]+$/i),
    name: z.string().regex(/^[a-z0-9_.-]+$/i),
  }),
  history: z.array(z.object({
    prompt: z.string(),
    assistantReply: z.string().nullable(),
    status: z.enum(['COMPLETED', 'FAILED']),
    errorMessage: z.string().nullable(),
  })),
  previousPullRequest: z.object({
    prNumber: z.number().int().positive(),
    branchName: z.string().min(1).max(255),
  }).nullable(),
});

export type Job = z.infer<typeof jobSchema>;
export type Outcome = {
  status: 'COMPLETED' | 'FAILED';
  assistantReply?: string;
  errorMessage?: string;
  diff?: string;
  startCommitSha?: string;
  branchName?: string;
  prNumber?: number;
  prUrl?: string;
};

class WorkerApiError extends Error {
  constructor(readonly status: number, method: string, path: string) {
    super(`Worker API ${method} ${path} returned HTTP ${status}`);
  }
}

export function createBackend(origin: string, key: string) {
  async function request(method: string, path: string, data?: unknown) {
    const response = await fetch(origin + '/internal/runs' + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + key,
        ...(data ? { 'Content-Type': 'application/json' } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(15_000),
      redirect: 'error',
    });
    if (!response.ok) throw new WorkerApiError(response.status, method, path);
    return response;
  }

  return {
    async claim() {
      const response = await request('POST', '/claim');
      return response.status === 204 ? null : jobSchema.parse(await response.json());
    },
    async progress(runId: string, progressMessage: string) {
      await request('PATCH', '/' + runId + '/progress', { progressMessage });
    },
    async result(runId: string, result: Outcome) {
      // Identical PUT requests are safe to resend if Express lost the response.
      for (let attempt = 0; ; attempt++) {
        try {
          await request('PUT', '/' + runId + '/result', result);
          return;
        } catch (error) {
          const retryable = !(error instanceof WorkerApiError) || error.status >= 500 || error.status === 429;
          if (!retryable || attempt === 5) throw error;
          await delay(1000 * 2 ** attempt);
        }
      }
    },
  };
}

export function isWorkerAuthError(error: unknown) {
  return error instanceof WorkerApiError && (error.status === 401 || error.status === 403);
}
