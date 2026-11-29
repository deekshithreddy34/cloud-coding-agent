import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUp, ArrowUpRight, BookOpen, GitBranch, GitCompareArrows, LoaderCircle, Menu, Terminal } from 'lucide-react';
import { api, isActive, type ChatPage, type Run } from './api';
import { Changes } from './Changes';
import { Failure, Loading } from './ui';

const examples = [
  { label: 'Improve the README', prompt: 'Improve the README with clear setup instructions.' },
  { label: 'Add a test', prompt: 'Find an important behavior that lacks a test and add focused coverage.' },
];

export function ChatWorkspace({ chatId, openNavigation }: { chatId: string; openNavigation: () => void }) {
  const historyKey = ['chat', chatId] as const;
  const cache = useQueryClient();
  const [prompt, setPrompt] = useState('');
  const [changesRun, setChangesRun] = useState<string | null>(null);
  const [retainedRuns, setRetainedRuns] = useState<Run[]>([]);
  const [olderPage, setOlderPage] = useState<number | null>();
  const scroll = useRef<HTMLDivElement>(null);
  const prepend = useRef<{ height: number; top: number } | null>(null);
  const request = useRef<{ prompt: string; id: string } | null>(null);

  const chat = useQuery({
    queryKey: historyKey,
    queryFn: () => api.chat(chatId),
    refetchInterval: (query) => {
      if (query.state.data?.runs.some(isActive)) return 1800;
      return false;
    },
  });

  useEffect(() => {
    const current = chat.data?.runs;
    if (current) setRetainedRuns((stored) => mergeRuns(stored, current));
  }, [chat.data]);

  const runs = mergeRuns(retainedRuns, chat.data?.runs ?? []);
  const currentRun = runs.at(-1);
  const active = Boolean(currentRun && isActive(currentRun));
  const latestStatus = currentRun?.status;
  const latestRunId = currentRun?.id;
  const page = olderPage === undefined ? chat.data?.nextPage : olderPage;

  const older = useMutation({
    mutationFn: (pageNumber: number) => api.chat(chatId, pageNumber),
    onSuccess: (data) => {
      if (scroll.current) prepend.current = { height: scroll.current.scrollHeight, top: scroll.current.scrollTop };
      setRetainedRuns((current) => mergeRuns(data.runs, current));
      setOlderPage(data.nextPage);
    },
  });

  const send = useMutation({
    mutationFn: (submission: { prompt: string; id: string }) => api.send(chatId, submission.prompt, submission.id),
    onSuccess: async ({ runId, status }, submission) => {
      request.current = null;
      setPrompt((value) => value.trim() === submission.prompt ? '' : value);
      cache.setQueryData<ChatPage>(historyKey, (previous) => {
        if (!previous || previous.runs.some((run) => run.id === runId)) return previous;
        return { ...previous, runs: [...previous.runs, {
          id: runId, prompt: submission.prompt, status,
          assistantReply: null, progressMessage: null, branchName: null,
          prNumber: null, prUrl: null, errorMessage: null,
          createdAt: new Date().toISOString(), finishedAt: null,
        }] };
      });
      await Promise.all([
        cache.invalidateQueries({ queryKey: historyKey }),
        cache.invalidateQueries({ queryKey: ['chats'] }),
      ]);
    },
    onError: () => { void cache.invalidateQueries({ queryKey: historyKey }); },
  });

  useEffect(() => {
    if (latestStatus === 'COMPLETED' || latestStatus === 'FAILED') {
      void cache.invalidateQueries({ queryKey: ['chats'] });
    }
  }, [cache, latestRunId, latestStatus]);

  useLayoutEffect(() => {
    if (scroll.current && prepend.current) {
      scroll.current.scrollTop = prepend.current.top + scroll.current.scrollHeight - prepend.current.height;
      prepend.current = null;
    }
  }, [retainedRuns, olderPage]);

  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [latestRunId, latestStatus]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const text = prompt.trim();
    if (!text || active || send.isPending) return;
    if (request.current?.prompt !== text) request.current = { prompt: text, id: crypto.randomUUID() };
    send.mutate(request.current);
  }

  const repo = chat.data?.repositoryConnection;
  return (
    <>
      <header className="toolbar">
        <button className="icon-button mobile-only" type="button" aria-label="Open navigation" onClick={openNavigation}><Menu size={20} /></button>
        <div className="toolbar-repo"><BookOpen size={17} /><span className="toolbar-title">{repo ? repo.owner + '/' + repo.name : 'Repository chat'}</span></div>
        {chat.data?.baseBranch && <span className="branch"><GitBranch size={14} />{chat.data.baseBranch}</span>}
      </header>
      <div className={changesRun ? 'chat-layout with-changes' : 'chat-layout'}>
        <main className="chat-column">
          <div className="transcript" ref={scroll}>
            <div className="transcript-inner">
              {chat.isPending && <Loading>Loading conversation</Loading>}
              {chat.error && <Failure error={chat.error} retry={() => void chat.refetch()} />}
              {chat.data && !runs.length && (
                <div className="chat-empty">
                  <span className="welcome-icon"><Terminal size={26} strokeWidth={1.6} /></span>
                  <h1>What should the agent change?</h1>
                  <p>Describe a task for this repository to start the conversation.</p>
                  <div className="examples">{examples.map((item) => (
                    <button type="button" key={item.label} onClick={() => setPrompt(item.prompt)}>{item.label}<ArrowUpRight size={15} /></button>
                  ))}</div>
                </div>
              )}
              {page && <button className="text-button older" type="button" disabled={older.isPending} onClick={() => older.mutate(page)}>
                {older.isPending ? 'Loading earlier messages…' : 'Load earlier messages'}
              </button>}
              {older.error && <Failure error={older.error} />}
              {runs.map((run) => <Turn key={run.id} run={run} inspect={() => setChangesRun(run.id)} />)}
            </div>
          </div>
          {chat.data && <div className="composer-area">
            {send.error && <Failure error={send.error} />}
            <form className="composer" onSubmit={submit}>
              <textarea aria-label="Prompt" rows={2} maxLength={20_000} placeholder={runs.length ? 'Ask a follow-up…' : 'Describe the change you want…'} value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <div className="composer-actions">
                <span>{active ? 'Agent is working. You can draft your next prompt.' : 'Shift + Enter for a new line'}</span>
                <button className="send" type="submit" aria-label="Send prompt" disabled={!prompt.trim() || active || send.isPending}>
                  {send.isPending ? <LoaderCircle size={19} className="spin" /> : <ArrowUp size={21} />}
                </button>
              </div>
            </form>
          </div>}
        </main>
        {changesRun && <Changes key={changesRun} runId={changesRun} onClose={() => setChangesRun(null)} />}
      </div>
    </>
  );
}

