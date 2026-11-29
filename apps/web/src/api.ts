const apiOrigin = import.meta.env.VITE_API_ORIGIN?.replace(/\/$/, '') ?? 'http://localhost:4000';

export type User = { id: string; githubLogin: string };
export type Repo = { id: string; githubRepoId: string; owner: string; name: string };
export type InstallRepo = Omit<Repo, 'id'> & { defaultBranch: string };
export type Installation = { id: string; account: { login: string } };
export type RunStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
export type Run = {
  id: string;
  prompt: string;
  status: RunStatus;
  assistantReply: string | null;
  progressMessage: string | null;
  branchName: string | null;
  prNumber: number | null;
  prUrl: string | null;
  errorMessage: string | null;
  createdAt: string;
  finishedAt: string | null;
};
export type RunDetail = Run & { diff: string | null; startCommitSha: string | null };
export type Chat = {
  id: string;
  title: string;
  baseBranch: string;
  repositoryConnectionId: string;
  repositoryConnection: Repo;
  updatedAt: string;
};
export type ChatPage = Chat & { runs: Run[]; nextPage: number | null };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(apiOrigin + '/api' + path, {
    ...init,
    credentials: 'include',
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (!response.ok) {
    const body: { error?: string } = await response.json().catch(() => ({}));
    throw new ApiError(response.status, body.error ?? 'The backend could not complete this request.');
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const api = {
  loginUrl: apiOrigin + '/api/auth/github',
  me: () => request<User>('/me'),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  installUrl: () => request<{ url: string }>('/github/install-url'),
  installations: (page: number) =>
    request<{ installations: Installation[]; nextPage: number | null }>('/github/installations?page=' + page),
  availableRepos: (id: string, page: number) =>
    request<{ repositories: InstallRepo[]; nextPage: number | null }>(
      '/github/installations/' + encodeURIComponent(id) + '/repositories?page=' + page,
    ),
  repos: () => request<Repo[]>('/repositories'),
  connectRepo: (installationId: string, githubRepoId: string) =>
    request<Repo>('/repositories', { method: 'POST', body: JSON.stringify({ installationId, githubRepoId }) }),
  chats: (page: number) => request<{ chats: Chat[]; nextPage: number | null }>('/chats?page=' + page),
  chat: (id: string, page = 1) => request<ChatPage>('/chats/' + encodeURIComponent(id) + '?page=' + page),
  createChat: (repositoryConnectionId: string) =>
    request<Pick<Chat, 'id'>>('/chats', { method: 'POST', body: JSON.stringify({ repositoryConnectionId }) }),
  send: (chatId: string, prompt: string, requestId: string) =>
    request<{ runId: string; status: RunStatus }>('/chats/' + encodeURIComponent(chatId) + '/runs', {
      method: 'POST',
      body: JSON.stringify({ prompt, requestId }),
    }),
  run: (id: string) => request<RunDetail>('/runs/' + encodeURIComponent(id)),
};

export const isActive = (run: Run) => run.status === 'QUEUED' || run.status === 'RUNNING';
