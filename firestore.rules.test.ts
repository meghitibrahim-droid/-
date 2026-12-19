/**
 * Security test specification for the "Dirty Dozen" adversarial payloads
 * against firestore.rules for متوسطة بوخبزة المشري.
 * Run with @firebase/rules-unit-testing against the Firestore emulator.
 */

export const dirtyDozenSecurityCases = [
  {
    name: '1. Unauthenticated Student Read',
    auth: null,
    operation: 'get',
    path: 'students/stu_01',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Unverified Email Admin Spoof',
    auth: { uid: 'spoof_uid', email: 'meghitibrahim@gmail.com', email_verified: false },
    operation: 'create',
    path: 'students/stu_01',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. Unauthorized Signed-In User List Scrape',
    auth: { uid: 'random_uid', email: 'outsider@example.com', email_verified: true },
    operation: 'list',
    path: 'students',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. Self-Assigned Admin Escalation',
    auth: { uid: 'random_uid', email: 'outsider@example.com', email_verified: true },
    operation: 'create',
    path: 'admins/random_uid',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Shadow Field Injection on Student Create',
    auth: { uid: 'admin_uid', email: 'meghitibrahim@gmail.com', email_verified: true },
    operation: 'create',
    path: 'students/stu_01',
    payload: { isExempt: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Resource Poisoning on Document ID (>128 chars)',
    auth: { uid: 'admin_uid', email: 'meghitibrahim@gmail.com', email_verified: true },
    operation: 'create',
    path: `students/${'a'.repeat(200)}`,
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Orphaned Absence Record (nonexistent studentId)',
    auth: { uid: 'admin_uid', email: 'meghitibrahim@gmail.com', email_verified: true },
    operation: 'create',
    path: 'absences/abs_01',
    payload: { studentId: 'nonexistent_student' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. Fake Client Timestamp on Absence Create',
    auth: { uid: 'admin_uid', email: 'meghitibrahim@gmail.com', email_verified: true },
    operation: 'create',
    path: 'absences/abs_01',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Creator UID Spoofing on Absence Create',
    auth: { uid: 'admin_uid', email: 'meghitibrahim@gmail.com', email_verified: true },
    operation: 'create',
    path: 'absences/abs_01',
    payload: { recordedBy: 'another_staff_uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Immortal Field Tampering on Student Update',
    auth: { uid: 'admin_uid', email: 'meghitibrahim@gmail.com', email_verified: true },
    operation: 'update',
    path: 'students/stu_01',
    payload: { createdBy: 'another_uid' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Value Type Poisoning on Absence Update',
    auth: { uid: 'admin_uid', email: 'meghitibrahim@gmail.com', email_verified: true },
    operation: 'update',
    path: 'absences/abs_01',
    payload: { status: 'invalid_status' },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Blanket List Query Without School Scope',
    auth: { uid: 'admin_uid', email: 'meghitibrahim@gmail.com', email_verified: true },
    operation: 'list',
    path: 'absences',
    query: 'no_where_clause',
    expected: 'PERMISSION_DENIED',
  },
];
