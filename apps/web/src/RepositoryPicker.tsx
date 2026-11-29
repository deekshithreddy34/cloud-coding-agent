import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, BookOpen, ChevronRight, Github, Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api, type Repo } from './api';
import { Dialog, Failure, Loading } from './ui';

export const returningFromInstall = 'agent-workspace:github-install';

export function RepositoryPicker({ githubFirst, onClose }: { githubFirst: boolean; onClose: () => void }) {
  const [showGitHub, setShowGitHub] = useState(githubFirst);
  const [installationId, setInstallationId] = useState('');
  const navigate = useNavigate();
  const cache = useQueryClient();
  const connected = useQuery({ queryKey: ['repos'], queryFn: api.repos });
  const installations = useInfiniteQuery({
    queryKey: ['installations'],
    queryFn: ({ pageParam }) => api.installations(pageParam),
    initialPageParam: 1,
    getNextPageParam: (page) => page.nextPage ?? undefined,
    enabled: showGitHub,
  });
  const accounts = installations.data?.pages.flatMap((page) => page.installations) ?? [];
  const selected = installationId || accounts[0]?.id || '';
  const available = useInfiniteQuery({
    queryKey: ['installRepos', selected],
    queryFn: ({ pageParam }) => api.availableRepos(selected, pageParam),
    initialPageParam: 1,
    getNextPageParam: (page) => page.nextPage ?? undefined,
    enabled: showGitHub && Boolean(selected),
  });
  const install = useMutation({
    mutationFn: api.installUrl,
    onSuccess: ({ url }) => {
      sessionStorage.setItem(returningFromInstall, '1');
      window.location.assign(url);
    },
  });
  const start = useMutation({
    mutationFn: async (repo: Repo | { githubRepoId: string }) => {
      const connection = 'id' in repo ? repo : await api.connectRepo(selected, repo.githubRepoId);
      void cache.invalidateQueries({ queryKey: ['repos'] });
      return api.createChat(connection.id);
    },
    onSuccess: ({ id }) => {
      void cache.invalidateQueries({ queryKey: ['chats'] });
      onClose();
      navigate('/chats/' + id);
    },
  });

  return (
    <Dialog title="Choose a repository" onClose={onClose}>
      <div className="dialog-tabs" aria-label="Repository sources">
        <button type="button" aria-pressed={!showGitHub} onClick={() => setShowGitHub(false)}>Connected</button>
        <button type="button" aria-pressed={showGitHub} onClick={() => setShowGitHub(true)}><Github size={15} /> GitHub</button>
      </div>
      <div className="dialog-body">
        {!showGitHub && <>
          {connected.isPending && <Loading>Loading repositories</Loading>}
          {connected.error && <Failure error={connected.error} retry={() => void connected.refetch()} />}
          {connected.data?.length === 0 && <div className="picker-empty">Connect a GitHub repository to start a chat.</div>}
          <div className="repo-list">{connected.data?.map((repo) => (
            <button className="repo-option" type="button" key={repo.id} disabled={start.isPending} onClick={() => start.mutate(repo)}>
              <BookOpen size={17} /><span>{repo.owner}/<strong>{repo.name}</strong></span><ChevronRight size={16} />
            </button>
          ))}</div>
          <button type="button" className="button secondary wide" onClick={() => setShowGitHub(true)}><Plus size={16} /> Connect from GitHub</button>
        </>}
        {showGitHub && <>
          {installations.isPending && <Loading>Loading GitHub accounts</Loading>}
          {installations.error && <Failure error={installations.error} retry={() => void installations.refetch()} />}
          {accounts.length > 0 && (
            <label className="account-select">GitHub account
              <select value={selected} onChange={(event) => setInstallationId(event.target.value)} disabled={start.isPending}>
                {accounts.map((account) => <option key={account.id} value={account.id}>{account.account.login}</option>)}
              </select>
            </label>
          )}
          {installations.hasNextPage && <button className="text-button" type="button" disabled={installations.isFetchingNextPage} onClick={() => void installations.fetchNextPage()}>Load more accounts</button>}
          {selected && available.isPending && <Loading>Loading writable repositories</Loading>}
          {available.error && <Failure error={available.error} retry={() => void available.refetch()} />}
          {available.data?.pages.every((page) => page.repositories.length === 0) && <p className="picker-empty">No writable repositories on this page. Check the app installation or load the next page.</p>}
          {installations.isSuccess && !accounts.length && <p className="picker-empty">Install the GitHub App on the account that owns your repository.</p>}
          <div className="repo-list">{available.data?.pages.flatMap((page) => page.repositories).map((repo) => (
            <button type="button" className="repo-option" key={repo.githubRepoId} disabled={start.isPending} onClick={() => start.mutate(repo)}>
              <BookOpen size={17} /><span>{repo.owner}/<strong>{repo.name}</strong></span><ChevronRight size={16} />
            </button>
          ))}</div>
          {available.hasNextPage && <button className="text-button" type="button" disabled={available.isFetchingNextPage} onClick={() => void available.fetchNextPage()}>Load more repositories</button>}
          <button type="button" className="button secondary wide" disabled={install.isPending} onClick={() => install.mutate()}>
            <Github size={17} /> {accounts.length ? 'Manage GitHub access' : 'Install GitHub App'} <ArrowUpRight size={15} />
          </button>
          {install.error && <Failure error={install.error} />}
        </>}
        {start.isPending && <Loading>Opening your chat</Loading>}
        {start.error && <Failure error={start.error} />}
      </div>
    </Dialog>
  );
}
