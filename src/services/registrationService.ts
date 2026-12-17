import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
  deleteDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  type AccountCreationStatus,
  type AdminAllowlistEntry,
  type AuditAction,
  BOOTSTRAPPED_ADMIN_EMAIL,
  type DepartmentCode,
  type StaffCategory,
  type StaffRegistration,
} from '../types';
import {
  generateRegistrationId,
  sha256Hex,
  validateEgyptianNationalId,
  validateEgyptianPhone,
} from '../utils/validation';

export interface PublicRegistrationInput {
  fullName: string;
  nationalId: string;
  phone: string;
  jobTitle: string;
  staffCategory: StaffCategory;
  department: DepartmentCode;
}

export async function submitPublicRegistration(
  input: PublicRegistrationInput
): Promise<{ registrationId: string }> {
  const fullName = input.fullName.trim();
  const nidCheck = validateEgyptianNationalId(input.nationalId);
  const phoneCheck = validateEgyptianPhone(input.phone);
  const jobTitle = input.jobTitle.trim();

  if (fullName.length < 5 || fullName.length > 120) {
    throw new Error('INVALID_FULL_NAME');
  }
  if (!nidCheck.valid) {
    throw new Error(`INVALID_NID_${nidCheck.errorCode || 'FORMAT'}`);
  }
  if (!phoneCheck.valid) {
    throw new Error('INVALID_PHONE');
  }
  if (jobTitle.length < 2 || jobTitle.length > 80) {
    throw new Error('INVALID_JOB_TITLE');
  }

  const registrationId = generateRegistrationId();
  const nationalIdHash = await sha256Hex(nidCheck.normalized);
  const nationalIdLast4 = nidCheck.normalized.slice(-4);

  const batch = writeBatch(db);
  const regRef = doc(db, 'registrations', registrationId);
  const lockRef = doc(db, 'nationalIdLocks', nationalIdHash);

  batch.set(regRef, {
    registrationId,
    fullName,
    nationalId: nidCheck.normalized,
    nationalIdHash,
    nationalIdLast4,
    phone: phoneCheck.normalized,
    jobTitle,
    staffCategory: input.staffCategory,
    department: input.department,
    hospital: 'Toukh Hospital',
    approvalStatus: 'PENDING_REVIEW',
    accountCreationStatus: 'NOT_CREATED',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(lockRef, {
    registrationId,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { registrationId };
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
    if (msg.includes('permission') || msg.includes('already exists') || msg.includes('missing or insufficient')) {
      throw new Error('DUPLICATE_NATIONAL_ID');
    }
    throw error;
  }
}

export async function checkIsAuthorizedAdmin(email: string | null | undefined): Promise<boolean> {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (normalized === BOOTSTRAPPED_ADMIN_EMAIL) return true;

  const path = `adminAllowlist/${normalized}`;
  try {
    const snap = await getDoc(doc(db, 'adminAllowlist', normalized));
    return snap.exists();
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('insufficient')) {
      return false;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function logAuditEvent(params: {
  action: AuditAction;
  targetRegistrationId: string;
  targetName: string;
  details: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) return;

  const logId = `LOG-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
  const path = `auditLogs/${logId}`;
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      action: params.action,
      actorEmail: user.email.toLowerCase(),
      actorUid: user.uid,
      targetRegistrationId: params.targetRegistrationId.slice(0, 40),
      targetName: params.targetName.slice(0, 120),
      details: params.details.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function approveRegistration(
  reg: StaffRegistration,
  reviewNotes = ''
): Promise<void> {
  const user = auth.currentUser;
  if (!user?.email) throw new Error('Unauthorized');

  const path = `registrations/${reg.registrationId}`;
  const batch = writeBatch(db);
  batch.update(doc(db, 'registrations', reg.registrationId), {
    approvalStatus: 'APPROVED',
    accountCreationStatus: reg.accountCreationStatus || 'NOT_CREATED',
    reviewNotes: reviewNotes.trim().slice(0, 500),
    reviewedBy: user.email.toLowerCase(),
    reviewedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const logId = `LOG-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
  batch.set(doc(db, 'auditLogs', logId), {
    action: 'APPROVE',
    actorEmail: user.email.toLowerCase(),
    actorUid: user.uid,
    targetRegistrationId: reg.registrationId,
    targetName: reg.fullName.slice(0, 120),
    details: `Approved ${reg.staffCategory} (${reg.department}) for HOSPITAL OPS handover.`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function rejectRegistration(
  reg: StaffRegistration,
  reviewNotes: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user?.email) throw new Error('Unauthorized');

  const path = `registrations/${reg.registrationId}`;
  const batch = writeBatch(db);
  batch.update(doc(db, 'registrations', reg.registrationId), {
    approvalStatus: 'REJECTED',
    accountCreationStatus: 'NOT_CREATED',
    reviewNotes: (reviewNotes.trim() || 'Rejected during administrator review.').slice(0, 500),
    reviewedBy: user.email.toLowerCase(),
    reviewedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const logId = `LOG-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
  batch.set(doc(db, 'auditLogs', logId), {
    action: 'REJECT',
    actorEmail: user.email.toLowerCase(),
    actorUid: user.uid,
    targetRegistrationId: reg.registrationId,
    targetName: reg.fullName.slice(0, 120),
    details: `Rejected registration. Reason: ${(reviewNotes.trim() || 'Needs verification').slice(0, 200)}`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateAccountCreationStatus(
  reg: StaffRegistration,
  newStatus: AccountCreationStatus,
  opsReferenceCode?: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user?.email) throw new Error('Unauthorized');
  if (reg.approvalStatus !== 'APPROVED' && newStatus !== 'NOT_CREATED') {
    throw new Error('Registration must be APPROVED before OPS account provisioning.');
  }

  const path = `registrations/${reg.registrationId}`;
  const batch = writeBatch(db);
  batch.update(doc(db, 'registrations', reg.registrationId), {
    accountCreationStatus: newStatus,
    opsReferenceCode: (opsReferenceCode || reg.opsReferenceCode || '').trim().slice(0, 60),
    reviewedBy: user.email.toLowerCase(),
    updatedAt: serverTimestamp(),
  });

  const logId = `LOG-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
  batch.set(doc(db, 'auditLogs', logId), {
    action: 'ACCOUNT_STATUS_UPDATE',
    actorEmail: user.email.toLowerCase(),
    actorUid: user.uid,
    targetRegistrationId: reg.registrationId,
    targetName: reg.fullName.slice(0, 120),
    details: `OPS account status changed from ${reg.accountCreationStatus} to ${newStatus}${
      opsReferenceCode ? ` (Ref: ${opsReferenceCode.trim()})` : ''
    }.`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function editRegistrationRecord(
  reg: StaffRegistration,
  updates: {
    fullName: string;
    nationalId: string;
    phone: string;
    jobTitle: string;
    staffCategory: StaffCategory;
    department: DepartmentCode;
    reviewNotes: string;
  }
): Promise<void> {
  const user = auth.currentUser;
  if (!user?.email) throw new Error('Unauthorized');

  const nidCheck = validateEgyptianNationalId(updates.nationalId);
  if (!nidCheck.valid) {
    throw new Error(`INVALID_NID_${nidCheck.errorCode || 'FORMAT'}`);
  }
  const phoneCheck = validateEgyptianPhone(updates.phone);
  if (!phoneCheck.valid) {
    throw new Error('INVALID_PHONE');
  }

  const newHash = await sha256Hex(nidCheck.normalized);
  const newLast4 = nidCheck.normalized.slice(-4);
  const path = `registrations/${reg.registrationId}`;
  const batch = writeBatch(db);

  if (newHash !== reg.nationalIdHash) {
    batch.delete(doc(db, 'nationalIdLocks', reg.nationalIdHash));
    batch.set(doc(db, 'nationalIdLocks', newHash), {
      registrationId: reg.registrationId,
      createdAt: serverTimestamp(),
    });
  }

  batch.update(doc(db, 'registrations', reg.registrationId), {
    fullName: updates.fullName.trim().slice(0, 120),
    nationalId: nidCheck.normalized,
    nationalIdHash: newHash,
    nationalIdLast4: newLast4,
    phone: phoneCheck.normalized,
    jobTitle: updates.jobTitle.trim().slice(0, 80),
    staffCategory: updates.staffCategory,
    department: updates.department,
    reviewNotes: updates.reviewNotes.trim().slice(0, 500),
    reviewedBy: user.email.toLowerCase(),
    updatedAt: serverTimestamp(),
  });

  const logId = `LOG-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
  batch.set(doc(db, 'auditLogs', logId), {
    action: 'EDIT',
    actorEmail: user.email.toLowerCase(),
    actorUid: user.uid,
    targetRegistrationId: reg.registrationId,
    targetName: updates.fullName.trim().slice(0, 120),
    details: `Edited staff record (${updates.department} · ${updates.staffCategory}).`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    if (msg.includes('permission') && newHash !== reg.nationalIdHash) {
      throw new Error('DUPLICATE_NATIONAL_ID');
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteRegistrationRecord(reg: StaffRegistration): Promise<void> {
  const user = auth.currentUser;
  if (!user?.email) throw new Error('Unauthorized');

  const path = `registrations/${reg.registrationId}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'registrations', reg.registrationId));
  batch.delete(doc(db, 'nationalIdLocks', reg.nationalIdHash));

  const logId = `LOG-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
  batch.set(doc(db, 'auditLogs', logId), {
    action: 'DELETE',
    actorEmail: user.email.toLowerCase(),
    actorUid: user.uid,
    targetRegistrationId: reg.registrationId,
    targetName: reg.fullName.slice(0, 120),
    details: `Deleted registration ${reg.registrationId} and released National ID lock.`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAdminAllowlist(): Promise<AdminAllowlistEntry[]> {
  const path = 'adminAllowlist';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AdminAllowlistEntry);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addAdminToAllowlist(email: string, displayName: string): Promise<void> {
  const user = auth.currentUser;
  if (!user?.email) throw new Error('Unauthorized');
  const normalizedEmail = email.trim().toLowerCase();
  const path = `adminAllowlist/${normalizedEmail}`;
  const batch = writeBatch(db);

  batch.set(doc(db, 'adminAllowlist', normalizedEmail), {
    email: normalizedEmail,
    displayName: displayName.trim().slice(0, 100),
    role: 'ADMIN',
    addedBy: user.email.toLowerCase(),
    createdAt: serverTimestamp(),
  });

  const logId = `LOG-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
  batch.set(doc(db, 'auditLogs', logId), {
    action: 'ADMIN_ADDED',
    actorEmail: user.email.toLowerCase(),
    actorUid: user.uid,
    targetRegistrationId: 'ADMIN-ROLE',
    targetName: normalizedEmail,
    details: `Granted HOLOUL admin access to ${displayName.trim()} (${normalizedEmail}).`,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeAdminFromAllowlist(email: string): Promise<void> {
  const user = auth.currentUser;
  if (!user?.email) throw new Error('Unauthorized');
  const normalizedEmail = email.trim().toLowerCase();
  if (normalizedEmail === BOOTSTRAPPED_ADMIN_EMAIL) {
    throw new Error('Cannot remove primary bootstrapped administrator.');
  }

  const path = `adminAllowlist/${normalizedEmail}`;
  try {
    await deleteDoc(doc(db, 'adminAllowlist', normalizedEmail));
    await logAuditEvent({
      action: 'ADMIN_REMOVED',
      targetRegistrationId: 'ADMIN-ROLE',
      targetName: normalizedEmail,
      details: `Revoked HOLOUL admin access for ${normalizedEmail}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

