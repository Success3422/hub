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

// PWA: offline app shell (see public/sw.js). Production only, so the
// dev server never serves a stale shell.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .catch(() => { /* installability is progressive enhancement */ });
  });
}
