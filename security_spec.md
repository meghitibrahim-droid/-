# Security Specification — متوسطة بوخبزة المشري (School Absence System)

## 1. Data Invariants
1. **Verified School Staff Only**: Only authenticated users with `email_verified == true` who are either the bootstrapped administrator (`meghitibrahim@gmail.com`), listed in `/admins/{uid}`, or listed as `active == true` in `/staff/{uid}` can read or write school records.
2. **PII Isolation**: Student parent phone numbers (`parentPhone`), staff emails, and absence records are strictly protected. Unauthenticated or unauthorized users have zero read/list/write access.
3. **Referential & Tenant Integrity**:
   - Every `Student`, `AbsenceRecord`, `ParentNotification`, and `SchoolSettings` document must carry `schoolId == 'boukhebza_mechri'`.
   - Every `AbsenceRecord` created must reference an existing `/students/{studentId}` document (`exists(...)`).
   - Every `ParentNotification` created must reference an existing `/absences/{absenceId}` and `/students/{studentId}` document.
4. **Identity & Temporal Integrity**:
   - `createdBy` / `recordedBy` / `sentBy` / `updatedBy` must equal `request.auth.uid` on create/update.
   - `createdAt` and `updatedAt` must equal `request.time` (server timestamp). `createdAt` and `createdBy` are immutable after creation.
5. **Action-Based Updates & Strict Keys**:
   - All creates require exact `hasAll` and `hasOnly` field sets.
   - All updates use `affectedKeys().hasOnly(...)` action branches and re-run the `isValid*` validation helper.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Student Read**: Anonymous client attempts `get /students/stu_1` -> `PERMISSION_DENIED`.
2. **Unverified Email Admin Spoof**: User with `email_verified: false` and spoofed email attempts write to `/students/stu_1` -> `PERMISSION_DENIED`.
3. **Unauthorized Signed-In User List Scrape**: Random Google user not in `/admins` or `/staff` attempts `list /students` -> `PERMISSION_DENIED`.
4. **Self-Assigned Admin Escalation**: Non-admin user attempts `create /admins/{theirUid}` or `create /staff/{theirUid}` -> `PERMISSION_DENIED`.
5. **Shadow Field Injection on Student Create**: Authorized staff sends extra field `isExempt: true` on `/students/stu_1` -> `PERMISSION_DENIED`.
6. **1MB Resource Poisoning on Document ID**: Staff attempts `create /students/{2000-char-id}` -> `PERMISSION_DENIED` (`isValidId` rejects).
7. **Orphaned Absence Record**: Staff attempts `create /absences/abs_1` with nonexistent `studentId: 'ghost_student'` -> `PERMISSION_DENIED`.
8. **Fake Client Timestamp**: Staff creates `/absences/abs_1` with backdated `createdAt` instead of `request.time` -> `PERMISSION_DENIED`.
9. **Creator UID Spoofing**: Staff creates `/absences/abs_1` with `recordedBy: 'other_uid'` -> `PERMISSION_DENIED`.
10. **Immortal Field Tampering**: Staff updates `/students/stu_1` attempting to alter `createdAt` or `createdBy` -> `PERMISSION_DENIED`.
11. **Value Type Poisoning on Update**: Staff updates `/absences/abs_1` setting `status: 'hacked'` or `reason` > 300 chars -> `PERMISSION_DENIED`.
12. **Blanket List Query Without School Scope**: Client attempts `list /absences` without matching `schoolId == 'boukhebza_mechri'` -> `PERMISSION_DENIED`.
