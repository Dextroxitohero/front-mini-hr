import { NavLink } from 'react-router';
import { cn } from '@/shared/ui/lib/utils';
import type { NavItem } from './nav';

export interface SidebarNavProps {
  items: readonly NavItem[];
  /** Nombre accesible del landmark <nav>. */
  label: string;
  onNavigate?: () => void;
}

/** Lista de navegación; NavLink marca la página actual con aria-current="page". */
export function SidebarNav({ items, label, onNavigate }: SidebarNavProps) {
  return (
    <nav aria-label={label}>
      <ul className="flex flex-col gap-1">
        {items.map(({ to, label: itemLabel, icon: Icon, end }) => (
          <li key={to}>
            <NavLink
              to={to}
              end={end}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium outline-none transition-colors',
                  'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                  'focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50',
                  isActive && 'bg-sidebar-accent text-sidebar-accent-foreground',
                )
              }
            >
              <Icon aria-hidden="true" className="size-4" />
              {itemLabel}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}
