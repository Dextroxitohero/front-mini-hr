import { AppShell } from './AppShell';
import { TENANT_NAV } from './nav';

/** Layout del tenant (Admin de tenant y, más adelante, RH/JefeArea). */
export function TenantLayout() {
  return <AppShell areaLabel="Empresa" navItems={TENANT_NAV} />;
}
