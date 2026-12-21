import type { RoleScope, RoleType } from '../api/types';

export const ROLE_TYPE_LABELS: Readonly<Record<RoleType, string>> = {
  system: 'Sistema',
  custom: 'Personalizado',
};

export const ROLE_SCOPE_LABELS: Readonly<Record<RoleScope, string>> = {
  platform: 'Plataforma',
  tenant: 'Tenant',
};
