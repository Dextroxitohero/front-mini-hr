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

## Content-Security-Policy

El build inyecta una CSP en `<meta>` (`src/shared/config/csp.ts`): sin scripts inline ni `eval`; estilos inline permitidos (Radix inyecta `<style>` en tiempo de ejecución), y
`connect-src` limitado a `'self'` y al origen de `VITE_API_BASE_URL`. En `npm run dev` no se aplica porque el HMR
de Vite usa scripts inline. `frame-ancestors` no funciona en `<meta>`: el hosting debe enviarlo como cabecera HTTP.

## CI

`.github/workflows/ci.yml` (GitHub Actions) corre en cada PR y en `main`: `npm ci`, `npm audit --omit=dev --audit-level=high`,
lint, typecheck, Jest con cobertura y build (con variables públicas de ejemplo). Sin E2E ni integración (ADR-003).
Las actions están fijadas por SHA.
