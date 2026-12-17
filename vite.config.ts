import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin, type PluginOption } from 'vite';
import { buildContentSecurityPolicy } from './src/shared/config/csp';
import { parsePublicEnv } from './src/shared/config/public-env';

/** Inyecta la CSP como <meta> solo en el build (el HMR de `vite dev` necesita scripts inline). */
function contentSecurityPolicy(apiOrigin: string): Plugin {
  return {
    name: 'mini-hr:csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: () => [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: buildContentSecurityPolicy({ connectSrc: [apiOrigin] }),
          },
          injectTo: 'head-prepend',
        },
      ],
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const plugins: PluginOption[] = [react(), tailwindcss()];

  if (command === 'build') {
    // Fail-closed: un build con variables públicas inválidas o ausentes no se genera.
    const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...pickViteVars(process.env) };
    const config = parsePublicEnv(env);
    plugins.push(contentSecurityPolicy(config.apiOrigin));
  }

  return {
    plugins,
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
  };
});

function pickViteVars(source: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(source).filter((entry): entry is [string, string] => entry[0].startsWith('VITE_') && typeof entry[1] === 'string'),
  );
}
