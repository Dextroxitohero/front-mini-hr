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

Ver `.env.example`. Todavía no hay variables; se definen y validan en FE-01-010. Nunca pongas secretos en variables `VITE_*`.
