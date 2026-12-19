import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  ARCHIVE_SECTIONS,
  LEVEL_SHORT_PREFIX,
  LEVEL_TO_YEAR_LABEL,
  SCHOOL_ID,
  type AbsenceRecord,
  type AcademicYearArchiveData,
  type AcademicYearChunkSection,
  type AcademicYearRecord,
  type AcademicYearStatus,
  type AttendanceCheckin,
  type AwlyaaExternalAccount,
  type MiddleLevel,
  type ParentNotification,
  type Student,
  type SubjectGradeRecord,
} from '../types/school';

const IDB_NAME = 'bm_academic_years_db_v1';
const IDB_STORE = 'archives';
const CHUNK_CHAR_LIMIT = 500_000;
const REGISTRY_LOCAL_KEY = 'bm_academic_years_registry_v1';

export function makeYearId(startYear: number, endYear: number): string {
  return `${Math.trunc(startYear)}_${Math.trunc(endYear)}`;
}

export function formatYearLabel(startYear: number, endYear: number): string {
  return `${Math.trunc(startYear)} / ${Math.trunc(endYear)}`;
}

export function parseAcademicYearLabel(label: string): { startYear: number; endYear: number } {
  const m = String(label || '').match(/(\d{4})\D+(\d{4})/);
  if (m) {
    const startYear = Number(m[1]);
    const endYear = Number(m[2]);
    if (startYear >= 2000 && startYear <= 2100 && endYear === startYear + 1) {
      return { startYear, endYear };
    }
  }
  return { startYear: 2026, endYear: 2027 };
}

export function buildDefaultCurrentYearRecord(
  yearLabel: string,
  counts: {
    studentCount: number;
    checkinCount: number;
    absenceCount: number;
    notificationCount: number;
    subjectGradesCount: number;
    awlyaaCount: number;
  },
): AcademicYearRecord {
  const { startYear, endYear } = parseAcademicYearLabel(yearLabel);
  return {
    id: makeYearId(startYear, endYear),
    schoolId: SCHOOL_ID,
    yearLabel: formatYearLabel(startYear, endYear),
    startYear,
    endYear,
    status: 'active',
    isCurrent: true,
    notes: 'السنة الدراسية الحالية (بيانات التشغيل المباشر)',
    studentCount: counts.studentCount,
    checkinCount: counts.checkinCount,
    absenceCount: counts.absenceCount,
    notificationCount: counts.notificationCount,
    subjectGradesCount: counts.subjectGradesCount,
    awlyaaCount: counts.awlyaaCount,
    lastSnapshotAt: '',
    createdBy: 'system',
  };
}

// ---------------------------------------------------------
// IndexedDB Offline Archive Cache
// ---------------------------------------------------------

function openArchiveDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains(IDB_STORE)) {
        idb.createObjectStore(IDB_STORE, { keyPath: 'yearId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open archive DB'));
  });
}

async function saveArchiveLocally(archive: AcademicYearArchiveData): Promise<void> {
  try {
    const idb = await openArchiveDb();
    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(archive);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IDB put failed'));
    });
    idb.close();
  } catch {
    // non-fatal on restricted webviews
  }
}

async function readArchiveLocally(yearId: string): Promise<AcademicYearArchiveData | null> {
  try {
    const idb = await openArchiveDb();
    const result = await new Promise<AcademicYearArchiveData | null>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(yearId);
      req.onsuccess = () => resolve((req.result as AcademicYearArchiveData) || null);
      req.onerror = () => reject(req.error || new Error('IDB get failed'));
    });
    idb.close();
    return result;
  } catch {
    return null;
  }
}

async function deleteArchiveLocally(yearId: string): Promise<void> {
  try {
    const idb = await openArchiveDb();
    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(yearId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IDB delete failed'));
    });
    idb.close();
  } catch {
    // ignore
  }
}

