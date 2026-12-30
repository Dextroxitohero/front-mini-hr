# mini-hr-frontend

SPA de Mini HR (React + Vite + TypeScript). Las specs, el backlog y las decisiones (ADR) viven en el repo `checador` (SDD + Orca).
El frontend solo habla con el Gateway mediante el contrato REST (ADR-002); no importa código del backend.

## Requisitos

- Node 22 LTS (ver `.nvmrc`; `engines` exige `>=22.12.0 <23`).
- npm (el lockfile versionado es `package-lock.json`).

## Scripts

| Script | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo de Vite |
| `npm run build` | `tsc -b` + build de producción en `dist/` |
| `npm run preview` | Sirve `dist/` localmente |
| `npm run typecheck` | `tsc -b --noEmit` (`strict: true`) |
| `npm run lint` | ESLint (flat config, typescript-eslint, react-hooks, react-refresh) |
| `npm test` | Jest unitario (jsdom + Testing Library). Sin E2E ni integración (ADR-003) |
| `npm run test:coverage` | Jest con cobertura; falla si baja del umbral (ver «Cobertura») |

## Cobertura

`npm run test:coverage` termina con error si la cobertura global baja del umbral de `coverageThreshold.global` en
`jest.config.cjs`. CI ejecuta ese mismo script. `npm test` no mide cobertura ni aplica el umbral.

| Métrica | Umbral |
|---|---|
| Sentencias (`statements`) | 98 % |
| Ramas (`branches`) | 94 % |
| Funciones (`functions`) | 96 % |
| Líneas (`lines`) | 98 % |

El umbral es global, no por archivo, y cuenta también los archivos de `src/` que ninguna prueba importa, salvo los que
excluye `collectCoverageFrom`:

| Exclusión | Por qué |
|---|---|
| `src/main.tsx` | Punto de entrada: al importarlo monta la aplicación en `#root`, y ninguna prueba lo importa. Es código de producción: su rama «Configuración inválida» queda sin medir (la validación que la activa, `src/shared/config/public-env.ts`, sí se mide) |
| `src/**/*.d.ts` | Solo declaran tipos; no hay código que ejecutar |
| `src/test/**` | Utilidades y mocks de Jest, no código de la aplicación |
| `src/**/__tests__/**` | Las propias pruebas |

`coveragePathIgnorePatterns` no está configurado: se aplica el valor por defecto de Jest, que solo ignora
`/node_modules/`.

- **Si falla:** añade las pruebas que faltan. `coverage/lcov-report/index.html` muestra qué queda sin cubrir.
- **Para subirlo:** ejecuta `npm run test:coverage`, redondea hacia abajo al entero cada porcentaje del resumen y
  actualiza `jest.config.cjs` y esta tabla en el mismo commit.
- **Nunca se baja** sin justificarlo en la tarea que lo necesita. Tampoco se esquiva excluyendo archivos de
  `collectCoverageFrom`: eso exige la misma justificación.

## Estructura

```
src/
├── main.tsx          # monta <App />
├── app/              # shell, layouts, providers, router
├── shared/           # api, config, datetime, state, ui
└── modules/          # un directorio por módulo de dominio (P1+)
```

El alias `@/` apunta a `src/` en Vite, TypeScript y Jest.

## Variables de entorno

Copia `.env.example` a `.env.local` (ignorado por Git) y ajusta los valores.

| Variable | Obligatoria | Propósito |
|---|---|---|
| `VITE_APP_ENV` | sí | `development`, `staging` o `production` |
| `VITE_API_BASE_URL` | sí | URL base del Gateway (https; http solo para localhost; sin localhost en production) |

La validación es *fail-closed* (`src/shared/config/public-env.ts`): `npm run build` falla y la app muestra
"Configuración inválida" si faltan o son inválidas. También aborta si existe una variable `VITE_*` con nombre de
secreto: todo lo que lleva ese prefijo termina en el bundle del navegador.

## Login mock (hasta ADR-004)

`/login` ofrece identidades de prueba («Entrar como…») solo fuera de production, con dos barreras:

- **Runtime:** `MockLoginPage` no muestra los botones si `appEnv === 'production'`.
- **Build:** `src/shared/auth/mock-availability.ts` exporta `AVAILABLE_MOCK_SESSIONS`, que vale `null` cuando
  `VITE_APP_ENV=production`. Vite sustituye `import.meta.env.VITE_APP_ENV` por un literal en el build y Rollup
  elimina `MOCK_SESSIONS` por tree-shaking, así que las identidades mock (`mock-superadmin`, etc.) no llegan al
  bundle de production. En `staging` y `development` siguen incluidas.

El código de la app debe usar `AVAILABLE_MOCK_SESSIONS`, nunca importar `MOCK_SESSIONS` directamente (las pruebas sí
pueden). En Jest, `src/test/setup.ts` sustituye `mock-availability` (sin `import.meta`) por las sesiones mock.
Comprobación: `VITE_APP_ENV=production VITE_API_BASE_URL=https://gateway.example.invalid npm run build` y
`grep -rE "mock-superadmin|mock-tenant-admin|mock-employee|mock-tenant" dist/` sin coincidencias.

## Content-Security-Policy

El build inyecta una CSP en `<meta>` (`src/shared/config/csp.ts`): sin scripts inline ni `eval`; estilos inline permitidos (Radix inyecta `<style>` en tiempo de ejecución), y
`connect-src` limitado a `'self'` y al origen de `VITE_API_BASE_URL`. En `npm run dev` no se aplica porque el HMR
de Vite usa scripts inline. `frame-ancestors` no funciona en `<meta>`: el hosting debe enviarlo como cabecera HTTP.

## CI

`.github/workflows/ci.yml` (GitHub Actions) corre en cada PR, en cada push a `main` o `integration` y a mano: `npm ci`, `npm audit --omit=dev --audit-level=high`,
lint, typecheck, Jest con cobertura y build (con variables públicas de ejemplo). Sin E2E ni integración (ADR-003).
Las actions están fijadas por SHA.
