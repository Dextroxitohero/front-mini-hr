import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { syncThemeWithDocument } from '@/shared/state';
import '@/shared/styles/globals.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('No se encontró el elemento #root en index.html');
}

// Aplica la preferencia de tema guardada (o la del sistema) y la mantiene sincronizada.
syncThemeWithDocument();

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
