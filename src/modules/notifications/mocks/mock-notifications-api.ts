/**
 * Adaptador mock de 07-notifications: emula en memoria el backend de §12 para la sesión mock. Igual que el backend, autoriza,
 * aísla por tenant y responde con `ApiError` (§5). Provisional hasta BE-07 / ADR-004.
 */
import {
  ApiError,
  PAGINATION_DEFAULT_LIMIT,
  PAGINATION_MAX_LIMIT,
  generateRequestId,
  type ApiErrorCode,
  type ErrorDetail,
} from '@/shared/api';
import { safeMessageFor } from '@/shared/api/errors';
import type { Session } from '@/shared/auth';
import type { NotificationsApi, NotificationsRequestOptions } from '../api/notifications-api';
import {
  NOTIFICATIONS_CRITICAL_PREFERENCE,
  type NotificationMessage,
  type NotificationPreference,
  type NotificationPreferenceInput,
} from '../api/types';
import { MOCK_NOTIFICATION_MESSAGES, MOCK_NOTIFICATION_PREFERENCES, type MockMessageRecord } from './fixtures';

export interface NotificationsMockFailure {
  status: number;
  code: ApiErrorCode;
  message?: string;
  details?: ErrorDetail[];
}

export interface MockNotificationsApiOptions {
  /** Sesión mock activa; `null` → `401 UNAUTHENTICATED`. */
  session: Session | null;
  /** Latencia simulada en ms (0 = inmediata). Respeta `AbortSignal`. */
  latencyMs?: number;
  /** Se copian: los cambios solo afectan a esta instancia. */
  messages?: readonly MockMessageRecord[];
  preferences?: readonly NotificationPreference[];
  /** Fuerza un error en una o varias operaciones. */
  failures?: Partial<Record<keyof NotificationsApi, NotificationsMockFailure>>;
}

const CURSOR_PREFIX = 'mock-notifications-cursor:';

function mockError({ status, code, message = safeMessageFor(code), details }: NotificationsMockFailure): ApiError {
  const requestId = generateRequestId();
  return new ApiError({ status, code, message, details, requestId, requestIdSource: 'body', clientRequestId: requestId });
}

function abortedError(): ApiError {
  const requestId = generateRequestId();
  return new ApiError({
    status: 0,
    code: 'ABORTED',
    message: safeMessageFor('ABORTED'),
    requestId,
    requestIdSource: 'client',
    clientRequestId: requestId,
    isClientError: true,
  });
}

async function wait(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (!signal?.aborted && ms > 0) {
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal?.addEventListener('abort', done, { once: true });
    });
  }
  if (signal?.aborted) {
    throw abortedError();
  }
}

const invalid = (field: string, issue: string) =>
  mockError({ status: 400, code: 'VALIDATION_FAILED', details: [{ field, issue }] });

function readOffset(cursor: string | undefined): number {
  if (cursor === undefined) {
    return 0;
  }
  const offset = cursor.startsWith(CURSOR_PREFIX) ? Number(cursor.slice(CURSOR_PREFIX.length)) : Number.NaN;
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw invalid('cursor', 'invalid');
  }
  return offset;
}

export function createMockNotificationsApi({
  session,
  latencyMs = 0,
  messages = MOCK_NOTIFICATION_MESSAGES,
  preferences = MOCK_NOTIFICATION_PREFERENCES,
  failures = {},
}: MockNotificationsApiOptions): NotificationsApi {
  let ownMessages: NotificationMessage[] = messages
    .filter(({ tenantId }) => tenantId === session?.tenantId)
    .map(({ message }) => ({ ...message }));
  let ownPreferences = preferences.map((preference) => ({ ...preference }));

  async function begin(operation: keyof NotificationsApi, { signal }: NotificationsRequestOptions) {
    await wait(latencyMs, signal);
    const failure = failures[operation];
    if (failure) {
      throw mockError(failure);
    }
    if (!session) {
      throw mockError({ status: 401, code: 'UNAUTHENTICATED' });
    }
  }

  /** `notifications:read` y `notifications:retry` son de tenant (§12.4); en el mock los tiene su administrador. */
  async function beginInTenant(operation: keyof NotificationsApi, options: NotificationsRequestOptions) {
    await begin(operation, options);
    if (session?.scope !== 'tenant' || !session.roles.includes('tenant_admin')) {
      throw mockError({ status: 403, code: 'FORBIDDEN' });
    }
  }

  function findMessage(messageId: string): NotificationMessage {
    const found = ownMessages.find((message) => message.id === messageId);
    if (!found) {
      throw mockError({ status: 404, code: 'NOT_FOUND' });
    }
    return found;
  }

  const matches = (preference: NotificationPreference) => (item: NotificationPreferenceInput) =>
    item.eventType === preference.eventType && item.channel === preference.channel;

  return {
    async listMessages(params = {}, options = {}) {
      await beginInTenant('listMessages', options);
      const { status, channel, eventType, limit = PAGINATION_DEFAULT_LIMIT, cursor, sort = '-createdAt' } = params;
      if (!Number.isInteger(limit) || limit < 1 || limit > PAGINATION_MAX_LIMIT) {
        throw invalid('limit', 'out_of_range');
      }
      const offset = readOffset(cursor);
      const direction = sort === 'createdAt' ? 1 : -1;
      const found = ownMessages
        .filter(
          (message) =>
            (status === undefined || message.status === status) &&
            (channel === undefined || message.channel === channel) &&
            (eventType === undefined || message.eventType === eventType),
        )
        .sort((a, b) => direction * (a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)));
      const end = offset + limit;
      const hasMore = end < found.length;
      return {
        items: found.slice(offset, end).map((message) => ({ ...message })),
        page: { limit, hasMore, nextCursor: hasMore ? `${CURSOR_PREFIX}${end}` : null },
      };
    },
    async getMessage(messageId, options = {}) {
      await beginInTenant('getMessage', options);
      return { ...findMessage(messageId) };
    },
    async retryMessage(messageId, options = {}) {
      await beginInTenant('retryMessage', options);
      const message = findMessage(messageId);
      if (message.status !== 'failed' || !message.retryable) {
        throw mockError({ status: 409, code: 'CONFLICT' });
      }
      const queued: NotificationMessage = { ...message, status: 'queued', retryable: false };
      ownMessages = ownMessages.map((candidate) => (candidate === message ? queued : candidate));
      return { ...queued };
    },
    async getPreferences(options = {}) {
      await begin('getPreferences', options);
      return { items: ownPreferences.map((preference) => ({ ...preference })) };
    },
    async updatePreferences({ items }, options = {}) {
      await begin('updatePreferences', options);
      // Primero se valida todo: un PUT rechazado no cambia nada.
      for (const item of items) {
        const target = ownPreferences.find((preference) => matches(preference)(item));
        if (!target) {
          throw invalid('items', 'unknown_preference');
        }
        if (target.critical && !item.allowed) {
          throw mockError({
            status: 422,
            code: NOTIFICATIONS_CRITICAL_PREFERENCE,
            message: 'Este tipo de notificación es obligatorio y no se puede desactivar.',
            details: [{ field: 'items', issue: 'critical_preference', eventType: item.eventType }],
          });
        }
      }
      ownPreferences = ownPreferences.map((preference) => ({
        ...preference,
        allowed: items.filter(matches(preference)).at(-1)?.allowed ?? preference.allowed,
      }));
      return { items: ownPreferences.map((preference) => ({ ...preference })) };
    },
  };
}
