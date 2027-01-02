# Firestore Security Specification

## 1. Data Invariants
1. **Identity & Role Integrity**: Only the bootstrapped administrator (`monishd885@gmail.com` with `email_verified == true`) or entries in `/admins/{uid}` possess administrative privileges. Users cannot self-assign `role: "admin"` or escalate roles in `/users/{userId}`.
2. **Student PII Isolation**: Student records containing `parentContact` and `loginUsername` are strictly restricted to Admins, the linked student (`resource.data.userId == request.auth.uid`), or the assigned bus driver (`resource.data.driverUid == request.auth.uid`).
3. **Immutable Boarding Verification**: Boarding records (`VERIFIED`) cannot be fabricated by students or drivers; only Admins (or authenticated backend sync from genuine ESP32 hardware scans) may write `/boardingRecords`.
4. **Persistent Alert Audit Trail**: Unresolved alerts in `/notifications` cannot be permanently deleted by users; `dismiss` only appends the actor's UID to `dismissedBy` while `resolvedStatus` stays `unresolved`, and every action appends an immutable record to `/alertHistory`.
5. **Temporal Integrity**: `createdAt` and `updatedAt` timestamps must match `request.time` on creation and update.
6. **Path & Payload Bounding**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and every string/array field has strict `size()` bounds.

## 2. The "Dirty Dozen" Malicious Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Student Read**: Anonymous `get(/students/stu_01)` -> Denied.
2. **Self-Role Escalation**: Student `create(/users/stu_uid, { role: "admin", ... })` -> Denied.
3. **Profile Role Tampering**: Student `update(/users/stu_uid, { role: "admin" })` -> Denied.
4. **Shadow Ghost Field Injection**: Admin or Driver `update(/notifications/notif_01, { resolvedStatus: "resolved", ghostVerified: true })` -> Denied via `hasOnly`.
5. **Email Spoofing**: Unverified token (`email: "monishd885@gmail.com", email_verified: false`) attempting admin read/write -> Denied.
6. **Cross-Student PII Leak**: Student A `get(/students/stu_B)` or `list(/students)` without `userId == request.auth.uid` -> Denied.
7. **Driver Modifying Student Identity**: Driver `update(/students/stu_01, { rfidUid: "DE:AD:BE:EF" })` -> Denied.
8. **Student Forging Boarding Record**: Student `create(/boardingRecords/rec_fake, { verificationStatus: "VERIFIED", ... })` -> Denied.
9. **Permanent Alert Deletion**: Non-admin or client `delete(/notifications/notif_01)` -> Denied.
10. **Immutable Audit Tampering**: Anyone `update(/alertHistory/hist_01)` or `delete(/alertHistory/hist_01)` -> Denied.
11. **ID Poisoning**: Creating `/students/<1500_char_id>` or ID containing `/` or `$` -> Denied via `isValidId()`.
12. **Client Timestamp Spoofing**: Writing `createdAt` different from `request.time` -> Denied.
