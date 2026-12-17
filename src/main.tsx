import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { applyTheme, resolveTheme, systemPrefersDark } from '@/shared/ui/theme';
import '@/shared/styles/globals.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('No se encontró el elemento #root en index.html');
}

// Tema inicial según el sistema; la preferencia persistida llega con el estado local (FE-01-006).
applyTheme(document.documentElement, resolveTheme('system', systemPrefersDark()));

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
