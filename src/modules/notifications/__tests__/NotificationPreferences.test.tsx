import type { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderAppRoutes } from '@/app/__tests__/render-app-routes';
import { createMockError } from '@/modules/rbac/mocks';
import { createTestQueryClient } from '@/shared/api/query/testing';
import { MOCK_SESSIONS, useSession, type Session } from '@/shared/auth';
import { notify } from '@/shared/ui/toast';
import type { NotificationPreference, NotificationPreferenceList, NotificationsApi } from '..';
import * as gate from '../context/mock-availability';
import { changedPreferences, preferenceId } from '../hooks/preference-changes';
import { createMockNotificationsApi } from '../mocks';

const SESSION = MOCK_SESSIONS.employee;
const PATH = '/me/notificaciones';
const REASON = 'Obligatorio: este mensaje siempre se envía y no se puede desactivar.';
const SAVE_FAILED = 'No pudimos guardar tus preferencias';

const OTP: NotificationPreference = { eventType: 'otp', channel: 'email', allowed: true, critical: true };
const INVITATION: NotificationPreference = { eventType: 'invitation', channel: 'email', allowed: true, critical: false };
const WELCOME: NotificationPreference = { eventType: 'welcome', channel: 'email', allowed: false, critical: false };

function mockApi(preferences: NotificationPreference[] = [OTP, INVITATION, WELCOME]) {
  const api = createMockNotificationsApi({ session: SESSION, preferences });
  return { api, get: jest.spyOn(api, 'getPreferences'), put: jest.spyOn(api, 'updatePreferences') };
}

