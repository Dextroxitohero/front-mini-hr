import { useId, useState } from 'react';
import { Label } from '@/shared/ui/components/label';
import type { MembershipOption } from '../context/membership-options-context';
import { MembershipRolesPanel } from './MembershipRolesPanel';
import { NativeSelect } from './NativeSelect';

export interface MembershipRolesSectionProps {
  memberships: readonly MembershipOption[];
}

/** Elige una membresía y muestra sus roles (FE-05-004). Provisional hasta que exista el módulo de usuarios. */
export function MembershipRolesSection({ memberships }: MembershipRolesSectionProps) {
  const headingId = useId();
  const selectId = useId();
  const [selectedId, setSelectedId] = useState('');
  const selected = memberships.find((membership) => membership.id === selectedId);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold">
          Asignación de roles
        </h2>
        <p className="text-sm text-muted-foreground">Elige una membresía para ver, asignar o revocar sus roles.</p>
      </div>
      <div className="flex max-w-sm flex-col gap-2">
        <Label htmlFor={selectId}>Membresía</Label>
        <NativeSelect
          id={selectId}
          value={selected ? selectedId : ''}
          onChange={setSelectedId}
          placeholder="Elige una membresía"
          options={memberships.map(({ id, label }) => ({ value: id, label }))}
        />
      </div>
      {selected ? (
        <MembershipRolesPanel key={selected.id} membershipId={selected.id} membershipLabel={selected.label} />
      ) : null}
    </section>
  );
}