function mergeRuns(older: Run[], newer: Run[]) {
  return [...new Map([...older, ...newer].map((run) => [run.id, run])).values()]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

function Turn({ run, inspect }: { run: Run; inspect: () => void }) {
  const active = isActive(run);
  return (
    <article className="turn">
      <div className="user-message"><div className="user-bubble">{run.prompt}</div></div>
      <div className="agent-message">
        <span className="agent-icon"><Terminal size={17} /></span>
        <div className="agent-body">
          <div className="agent-label">Coding agent</div>
          {active && <Loading>{run.progressMessage ?? (run.status === 'QUEUED' ? 'Queued for the worker' : 'Working on your request')}</Loading>}
          {run.assistantReply && <div className="markdown"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]}>{run.assistantReply}</ReactMarkdown></div>}
          {!active && !run.assistantReply && !run.errorMessage && <p className="muted">{run.status === 'FAILED' ? 'This run failed.' : 'Run completed.'}</p>}
          {run.errorMessage && <Failure error={new Error(run.errorMessage)} />}
          {!active && <div className="turn-actions">
            <button className="button secondary" type="button" onClick={inspect}><GitCompareArrows size={16} /> View changes</button>
            {run.prUrl && <a className="button secondary" href={run.prUrl} target="_blank" rel="noreferrer">Pull request #{run.prNumber}<ArrowUpRight size={14} /></a>}
          </div>}
        </div>
      </div>
    </article>
  );
}
