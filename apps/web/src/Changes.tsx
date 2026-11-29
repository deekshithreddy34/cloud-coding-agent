import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, FileCode2, GitCompareArrows, X } from 'lucide-react';
import { api } from './api';
import { Failure, Loading } from './ui';

type ChangedFile = { name: string; lines: string[]; added: number; removed: number };

function splitDiff(diff: string): ChangedFile[] {
  const files: ChangedFile[] = [];
  let file: ChangedFile | undefined;
  let inHunk = false;
  for (const line of diff.replace(/\r\n/g, '\n').split('\n')) {
    if (line.startsWith('diff --git ')) {
      const name = line.match(/ b\/(.+)$/)?.[1] ?? line.slice('diff --git '.length);
      file = { name, lines: [], added: 0, removed: 0 };
      files.push(file);
      inHunk = false;
    } else if (!file) {
      if (!line) continue;
      file = { name: 'Patch', lines: [], added: 0, removed: 0 };
      files.push(file);
    }
    if (!inHunk && line.startsWith('+++ b/')) file.name = line.slice(6);
    if (line.startsWith('@@')) inHunk = true;
    if (inHunk && line.startsWith('+')) file.added++;
    if (inHunk && line.startsWith('-')) file.removed++;
    file.lines.push(line);
  }
  return files;
}

export function Changes({ runId, onClose }: { runId: string; onClose: () => void }) {
  const query = useQuery({ queryKey: ['run', runId], queryFn: () => api.run(runId) });
  const files = useMemo(() => splitDiff(query.data?.diff ?? ''), [query.data?.diff]);
  const [fileIndex, setFileIndex] = useState(0);
  const [page, setPage] = useState(0);
  const selected = files[fileIndex] ?? files[0];
  const pageSize = 500;
  const pages = selected ? Math.ceil(selected.lines.length / pageSize) : 0;
  return (
    <aside className="changes" aria-label="Run changes">
      <div className="changes-heading">
        <div><GitCompareArrows size={17} /><h2>Changes</h2></div>
        <button className="icon-button" type="button" aria-label="Close changes" onClick={onClose}><X size={19} /></button>
      </div>
      <div className="changes-body">
        {query.isPending && <Loading>Loading changes</Loading>}
        {query.error && <Failure error={query.error} retry={() => void query.refetch()} />}
        {query.data?.prUrl && <a className="button secondary pr-link" href={query.data.prUrl} target="_blank" rel="noreferrer">View pull request #{query.data.prNumber} <ArrowUpRight size={16} /></a>}
        {query.data && !files.length && <p className="muted">This run did not save a diff.</p>}
        {files.length > 0 && <>
          <div className="files-label">{files.length} {files.length === 1 ? 'file' : 'files'} changed</div>
          <div className="file-list">{files.map((file, index) => (
            <button type="button" key={file.name + index} onClick={() => { setFileIndex(index); setPage(0); }} aria-pressed={selected === file}>
              <FileCode2 size={15} /><span title={file.name}>{file.name}</span>
              <code className="added">+{file.added}</code><code className="removed">−{file.removed}</code>
            </button>
          ))}</div>
          {selected && <div className="patch" aria-label={'Diff for ' + selected.name}>
            <div className="patch-heading">{selected.name}</div>
            <pre><code>{selected.lines.slice(page * pageSize, (page + 1) * pageSize).map((line, index) => {
              const type = line.startsWith('+++ ') || line.startsWith('--- ') ? 'meta'
                : line.startsWith('+') ? 'line-added'
                : line.startsWith('-') ? 'line-removed'
                : line.startsWith('@@') || line.startsWith('diff --git') ? 'meta' : '';
              return <span className={type} key={index}>{line || ' '}{'\n'}</span>;
            })}</code></pre>
            {pages > 1 && <div className="patch-pagination">
              <button type="button" className="text-button" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
              <span>Page {page + 1} of {pages}</span>
              <button type="button" className="text-button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button>
            </div>}
          </div>}
        </>}
      </div>
    </aside>
  );
}
