import { expect, test } from '@playwright/test';
import type { Chat, Run } from '../src/api';

const repo = { id: 'repo-1', githubRepoId: '1', owner: 'example', name: 'demo' };
const chat: Chat = {
  id: 'chat-1', title: 'Demo chat', baseBranch: 'main', repositoryConnectionId: repo.id,
  repositoryConnection: repo, updatedAt: '2026-01-01T00:00:00Z',
};
const prompt = 'Improve the README';

for (const shouldFail of [false, true]) {
  test(shouldFail ? 'shows submission errors and safely retries' : 'opens a repo and follows a run to completion', async ({ page }) => {
    const submissions: Array<{ prompt: string; requestId: string }> = [];
    let run: Run | undefined;
    let reads = 0;
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      switch (path) {
        case '/api/me':
          return route.fulfill({ json: { id: 'user-1', githubLogin: 'test-user' } });
        case '/api/repositories':
          return route.fulfill({ json: [repo] });
        case '/api/chats':
          if (request.method() === 'POST') {
            expect(request.postDataJSON()).toEqual({ repositoryConnectionId: repo.id });
            return route.fulfill({ status: 201, json: { id: chat.id } });
          }
          return route.fulfill({ json: { chats: [], nextPage: null } });
        case '/api/chats/chat-1':
          if (run && ++reads > 1) {
            run = { ...run, status: 'COMPLETED', progressMessage: null, assistantReply: 'Updated the README.' };
          }
          return route.fulfill({ json: { ...chat, runs: run ? [run] : [], nextPage: null } });
        case '/api/chats/chat-1/runs':
          submissions.push(request.postDataJSON());
          if (shouldFail && submissions.length === 1) {
            return route.fulfill({ status: 503, json: { error: 'The worker is temporarily unavailable.' } });
          }
          run = {
            id: 'run-1', prompt, status: 'RUNNING', assistantReply: null, progressMessage: 'Working on README',
            branchName: null, prNumber: null, prUrl: null, errorMessage: null,
            createdAt: '2026-01-01T00:00:00Z', finishedAt: null,
          };
          return route.fulfill({ status: 201, json: { runId: run.id, status: run.status } });
        default:
          return route.abort();
      }
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Choose repository' }).click();
    await page.getByRole('button', { name: 'example/demo' }).click();
    const input = page.getByRole('textbox', { name: 'Prompt' });
    const send = page.getByRole('button', { name: 'Send prompt' });
    await expect(send).toBeDisabled();
    await input.fill(prompt);
    await send.click();
    if (shouldFail) {
      await expect(page.getByText('The worker is temporarily unavailable.')).toBeVisible();
      await expect(input).toHaveValue(prompt);
      await send.click();
    }
    await expect(page.getByText('Working on README')).toBeVisible();
    await expect(page.getByText('Updated the README.')).toBeVisible();
    await expect(input).toHaveValue('');
    expect(submissions).toHaveLength(shouldFail ? 2 : 1);
    expect(submissions[0]).toMatchObject({ prompt, requestId: expect.any(String) });
    if (shouldFail) expect(submissions[1]).toEqual(submissions[0]);
  });
}