function readLocalRegistry(): AcademicYearRecord[] {
  try {
    const raw = window.localStorage.getItem(REGISTRY_LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AcademicYearRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalRegistry(list: AcademicYearRecord[]): void {
  try {
    window.localStorage.setItem(REGISTRY_LOCAL_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

function sortYearsDesc(list: AcademicYearRecord[]): AcademicYearRecord[] {
  return [...list].sort((a, b) => {
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
    return b.startYear - a.startYear;
  });
}

// ---------------------------------------------------------
// Firestore Registry Subscription & Mutations
// ---------------------------------------------------------

export function subscribeAcademicYears(
  onData: (years: AcademicYearRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const localInitial = readLocalRegistry();
  if (localInitial.length > 0) {
    onData(sortYearsDesc(localInitial));
  }

  const path = 'academicYears';
  const q = query(
    collection(db, path),
    where('schoolId', '==', SCHOOL_ID),
    limit(50),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: AcademicYearRecord[] = snapshot.docs.map((d) => {
        const data = d.data() as Omit<AcademicYearRecord, 'id'>;
        return {
          id: d.id,
          schoolId: SCHOOL_ID,
          yearLabel: data.yearLabel || d.id.replace('_', ' / '),
          startYear: Number(data.startYear) || 2026,
          endYear: Number(data.endYear) || 2027,
          status: data.status || 'archived',
          isCurrent: Boolean(data.isCurrent),
          notes: data.notes || '',
          studentCount: Number(data.studentCount) || 0,
          checkinCount: Number(data.checkinCount) || 0,
          absenceCount: Number(data.absenceCount) || 0,
          notificationCount: Number(data.notificationCount) || 0,
          subjectGradesCount: Number(data.subjectGradesCount) || 0,
          awlyaaCount: Number(data.awlyaaCount) || 0,
          lastSnapshotAt: data.lastSnapshotAt || '',
          createdBy: data.createdBy || '',
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });
      const sorted = sortYearsDesc(list);
      writeLocalRegistry(sorted);
      onData(sorted);
    },
    (error) => {
      onError?.(error instanceof Error ? error : new Error(String(error)));
    },
  );
}

function serializePlain(arr: unknown[]): string {
  return JSON.stringify(arr, (_k, value) => {
    if (value && typeof value === 'object' && typeof (value as { toDate?: () => Date }).toDate === 'function') {
      return (value as { toDate: () => Date }).toDate().toISOString();
    }
    return value;
  });
}

function splitStringChunks(str: string, maxLen: number): string[] {
  if (!str) return ['[]'];
  const chunks: string[] = [];
  for (let i = 0; i < str.length; i += maxLen) {
    chunks.push(str.slice(i, i + maxLen));
  }
  return chunks.length > 0 ? chunks : ['[]'];
}

export async function saveYearArchiveSnapshot(
  uid: string,
  meta: Omit<AcademicYearRecord, 'createdBy' | 'createdAt' | 'updatedAt' | 'studentCount' | 'checkinCount' | 'absenceCount' | 'notificationCount' | 'subjectGradesCount' | 'awlyaaCount' | 'lastSnapshotAt'>,
  data: {
    students: Student[];
    checkins: AttendanceCheckin[];
    absences: AbsenceRecord[];
    notifications: ParentNotification[];
    awlyaaAccounts: AwlyaaExternalAccount[];
    subjectGrades: SubjectGradeRecord[];
  },
  isExistingCloudDoc: boolean,
  onProgress?: (msg: string) => void,
): Promise<AcademicYearRecord> {
  const savedAt = new Date().toISOString();
  const archivePayload: AcademicYearArchiveData = {
    yearId: meta.id,
    yearLabel: meta.yearLabel,
    savedAt,
    students: data.students,
    checkins: data.checkins,
    absences: data.absences,
    notifications: data.notifications,
    awlyaaAccounts: data.awlyaaAccounts,
    subjectGrades: data.subjectGrades,
  };

  onProgress?.('جاري حفظ النسخة الكاملة على الجهاز (للوصول بدون إنترنت)...');
  await saveArchiveLocally(archivePayload);

  const counts = {
    studentCount: data.students.length,
    checkinCount: data.checkins.length,
    absenceCount: data.absences.length,
    notificationCount: data.notifications.length,
    subjectGradesCount: data.subjectGrades.length,
    awlyaaCount: data.awlyaaAccounts.length,
  };

  const registryRecord: AcademicYearRecord = {
    ...meta,
    ...counts,
    lastSnapshotAt: savedAt,
    createdBy: uid,
  };

  // Save locally in registry cache
  const existingLocal = readLocalRegistry().filter((y) => y.id !== meta.id);
  writeLocalRegistry(sortYearsDesc([registryRecord, ...existingLocal]));

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return registryRecord;
  }

  try {
    onProgress?.('جاري تحديث بطاقة السنة الدراسية في السحابة...');
    const yearRef = doc(db, 'academicYears', meta.id);
    if (isExistingCloudDoc) {
      await updateDoc(yearRef, {
        notes: meta.notes.slice(0, 300),
        status: meta.status,
        ...counts,
        lastSnapshotAt: savedAt,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(yearRef, {
        schoolId: SCHOOL_ID,
        yearLabel: meta.yearLabel.slice(0, 20),
        startYear: Math.trunc(meta.startYear),
        endYear: Math.trunc(meta.endYear),
        status: meta.status,
        isCurrent: meta.isCurrent,
        notes: meta.notes.slice(0, 300),
        ...counts,
        lastSnapshotAt: savedAt,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Write chunked archive payload per section (super quota-efficient!)
    const sectionLabels: Record<AcademicYearChunkSection, string> = {
      students: 'التلاميذ',
      checkins: 'سجل الحضور',
      absences: 'الغيابات والتأخرات',
      notifications: 'إشعارات الأولياء',
      awlyaaAccounts: 'فضاء الأولياء',
      subjectGrades: 'نقاط المواد',
    };

    for (const section of ARCHIVE_SECTIONS) {
      const items = data[section] || [];
      onProgress?.(`جاري أرشفة ${sectionLabels[section]} (${items.length})...`);
      const serialized = serializePlain(items);
      const chunks = splitStringChunks(serialized, CHUNK_CHAR_LIMIT);

      const batch = writeBatch(db);
      for (let idx = 0; idx < chunks.length; idx += 1) {
        const chunkId = `${section}_${idx}`;
        batch.set(doc(db, 'academicYears', meta.id, 'archiveChunks', chunkId), {
          schoolId: SCHOOL_ID,
          yearId: meta.id,
          section,
          chunkIndex: idx,
          chunkCount: chunks.length,
          itemCount: items.length,
          payloadJson: chunks[idx],
          savedBy: uid,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return registryRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `academicYears/${meta.id}`);
  }
}

export async function loadYearArchiveSnapshot(
  yearId: string,
  preferCloud = true,
): Promise<AcademicYearArchiveData | null> {
  const local = await readArchiveLocally(yearId);
  if (local && (!preferCloud || (typeof navigator !== 'undefined' && !navigator.onLine))) {
    return local;
  }

  try {
    const q = query(
      collection(db, 'academicYears', yearId, 'archiveChunks'),
      where('schoolId', '==', SCHOOL_ID),
      limit(200),
    );
    const snap = await getDocs(q);
    if (snap.empty) return local;

    const bySection = new Map<AcademicYearChunkSection, Array<{ idx: number; payload: string }>>();
    for (const d of snap.docs) {
      const data = d.data() as {
        section: AcademicYearChunkSection;
        chunkIndex: number;
        payloadJson: string;
      };
      const arr = bySection.get(data.section) || [];
      arr.push({ idx: Number(data.chunkIndex) || 0, payload: data.payloadJson || '' });
      bySection.set(data.section, arr);
    }

    const decode = <T,>(sec: AcademicYearChunkSection): T[] => {
      const parts = bySection.get(sec);
      if (!parts || parts.length === 0) return [];
      parts.sort((a, b) => a.idx - b.idx);
      const joined = parts.map((p) => p.payload).join('');
      try {
        const parsed = JSON.parse(joined);
        return Array.isArray(parsed) ? (parsed as T[]) : [];
      } catch {
        return [];
      }
    };

    const archive: AcademicYearArchiveData = {
      yearId,
      yearLabel: yearId.replace('_', ' / '),
      savedAt: local?.savedAt || new Date().toISOString(),
      students: decode<Student>('students'),
      checkins: decode<AttendanceCheckin>('checkins'),
      absences: decode<AbsenceRecord>('absences'),
      notifications: decode<ParentNotification>('notifications'),
      awlyaaAccounts: decode<AwlyaaExternalAccount>('awlyaaAccounts'),
      subjectGrades: decode<SubjectGradeRecord>('subjectGrades'),
    };
    await saveArchiveLocally(archive);
    return archive;
  } catch {
    return local;
  }
}

export function promoteStudentsForNewYear(
  students: Student[],
  includeGraduates = false,
): Student[] {
  const nextLevelMap: Record<MiddleLevel, MiddleLevel | null> = {
    '1AM': '2AM',
    '2AM': '3AM',
    '3AM': '4AM',
    '4AM': null,
  };

  const out: Student[] = [];
  for (const stu of students) {
    const nextLevel = nextLevelMap[stu.level];
    if (!nextLevel) {
      if (includeGraduates) {
        out.push({
          ...stu,
          absenceCount: 0,
          lateCount: 0,
          term1Average: '',
          term2Average: '',
          term3Average: '',
          annualAverage: '',
          notes: stu.notes ? `${stu.notes} | متخرج 4م` : 'متخرج من الرابعة متوسط (مرشح BEM)',
        });
      }
      continue;
    }
    const sec = stu.sectionNumber || '1';
    out.push({
      ...stu,
      level: nextLevel,
      yearLabel: LEVEL_TO_YEAR_LABEL[nextLevel],
      className: `${LEVEL_SHORT_PREFIX[nextLevel]}${sec}`,
      absenceCount: 0,
      lateCount: 0,
      term1Average: '',
      term2Average: '',
      term3Average: '',
      annualAverage: '',
      bemAverage: '',
      bemFeeStatus: nextLevel === '4AM' ? 'غير مدفوعة' : 'غير معني',
    });
  }
  return out;
}

export async function updateAcademicYearStatusAndNotes(
  yearId: string,
  status: AcademicYearStatus,
  notes: string,
): Promise<void> {
  const path = `academicYears/${yearId}`;
  try {
    await updateDoc(doc(db, 'academicYears', yearId), {
      status,
      notes: notes.slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAcademicYearRecord(yearId: string): Promise<void> {
  await deleteArchiveLocally(yearId);
  const nextLocal = readLocalRegistry().filter((y) => y.id !== yearId);
  writeLocalRegistry(nextLocal);

  try {
    const snap = await getDocs(
      query(
        collection(db, 'academicYears', yearId, 'archiveChunks'),
        where('schoolId', '==', SCHOOL_ID),
        limit(200),
      ),
    );
    if (!snap.empty) {
      const batch = writeBatch(db);
      for (const d of snap.docs) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }
    await deleteDoc(doc(db, 'academicYears', yearId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `academicYears/${yearId}`);
  }
}

export function exportYearArchiveJson(archive: AcademicYearArchiveData): void {
  const json = serializePlain([archive]);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ارشيف-السنة-الدراسية-${archive.yearId}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function parseYearArchiveJsonFile(file: File): Promise<AcademicYearArchiveData> {
  const text = await file.text();
  const parsed = JSON.parse(text);
  const obj = Array.isArray(parsed) ? parsed[0] : parsed;
  if (!obj || typeof obj !== 'object') {
    throw new Error('صيغة ملف الأرشيف غير صالحة.');
  }
  const safeArr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    yearId: typeof obj.yearId === 'string' ? obj.yearId : '',
    yearLabel: typeof obj.yearLabel === 'string' ? obj.yearLabel : '',
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt : new Date().toISOString(),
    students: safeArr<Student>(obj.students),
    checkins: safeArr<AttendanceCheckin>(obj.checkins),
    absences: safeArr<AbsenceRecord>(obj.absences),
    notifications: safeArr<ParentNotification>(obj.notifications),
    awlyaaAccounts: safeArr<AwlyaaExternalAccount>(obj.awlyaaAccounts || obj.externalAwlyaaAccounts),
    subjectGrades: safeArr<SubjectGradeRecord>(obj.subjectGrades),
  };
}
