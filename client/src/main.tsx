import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { MotionConfig } from 'motion/react';
import App from './App';
import { ConfirmHost } from './components/ui';
import { registerServiceWorker } from './lib/push';
import { installErrorReporting } from './lib/errors';
import { ErrorBoundary } from './components/ErrorBoundary';
import './styles.css';

installErrorReporting();
registerServiceWorker();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, refetchOnWindowFocus: true, retry: 1 },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <MotionConfig reducedMotion="user">
          <ErrorBoundary>
            <App />
          </ErrorBoundary>
          <ConfirmHost />
          <Toaster
            theme="dark"
            // On phones the bottom of the screen holds the tab bar and dice button.
            position={window.matchMedia('(max-width: 639px)').matches ? 'top-center' : 'bottom-center'}
            toastOptions={{ style: { background: '#171b24', border: '1px solid rgba(255,255,255,0.1)', color: '#e9ebf0' } }}
          />
        </MotionConfig>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
