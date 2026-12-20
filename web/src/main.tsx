import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ApiProvider } from './api/context';
import { SessionProvider } from './state/session';
import { ToastProvider } from './state/toast';
import './styles/app.css';
import './styles/extras.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ApiProvider>
      <SessionProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </SessionProvider>
    </ApiProvider>
  </StrictMode>,
);
