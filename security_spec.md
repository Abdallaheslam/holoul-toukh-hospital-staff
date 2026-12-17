# Security Specification — HOLOUL Toukh Hospital Staff Onboarding

## 1. Data Invariants
1. Every registration document in `/registrations/{registrationId}` must have a matching atomic lock document in `/nationalIdLocks/{nationalIdHash}` created in the same batch (`existsAfter` / `getAfter` enforced in both directions).
2. Unauthenticated public users can ONLY create a new registration with `approvalStatus == 'PENDING_REVIEW'`, `accountCreationStatus == 'NOT_CREATED'`, and `hospital == 'Toukh Hospital'`. They can NEVER read, list, update, or delete any registration, lock, admin allowlist, or audit log.
3. No password, temporary password, PIN, or credential field is permitted in any document (`hasOnly` key allowlist).
4. National ID (`^[23][0-9]{13}$`) and Egyptian mobile number (`^01[0125][0-9]{8}$`) are strictly validated and only readable by verified administrators (`isAdmin()`).
5. `createdAt` and `updatedAt` must strictly equal `request.time`; `registrationId`, `nationalIdHash`, and `createdAt` are immutable once created.
6. Audit logs in `/auditLogs/{logId}` are append-only by admins (`allow update, delete: if false`) with `actorUid == request.auth.uid` and `createdAt == request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated PII Read**: Unauthenticated `get` or `list` on `/registrations` -> `PERMISSION_DENIED`.
2. **Signed-in Non-Admin PII Read**: Authenticated Google user not in `/adminAllowlist` and not bootstrapped admin `get`/`list` on `/registrations` -> `PERMISSION_DENIED`.
3. **Unverified Email Admin Spoof**: Token claiming admin email with `email_verified: false` -> `PERMISSION_DENIED`.
4. **Pre-Approved Public Submission**: Public `create` on `/registrations` with `approvalStatus: "APPROVED"` -> `PERMISSION_DENIED`.
5. **Pre-Active OPS Account Spoof**: Public `create` on `/registrations` with `accountCreationStatus: "ACTIVE"` -> `PERMISSION_DENIED`.
6. **Shadow Password Field**: Public `create` on `/registrations` including `"temporaryPassword": "123456"` -> `PERMISSION_DENIED`.
7. **Duplicate National ID Bypass**: Second `create` batch targeting existing `/nationalIdLocks/{nidHash}` -> `PERMISSION_DENIED` (update blocked).
8. **Orphan Registration Without Lock**: Public `create` on `/registrations/{id}` without atomic `/nationalIdLocks/{hash}` in same batch -> `PERMISSION_DENIED`.
9. **Malformed National ID / Injection**: Public `create` with `nationalId: "123"` or 1KB string in `registrationId` -> `PERMISSION_DENIED`.
10. **Non-Toukh Hospital Spoof**: Public `create` with `hospital: "Other Hospital"` or `department: "CARDIO"` -> `PERMISSION_DENIED`.
11. **Timestamp Forgery**: Public `create` with client-backdated `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
12. **Audit Log Tampering**: Admin attempting `update` or `delete` on `/auditLogs/{logId}` -> `PERMISSION_DENIED`.
