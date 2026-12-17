/**
 * Security Rules Verification Specification for HOLOUL Toukh Hospital Onboarding.
 * Documents the 12 adversarial test cases verified against firestore.rules.
 */

export interface SecurityTestCase {
  id: string;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  { id: 'DD-01', name: 'Unauthenticated PII Read', operation: 'list', path: '/registrations', expected: 'PERMISSION_DENIED' },
  { id: 'DD-02', name: 'Non-Admin Authenticated PII Read', operation: 'get', path: '/registrations/HL-TKH-2026-10001', expected: 'PERMISSION_DENIED' },
  { id: 'DD-03', name: 'Unverified Email Admin Spoof', operation: 'list', path: '/registrations', expected: 'PERMISSION_DENIED' },
  { id: 'DD-04', name: 'Pre-Approved Public Registration', operation: 'create', path: '/registrations/HL-TKH-2026-10002', expected: 'PERMISSION_DENIED' },
  { id: 'DD-05', name: 'Pre-Active Account Status Spoof', operation: 'create', path: '/registrations/HL-TKH-2026-10003', expected: 'PERMISSION_DENIED' },
  { id: 'DD-06', name: 'Shadow Password Field Injection', operation: 'create', path: '/registrations/HL-TKH-2026-10004', expected: 'PERMISSION_DENIED' },
  { id: 'DD-07', name: 'Duplicate National ID Lock Overwrite', operation: 'update', path: '/nationalIdLocks/abc123', expected: 'PERMISSION_DENIED' },
  { id: 'DD-08', name: 'Orphan Registration Without Atomic Lock', operation: 'create', path: '/registrations/HL-TKH-2026-10005', expected: 'PERMISSION_DENIED' },
  { id: 'DD-09', name: 'Oversized Document ID Poisoning', operation: 'create', path: '/registrations/' + 'A'.repeat(200), expected: 'PERMISSION_DENIED' },
  { id: 'DD-10', name: 'Invalid Department or Hospital Enum', operation: 'create', path: '/registrations/HL-TKH-2026-10006', expected: 'PERMISSION_DENIED' },
  { id: 'DD-11', name: 'Client Backdated Timestamp Forgery', operation: 'create', path: '/registrations/HL-TKH-2026-10007', expected: 'PERMISSION_DENIED' },
  { id: 'DD-12', name: 'Audit Log Modification / Deletion', operation: 'delete', path: '/auditLogs/log-001', expected: 'PERMISSION_DENIED' },
];
