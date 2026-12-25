import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { SpotiFreeProvider } from './state/store';
import './styles/encore.css';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Service worker registration skipped if running on unsupported scheme
    });
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SpotiFreeProvider>
      <App />
    </SpotiFreeProvider>
  </React.StrictMode>,
);
