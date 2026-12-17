/**
 * Content-Security-Policy del frontend. Se inyecta como <meta> en el build de producción
 * (plugin en vite.config.ts); en `vite dev` no se aplica porque el HMR usa scripts inline.
 *
 * Limitaciones de la etiqueta <meta>: no admite frame-ancestors, report-uri ni sandbox.
 * frame-ancestors (anti-clickjacking) debe enviarse como cabecera HTTP desde el hosting.
 */
export interface CspOptions {
  /** Orígenes extra permitidos para fetch/XHR/WebSocket (p. ej. el Gateway). */
  connectSrc?: readonly string[];
}

export function buildContentSecurityPolicy({ connectSrc = [] }: CspOptions = {}): string {
  const unique = (values: readonly string[]) => [...new Set(values)];
  const directives: Record<string, readonly string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'"],
    // 'unsafe-inline' solo para estilos: Radix (react-remove-scroll) y los toasts inyectan <style>
    // en tiempo de ejecución. Un nonce exigiría generar la CSP por petición (hosting estático no puede).
    // Los scripts siguen sin inline ni eval.
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'"],
    'connect-src': unique(["'self'", ...connectSrc]),
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'worker-src': ["'self'"],
    'manifest-src': ["'self'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}
