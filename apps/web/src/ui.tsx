import { useEffect, useRef, type ReactNode } from 'react';
import { AlertCircle, ArrowUpRight, LoaderCircle, Terminal, X } from 'lucide-react';
import { api, ApiError } from './api';

export function Brand() {
  return <span className="brand"><span className="brand-icon"><Terminal size={17} /></span>Agent Workspace</span>;
}

export function Loading({ children }: { children: ReactNode }) {
  return <div className="loading" role="status"><LoaderCircle size={16} className="spin" />{children}</div>;
}

export function Failure({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <div className="failure" role="alert">
      <AlertCircle size={17} />
      <div>
        <span>{error.message}</span>
        {error instanceof ApiError && error.status === 401
          ? <a href={api.loginUrl}>Sign in again <ArrowUpRight size={13} /></a>
          : retry && <button type="button" className="text-button" onClick={retry}>Try again</button>}
      </div>
    </div>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog ref={dialog} className="dialog" aria-label={title} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <div className="dialog-header">
        <h2>{title}</h2>
        <button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={19} /></button>
      </div>
      {children}
    </dialog>
  );
}
