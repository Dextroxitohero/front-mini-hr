export {
  MOCK_EFFECTIVE_PERMISSIONS,
  MOCK_OTHER_TENANT_ID,
  MOCK_PERMISSIONS,
  MOCK_PLATFORM_ROLES,
  MOCK_ROLES,
  MOCK_ROLE_ASSIGNMENTS,
  MOCK_SESSION_ROLE_IDS,
  MOCK_TENANT_ID,
  MOCK_TENANT_ROLES,
  buildRbacErrorEnvelope,
  mockErrorMessage,
} from './fixtures';
export {
  createMockError,
  createMockRbacApi,
  deriveAuthorizationContext,
  type MockRbacApiOptions,
  type RbacMockFailure,
  type RbacMockOperation,
} from './mock-rbac-api';
