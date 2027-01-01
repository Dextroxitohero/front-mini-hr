/** Datos mock tipados de 12-audit (§13, `propuesto`). */
import type { AuditEvent } from '../api/types';

const TENANT = 'mock-tenant';
const HOUR_MS = 3_600_000;

type Template = Pick<AuditEvent, 'action' | 'resourceType' | 'resourceId'> & Partial<AuditEvent>;

/** Todas las acciones conocidas, denegaciones, un recurso `null`, el actor de sistema y una acción que la UI no conoce. */
const TENANT_TEMPLATES: readonly Template[] = [
  {
    action: 'role.permissions.update',
    resourceType: 'role',
    resourceId: 'role-tenant-supervisor',
    changes: [
      { field: 'permissions', change: 'added' },
      { field: 'permissions', change: 'removed' },
    ],
  },
  { action: 'role.create', resourceType: 'role', resourceId: null, outcome: 'denied', reason: 'permission_not_held' },
  {
    action: 'role.update',
    resourceType: 'role',
    resourceId: 'role-tenant-payroll',
    changes: [
      { field: 'name', change: 'updated' },
      { field: 'description', change: 'unset' },
    ],
  },
  {
    action: 'role-assignment.create',
    resourceType: 'role-assignment',
    resourceId: 'mock-membership-supervisor/role-tenant-supervisor',
    companyId: 'mock-company-norte',
    changes: [{ field: 'roleId', change: 'set' }],
  },
  {
    action: 'notification-message.retry',
    resourceType: 'notification-message',
    resourceId: 'mock-notification-failed-retryable',
    actor: { type: 'system', id: null },
    requestId: null,
  },
  {
    action: 'notification-preference.update',
    resourceType: 'notification-preference',
    resourceId: 'mock-tenant-admin',
    changes: [{ field: 'welcome/email', change: 'updated' }],
  },
  { action: 'role-assignment.delete', resourceType: 'role-assignment', resourceId: 'mock-membership-new/role-tenant-payroll' },
  { action: 'role.delete', resourceType: 'role', resourceId: 'role-tenant-admin', outcome: 'denied', reason: 'role_immutable' },
  { action: 'role.create', resourceType: 'role', resourceId: 'role-tenant-payroll', changes: [{ field: 'name', change: 'set' }] },
  { action: 'role.archive', resourceType: 'role', resourceId: 'role-tenant-payroll' },
];

function buildEvent(template: Template, prefix: string, index: number, now: Date): AuditEvent {
  const number = String(index + 1).padStart(3, '0');
  return {
    id: `${prefix}-${number}`,
    occurredAt: new Date(now.getTime() - (index * 18 + 1) * HOUR_MS).toISOString(),
    actor: { type: 'user', id: 'mock-tenant-admin' },
    tenantId: TENANT,
    companyId: null,
    requestId: `${prefix}-req-${number}`,
    outcome: 'succeeded',
    reason: null,
    changes: [],
    ...template,
  };
}

/**
 * Eventos relativos a `now`, para que el periodo por defecto (30 días) nunca quede vacío: 45 del tenant mock, uno cada 18 horas
 * (más de una página en 30 días y algunos anteriores), dos de plataforma y uno de otro tenant que nunca debe verse.
 */
export function buildMockAuditEvents(now: Date): AuditEvent[] {
  const platform = { actor: { type: 'platform', id: 'mock-superadmin' }, tenantId: null } as const;
  return [
    ...Array.from({ length: 45 }, (_, index) =>
      buildEvent(TENANT_TEMPLATES[index % TENANT_TEMPLATES.length]!, 'mock-audit-event', index, now),
    ),
    ...[
      { ...platform, action: 'role.update', resourceType: 'role', resourceId: 'role-platform-superadmin', outcome: 'denied', reason: 'platform_read_only' },
      { ...platform, action: 'audit-export.create', resourceType: 'audit-export', resourceId: null },
    ].map((template, index) => buildEvent(template, 'mock-audit-platform', index, now)),
    buildEvent(
      { action: 'role.create', resourceType: 'role', resourceId: 'role-other-tenant-auditor', tenantId: 'mock-other-tenant' },
      'mock-audit-other-tenant',
      0,
      now,
    ),
  ];
}
