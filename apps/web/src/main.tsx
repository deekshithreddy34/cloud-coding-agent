import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { ApiError } from './api';
import './styles.css';

const client = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (attempt, error) => attempt < 1 && (!(error instanceof ApiError) || error.status >= 500),
      staleTime: 5000,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter><App /></BrowserRouter>
  </QueryClientProvider>,
);
