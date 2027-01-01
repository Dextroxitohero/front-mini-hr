import type { QueryKey } from '@tanstack/react-query';
import { createQueryKeys } from '@/shared/api/query';

export const auditLogKeys = createQueryKeys('audit-log');

/** Las keys llevan la identidad de sesión como último elemento. */
export const auditListKey = (params: Readonly<Record<string, unknown>>, identity: string) =>
  [...auditLogKeys.list(params), identity] as const;
export const auditDetailKey = (eventId: string, identity: string) => [...auditLogKeys.detail(eventId), identity] as const;
export const isAuditKeyOf = (queryKey: QueryKey, identity: string): boolean => queryKey.at(-1) === identity;