function renderPage(api: NotificationsApi, options: Parameters<typeof renderAppRoutes>[0] = {}) {
  jest.spyOn(gate as { AVAILABLE_MOCK_NOTIFICATIONS_API: () => NotificationsApi }, 'AVAILABLE_MOCK_NOTIFICATIONS_API').mockReturnValue(api);
  return renderAppRoutes({ session: SESSION, initialPath: PATH, ...options });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

/** Caché que sobrevive a desmontar la vista, como en la app. */
function lastingClient() {
  const client = createTestQueryClient();
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    queries: { ...defaults.queries, gcTime: 60_000 },
    mutations: { ...defaults.mutations, gcTime: 60_000 },
  });
  return client;
}
/** Resuelve una respuesta tardía y espera a que se pinte: TanStack Query avisa a React en una macrotarea posterior. */
const settle = (respond: () => void) =>
  act(async () => {
    respond();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
const preferenceQueries = (client: QueryClient) => client.getQueryCache().findAll({ queryKey: ['notification-preferences'] });
const refetchAll = (client: QueryClient) => act(() => client.invalidateQueries({ queryKey: ['notification-preferences'] }));

const toggle = (eventType: string) => screen.getByRole('switch', { name: `Recibir «${eventType}» por Correo electrónico` });
const loaded = () => screen.findByRole('switch', { name: /Invitación/ });
const saveButton = () => screen.getByRole('button', { name: /^(Guardar preferencias|Guardando…)$/ });
const heading = () => screen.getByRole('heading', { level: 1 });

describe('tabla', () => {
  it('una fila por tipo y canal, con interruptores etiquetados', async () => {
    renderPage(mockApi([OTP, INVITATION, { ...WELCOME, eventType: 'payslip', channel: 'sms' }]).api);
    await loaded();
    const table = screen.getByRole('table', { name: 'Preferencias por tipo de mensaje y canal' });
    expect(within(table).getAllByRole('switch')).toHaveLength(3);
    expect(toggle('Invitación')).toBeChecked();
    // Un código que el cliente no conoce se muestra tal cual.
    expect(screen.getByRole('switch', { name: 'Recibir «payslip» por sms' })).not.toBeChecked();
    expect(saveButton()).toBeDisabled();
  });

  it('sin combinaciones: vacío', async () => {
    renderPage(mockApi([]).api);
    expect(await screen.findByText('No hay preferencias')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Guardar preferencias' })).not.toBeInTheDocument();
  });
});

describe('críticos', () => {
  it('activado, deshabilitado y con el motivo asociado; pulsarlo no cambia nada', async () => {
    const { api, put } = mockApi();
    const { user } = renderPage(api);
    await loaded();
    const otp = toggle('Código de verificación');
    expect(otp).toBeChecked();
    expect(otp).toBeDisabled();
    expect(otp).toHaveAccessibleDescription(REASON);
    expect(screen.getByText(REASON)).toBeVisible();
    expect(toggle('Invitación')).not.toHaveAttribute('aria-describedby');
    await user.click(otp);
    expect(otp).toBeChecked();
    expect(saveButton()).toBeDisabled();
    fireEvent.submit(screen.getByRole('form'));
    expect(put).not.toHaveBeenCalled();
  });

  it('lo decide el servidor: si un tipo desactivado sin guardar pasa a crítico, se ve activado y no se envía', async () => {
    const { api, get, put } = mockApi();
    const { user, queryClient } = renderPage(api);
    await user.click(await loaded());
    await user.click(toggle('Bienvenida'));
    get.mockResolvedValue({ items: [OTP, { ...INVITATION, critical: true }, WELCOME] });
    await refetchAll(queryClient);
    await waitFor(() => expect(toggle('Invitación')).toBeDisabled());
    expect(toggle('Invitación')).toBeChecked();
    await user.click(saveButton());
    expect(put).toHaveBeenCalledWith({ items: [{ eventType: 'welcome', channel: 'email', allowed: true }] });
  });

  it('changedPreferences nunca devuelve un crítico', () => {
    const draft = new Map([OTP, INVITATION].map((preference) => [preferenceId(preference), false]));
    expect(changedPreferences([OTP, INVITATION], draft)).toEqual([{ eventType: 'invitation', channel: 'email', allowed: false }]);
  });
});

describe('guardar', () => {
  it('envía solo lo cambiado, escribe la respuesta en la caché y lo anuncia', async () => {
    const success = jest.spyOn(notify, 'success');
    const { api, get, put } = mockApi();
    const { user } = renderPage(api);
    await user.click(await loaded());
    // Ida y vuelta: no cuenta como cambio.
    await user.click(toggle('Bienvenida'));
    await user.click(toggle('Bienvenida'));
    // El valor final es el de la respuesta, no el que se pidió.
    put.mockResolvedValueOnce({ items: [OTP, { ...INVITATION, allowed: false }, { ...WELCOME, allowed: true }] });
    await user.click(saveButton());
    await waitFor(() => expect(success).toHaveBeenCalledWith('Preferencias guardadas'));
    expect(put.mock.calls).toEqual([[{ items: [{ eventType: 'invitation', channel: 'email', allowed: false }] }]]);
    expect(toggle('Invitación')).not.toBeChecked();
    expect(toggle('Bienvenida')).toBeChecked();
    expect(saveButton()).toBeDisabled();
    expect(heading()).toHaveFocus();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('en curso: todo deshabilitado y un segundo envío no sale; no mueve el foco de otro sitio', async () => {
    const { api, put } = mockApi();
    const { user } = renderPage(api);
    await user.click(await loaded());
    const pending = deferred<NotificationPreferenceList>();
    put.mockReturnValueOnce(pending.promise);
    const form = screen.getByRole('form');
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    await waitFor(() => expect(saveButton()).toHaveTextContent('Guardando…'));
    expect(saveButton()).toBeDisabled();
    expect(toggle('Bienvenida')).toBeDisabled();
    fireEvent.submit(form);
    const elsewhere = screen.getByRole('link', { name: 'Mis preferencias' });
    act(() => elsewhere.focus());
    await act(async () => pending.resolve({ items: [OTP, { ...INVITATION, allowed: false }, WELCOME] }));
    await waitFor(() => expect(saveButton()).toHaveTextContent('Guardar preferencias'));
    expect(put).toHaveBeenCalledTimes(1);
    expect(elsewhere).toHaveFocus();
  });

  it('una lectura anterior al guardado no pisa la respuesta', async () => {
    const { api, get } = mockApi();
    const { user, queryClient } = renderPage(api);
    await user.click(await loaded());
    const stale = deferred<NotificationPreferenceList>();
    get.mockReturnValueOnce(stale.promise);
    act(() => void queryClient.invalidateQueries({ queryKey: ['notification-preferences'] }));
    expect(get).toHaveBeenCalledTimes(2);
    await user.click(saveButton());
    await waitFor(() => expect(heading()).toHaveFocus());
    await settle(() => stale.resolve({ items: [OTP, INVITATION, WELCOME] }));
    expect(toggle('Invitación')).not.toBeChecked();
  });

  it('al salir, la respuesta no se queda en la caché de mutaciones', async () => {
    const queryClient = lastingClient();
    const { user } = renderPage(mockApi().api, { queryClient });
    await user.click(await loaded());
    await user.click(saveButton());
    await waitFor(() => expect(heading()).toHaveFocus());
    await user.click(screen.getByRole('link', { name: 'Mi perfil' }));
    await waitFor(() => expect(queryClient.getMutationCache().getAll()).toHaveLength(0));
    queryClient.clear();
  });
});

describe('error al guardar', () => {
  const INTERNAL = 'SELECT * FROM preferencias_notificacion';
  it.each([
    [422, 'NOTIFICATIONS_CRITICAL_PREFERENCE', INTERNAL, /es obligatorio\. No se guardó ningún cambio/],
    [400, 'VALIDATION_FAILED', INTERNAL, /Alguno de los cambios no es válido/],
    [422, 'VALIDATION_FAILED', INTERNAL, /Alguno de los cambios no es válido/],
    [503, 'SERVICE_UNAVAILABLE', 'El servicio no está disponible.', /El servicio no está disponible\./],
    [401, 'UNAUTHENTICATED', 'Tu sesión no es válida.', /Tu sesión no es válida\./],
    [403, 'FORBIDDEN', 'No tienes permiso.', /No tienes permiso\./],
  ])('%s %s: mensaje seguro con folio, y los cambios siguen ahí para reenviarlos', async (status, code, message, text) => {
    const success = jest.spyOn(notify, 'success');
    const { api, get, put } = mockApi();
    const { user } = renderPage(api);
    await user.click(await loaded());
    const details = [{ field: 'items', issue: 'detalle_interno', eventType: 'invitation' }];
    put.mockRejectedValueOnce(createMockError({ status, code, message, details, requestId: 'req-put' }));
    await user.click(saveButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(SAVE_FAILED);
    expect(alert).toHaveTextContent(text);
    expect(alert).toHaveTextContent('req-put');
    expect(alert).not.toHaveTextContent(/SELECT|detalle_interno/);
    expect(success).not.toHaveBeenCalled();
    // Vuelve a pedir la lista, salvo sin acceso.
    await waitFor(() => expect(get).toHaveBeenCalledTimes(status === 401 || status === 403 ? 1 : 2));
    expect(toggle('Invitación')).not.toBeChecked();

    await user.click(saveButton());
    await waitFor(() => expect(success).toHaveBeenCalled());
    expect(put).toHaveBeenCalledTimes(2);
    expect(put.mock.calls[1]).toEqual(put.mock.calls[0]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('con la vista abierta el fallo sale una sola vez: en la vista y en ningún toast', async () => {
    const toast = jest.spyOn(notify, 'error');
    const globalToast = jest.fn();
    const { api, put } = mockApi();
    const { user } = renderPage(api, { queryClient: createTestQueryClient({ notifyError: globalToast }) });
    await user.click(await loaded());
    put.mockRejectedValueOnce(createMockError({ status: 503, code: 'SERVICE_UNAVAILABLE' }));
    await user.click(saveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(SAVE_FAILED);
    expect(globalToast).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });
});

describe('salir con un guardado en curso', () => {
  let auth!: ReturnType<typeof useSession>;
  function Controls() {
    auth = useSession();
    return null;
  }
  const FAILURE = createMockError({ status: 422, code: 'VALIDATION_FAILED', message: 'detalle_interno', requestId: 'req-put' });

  /** Guarda, sale a «Mi perfil» y deja el `PUT` sin responder. */
  async function leaveWhileSaving(queryClient?: QueryClient) {
    const toast = jest.spyOn(notify, 'error');
    const { api, put } = mockApi();
    const pending = deferred<NotificationPreferenceList>();
    put.mockReturnValueOnce(pending.promise);
    const { user } = renderPage(api, { extra: <Controls />, ...(queryClient && { queryClient }) });
    await user.click(await loaded());
    await user.click(saveButton());
    await user.click(screen.getByRole('link', { name: 'Mi perfil' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Mi perfil' })).toBeInTheDocument();
    return { toast, pending, user };
  }
  const expectAnnounced = (toast: jest.SpyInstance) =>
    expect(toast.mock.calls).toEqual([
      [SAVE_FAILED, { description: 'Alguno de los cambios no es válido. Revisa la lista e intenta de nuevo.', requestId: 'req-put' }],
    ]);

  it('si falla, lo anuncia una vez con un toast seguro y con folio', async () => {
    const { toast, pending } = await leaveWhileSaving();
    await settle(() => pending.reject(FAILURE));
    expectAnnounced(toast);
  });

  it('también si la persona ya volvió a la página', async () => {
    const queryClient = lastingClient();
    const { toast, pending, user } = await leaveWhileSaving(queryClient);
    await user.click(screen.getByRole('link', { name: 'Mis preferencias' }));
    await loaded();
    await settle(() => pending.reject(FAILURE));
    expectAnnounced(toast);
    queryClient.clear();
  });

  it('si se guarda, no avisa de ningún fallo', async () => {
    const { toast, pending } = await leaveWhileSaving();
    await settle(() => pending.resolve({ items: [OTP, { ...INVITATION, allowed: false }, WELCOME] }));
    expect(toast).not.toHaveBeenCalled();
  });

  // Con el mismo `QueryClient`, el caso más exigente: en la app cada identidad tiene el suyo.
  it.each([
    ['otro usuario', () => auth.signIn({ ...SESSION, userId: 'otro' })],
    ['el mismo usuario en otro tenant', () => auth.signIn({ ...SESSION, tenantId: 'mock-other-tenant' })],
    ['sesión cerrada', () => auth.signOut()],
  ])('%s: el fallo no se anuncia', async (_label, change) => {
    const queryClient = lastingClient();
    const { toast, pending } = await leaveWhileSaving(queryClient);
    act(change);
    await settle(() => pending.reject(FAILURE));
    expect(toast).not.toHaveBeenCalled();
    queryClient.clear();
  });
});

describe('carga', () => {
  it('cargando; error con folio; «Reintentar» carga y lleva el foco al título', async () => {
    const { api, get } = mockApi();
    const first = deferred<NotificationPreferenceList>();
    get.mockReturnValueOnce(first.promise);
    const { user } = renderPage(api);
    expect(await screen.findByText('Cargando tus preferencias…')).toBeInTheDocument();
    await act(async () => first.reject(createMockError({ status: 500, code: 'INTERNAL_ERROR', requestId: 'req-get' })));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No pudimos cargar tus preferencias');
    expect(alert).toHaveTextContent('req-get');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await loaded();
    expect(heading()).toHaveFocus();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('si falla una recarga, avisa y conserva la lista y los cambios', async () => {
    const { api, get } = mockApi();
    const { user, queryClient } = renderPage(api);
    await user.click(await loaded());
    get.mockRejectedValueOnce(createMockError({ status: 500, code: 'INTERNAL_ERROR' }));
    await refetchAll(queryClient);
    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos actualizar tus preferencias');
    expect(toggle('Invitación')).not.toBeChecked();
    expect(saveButton()).toBeEnabled();
  });

  it('401 en una recarga: borra las preferencias de la vista y de la caché; los cambios vuelven al recuperarla', async () => {
    const { api, get } = mockApi();
    const { user, queryClient } = renderPage(api);
    await user.click(await loaded());
    const message = 'Tu sesión no es válida. Inicia sesión de nuevo.';
    get.mockRejectedValueOnce(createMockError({ status: 401, code: 'UNAUTHENTICATED', message }));
    await refetchAll(queryClient);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(preferenceQueries(queryClient).map((query) => query.state.data)).toEqual([undefined]);
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await loaded()).not.toBeChecked();
  });
});

describe('identidad', () => {
  let auth!: ReturnType<typeof useSession>;
  function Controls() {
    auth = useSession();
    return null;
  }
  const OTHER: Session = { ...SESSION, userId: 'otro' };

  it('al cambiar no quedan ni la lista, ni los cambios, ni el error de la anterior, aunque compartan QueryClient', async () => {
    const queryClient = lastingClient();
    const { api, get, put } = mockApi();
    const { user } = renderPage(api, { queryClient, extra: <Controls /> });
    await user.click(await loaded());
    put.mockRejectedValueOnce(createMockError({ status: 401, code: 'UNAUTHENTICATED' }));
    await user.click(saveButton());
    await screen.findByRole('alert');

    const next = deferred<NotificationPreferenceList>();
    get.mockReturnValueOnce(next.promise);
    act(() => auth.signIn(OTHER));
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(preferenceQueries(queryClient)).toHaveLength(1));
    await act(async () => next.resolve({ items: [INVITATION] }));
    expect(await loaded()).toBeChecked();
    expect(saveButton()).toBeDisabled();
    queryClient.clear();
  });

  it('un guardado en vuelo de la anterior no se anuncia ni vuelve a la caché', async () => {
    const success = jest.spyOn(notify, 'success');
    const queryClient = lastingClient();
    const { api, put } = mockApi();
    const { user } = renderPage(api, { queryClient, extra: <Controls /> });
    await user.click(await loaded());
    const pending = deferred<NotificationPreferenceList>();
    put.mockReturnValueOnce(pending.promise);
    await user.click(saveButton());
    act(() => auth.signIn(OTHER));
    expect(await loaded()).toBeChecked();
    await act(async () => pending.resolve({ items: [{ ...INVITATION, allowed: false }] }));
    expect(success).not.toHaveBeenCalled();
    expect(toggle('Invitación')).toBeChecked();
    expect(preferenceQueries(queryClient)).toHaveLength(1);
    queryClient.clear();
  });

  it('si falla un guardado en vuelo de la anterior, tampoco se anuncia', async () => {
    const toast = jest.spyOn(notify, 'error');
    const queryClient = lastingClient();
    const { api, put } = mockApi();
    const { user } = renderPage(api, { queryClient, extra: <Controls /> });
    await user.click(await loaded());
    const pending = deferred<NotificationPreferenceList>();
    put.mockReturnValueOnce(pending.promise);
    await user.click(saveButton());
    act(() => auth.signIn(OTHER));
    await loaded();
    await settle(() => pending.reject(createMockError({ status: 500, code: 'INTERNAL_ERROR' })));
    expect(toast).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    queryClient.clear();
  });

  it('al cerrar sesión deja de mostrarse', async () => {
    const { location } = renderPage(mockApi().api, { extra: <Controls /> });
    await loaded();
    act(() => auth.signOut());
    await waitFor(() => expect(location.current?.pathname).toBe('/login'));
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });
});
