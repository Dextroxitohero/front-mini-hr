import { LogOut, Menu } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router';
import { useEffectivePermissionsState, useSession } from '@/shared/auth';
import { useUiStore } from '@/shared/state';
import { Button } from '@/shared/ui/components/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/components/sheet';
import { visibleNavItems, type NavItem } from './nav';
import { SidebarNav } from './SidebarNav';
import { ThemeToggle } from './ThemeToggle';

export interface AppShellProps {
  /** Nombre del ámbito mostrado junto a la marca (p. ej. "Plataforma"). */
  areaLabel: string;
  /** Entradas del ámbito; se muestran solo las que permiten los permisos efectivos. */
  navItems: readonly NavItem[];
}

const MAIN_ID = 'contenido-principal';

/**
 * Estructura común de los layouts: enlace para saltar al contenido, cabecera (banner),
 * navegación lateral (fija en escritorio, panel en móvil) y <main> enfocable.
 */
export function AppShell({ areaLabel, navItems }: AppShellProps) {
  const { session, signOut } = useSession();
  const visibleItems = visibleNavItems(navItems, useEffectivePermissionsState());
  const sidebarOpen = useUiStore((state) => state.sidebarOpen);
  const setSidebarOpen = useUiStore((state) => state.setSidebarOpen);
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const isFirstRender = useRef(true);
  const navLabel = `Navegación de ${areaLabel}`;

  // Al cambiar de página: cierra el panel móvil y lleva el foco al contenido (lectores de pantalla).
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setSidebarOpen(false);
    mainRef.current?.focus();
  }, [location.pathname, setSidebarOpen]);

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href={`#${MAIN_ID}`}
        className="sr-only z-50 rounded-md bg-background px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:ring-[3px] focus:ring-ring/50"
      >
        Saltar al contenido
      </a>

      <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur sm:px-4">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="md:hidden"
          aria-label="Abrir menú"
          aria-expanded={sidebarOpen}
          aria-controls="menu-movil"
          onClick={() => setSidebarOpen(true)}
        >
          <Menu aria-hidden="true" />
        </Button>
        <p className="font-semibold">
          Mini HR <span className="font-normal text-muted-foreground">· {areaLabel}</span>
        </p>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          {session ? (
            <span className="hidden text-sm text-muted-foreground sm:inline" data-testid="session-name">
              {session.displayName}
            </span>
          ) : null}
          <ThemeToggle />
          <Button type="button" variant="ghost" size="sm" onClick={signOut}>
            <LogOut aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Cerrar sesión</span>
          </Button>
        </div>
      </header>

      <div className="flex flex-1">
        <aside className="hidden w-60 shrink-0 border-r bg-sidebar p-3 text-sidebar-foreground md:block">
          <SidebarNav items={visibleItems} label={navLabel} />
        </aside>

        <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
          <SheetContent id="menu-movil" side="left" className="w-72 bg-sidebar p-3 text-sidebar-foreground md:hidden">
            <SheetHeader className="p-1">
              <SheetTitle>Menú</SheetTitle>
              <SheetDescription className="sr-only">{navLabel}</SheetDescription>
            </SheetHeader>
            <SidebarNav items={visibleItems} label={navLabel} onNavigate={() => setSidebarOpen(false)} />
          </SheetContent>
        </Sheet>

        <main id={MAIN_ID} ref={mainRef} tabIndex={-1} className="min-w-0 flex-1 p-4 outline-none sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
