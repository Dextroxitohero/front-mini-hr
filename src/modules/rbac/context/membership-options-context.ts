import { createContext, useContext } from 'react';

/** Membresía elegible en la UI. `id` es opaco (§11.1); `label` es solo texto para mostrar. */
export interface MembershipOption {
  id: string;
  label: string;
}

/**
 * Membresías entre las que elegir en `RolesPage` (FE-05-004). Provisional: el contrato aún no define cómo listarlas
 * (04-users), así que solo tiene datos con el adaptador mock. El módulo de usuarios montará `MembershipRolesPanel`
 * con su propio `membershipId` y este contexto desaparecerá.
 */
export const MembershipOptionsContext = createContext<readonly MembershipOption[]>([]);

export function useMembershipOptions(): readonly MembershipOption[] {
  return useContext(MembershipOptionsContext);
}
