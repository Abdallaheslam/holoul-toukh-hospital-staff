import type { Timestamp } from 'firebase/firestore';

export type StaffCategory = 'Doctor' | 'Nursing';

export type DepartmentCode = 'ICU1' | 'ICU2' | 'ICU3' | 'CCU' | 'NICU';

export type ApprovalStatus = 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';

export type AccountCreationStatus =
  | 'NOT_CREATED'
  | 'CREATED'
  | 'ACTIVATION_PENDING'
  | 'ACTIVE';

export type Language = 'en' | 'ar';

export interface StaffRegistration {
  registrationId: string;
  fullName: string;
  nationalId: string;
  nationalIdHash: string;
  nationalIdLast4: string;
  phone: string;
  jobTitle: string;
  staffCategory: StaffCategory;
  department: DepartmentCode;
  hospital: 'Toukh Hospital';
  approvalStatus: ApprovalStatus;
  accountCreationStatus: AccountCreationStatus;
  reviewNotes?: string;
  reviewedBy?: string;
  reviewedAt?: Timestamp | Date | null;
  opsReferenceCode?: string;
  createdAt: Timestamp | Date;
  updatedAt: Timestamp | Date;
}

export interface AdminAllowlistEntry {
  email: string;
  displayName: string;
  role: 'SUPER_ADMIN' | 'ADMIN';
  addedBy: string;
  createdAt: Timestamp | Date;
}

export type AuditAction =
  | 'APPROVE'
  | 'REJECT'
  | 'EDIT'
  | 'ACCOUNT_STATUS_UPDATE'
  | 'EXPORT_XLSX'
  | 'EXPORT_CSV'
  | 'EXPORT_HANDOVER'
  | 'SHEETS_SYNC'
  | 'DELETE'
  | 'ADMIN_ADDED'
  | 'ADMIN_REMOVED';

export interface AuditLogEntry {
  id: string;
  action: AuditAction;
  actorEmail: string;
  actorUid: string;
  targetRegistrationId: string;
  targetName: string;
  details: string;
  createdAt: Timestamp | Date;
}

export const DEPARTMENTS: DepartmentCode[] = ['ICU1', 'ICU2', 'ICU3', 'CCU', 'NICU'];

export const STAFF_CATEGORIES: StaffCategory[] = ['Doctor', 'Nursing'];

export const ACCOUNT_STATUSES: AccountCreationStatus[] = [
  'NOT_CREATED',
  'CREATED',
  'ACTIVATION_PENDING',
  'ACTIVE',
];

export const BOOTSTRAPPED_ADMIN_EMAIL = 'abdallaheslam815@gmail.com';
