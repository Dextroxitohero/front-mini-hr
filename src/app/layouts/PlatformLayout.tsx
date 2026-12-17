import { AppShell } from './AppShell';
import { PLATFORM_NAV } from './nav';

/** Layout de SuperAdmin (ámbito plataforma). */
export function PlatformLayout() {
  return <AppShell areaLabel="Plataforma" navItems={PLATFORM_NAV} />;
}
