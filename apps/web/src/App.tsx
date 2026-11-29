import { useEffect, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, BookOpen, Github, LogOut, Menu, MessageSquare, Plus, X } from 'lucide-react';
import { Navigate, NavLink, Route, Routes, useParams } from 'react-router-dom';
import { api, ApiError, type User } from './api';
import { ChatWorkspace } from './ChatWorkspace';
import { RepositoryPicker, returningFromInstall } from './RepositoryPicker';
import { Brand, Failure, Loading } from './ui';

export function App() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  if (me.isPending) return <div className="centered"><Brand /><Loading>Checking your session</Loading></div>;
  if (me.error instanceof ApiError && me.error.status === 401) {
    return (
      <main className="sign-in">
        <div className="signin-panel">
          <Brand />
          <h1>Work on your GitHub repositories.</h1>
          <p>Open a chat, give the agent a task, and review its changes before merging.</p>
          <a className="button primary" href={api.loginUrl}><Github size={19} /> Continue with GitHub <ArrowRight size={17} /></a>
        </div>
      </main>
    );
  }
  if (me.error || !me.data) return <div className="centered"><Brand /><Failure error={me.error ?? new Error('No session received.')} retry={() => void me.refetch()} /></div>;
  return <Workspace user={me.data} />;
}

function Workspace({ user }: { user: User }) {
  const [picker, setPicker] = useState<'connected' | 'github' | null>(
    () => sessionStorage.getItem(returningFromInstall) ? 'github' : null,
  );
  const [mobileMenu, setMobileMenu] = useState(false);
  const cache = useQueryClient();
  useEffect(() => { sessionStorage.removeItem(returningFromInstall); }, []);
  const chats = useInfiniteQuery({
    queryKey: ['chats'],
    queryFn: ({ pageParam }) => api.chats(pageParam),
    initialPageParam: 1,
    getNextPageParam: (page) => page.nextPage ?? undefined,
  });
  const recent = [...new Map(chats.data?.pages.flatMap((page) => page.chats).map((chat) => [chat.id, chat])).values()];
  const logout = useMutation({
    mutationFn: api.logout,
    onSuccess: () => {
      cache.clear();
      cache.setQueryData(['me'], null);
      window.location.replace('/');
    },
  });

  function openPicker() {
    setMobileMenu(false);
    setPicker('connected');
  }

  return (
    <div className="shell">
      {mobileMenu && <button className="sidebar-backdrop" type="button" aria-label="Close navigation" onClick={() => setMobileMenu(false)} />}
      <aside className={mobileMenu ? 'sidebar is-open' : 'sidebar'}>
        <div className="sidebar-head">
          <NavLink to="/" className="home-link" onClick={() => setMobileMenu(false)}><Brand /></NavLink>
          <button type="button" className="icon-button mobile-only" aria-label="Close navigation" onClick={() => setMobileMenu(false)}><X size={18} /></button>
        </div>
        <button type="button" className="new-chat" onClick={openPicker}><Plus size={18} /> New chat</button>
        <nav className="chat-nav" aria-label="Chats">
          <div className="nav-label">Recent chats</div>
          {chats.isPending && <Loading>Loading chats</Loading>}
          {chats.error && <Failure error={chats.error} retry={() => void chats.refetch()} />}
          {recent.map((chat) => (
            <NavLink to={'/chats/' + chat.id} key={chat.id} onClick={() => setMobileMenu(false)}>
              <MessageSquare size={15} />
              <span>{chat.title}<small>{chat.repositoryConnection.owner}/{chat.repositoryConnection.name}</small></span>
            </NavLink>
          ))}
          {!!chats.data && recent.length === 0 && <p className="nav-empty">Your chats will appear here.</p>}
          {chats.hasNextPage && <button className="text-button" type="button" disabled={chats.isFetchingNextPage} onClick={() => void chats.fetchNextPage()}>Load more chats</button>}
        </nav>
        <div className="sidebar-account">
          {logout.error && <Failure error={logout.error} />}
          <div className="account-row">
            <span className="avatar"><Github size={16} /></span>
            <span className="account-name" title={user.githubLogin}>{user.githubLogin}</span>
            <button type="button" className="icon-button" aria-label="Sign out" disabled={logout.isPending} onClick={() => logout.mutate()}><LogOut size={16} /></button>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <Routes>
          <Route path="/" element={
            <>
              <header className="toolbar">
                <button className="icon-button mobile-only" type="button" aria-label="Open navigation" onClick={() => setMobileMenu(true)}><Menu size={20} /></button>
                <span className="toolbar-title">Workspace</span>
              </header>
              <main className="welcome">
                <div className="welcome-card">
                  <span className="welcome-icon"><BookOpen size={26} strokeWidth={1.6} /></span>
                  <h1>Start a repository chat</h1>
                  <p>Choose a GitHub repository, then tell the agent what you want to change.</p>
                  <button className="button primary" type="button" onClick={openPicker}>Choose repository <ArrowRight size={17} /></button>
                </div>
              </main>
            </>
          } />
          <Route path="/chats/:chatId" element={<ChatRoute openNavigation={() => setMobileMenu(true)} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
      {picker && <RepositoryPicker githubFirst={picker === 'github'} onClose={() => setPicker(null)} />}
    </div>
  );
}

function ChatRoute({ openNavigation }: { openNavigation: () => void }) {
  const { chatId } = useParams();
  return chatId ? <ChatWorkspace key={chatId} chatId={chatId} openNavigation={openNavigation} /> : <Navigate to="/" replace />;
}
