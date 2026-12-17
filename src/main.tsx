import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/App';
import { PublicConfigError, getPublicConfig } from '@/shared/config';
import { syncThemeWithDocument } from '@/shared/state';
import '@/shared/styles/globals.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('No se encontró el elemento #root en index.html');
}

// Aplica la preferencia de tema guardada (o la del sistema) y la mantiene sincronizada.
syncThemeWithDocument();

const root = createRoot(rootElement);

try {
  // Fail-closed: sin configuración pública válida no se monta la aplicación.
  getPublicConfig();
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
} catch (error) {
  if (!(error instanceof PublicConfigError)) {
    throw error;
  }
  console.error(error.message);
  root.render(
    <main role="alert" className="mx-auto max-w-xl p-8">
      <h1 className="text-xl font-semibold">Configuración inválida</h1>
      <p className="mt-2 text-muted-foreground">
        La aplicación no puede iniciar. Revisa las variables VITE_* (ver .env.example).
      </p>
    </main>,
  );
}
