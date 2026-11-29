import { z } from 'zod';
import { config, githubCallback } from './config.js';
import { HttpError } from './http.js';

const githubId = z.number().int().positive().safe().transform(String);
const repository = z.object({
  id: githubId,
  name: z.string(),
  owner: z.object({ login: z.string() }),
  default_branch: z.string(),
  permissions: z.object({ push: z.boolean().optional(), admin: z.boolean().optional() }).optional(),
});

type Repository = z.infer<typeof repository>;

async function github<T>(path: string, token: string, schema: z.ZodType<T>): Promise<T> {
  const response = await fetch('https://api.github.com' + path, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + token,
      'X-GitHub-Api-Version': '2022-11-28',
    },
    signal: AbortSignal.timeout(15_000),
  }).catch(() => { throw new HttpError(502, 'GitHub is unavailable'); });

  if (response.status === 401) throw new HttpError(401, 'Sign in with GitHub again');
  if (response.status === 404) throw new HttpError(404, 'GitHub resource is unavailable');
  if (!response.ok) throw new HttpError(502, 'GitHub could not complete the request');

  const result = schema.safeParse(await response.json());
  if (!result.success) throw new HttpError(502, 'Unexpected GitHub response');
  return result.data;
}

export async function exchangeCode(code: string, verifier: string) {
  const response = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json' },
    body: new URLSearchParams({
      client_id: config.GITHUB_CLIENT_ID,
      client_secret: config.GITHUB_CLIENT_SECRET,
      redirect_uri: githubCallback,
      code,
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => {
    throw new HttpError(502, 'GitHub is unavailable');
  });

  const body = await response.json().catch(() => {
    throw new HttpError(502, 'GitHub returned an unreadable authorization response');
  });

  const result = z.object({
    access_token: z.string().min(1),
    expires_in: z.number().int().positive().optional(),
  }).safeParse(body);

  if (response.ok && result.success) {
    return result.data;
  }

  const errorCode = typeof body?.error === 'string' &&
    /^[a-z_]{1,80}$/.test(body.error)
    ? body.error
    : undefined;

  console.error('GitHub token exchange failed', {
    status: response.status,
    error: errorCode,
    hasAccessToken: typeof body?.access_token === 'string',
    expiresInType: typeof body?.expires_in,
  });

  if (!response.ok) {
    throw new HttpError(502, 'GitHub authorization failed');
  }

  throw new HttpError(401, 'GitHub authorization was denied or expired');
}

export function githubUser(token: string) {
  return github('/user', token, z.object({ id: githubId, login: z.string() }));
}

export function listInstallations(token: string, page: number) {
  return github('/user/installations?per_page=50&page=' + page, token, z.object({
    total_count: z.number(),
    installations: z.array(z.object({
      id: githubId,
      account: z.object({ login: z.string() }),
    })),
  }));
}

export async function listInstallationRepos(token: string, installationId: string, page: number) {
  const path = '/user/installations/' + installationId + '/repositories';
  const result = await github(path + '?per_page=50&page=' + page, token, z.object({
    total_count: z.number(),
    repositories: z.array(repository),
  }));

  return {
    repositories: result.repositories.filter(canWrite).map((repo) => ({
      githubRepoId: repo.id,
      owner: repo.owner.login,
      name: repo.name,
      defaultBranch: repo.default_branch,
    })),
    nextPage: page * 50 < result.total_count ? page + 1 : null,
  };
}

function canWrite(repo: Repository) {
  return repo.permissions?.push === true || repo.permissions?.admin === true;
}

export async function requireWritableRepo(token: string, installationId: string, githubRepoId: string) {
  let page: number | null = 1;
  while (page !== null) {
    const result: Awaited<ReturnType<typeof listInstallationRepos>> =
      await listInstallationRepos(token, installationId, page);
    const repo = result.repositories.find((item) => item.githubRepoId === githubRepoId);
    if (repo) return repo;
    page = result.nextPage;
  }
  throw new HttpError(403, 'Write access to this GitHub repository could not be verified');
}
