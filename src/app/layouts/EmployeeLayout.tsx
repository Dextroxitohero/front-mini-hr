import { AppShell } from './AppShell';
import { EMPLOYEE_NAV } from './nav';

/** Layout de autoservicio del empleado. */
export function EmployeeLayout() {
  return <AppShell areaLabel="Mi portal" navItems={EMPLOYEE_NAV} />;
}
