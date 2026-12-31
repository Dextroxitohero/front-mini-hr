import { createQueryKeys } from '@/shared/api/query';

/** Keys de TanStack Query del módulo. El aislamiento por identidad lo da `SessionScopedQueryProvider` (un cliente por identidad). */
export const notificationMessageKeys = createQueryKeys('notification-messages');
export const notificationPreferenceKeys = createQueryKeys('notification-preferences');
