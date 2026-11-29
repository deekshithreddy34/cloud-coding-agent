import { createPrivateKey, sign, type KeyObject } from 'node:crypto';
import type { Job } from './backend.js';

const GITHUB_API = 'https://api.github.com';
type Repository = Job['repository'];

class GitHubError extends Error {
  constructor(readonly status: number, method: string, path: string) {
    super(`GitHub ${method} ${path} returned HTTP ${status}`);
  }
}

function encode(value: object) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function createAppJwt(appId: string, key: KeyObject) {
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'RS256', typ: 'JWT' });
  const payload = encode({ iat: now - 60, exp: now + 9 * 60, iss: appId });
  const signature = sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), key);
  return `${header}.${payload}.${signature.toString('base64url')}`;
}

async function request<T>(path: string, token: string, method = 'GET', body?: object): Promise<T> {
  const response = await fetch(GITHUB_API + path, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
    redirect: 'error',
  });
  if (!response.ok) throw new GitHubError(response.status, method, path);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const repoPath = (repo: Repository) => '/repos/' + encodeURIComponent(repo.owner) + '/' + encodeURIComponent(repo.name);

export type PullRequest = {
  number: number;
  html_url: string;
  state: 'open' | 'closed';
  head: { ref: string; repo: { id: number } | null };
  base: { ref: string };
};

export function createGitHub(appId: string, privateKey: string) {
  const key = createPrivateKey(privateKey);

  return {
    async createInstallationToken(repo: Repository, access: 'read' | 'write') {
      const id = Number(repo.githubRepoId);
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid GitHub repository ID');
      const result = await request<{ token: string }>(
        '/app/installations/' + repo.installationId + '/access_tokens',
        createAppJwt(appId, key),
        'POST',
        {
          repository_ids: [id],
          permissions: access === 'write' ? { contents: 'write', pull_requests: 'write' }
            : { contents: 'read', pull_requests: 'read' },
        },
      );
      return result.token;
    },
    revokeInstallationToken: (token: string) => request<void>('/installation/token', token, 'DELETE'),
    async getAppBotIdentity(token: string) {
      const app = await request<{ slug: string }>('/app', createAppJwt(appId, key));
      const login = app.slug + '[bot]';
      const user = await request<{ id: number }>('/users/' + encodeURIComponent(login), token);
      return { name: login, email: `${user.id}+${login}@users.noreply.github.com` };
    },
    async getRepository(repo: Repository, token: string) {
      const data = await request<{ id: number; default_branch: string }>(repoPath(repo), token);
      if (String(data.id) !== repo.githubRepoId) throw new Error('Repository ID no longer matches the saved connection');
      return data;
    },
    async getPullRequest(repo: Repository, token: string, number: number) {
      try {
        return await request<PullRequest>(repoPath(repo) + '/pulls/' + number, token);
      } catch (error) {
        if (error instanceof GitHubError && error.status === 404) return null;
        throw error;
      }
    },
    createPullRequest(repo: Repository, token: string, branch: string, base: string, title: string, body: string) {
      return request<PullRequest>(repoPath(repo) + '/pulls', token, 'POST', { head: branch, base, title, body });
    },
  };
}
