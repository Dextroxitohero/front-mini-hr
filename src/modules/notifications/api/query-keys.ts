import type { QueryKey } from '@tanstack/react-query';
import { createQueryKeys } from '@/shared/api/query';

/** Keys de TanStack Query del módulo. El aislamiento por identidad lo da `SessionScopedQueryProvider` (un cliente por identidad). */
export const notificationMessageKeys = createQueryKeys('notification-messages');
export const notificationPreferenceKeys = createQueryKeys('notification-preferences');

/** Las consultas de mensajes llevan además la identidad de sesión, siempre como último elemento de la key. */
export const messageListKey = (params: Readonly<Record<string, unknown>>, identity: string) =>
  [...notificationMessageKeys.list(params), identity] as const;
export const messageDetailKey = (messageId: string, identity: string) =>
  [...notificationMessageKeys.detail(messageId), identity] as const;
export const isMessageKeyOf = (queryKey: QueryKey, identity: string): boolean => queryKey.at(-1) === identity;

/** Las preferencias son de la persona, no del tenant: su key también termina en la identidad de sesión. */
export const preferencesKey = (identity: string) => [...notificationPreferenceKeys.all, identity] as const;
export const isPreferencesKeyOf = (queryKey: QueryKey, identity: string): boolean => queryKey.at(-1) === identity;
