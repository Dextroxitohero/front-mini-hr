import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { useSessionIdentity } from '@/modules/rbac';
import type { ApiError } from '@/shared/api';
import { toApiError } from '@/shared/api/query';
import { Button } from '@/shared/ui/components/button';
import { EmptyState, ErrorState, LoadingState } from '@/shared/ui/states';
import { notify } from '@/shared/ui/toast';
import { NOTIFICATIONS_CRITICAL_PREFERENCE } from '../api/types';
import { PreferencesTable } from '../components/PreferencesTable';
import { changedPreferences, preferenceId, type PreferenceDraft } from '../hooks/preference-changes';
import {
  useNotificationPreferences,
  usePurgeOtherPreferences,
  useUpdateNotificationPreferences,
} from '../hooks/useNotificationPreferences';

/** Textos propios para los códigos de §12.2; `details` no se muestra. El resto usa el mensaje seguro del error (§5). */
function saveErrorDescription(error: ApiError): string {
  switch (error.code) {
    case NOTIFICATIONS_CRITICAL_PREFERENCE:
      return 'Un tipo de mensaje que intentaste desactivar es obligatorio. No se guardó ningún cambio.';
    case 'VALIDATION_FAILED':
      return 'Alguno de los cambios no es válido. Revisa la lista e intenta de nuevo.';
    default:
      return error.message;
  }
}

function Preferences({ focusTarget }: { focusTarget: RefObject<HTMLElement | null> }) {
  const { preferences, error, isFetching, refetch } = useNotificationPreferences();
  const { save, isSaving } = useUpdateNotificationPreferences();
  // Aquí y no en el formulario: los cambios sobreviven a que la lista falle y se vuelva a cargar.
  const [draft, setDraft] = useState<PreferenceDraft>(() => new Map());
  const [saveError, setSaveError] = useState<ApiError | null>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      // Con otra identidad, el resultado de un guardado en vuelo no se anuncia.
      mounted.current = false;
    };
  }, []);

  const loadError = (
    <ErrorState
      title={preferences ? 'No pudimos actualizar tus preferencias' : 'No pudimos cargar tus preferencias'}
      description={error?.message}
      requestId={error?.requestId}
      onRetry={() => {
        // El botón desaparece al reintentar: sin esto el foco caería en `<body>`.
        focusTarget.current?.focus();
        void refetch({ cancelRefetch: false });
      }}
    />
  );

  if (!preferences) {
    return isFetching ? <LoadingState label="Cargando tus preferencias…" /> : loadError;
  }
  if (preferences.length === 0) {
    return <EmptyState title="No hay preferencias" description="No hay tipos de mensaje que puedas configurar." />;
  }

  const changes = changedPreferences(preferences, draft);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (changes.length === 0) {
      return;
    }
    let failure: ApiError | null = null;
    try {
      if (!(await save(changes))) {
        return;
      }
    } catch (raw) {
      failure = toApiError(raw);
    }
    if (!mounted.current) {
      return;
    }
    setSaveError(failure);
    if (!failure) {
      setDraft(new Map());
      notify.success('Preferencias guardadas');
    }
    // «Guardar» se deshabilitó con el foco puesto. Si la persona ya está en otro sitio, no se mueve.
    if (document.activeElement === submitRef.current || document.activeElement === document.body) {
      focusTarget.current?.focus();
    }
  };

  return (
    <form
      aria-label="Preferencias de notificaciones"
      aria-busy={isSaving || undefined}
      className="flex flex-col gap-4"
      onSubmit={(event) => void submit(event)}
    >
      {saveError && !isSaving ? (
        <ErrorState
          title="No pudimos guardar tus preferencias"
          description={saveErrorDescription(saveError)}
          requestId={saveError.requestId}
        />
      ) : null}
      {error && !saveError && !isFetching ? loadError : null}
      <PreferencesTable
        preferences={preferences}
        draft={draft}
        disabled={isSaving}
        onChange={(preference, allowed) => setDraft((previous) => new Map(previous).set(preferenceId(preference), allowed))}
      />
      <div className="flex justify-end">
        <Button ref={submitRef} type="submit" disabled={isSaving || changes.length === 0}>
          {isSaving ? 'Guardando…' : 'Guardar preferencias'}
        </Button>
      </div>
    </form>
  );
}

/**
 * Preferencias propias (FE-07-002), compartidas por `/app` y `/me`. Solo requieren sesión (§12.4), que ya comprueba
 * `RequireAccess`: no dependen de ningún permiso.
 */
export function NotificationPreferencesPage() {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const identity = useSessionIdentity();
  usePurgeOtherPreferences(identity);
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-semibold tracking-tight outline-none">
          Mis preferencias de notificaciones
        </h1>
        <p className="text-sm text-muted-foreground">Elige qué mensajes quieres recibir. Los cambios se aplican al guardar.</p>
      </header>
      {/* Con la identidad como key, los cambios sin guardar y los errores tampoco pasan a otra persona. */}
      <Preferences key={identity} focusTarget={headingRef} />
    </div>
  );
}
