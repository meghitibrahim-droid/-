import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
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
import officialStudentsRaw from '../data/officialStudents.json';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  CHANNEL_LABELS,
  DEFAULT_SCHOOL_SETTINGS,
  FIELD_LIMITS,
  LEVEL_SHORT_PREFIX,
  LEVEL_TO_YEAR_LABEL,
  NOTICE_TYPE_LABELS,
  SCHOOL_ID,
  SESSION_LABELS,
  TYPE_LABELS,
  YEAR_LABEL_TO_LEVEL,
  type AbsenceRecord,
  type AbsenceSession,
  type AbsenceStatus,
  type AbsenceType,
  type AttendanceCheckin,
  type AwlyaaColumnKey,
  type AwlyaaExternalAccount,
  type BemFeeStatus,
  type CheckinMethod,
  type GradeColumnKey,
  type MiddleLevel,
  type NoticeSeverity,
  type NotificationChannel,
  type OfficialStudentJsonRow,
  type ParentNotification,
  type PortalStatus,
  type SchoolSettings,
  type SchoolingSystem,
  type StaffMember,
  type StaffRole,
  type Student,
  type StudentGender,
  type YearLabel,
  type YesNoArabic,
} from '../types/school';

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayDateString(): string {
  return getTodayIsoDate();
}

export function sanitizeText(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function normalizeBarcode(value: string): string {
  return value
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, FIELD_LIMITS.BARCODE_MAX);
}

export function normalizePhone(value: string): string {
  const ascii = value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  return ascii
    .replace(/[^0-9+\s-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, FIELD_LIMITS.PHONE_MAX);
}

export function normalizeStrictOptionalPhone(value: string): string {
  const cleaned = normalizePhone(value);
  if (!cleaned) return '';
  const compactDigits = cleaned.replace(/[\s-]/g, '');
  let formatted = cleaned;
  if (/^(?:\+|00)?2130?([567]\d{8}|[234]\d{7})$/.test(compactDigits)) {
    const m = compactDigits.match(/^(?:\+|00)?2130?([567]\d{8}|[234]\d{7})$/);
    if (m?.[1]) formatted = `0${m[1]}`;
  } else if (/^[567]\d{8}$/.test(compactDigits) || /^[234]\d{7}$/.test(compactDigits)) {
    formatted = `0${compactDigits}`;
  }
  if (
    formatted.length < FIELD_LIMITS.PHONE_MIN ||
    formatted.length > FIELD_LIMITS.PHONE_MAX ||
    !FIELD_LIMITS.PHONE_PATTERN.test(formatted)
  ) {
    throw new Error(
      `صيغة رقم الهاتف "${value}" غير صالحة (يجب أن يتكون من 8 أرقام على الأقل أو يُترك فارغاً).`,
    );
  }
  return formatted;
}

export function normalizeBiometricId(value: string): string {
  return value
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, FIELD_LIMITS.BIOMETRIC_ID_MAX);
}

function toAsciiDigits(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[,٫]/g, '.');
}

export function normalizeGradeAverage(raw: string): string {
  const cleaned = toAsciiDigits(raw).trim();
  if (!cleaned) return '';
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0 || num > 20) {
    throw new Error(`المعدل "${raw}" غير صالح (يجب أن يكون رقماً بين 0 و 20).`);
  }
  const formatted = (Math.round(num * 100) / 100).toFixed(2);
  if (!FIELD_LIMITS.GRADE_PATTERN.test(formatted) || formatted.length > FIELD_LIMITS.GRADE_MAX_LENGTH) {
    throw new Error(`صيغة المعدل "${raw}" غير صالحة.`);
  }
  return formatted;
}

export function tryParseGradeAverage(raw: string): string | null {
  const cleaned = toAsciiDigits(raw).trim();
  if (!cleaned) return null;
  if (!/^\d{1,2}(\.\d{1,4})?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0 || num > 20) return null;
  return (Math.round(num * 100) / 100).toFixed(2);
}

export function computeAnnualAverage(t1: string, t2: string, t3: string): string {
  const vals = [t1, t2, t3]
    .map((v) => v.trim())
    .filter(Boolean)
    .map((v) => Number(toAsciiDigits(v)))
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 20);
  if (vals.length === 0) return '';
  const avg = vals.reduce((acc, n) => acc + n, 0) / vals.length;
  return (Math.round(avg * 100) / 100).toFixed(2);
}

export function computeBemAdmissionAverage(annual: string, bem: string): string {
  const aStr = toAsciiDigits(annual).trim();
  const bStr = toAsciiDigits(bem).trim();
  if (!aStr || !bStr) return '';
  const a = Number(aStr);
  const b = Number(bStr);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a < 0 || a > 20 || b < 0 || b > 20) {
    return '';
  }
  return (Math.round(((a + b) / 2) * 100) / 100).toFixed(2);
}

const INVISIBLE_PORTAL_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

export function normalizePortalEmail(raw: string): string {
  const cleaned = raw
    .replace(INVISIBLE_PORTAL_CHARS_RE, '')
    .replace(/^mailto:/i, '')
    .replace(/^[<\s]+|[>\s]+$/g, '')
    .replace(/\s*@\s*/g, '@')
    .slice(0, FIELD_LIMITS.PORTAL_EMAIL_MAX);
  if (!cleaned) return '';
  if (!FIELD_LIMITS.PORTAL_EMAIL_PATTERN.test(cleaned)) {
    throw new Error(`صيغة البريد الإلكتروني "${cleaned}" غير صالحة لفضاء الأولياء.`);
  }
  return cleaned;
}

export function normalizePortalPassword(raw: string): string {
  return raw
    .replace(INVISIBLE_PORTAL_CHARS_RE, '')
    .trim()
    .slice(0, FIELD_LIMITS.PORTAL_PASSWORD_MAX);
}

export function normalizeBemFeeStatus(raw: string): BemFeeStatus {
  const cleaned = raw.trim();
  if (!cleaned) return '';
  if (cleaned === 'غير معني' || cleaned === 'غير معني (1م - 3م)') return 'غير معني';
  if (cleaned === 'مدفوعة' || cleaned === 'مدفوع' || cleaned === 'نعم' || cleaned.toLowerCase() === 'paid') {
    return 'مدفوعة';
  }
  if (
    cleaned === 'غير مدفوعة' ||
    cleaned === 'غير مدفوع' ||
    cleaned === 'لا' ||
    cleaned.toLowerCase() === 'unpaid'
  ) {
    return 'غير مدفوعة';
  }
  return '';
}

export function normalizePortalStatus(raw: string): PortalStatus {
  const cleaned = raw.trim();
  if (!cleaned) return '';
  if (cleaned === 'تم التحقق' || cleaned === 'تم التحقق والتفعيل' || cleaned === 'مفعل') {
    return 'تم التحقق';
  }
  if (cleaned === 'مسجل' || cleaned === 'مسجل في الموقع' || cleaned === 'نعم') {
    return 'مسجل';
  }
  if (cleaned === 'غير مسجل' || cleaned === 'لا') {
    return 'غير مسجل';
  }
  return '';
}

export function normalizeStreamBranch(raw: string): string {
  return sanitizeText(raw, FIELD_LIMITS.STREAM_BRANCH_MAX);
}

export function generateBarcodeCode(level: MiddleLevel, indexHint?: number): string {
  const yearSuffix = '26';
  const rand = indexHint
    ? String(indexHint).padStart(3, '0')
    : String(Math.floor(1000 + Math.random() * 9000));
  return `BKM-${yearSuffix}${level.replace('AM', '')}-${rand}`;
}

export async function compressStudentPhotoFile(file: File): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('الملف المحدد ليس صورة صالحة.'));
    image.src = dataUrl;
  });

  const TARGET_SIZE = 160;
  const canvas = document.createElement('canvas');
  canvas.width = TARGET_SIZE;
  canvas.height = TARGET_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('متصفحك لا يدعم معالجة الصور.');
  }

  // Center-crop square thumbnail
  const minSide = Math.min(img.width, img.height);
  const sx = Math.max(0, Math.floor((img.width - minSide) / 2));
  const sy = Math.max(0, Math.floor((img.height - minSide) / 2));
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, TARGET_SIZE, TARGET_SIZE);
  ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, TARGET_SIZE, TARGET_SIZE);

  let quality = 0.78;
  let result = canvas.toDataURL('image/jpeg', quality);
  while (result.length > FIELD_LIMITS.PHOTO_MAX && quality > 0.3) {
    quality -= 0.12;
    result = canvas.toDataURL('image/jpeg', quality);
  }
  if (result.length > FIELD_LIMITS.PHOTO_MAX) {
    throw new Error('حجم الصورة كبير جداً حتى بعد الضغط؛ يرجى اختيار صورة أصغر.');
  }
  return result;
}

export function buildOfficialStudentsList(): Student[] {
  const rows = officialStudentsRaw as OfficialStudentJsonRow[];
  return rows.map((r) => ({
    id: r.id,
    schoolId: SCHOOL_ID,
    nationalId: r.nationalId,
    lastName: r.lastName,
    firstName: r.firstName,
    fullName: r.fullName,
    gender: r.gender,
    birthDate: r.birthDate,
    bornByJudgment: r.bornByJudgment,
    birthCertType: r.birthCertType,
    birthRegYear: r.birthRegYear,
    birthCertNumber: r.birthCertNumber,
    birthPlace: r.birthPlace,
    yearLabel: r.yearLabel,
    sectionNumber: r.sectionNumber,
    level: r.level,
    className: r.className,
    schoolingSystem: r.schoolingSystem,
    enrollmentNumber: r.enrollmentNumber,
    registrationDate: r.registrationDate,
    barcode: r.barcode,
    parentName: `ولي التلميذ (${r.lastName})`,
    parentPhone: '',
    photoUrl: '',
    biometricId: '',
    biometricCredentialId: '',
    faceDescriptor: '',
    term1Average: r.term1Average || '',
    term2Average: '',
    term3Average: '',
    annualAverage: '',
    bemAverage: '',
    portalEmail: '',
    portalPassword: '',
    bemFeeStatus: '',
    streamBranch: '',
    portalStatus: '',
    notes: '',
    absenceCount: 0,
    lateCount: 0,
    createdBy: 'official_registry',
    syncedToCloud: false,
  }));
}

export const OFFICIAL_STUDENTS: Student[] = buildOfficialStudentsList();

function sortStudents(items: Student[]): Student[] {
  const levelOrder: Record<MiddleLevel, number> = { '1AM': 1, '2AM': 2, '3AM': 3, '4AM': 4 };
  return [...items].sort((a, b) => {
    const lvlDiff = (levelOrder[a.level] || 9) - (levelOrder[b.level] || 9);
    if (lvlDiff !== 0) return lvlDiff;
    const secA = Number.parseInt(a.sectionNumber || '0', 10);
    const secB = Number.parseInt(b.sectionNumber || '0', 10);
    if (!Number.isNaN(secA) && !Number.isNaN(secB) && secA !== secB) {
      return secA - secB;
    }
    const clsDiff = a.className.localeCompare(b.className, 'ar');
    if (clsDiff !== 0) return clsDiff;
    return a.fullName.localeCompare(b.fullName, 'ar');
  });
}

function hydrateFirestoreStudent(id: string, raw: Record<string, unknown>): Student {
  const level = (raw.level as MiddleLevel) || '1AM';
  const fullName = String(raw.fullName || '');
  const parts = fullName.trim().split(/\s+/);
  const lastName = String(raw.lastName || parts[0] || fullName);
  const firstName = String(raw.firstName || parts.slice(1).join(' ') || fullName);
  const barcode = String(raw.barcode || '');
  const className = String(raw.className || '');
  const secMatch = className.match(/(\d+)$/);

  return {
    id,
    schoolId: SCHOOL_ID,
    nationalId: String(raw.nationalId || barcode),
    lastName,
    firstName,
    fullName,
    gender: (raw.gender as StudentGender) || 'ذكر',
    birthDate: String(raw.birthDate || ''),
    bornByJudgment: (raw.bornByJudgment as YesNoArabic) || 'لا',
    birthCertType: String(raw.birthCertType || 'عادي'),
    birthRegYear: String(raw.birthRegYear || ''),
    birthCertNumber: String(raw.birthCertNumber || ''),
    birthPlace: String(raw.birthPlace || ''),
    yearLabel: (raw.yearLabel as YearLabel) || LEVEL_TO_YEAR_LABEL[level] || 'أولى',
    sectionNumber: String(raw.sectionNumber || (secMatch ? secMatch[1] : '1')),
    level,
    className,
    schoolingSystem: (raw.schoolingSystem as SchoolingSystem) || 'خارجي',
    enrollmentNumber: String(raw.enrollmentNumber || ''),
    registrationDate: String(raw.registrationDate || ''),
    barcode,
    parentName: String(raw.parentName || `ولي التلميذ (${lastName})`),
    parentPhone: String(raw.parentPhone || ''),
    photoUrl: String(raw.photoUrl || ''),
    biometricId: String(raw.biometricId || ''),
    biometricCredentialId: String(raw.biometricCredentialId || ''),
    faceDescriptor: String(raw.faceDescriptor || ''),
    term1Average: String(raw.term1Average || ''),
    term2Average: String(raw.term2Average || ''),
    term3Average: String(raw.term3Average || ''),
    annualAverage: String(raw.annualAverage || ''),
    bemAverage: String(raw.bemAverage || ''),
    portalEmail: String(raw.portalEmail || ''),
    portalPassword: String(raw.portalPassword || ''),
    bemFeeStatus: normalizeBemFeeStatus(String(raw.bemFeeStatus || '')),
    streamBranch: String(raw.streamBranch || ''),
    portalStatus: normalizePortalStatus(String(raw.portalStatus || '')),
    notes: String(raw.notes || ''),
    absenceCount: typeof raw.absenceCount === 'number' ? raw.absenceCount : 0,
    lateCount: typeof raw.lateCount === 'number' ? raw.lateCount : 0,
    createdBy: String(raw.createdBy || ''),
    syncedToCloud: true,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export function formatWhatsAppUrl(phone: string, message: string): string {
  let digits = phone.replace(/[^0-9]/g, '');
  if (digits.startsWith('0') && digits.length === 10) {
    digits = `213${digits.slice(1)}`;
  } else if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function formatSmsUrl(phone: string, message: string): string {
  const cleaned = phone.replace(/[^0-9+]/g, '');
  return `sms:${cleaned}?body=${encodeURIComponent(message)}`;
}

export function buildParentNoticeMessage(params: {
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
  studentName: string;
  className: string;
  parentName: string;
  date: string;
  session: AbsenceSession;
  type: AbsenceType;
  noticeType: NoticeSeverity;
  totalAbsences: number;
}): string {
  const {
    school,
    studentName,
    className,
    parentName,
    date,
    session,
    type,
    noticeType,
    totalAbsences,
  } = params;

  const typeLabel = TYPE_LABELS[type];
  const sessionLabel = SESSION_LABELS[session];
  const noticeHeader = NOTICE_TYPE_LABELS[noticeType];

  if (noticeType === 'struck_off') {
    return `${school.schoolName} - ${school.municipality}\n${noticeHeader}\nالسيد(ة) ولي التلميذ: ${parentName}\nنحيطكم علماً أنه نظراً لبلوغ غيابات ابنكم/ابنتكم: ${studentName} (القسم: ${className}) غير المبررة (${totalAbsences}) يوماً (تجاوز سقف 32 يوماً)، وبعد توجيه الإشعارات القانونية والإعذار المضمون دون جدوى، تقرر شطب التلميذ(ة) من القوائم الرسمية للمؤسسة بتاريخ اليوم.\nيرجى الاتصال بإدارة المتوسطة للاطلاع على الملف الإداري.`;
  }

  if (noticeType === 'summons') {
    return `${school.schoolName} - ${school.municipality}\n${noticeHeader} (مضمون مع وصل الاستلام)\nالسيد(ة) ولي التلميذ: ${parentName}\nبعد انقضاء أسبوعين من الغياب غير المبرر (بلغ المجموع ${totalAbsences} يوماً) للتلميذ(ة): ${studentName} (القسم: ${className}) وآخر غياب مسجل بتاريخ ${date} (${sessionLabel})، نوجه لكم هذا الإعذار المضمون بضرورة الحضور الفوري إلى مكتب مستشار التربية لتبرير الغياب قبل الوصول إلى مرحلة الشطب الرسمي عند بلوغ 32 يوماً.`;
  }

  if (noticeType === 'warning') {
    return `${school.schoolName} - ${school.municipality}\n${noticeHeader}\nالسيد(ة) ولي التلميذ: ${parentName}\nنعلمكم بانقضاء أسبوع كامل من غياب ابنكم/ابنتكم: ${studentName} (القسم: ${className})، إذ بلغ مجموع الغيابات غير المبررة (${totalAbsences}) يوماً (آخر غياب: ${date} - ${sessionLabel}).\nيرجى تبرير الغياب عاجلاً بدفتر المراسلة أو الاتصال بإدارة المتوسطة لتفادي الإعذار المضمون في الأسبوع الثاني.`;
  }

  return `${school.schoolName} - ${school.municipality}\n${noticeHeader}\nالسيد(ة) ولي التلميذ: ${parentName}\nنبلغكم بغياب التلميذ(ة): ${studentName} (القسم: ${className}) لمدة بلغت (${totalAbsences}) أيام غير مبررة (آخرها بتاريخ ${date} - ${sessionLabel})، ويُرسل هذا الإشعار الأول في اليوم الرابع طبقاً للتنظيم الجاري به العمل.\nيرجى موافاة مكتب مستشار التربية بمبرر الغياب في دفتر المراسلة.`;
}

export function getTimestampMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : 0;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof ts === 'object' && ts !== null) {
    if ('toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
      return (ts as { toMillis: () => number }).toMillis();
    }
    if ('seconds' in ts && typeof (ts as { seconds: unknown }).seconds === 'number') {
      return (ts as { seconds: number }).seconds * 1000;
    }
  }
  return 0;
}

export function formatTimestampTime(ts: unknown): string {
  const ms = getTimestampMillis(ts);
  if (!ms) return '';
  return new Date(ms).toLocaleTimeString('ar-DZ', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export async function fetchSchoolSettings(): Promise<SchoolSettings | null> {
  const path = 'settings/school';
  try {
    const snap = await getDoc(doc(db, 'settings', 'school'));
    if (!snap.exists()) return null;
    return snap.data() as SchoolSettings;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeSchoolSettings(
  onData: (settings: SchoolSettings | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'settings/school';
  return onSnapshot(
    doc(db, 'settings', 'school'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
      } else {
        onData(snap.data() as SchoolSettings);
      }
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.GET, path);
      }
    },
  );
}

export async function saveSchoolSettings(
  uid: string,
  settings: Omit<SchoolSettings, 'schoolId' | 'updatedBy' | 'updatedAt'>,
): Promise<void> {
  const path = 'settings/school';
  try {
    const payload: Record<string, unknown> = {
      schoolId: SCHOOL_ID,
      schoolName: sanitizeText(settings.schoolName, FIELD_LIMITS.SCHOOL_NAME_MAX),
      municipality: sanitizeText(settings.municipality, FIELD_LIMITS.MUNICIPALITY_MAX),
      wilaya: sanitizeText(settings.wilaya, FIELD_LIMITS.WILAYA_MAX),
      academicYear: sanitizeText(settings.academicYear, FIELD_LIMITS.ACADEMIC_YEAR_MAX),
      directorName: sanitizeText(settings.directorName, FIELD_LIMITS.FULL_NAME_MAX),
      seededDemo: Boolean(settings.seededDemo),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    };
    if (settings.appPasswordHash !== undefined) {
      payload.appPasswordHash = settings.appPasswordHash;
    }
    if (settings.awlyaaPasswordHash !== undefined) {
      payload.awlyaaPasswordHash = settings.awlyaaPasswordHash;
    }
    if (settings.auditPasswordHash !== undefined) {
      payload.auditPasswordHash = settings.auditPasswordHash;
    }
    await setDoc(doc(db, 'settings', 'school'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveSecurityPasscodes(
  uid: string,
  currentSchool: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>,
  patch: {
    appPasswordHash?: string;
    awlyaaPasswordHash?: string;
    auditPasswordHash?: string;
  },
): Promise<Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>> {
  const nextSettings: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'> = {
    ...currentSchool,
    appPasswordHash:
      patch.appPasswordHash !== undefined
        ? patch.appPasswordHash
        : currentSchool.appPasswordHash ?? '',
    awlyaaPasswordHash:
      patch.awlyaaPasswordHash !== undefined
        ? patch.awlyaaPasswordHash
        : currentSchool.awlyaaPasswordHash ?? '',
    auditPasswordHash:
      patch.auditPasswordHash !== undefined
        ? patch.auditPasswordHash
        : currentSchool.auditPasswordHash ?? '',
  };
  await saveSchoolSettings(uid, nextSettings);
  return nextSettings;
}

export function subscribeStudents(
  onData: (students: Student[], syncedCount: number) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'students';
  onData(sortStudents(OFFICIAL_STUDENTS), 0);

  const q = query(
    collection(db, path),
    where('schoolId', '==', SCHOOL_ID),
    limit(2000),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const mergedMap = new Map<string, Student>();
      for (const stu of OFFICIAL_STUDENTS) {
        mergedMap.set(stu.id, stu);
      }
      let syncedOfficialOrExtra = 0;
      for (const d of snapshot.docs) {
        const official = mergedMap.get(d.id);
        const hydrated = hydrateFirestoreStudent(d.id, d.data() as Record<string, unknown>);
        if (official && !hydrated.term1Average && official.term1Average) {
          hydrated.term1Average = official.term1Average;
        }
        mergedMap.set(d.id, hydrated);
        syncedOfficialOrExtra += 1;
      }
      onData(sortStudents(Array.from(mergedMap.values())), syncedOfficialOrExtra);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    },
  );
}

export function subscribeCheckins(
  onData: (checkins: AttendanceCheckin[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'checkins';
  const q = query(
    collection(db, path),
    where('schoolId', '==', SCHOOL_ID),
    limit(2000),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: AttendanceCheckin[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AttendanceCheckin, 'id'>),
      }));
      items.sort((a, b) => getTimestampMillis(b.scannedAt) - getTimestampMillis(a.scannedAt));
      onData(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    },
  );
}

export function subscribeAbsences(
  onData: (absences: AbsenceRecord[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'absences';
  const q = query(
    collection(db, path),
    where('schoolId', '==', SCHOOL_ID),
    limit(1500),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: AbsenceRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AbsenceRecord, 'id'>),
      }));
      items.sort((a, b) => {
        const dateCompare = b.date.localeCompare(a.date);
        if (dateCompare !== 0) return dateCompare;
        return getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt);
      });
      onData(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    },
  );
}

export function subscribeNotifications(
  onData: (notifications: ParentNotification[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'notifications';
  const q = query(
    collection(db, path),
    where('schoolId', '==', SCHOOL_ID),
    limit(300),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ParentNotification[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ParentNotification, 'id'>),
      }));
      items.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
      onData(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    },
  );
}

export interface StudentUpsertInput {
  nationalId?: string;
  lastName?: string;
  firstName?: string;
  fullName: string;
  gender?: StudentGender;
  birthDate?: string;
  bornByJudgment?: YesNoArabic;
  birthCertType?: string;
  birthRegYear?: string;
  birthCertNumber?: string;
  birthPlace?: string;
  yearLabel?: YearLabel;
  sectionNumber?: string;
  level: MiddleLevel;
  className: string;
  schoolingSystem?: SchoolingSystem;
  enrollmentNumber?: string;
  registrationDate?: string;
  barcode?: string;
  parentName: string;
  parentPhone: string;
  photoUrl?: string;
  biometricId?: string;
  biometricCredentialId?: string;
  faceDescriptor?: string;
  term1Average?: string;
  term2Average?: string;
  term3Average?: string;
  annualAverage?: string;
  bemAverage?: string;
  portalEmail?: string;
  portalPassword?: string;
  bemFeeStatus?: BemFeeStatus;
  streamBranch?: string;
  portalStatus?: PortalStatus;
  notes?: string;
}

function buildValidatedStudentFields(input: StudentUpsertInput) {
  const fullNameClean = sanitizeText(input.fullName, FIELD_LIMITS.FULL_NAME_MAX);
  const nameTokens = fullNameClean.split(/\s+/).filter(Boolean);
  const lastName = sanitizeText(
    input.lastName || nameTokens[0] || fullNameClean,
    FIELD_LIMITS.SHORT_NAME_MAX,
  );
  const firstName = sanitizeText(
    input.firstName || nameTokens.slice(1).join(' ') || fullNameClean,
    FIELD_LIMITS.SHORT_NAME_MAX,
  );
  const fullName = sanitizeText(`${lastName} ${firstName}`.trim() || fullNameClean, FIELD_LIMITS.FULL_NAME_MAX);
  const className = sanitizeText(input.className, FIELD_LIMITS.CLASS_NAME_MAX);
  const yearLabel: YearLabel = input.yearLabel || LEVEL_TO_YEAR_LABEL[input.level] || 'أولى';
  const secFromClass = className.match(/(\d+)$/);
  const sectionNumber = sanitizeText(
    input.sectionNumber || (secFromClass ? secFromClass[1] : '1'),
    10,
  );
  const barcode = normalizeBarcode(input.barcode || input.nationalId || generateBarcodeCode(input.level));
  const nationalId = normalizeBarcode(input.nationalId || barcode);
  const parentName = sanitizeText(
    input.parentName || `ولي التلميذ (${lastName})`,
    FIELD_LIMITS.FULL_NAME_MAX,
  );
  const parentPhone = normalizePhone(input.parentPhone || '');
  const photoUrl = (input.photoUrl || '').trim();
  const biometricId = normalizeBiometricId(input.biometricId || '');
  const biometricCredentialId = (input.biometricCredentialId || '').trim();
  const faceDescriptor = (input.faceDescriptor || '').trim();
  const term1Average = normalizeGradeAverage(input.term1Average || '');
  const term2Average = normalizeGradeAverage(input.term2Average || '');
  const term3Average = normalizeGradeAverage(input.term3Average || '');
  const annualAverage = normalizeGradeAverage(input.annualAverage || '');
  const bemAverage = normalizeGradeAverage(input.bemAverage || '');
  const portalEmail = normalizePortalEmail(input.portalEmail || '');
  const portalPassword = normalizePortalPassword(input.portalPassword || '');
  const bemFeeStatus = normalizeBemFeeStatus(input.bemFeeStatus || '');
  const streamBranch = normalizeStreamBranch(input.streamBranch || '');
  const portalStatus = normalizePortalStatus(input.portalStatus || '');
  const notes = sanitizeText(input.notes || '', FIELD_LIMITS.NOTES_MAX);

  if (fullName.length < FIELD_LIMITS.FULL_NAME_MIN) {
    throw new Error('يرجى إدخال اللقب والاسم الكامل للتلميذ.');
  }
  if (!FIELD_LIMITS.BARCODE_PATTERN.test(barcode) || barcode.length < FIELD_LIMITS.BARCODE_MIN) {
    throw new Error('صيغة رقم التعريف / كود البار غير صالحة (حروف إنجليزية كبيرة وأرقام وشرطة فقط).');
  }
  if (
    parentPhone.length > 0 &&
    (!FIELD_LIMITS.PHONE_PATTERN.test(parentPhone) || parentPhone.length < FIELD_LIMITS.PHONE_MIN)
  ) {
    throw new Error('صيغة رقم هاتف ولي الأمر غير صالحة (8 أرقام على الأقل أو يُترك فارغاً).');
  }
  if (photoUrl.length > FIELD_LIMITS.PHOTO_MAX) {
    throw new Error('حجم الصورة يتجاوز الحد المسموح.');
  }
  if (biometricCredentialId.length > FIELD_LIMITS.BIOMETRIC_CRED_MAX) {
    throw new Error('معرف البصمة البيومترية يتجاوز الطول المسموح.');
  }
  if (faceDescriptor.length > FIELD_LIMITS.FACE_DESC_MAX) {
    throw new Error('بيانات بصمة الوجه تتجاوز الطول المسموح.');
  }

  return {
    schoolId: SCHOOL_ID,
    nationalId,
    lastName,
    firstName,
    fullName,
    gender: (input.gender || 'ذكر') as StudentGender,
    birthDate: sanitizeText(input.birthDate || '', 10),
    bornByJudgment: (input.bornByJudgment || 'لا') as YesNoArabic,
    birthCertType: sanitizeText(input.birthCertType || 'عادي', 20),
    birthRegYear: sanitizeText(input.birthRegYear || '', 10),
    birthCertNumber: sanitizeText(input.birthCertNumber || '', 20),
    birthPlace: sanitizeText(input.birthPlace || '', 60),
    yearLabel,
    sectionNumber,
    level: input.level,
    className,
    schoolingSystem: (input.schoolingSystem || 'خارجي') as SchoolingSystem,
    enrollmentNumber: sanitizeText(input.enrollmentNumber || '', 20),
    registrationDate: sanitizeText(input.registrationDate || getTodayIsoDate(), 10),
    barcode,
    parentName,
    parentPhone,
    photoUrl,
    biometricId,
    biometricCredentialId,
    faceDescriptor,
    term1Average,
    term2Average,
    term3Average,
    annualAverage,
    bemAverage,
    portalEmail,
    portalPassword,
    bemFeeStatus,
    streamBranch,
    portalStatus,
    notes,
  };
}

function buildStudentFirestoreCreateDoc(
  uid: string,
  stu: Student | StudentUpsertInput,
  counts?: { absenceCount?: number; lateCount?: number },
) {
  const fields = buildValidatedStudentFields(stu);
  return {
    ...fields,
    absenceCount: counts?.absenceCount ?? ('absenceCount' in stu ? stu.absenceCount : 0),
    lateCount: counts?.lateCount ?? ('lateCount' in stu ? stu.lateCount : 0),
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export async function createStudent(uid: string, input: StudentUpsertInput): Promise<string> {
  const fields = buildValidatedStudentFields(input);
  const deterministicId = `stu_${fields.nationalId}`;
  const docRef = doc(db, 'students', deterministicId);
  const path = `students/${deterministicId}`;

  try {
    const existing = await getDoc(docRef);
    const targetRef = existing.exists() ? doc(collection(db, 'students')) : docRef;
    await setDoc(targetRef, {
      ...fields,
      absenceCount: 0,
      lateCount: 0,
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return targetRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStudent(
  uid: string,
  student: Student,
  input: StudentUpsertInput,
): Promise<void> {
  const path = `students/${student.id}`;
  const fields = buildValidatedStudentFields(input);

  try {
    const studentRef = doc(db, 'students', student.id);
    const existing = await getDoc(studentRef);
    if (!existing.exists()) {
      await setDoc(studentRef, {
        ...fields,
        absenceCount: student.absenceCount || 0,
        lateCount: student.lateCount || 0,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(studentRef, {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function quickUpdateStudentMediaAndPhone(
  uid: string,
  student: Student,
  patch: {
    parentName?: string;
    parentPhone?: string;
    photoUrl?: string;
    biometricId?: string;
    biometricCredentialId?: string;
    faceDescriptor?: string;
    term1Average?: string;
    term2Average?: string;
    term3Average?: string;
    annualAverage?: string;
    bemAverage?: string;
    portalEmail?: string;
    portalPassword?: string;
    bemFeeStatus?: BemFeeStatus;
    streamBranch?: string;
    portalStatus?: PortalStatus;
  },
): Promise<void> {
  return updateStudent(uid, student, {
    nationalId: student.nationalId,
    lastName: student.lastName,
    firstName: student.firstName,
    fullName: student.fullName,
    gender: student.gender,
    birthDate: student.birthDate,
    bornByJudgment: student.bornByJudgment,
    birthCertType: student.birthCertType,
    birthRegYear: student.birthRegYear,
    birthCertNumber: student.birthCertNumber,
    birthPlace: student.birthPlace,
    yearLabel: student.yearLabel,
    sectionNumber: student.sectionNumber,
    level: student.level,
    className: student.className,
    schoolingSystem: student.schoolingSystem,
    enrollmentNumber: student.enrollmentNumber,
    registrationDate: student.registrationDate,
    barcode: student.barcode,
    parentName: patch.parentName !== undefined ? patch.parentName : student.parentName,
    parentPhone: patch.parentPhone !== undefined ? patch.parentPhone : student.parentPhone,
    photoUrl: patch.photoUrl !== undefined ? patch.photoUrl : student.photoUrl,
    biometricId: patch.biometricId !== undefined ? patch.biometricId : student.biometricId,
    biometricCredentialId:
      patch.biometricCredentialId !== undefined
        ? patch.biometricCredentialId
        : student.biometricCredentialId,
    faceDescriptor:
      patch.faceDescriptor !== undefined ? patch.faceDescriptor : student.faceDescriptor,
    term1Average:
      patch.term1Average !== undefined ? patch.term1Average : student.term1Average,
    term2Average:
      patch.term2Average !== undefined ? patch.term2Average : student.term2Average,
    term3Average:
      patch.term3Average !== undefined ? patch.term3Average : student.term3Average,
    annualAverage:
      patch.annualAverage !== undefined ? patch.annualAverage : student.annualAverage,
    bemAverage:
      patch.bemAverage !== undefined ? patch.bemAverage : student.bemAverage,
    portalEmail:
      patch.portalEmail !== undefined ? patch.portalEmail : student.portalEmail,
    portalPassword:
      patch.portalPassword !== undefined ? patch.portalPassword : student.portalPassword,
    bemFeeStatus:
      patch.bemFeeStatus !== undefined ? patch.bemFeeStatus : student.bemFeeStatus,
    streamBranch:
      patch.streamBranch !== undefined ? patch.streamBranch : student.streamBranch,
    portalStatus:
      patch.portalStatus !== undefined ? patch.portalStatus : student.portalStatus,
    notes: student.notes,
  });
}

export interface StudentGradePatch {
  student: Student;
  patch: Partial<Record<GradeColumnKey, string>>;
}

export async function batchUpdateStudentGrades(
  uid: string,
  updates: StudentGradePatch[],
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const path = 'students';
  if (updates.length === 0) return 0;

  try {
    const existingSnap = await getDocs(
      query(collection(db, path), where('schoolId', '==', SCHOOL_ID), limit(2000)),
    );
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const CHUNK_SIZE = 300;
    let done = 0;

    for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
      const chunk = updates.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);

      for (const item of chunk) {
        const ref = doc(db, 'students', item.student.id);
        const cleanPatch: Partial<Record<GradeColumnKey, string>> = {};
        for (const key of [
          'term1Average',
          'term2Average',
          'term3Average',
          'annualAverage',
          'bemAverage',
        ] as GradeColumnKey[]) {
          if (item.patch[key] !== undefined) {
            cleanPatch[key] = normalizeGradeAverage(item.patch[key] || '');
          }
        }

        if (!existingIds.has(item.student.id)) {
          batch.set(
            ref,
            buildStudentFirestoreCreateDoc(uid, {
              ...item.student,
              ...cleanPatch,
            }),
          );
          existingIds.add(item.student.id);
        } else {
          batch.update(ref, {
            ...cleanPatch,
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();
      done += chunk.length;
      onProgress?.(done, updates.length);
    }

    return updates.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function normalizeArabicMatchKey(value: string): string {
  return value
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function parseClassGradesInput(
  rawText: string,
  allStudents: Student[],
  options: {
    levelFilter: 'all' | MiddleLevel;
    classFilter: string;
    targetColumn: GradeColumnKey | 'multi';
  },
): {
  matched: StudentGradePatch[];
  unmatchedLines: string[];
} {
  const trimmed = rawText.trim();
  if (!trimmed) return { matched: [], unmatchedLines: [] };

  const scopedStudents = allStudents.filter((s) => {
    if (options.levelFilter !== 'all' && s.level !== options.levelFilter) return false;
    if (options.classFilter !== 'all' && s.className !== options.classFilter) return false;
    return true;
  });

  const byNationalId = new Map<string, Student>();
  const byFullName = new Map<string, Student[]>();
  const byReversedName = new Map<string, Student[]>();

  for (const s of scopedStudents) {
    byNationalId.set(s.nationalId.toLowerCase(), s);
    if (s.enrollmentNumber) {
      byNationalId.set(s.enrollmentNumber.toLowerCase(), s);
    }
    const normFull = normalizeArabicMatchKey(s.fullName);
    const normCombined = normalizeArabicMatchKey(`${s.lastName} ${s.firstName}`);
    const normRev = normalizeArabicMatchKey(`${s.firstName} ${s.lastName}`);

    for (const key of [normFull, normCombined]) {
      const list = byFullName.get(key) || [];
      if (!list.includes(s)) list.push(s);
      byFullName.set(key, list);
    }
    const revList = byReversedName.get(normRev) || [];
    if (!revList.includes(s)) revList.push(s);
    byReversedName.set(normRev, revList);
  }

  let rowsCells: string[][] = [];
  if (trimmed.includes('<tr') && trimmed.includes('<td')) {
    const parser = new DOMParser();
    const htmlDoc = parser.parseFromString(trimmed, 'text/html');
    rowsCells = Array.from(htmlDoc.querySelectorAll('table tr'))
      .map((tr) =>
        Array.from(tr.querySelectorAll('td')).map((c) =>
          (c.textContent || '').replace(/\s+/g, ' ').trim(),
        ),
      )
      .filter((cells) => cells.length >= 2);
  } else {
    rowsCells = trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.split(/[\t;|]+/).map((c) => c.trim()))
      .map((cells) => {
        // Fallback: if line had commas as column separators (CSV) when no tabs/semicolons found
        if (cells.length === 1 && cells[0].includes(',')) {
          const commaParts = cells[0].split(',').map((c) => c.trim());
          // Only treat commas as column separators if not just a decimal comma inside "14,25"
          if (commaParts.length >= 2 && !/^\d{1,2}$/.test(commaParts[commaParts.length - 1])) {
            return commaParts;
          }
        }
        return cells;
      });
  }

  const matchedMap = new Map<string, StudentGradePatch>();
  const unmatchedLines: string[] = [];

  for (const cells of rowsCells) {
    if (cells.length === 0) continue;
    // Skip obvious header rows
    const joined = cells.join(' ');
    if (
      /^(#|رقم|الرقم|اللقب|الاسم|التلميذ)/i.test(cells[0]) &&
      !cells.some((c) => tryParseGradeAverage(c) !== null && !/^\d{4,}$/.test(c))
    ) {
      continue;
    }

    let foundStudent: Student | undefined;

    // 1. Try matching by nationalId / enrollment number anywhere in cells
    for (const c of cells) {
      const cleanToken = c.replace(/\s+/g, '').toLowerCase();
      if (cleanToken.length >= 4 && byNationalId.has(cleanToken)) {
        foundStudent = byNationalId.get(cleanToken);
        break;
      }
    }

    // 2. Try matching adjacent cells (LastName + FirstName) or single FullName cell
    if (!foundStudent) {
      for (let idx = 0; idx < cells.length; idx += 1) {
        const key1 = normalizeArabicMatchKey(cells[idx]);
        if (key1.length >= 3) {
          const hit = byFullName.get(key1) || byReversedName.get(key1);
          if (hit && hit.length === 1) {
            foundStudent = hit[0];
            break;
          }
        }
        if (idx + 1 < cells.length) {
          const pairKey = normalizeArabicMatchKey(`${cells[idx]} ${cells[idx + 1]}`);
          const hitPair = byFullName.get(pairKey) || byReversedName.get(pairKey);
          if (hitPair && hitPair.length === 1) {
            foundStudent = hitPair[0];
            break;
          }
        }
      }
    }

    // Extract grade numbers (skip leading row index # at idx===0 and long IDs/dates)
    const numericGrades: string[] = [];
    for (let idx = 0; idx < cells.length; idx += 1) {
      const c = cells[idx];
      const cleanedAscii = toAsciiDigits(c).trim();
      if (idx === 0 && cells.length >= 3 && /^\d{1,3}$/.test(cleanedAscii)) continue;
      if (/^\d{4,}$/.test(cleanedAscii)) continue;
      if (/^\d{4}-\d{2}-\d{2}$/.test(cleanedAscii)) continue;
      // If a cell has spaces separating text and trailing grade e.g. "احمد بن علي 14.25"
      const parsed = tryParseGradeAverage(c);
      if (parsed !== null) {
        numericGrades.push(parsed);
      } else {
        const trailingMatch = cleanedAscii.match(/^(.+?)\s+(\d{1,2}(?:[.,]\d{1,2})?)$/);
        if (trailingMatch) {
          if (!foundStudent) {
            const nameKey = normalizeArabicMatchKey(trailingMatch[1]);
            const hit = byFullName.get(nameKey) || byReversedName.get(nameKey);
            if (hit && hit.length === 1) foundStudent = hit[0];
          }
          const trailingGrade = tryParseGradeAverage(trailingMatch[2]);
          if (trailingGrade !== null) numericGrades.push(trailingGrade);
        }
      }
    }

    if (!foundStudent || numericGrades.length === 0) {
      if (joined.trim()) {
        unmatchedLines.push(joined.slice(0, 80));
      }
      continue;
    }

    const patch: Partial<Record<GradeColumnKey, string>> = {};
    if (options.targetColumn === 'multi') {
      if (numericGrades[0] !== undefined) patch.term1Average = numericGrades[0];
      if (numericGrades[1] !== undefined) patch.term2Average = numericGrades[1];
      if (numericGrades[2] !== undefined) patch.term3Average = numericGrades[2];
      if (numericGrades[3] !== undefined) patch.annualAverage = numericGrades[3];
      if (numericGrades[4] !== undefined && foundStudent.level === '4AM') {
        patch.bemAverage = numericGrades[4];
      }
    } else {
      // Single target column uses the last detected grade value in the row
      const gradeVal = numericGrades[numericGrades.length - 1];
      if (options.targetColumn === 'bemAverage' && foundStudent.level !== '4AM') {
        unmatchedLines.push(`${foundStudent.fullName} (الشهادة تخص السنة الرابعة فقط)`);
        continue;
      }
      patch[options.targetColumn] = gradeVal;
    }

    matchedMap.set(foundStudent.id, { student: foundStudent, patch });
  }

  return {
    matched: Array.from(matchedMap.values()),
    unmatchedLines,
  };
}

export interface StudentAwlyaaPatch {
  student: Student;
  patch: Partial<Record<AwlyaaColumnKey, string>>;
}

export async function batchUpdateStudentAwlyaa(
  uid: string,
  updates: StudentAwlyaaPatch[],
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const path = 'students';
  if (updates.length === 0) return 0;

  try {
    const existingSnap = await getDocs(
      query(collection(db, path), where('schoolId', '==', SCHOOL_ID), limit(2000)),
    );
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const CHUNK_SIZE = 300;
    let done = 0;

    for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
      const chunk = updates.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);

      for (const item of chunk) {
        const ref = doc(db, 'students', item.student.id);
        const cleanPatch: Partial<{
          parentPhone: string;
          portalEmail: string;
          portalPassword: string;
          bemFeeStatus: BemFeeStatus;
          streamBranch: string;
          portalStatus: PortalStatus;
        }> = {};

        if (item.patch.parentPhone !== undefined) {
          cleanPatch.parentPhone = normalizeStrictOptionalPhone(item.patch.parentPhone);
        }
        if (item.patch.portalEmail !== undefined) {
          cleanPatch.portalEmail = normalizePortalEmail(item.patch.portalEmail);
        }
        if (item.patch.portalPassword !== undefined) {
          cleanPatch.portalPassword = normalizePortalPassword(item.patch.portalPassword);
        }
        if (item.patch.bemFeeStatus !== undefined) {
          cleanPatch.bemFeeStatus = normalizeBemFeeStatus(item.patch.bemFeeStatus);
        }
        if (item.patch.streamBranch !== undefined) {
          cleanPatch.streamBranch = normalizeStreamBranch(item.patch.streamBranch);
        }
        if (item.patch.portalStatus !== undefined) {
          cleanPatch.portalStatus = normalizePortalStatus(item.patch.portalStatus);
        }

        if (!existingIds.has(item.student.id)) {
          batch.set(
            ref,
            buildStudentFirestoreCreateDoc(uid, {
              ...item.student,
              ...cleanPatch,
            }),
          );
          existingIds.add(item.student.id);
        } else {
          batch.update(ref, {
            ...cleanPatch,
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();
      done += chunk.length;
      onProgress?.(done, updates.length);
    }

    return updates.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function parseClassAwlyaaInput(
  rawText: string,
  allStudents: Student[],
  options: {
    levelFilter: 'all' | MiddleLevel;
    classFilter: string;
  },
): {
  matched: StudentAwlyaaPatch[];
  unmatchedLines: string[];
} {
  const trimmed = rawText.trim();
  if (!trimmed) return { matched: [], unmatchedLines: [] };

  const scopedStudents = allStudents.filter((s) => {
    if (options.levelFilter !== 'all' && s.level !== options.levelFilter) return false;
    if (options.classFilter !== 'all' && s.className !== options.classFilter) return false;
    return true;
  });

  const byNationalId = new Map<string, Student>();
  const byFullName = new Map<string, Student[]>();
  const byReversedName = new Map<string, Student[]>();

  for (const s of scopedStudents) {
    byNationalId.set(s.nationalId.toLowerCase(), s);
    if (s.enrollmentNumber) {
      byNationalId.set(s.enrollmentNumber.toLowerCase(), s);
    }
    const normFull = normalizeArabicMatchKey(s.fullName);
    const normCombined = normalizeArabicMatchKey(`${s.lastName} ${s.firstName}`);
    const normRev = normalizeArabicMatchKey(`${s.firstName} ${s.lastName}`);

    for (const key of [normFull, normCombined]) {
      const list = byFullName.get(key) || [];
      if (!list.includes(s)) list.push(s);
      byFullName.set(key, list);
    }
    const revList = byReversedName.get(normRev) || [];
    if (!revList.includes(s)) revList.push(s);
    byReversedName.set(normRev, revList);
  }

  let rowsCells: string[][] = [];
  if (trimmed.includes('<tr') && trimmed.includes('<td')) {
    const parser = new DOMParser();
    const htmlDoc = parser.parseFromString(trimmed, 'text/html');
    rowsCells = Array.from(htmlDoc.querySelectorAll('table tr'))
      .map((tr) =>
        Array.from(tr.querySelectorAll('td')).map((c) =>
          (c.textContent || '').replace(/\s+/g, ' ').trim(),
        ),
      )
      .filter((cells) => cells.length >= 2);
  } else {
    rowsCells = trimmed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.split(/[\t;|]+/).map((c) => c.trim()))
      .map((cells) => {
        if (cells.length === 1 && cells[0].includes(',')) {
          return cells[0].split(',').map((c) => c.trim());
        }
        return cells;
      });
  }

  const matchedMap = new Map<string, StudentAwlyaaPatch>();
  const unmatchedLines: string[] = [];

  for (const cells of rowsCells) {
    if (cells.length === 0) continue;
    const joined = cells.join(' ');
    if (
      /^(#|رقم|الرقم|اللقب|الاسم|التلميذ|البريد)/i.test(cells[0]) &&
      !cells.some((c) => FIELD_LIMITS.PORTAL_EMAIL_PATTERN.test(c))
    ) {
      continue;
    }

    let foundStudent: Student | undefined;
    const consumedIndices = new Set<number>();

    for (let idx = 0; idx < cells.length; idx += 1) {
      const cleanToken = cells[idx].replace(/\s+/g, '').toLowerCase();
      if (cleanToken.length >= 4 && byNationalId.has(cleanToken)) {
        foundStudent = byNationalId.get(cleanToken);
        consumedIndices.add(idx);
        break;
      }
    }

    if (!foundStudent) {
      for (let idx = 0; idx < cells.length; idx += 1) {
        const key1 = normalizeArabicMatchKey(cells[idx]);
        if (key1.length >= 3) {
          const hit = byFullName.get(key1) || byReversedName.get(key1);
          if (hit && hit.length === 1) {
            foundStudent = hit[0];
            consumedIndices.add(idx);
            break;
          }
        }
        if (idx + 1 < cells.length) {
          const pairKey = normalizeArabicMatchKey(`${cells[idx]} ${cells[idx + 1]}`);
          const hitPair = byFullName.get(pairKey) || byReversedName.get(pairKey);
          if (hitPair && hitPair.length === 1) {
            foundStudent = hitPair[0];
            consumedIndices.add(idx);
            consumedIndices.add(idx + 1);
            break;
          }
        }
      }
    }

    if (!foundStudent) {
      if (joined.trim()) unmatchedLines.push(joined.slice(0, 80));
      continue;
    }

    const patch: Partial<Record<AwlyaaColumnKey, string>> = {};
    let emailCellIdx = -1;

    for (let idx = 0; idx < cells.length; idx += 1) {
      if (consumedIndices.has(idx)) continue;
      const c = cells[idx].trim();
      if (!c) continue;

      if (FIELD_LIMITS.PORTAL_EMAIL_PATTERN.test(c) && !patch.portalEmail) {
        patch.portalEmail = c.slice(0, FIELD_LIMITS.PORTAL_EMAIL_MAX);
        emailCellIdx = idx;
        consumedIndices.add(idx);
        continue;
      }

      const feeVal = normalizeBemFeeStatus(c);
      if (feeVal && !patch.bemFeeStatus) {
        patch.bemFeeStatus = feeVal;
        consumedIndices.add(idx);
        continue;
      }

      const statusVal = normalizePortalStatus(c);
      if (statusVal && !patch.portalStatus) {
        patch.portalStatus = statusVal;
        consumedIndices.add(idx);
        continue;
      }
    }

    // Remaining non-date, non-class, non-index tokens: password first (right after email or ASCII/short token), then streamBranch
    const remaining: string[] = [];
    for (let idx = 0; idx < cells.length; idx += 1) {
      if (consumedIndices.has(idx)) continue;
      const c = cells[idx].trim();
      if (!c) continue;
      if (idx === 0 && /^\d{1,3}$/.test(c)) continue;
      if (/^\d{4}-\d{2}-\d{2}$/.test(c) || /^\d{2}\/\d{2}\/\d{4}$/.test(c)) continue;
      if (c === foundStudent.className) continue;
      if (
        emailCellIdx >= 0 &&
        idx === emailCellIdx + 1 &&
        !patch.portalPassword &&
        !/[\u0600-\u06FF]/.test(c)
      ) {
        patch.portalPassword = normalizePortalPassword(c);
        continue;
      }
      remaining.push(c);
    }

    for (const token of remaining) {
      if (!patch.portalPassword && /^[^\u0600-\u06FF\s]{3,100}$/.test(token)) {
        patch.portalPassword = normalizePortalPassword(token);
      } else if (!patch.streamBranch) {
        patch.streamBranch = normalizeStreamBranch(token);
      }
    }

    if (Object.keys(patch).length === 0) {
      unmatchedLines.push(`${foundStudent.fullName} (بدون حقول فضاء الأولياء صالحة)`);
      continue;
    }

    matchedMap.set(foundStudent.id, { student: foundStudent, patch });
  }

  return {
    matched: Array.from(matchedMap.values()),
    unmatchedLines,
  };
}

export async function batchAssignBiometricIds(
  uid: string,
  targetStudents: Student[],
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const path = 'students';
  const toAssign = targetStudents.filter((s) => !s.biometricId);
  if (toAssign.length === 0) return 0;

  try {
    const existingSnap = await getDocs(
      query(collection(db, path), where('schoolId', '==', SCHOOL_ID), limit(2000)),
    );
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const CHUNK_SIZE = 300;
    let done = 0;

    for (let i = 0; i < toAssign.length; i += CHUNK_SIZE) {
      const chunk = toAssign.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const stu of chunk) {
        const ref = doc(db, 'students', stu.id);
        const generatedBioId = normalizeBiometricId(
          stu.enrollmentNumber || stu.nationalId || stu.barcode,
        );
        if (!existingIds.has(stu.id)) {
          batch.set(
            ref,
            buildStudentFirestoreCreateDoc(uid, {
              ...stu,
              biometricId: generatedBioId,
            }),
          );
          existingIds.add(stu.id);
        } else {
          batch.update(ref, {
            biometricId: generatedBioId,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      done += chunk.length;
      onProgress?.(done, toAssign.length);
    }
    return toAssign.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteStudent(studentId: string): Promise<void> {
  const path = `students/${studentId}`;
  try {
    await deleteDoc(doc(db, 'students', studentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncAllOfficialStudentsToFirestore(
  uid: string,
  onProgress?: (processed: number, totalToSync: number) => void,
): Promise<{ inserted: number; total: number }> {
  const path = 'students';
  try {
    const existingSnap = await getDocs(
      query(collection(db, path), where('schoolId', '==', SCHOOL_ID), limit(2000)),
    );
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const missing = OFFICIAL_STUDENTS.filter((s) => !existingIds.has(s.id));

    if (missing.length === 0) {
      onProgress?.(OFFICIAL_STUDENTS.length, OFFICIAL_STUDENTS.length);
      return { inserted: 0, total: OFFICIAL_STUDENTS.length };
    }

    const CHUNK_SIZE = 350;
    let processed = 0;
    for (let i = 0; i < missing.length; i += CHUNK_SIZE) {
      const chunk = missing.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const stu of chunk) {
        const ref = doc(db, 'students', stu.id);
        batch.set(ref, buildStudentFirestoreCreateDoc(uid, stu));
      }
      await batch.commit();
      processed += chunk.length;
      onProgress?.(processed, missing.length);
    }

    await setDoc(
      doc(db, 'settings', 'school'),
      {
        ...DEFAULT_SCHOOL_SETTINGS,
        seededDemo: true,
        updatedBy: uid,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    ).catch(() => {
      // Non-admin staff can still sync students even if settings/school is admin-only
    });

    return { inserted: missing.length, total: OFFICIAL_STUDENTS.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function parseMinistryHtmlOrDelimited(
  rawText: string,
  defaultLevel: MiddleLevel,
  defaultClass: string,
): StudentUpsertInput[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  if (trimmed.includes('<tr') && trimmed.includes('<td')) {
    const parser = new DOMParser();
    const htmlDoc = parser.parseFromString(trimmed, 'text/html');
    const rows = Array.from(htmlDoc.querySelectorAll('table tr'));
    const parsed: StudentUpsertInput[] = [];

    for (const tr of rows) {
      const cells = Array.from(tr.querySelectorAll('td')).map((c) =>
        (c.textContent || '').replace(/\s+/g, ' ').trim(),
      );
      if (cells.length >= 15 && /^\d{8,}$/.test(cells[0])) {
        const yearLabelRaw = cells[10] as YearLabel;
        const level: MiddleLevel = YEAR_LABEL_TO_LEVEL[yearLabelRaw] || defaultLevel;
        const sectionNumber = cells[11] || '1';
        const className = `${LEVEL_SHORT_PREFIX[level]}${sectionNumber}`;
        const lastName = cells[1];
        const firstName = cells[2];

        parsed.push({
          nationalId: cells[0],
          lastName,
          firstName,
          fullName: `${lastName} ${firstName}`.trim(),
          gender: (cells[3] === 'أنثى' ? 'أنثى' : 'ذكر') as StudentGender,
          birthDate: cells[4],
          bornByJudgment: (cells[5] === 'نعم' ? 'نعم' : 'لا') as YesNoArabic,
          birthCertType: cells[6] || 'عادي',
          birthRegYear: cells[7],
          birthCertNumber: cells[8],
          birthPlace: cells[9],
          yearLabel: YEAR_LABEL_TO_LEVEL[yearLabelRaw] ? yearLabelRaw : LEVEL_TO_YEAR_LABEL[level],
          sectionNumber,
          level,
          className,
          schoolingSystem:
            cells[12] === 'نصف داخلي' || cells[12] === 'داخلي'
              ? (cells[12] as SchoolingSystem)
              : 'خارجي',
          enrollmentNumber: cells[13],
          registrationDate: cells[14],
          barcode: normalizeBarcode(cells[0]),
          parentName: `ولي التلميذ (${lastName})`,
          parentPhone: '',
          photoUrl: '',
          notes: '',
        });
      }
    }
    return parsed;
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  return lines.map((line) => {
    const parts = line.split(/[\t,;]+/).map((p) => p.trim());
    if (parts.length >= 15 && /^\d{8,}$/.test(parts[0])) {
      const yearLabelRaw = parts[10] as YearLabel;
      const level: MiddleLevel = YEAR_LABEL_TO_LEVEL[yearLabelRaw] || defaultLevel;
      const sectionNumber = parts[11] || '1';
      return {
        nationalId: parts[0],
        lastName: parts[1],
        firstName: parts[2],
        fullName: `${parts[1]} ${parts[2]}`.trim(),
        gender: (parts[3] === 'أنثى' ? 'أنثى' : 'ذكر') as StudentGender,
        birthDate: parts[4],
        bornByJudgment: (parts[5] === 'نعم' ? 'نعم' : 'لا') as YesNoArabic,
        birthCertType: parts[6] || 'عادي',
        birthRegYear: parts[7],
        birthCertNumber: parts[8],
        birthPlace: parts[9],
        yearLabel: YEAR_LABEL_TO_LEVEL[yearLabelRaw] ? yearLabelRaw : LEVEL_TO_YEAR_LABEL[level],
        sectionNumber,
        level,
        className: `${LEVEL_SHORT_PREFIX[level]}${sectionNumber}`,
        schoolingSystem: (parts[12] === 'نصف داخلي' ? 'نصف داخلي' : 'خارجي') as SchoolingSystem,
        enrollmentNumber: parts[13],
        registrationDate: parts[14],
        barcode: normalizeBarcode(parts[0]),
        parentName: `ولي التلميذ (${parts[1]})`,
        parentPhone: parts[15] ? normalizePhone(parts[15]) : '',
        photoUrl: '',
      };
    }

    const fullName = parts[0] || '';
    const nameTokens = fullName.split(/\s+/).filter(Boolean);
    const lastName = nameTokens[0] || fullName;
    const firstName = nameTokens.slice(1).join(' ') || fullName;
    return {
      fullName,
      lastName,
      firstName,
      className: parts[1] || defaultClass,
      level: defaultLevel,
      parentName: parts[2] || `ولي التلميذ (${lastName})`,
      parentPhone: parts[3] || '',
      barcode: parts[4] ? normalizeBarcode(parts[4]) : undefined,
      photoUrl: '',
    };
  });
}

export async function importStudentsBulk(
  uid: string,
  rows: StudentUpsertInput[],
): Promise<number> {
  const path = 'students';
  const CHUNK_SIZE = 350;
  let totalImported = 0;

  try {
    for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
      const chunk = rows.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      let chunkCount = 0;

      chunk.forEach((row, idx) => {
        try {
          const withBarcode = {
            ...row,
            barcode:
              row.barcode ||
              row.nationalId ||
              generateBarcodeCode(row.level, (Date.now() % 10000) + i + idx),
          };
          const fields = buildValidatedStudentFields(withBarcode);
          const ref = doc(db, 'students', `stu_${fields.nationalId}`);
          batch.set(ref, {
            ...fields,
            absenceCount: 0,
            lateCount: 0,
            createdBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          chunkCount += 1;
        } catch {
          // Skip invalid row
        }
      });

      if (chunkCount > 0) {
        await batch.commit();
        totalImported += chunkCount;
      }
    }
    return totalImported;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function buildCheckinDocId(date: string, session: AbsenceSession, studentId: string): string {
  return `${date}_${session}_${studentId}`;
}

export async function recordPresentCheckin(
  uid: string,
  student: Student,
  params: {
    date: string;
    session: AbsenceSession;
    method?: CheckinMethod;
  },
): Promise<{ checkinId: string; alreadyCheckedIn: boolean }> {
  const checkinId = buildCheckinDocId(params.date, params.session, student.id);
  const path = `checkins/${checkinId}`;
  const method: CheckinMethod = params.method || 'barcode';

  try {
    const checkinRef = doc(db, 'checkins', checkinId);
    const existingCheckin = await getDoc(checkinRef);
    if (existingCheckin.exists()) {
      return { checkinId, alreadyCheckedIn: true };
    }

    const studentRef = doc(db, 'students', student.id);
    const studentSnap = await getDoc(studentRef);

    const batch = writeBatch(db);
    if (!studentSnap.exists()) {
      batch.set(studentRef, buildStudentFirestoreCreateDoc(uid, student));
    }
    batch.set(checkinRef, {
      schoolId: SCHOOL_ID,
      date: params.date,
      session: params.session,
      studentId: student.id,
      studentName: sanitizeText(student.fullName, FIELD_LIMITS.FULL_NAME_MAX),
      className: sanitizeText(student.className, FIELD_LIMITS.CLASS_NAME_MAX),
      level: student.level,
      barcode: normalizeBarcode(student.barcode),
      method,
      scannedBy: uid,
      scannedAt: serverTimestamp(),
    });
    await batch.commit();
    return { checkinId, alreadyCheckedIn: false };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function recordBatchPresentCheckins(
  uid: string,
  targetStudents: Student[],
  params: {
    date: string;
    session: AbsenceSession;
    method: CheckinMethod;
    alreadyCheckedInIds?: Set<string>;
  },
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const path = 'checkins';
  const toInsert = params.alreadyCheckedInIds
    ? targetStudents.filter((s) => !params.alreadyCheckedInIds?.has(s.id))
    : targetStudents;

  if (toInsert.length === 0) return 0;

  try {
    const existingSnap = await getDocs(
      query(collection(db, 'students'), where('schoolId', '==', SCHOOL_ID), limit(2000)),
    );
    const existingStudentIds = new Set(existingSnap.docs.map((d) => d.id));
    const CHUNK_SIZE = 150;
    let done = 0;

    for (let i = 0; i < toInsert.length; i += CHUNK_SIZE) {
      const chunk = toInsert.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);

      for (const student of chunk) {
        const studentRef = doc(db, 'students', student.id);
        if (!existingStudentIds.has(student.id)) {
          batch.set(studentRef, buildStudentFirestoreCreateDoc(uid, student));
          existingStudentIds.add(student.id);
        }
        const checkinId = buildCheckinDocId(params.date, params.session, student.id);
        batch.set(doc(db, 'checkins', checkinId), {
          schoolId: SCHOOL_ID,
          date: params.date,
          session: params.session,
          studentId: student.id,
          studentName: sanitizeText(student.fullName, FIELD_LIMITS.FULL_NAME_MAX),
          className: sanitizeText(student.className, FIELD_LIMITS.CLASS_NAME_MAX),
          level: student.level,
          barcode: normalizeBarcode(student.barcode),
          method: params.method,
          scannedBy: uid,
          scannedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      done += chunk.length;
      onProgress?.(done, toInsert.length);
    }

    return toInsert.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function parseFingerprintTerminalLog(
  rawText: string,
  targetDate: string,
  students: Student[],
): { matched: Student[]; unmatchedTokens: string[] } {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const byBioId = new Map<string, Student>();
  const byEnrollment = new Map<string, Student>();
  const byNationalOrBarcode = new Map<string, Student>();

  for (const s of students) {
    if (s.biometricId) byBioId.set(s.biometricId.toLowerCase(), s);
    if (s.enrollmentNumber) byEnrollment.set(s.enrollmentNumber.toLowerCase(), s);
    byNationalOrBarcode.set(s.nationalId.toLowerCase(), s);
    byNationalOrBarcode.set(s.barcode.toLowerCase(), s);
  }

  const matchedMap = new Map<string, Student>();
  const unmatchedSet = new Set<string>();

  for (const line of lines) {
    // Skip header lines
    if (/^(pin|id|uid|user|enroll|رقم|معرف)/i.test(line)) continue;

    // Check if line contains an explicit YYYY-MM-DD date that differs from targetDate
    const dateMatch = line.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    if (dateMatch && dateMatch[1] !== targetDate) {
      continue;
    }

    const tokens = line.split(/[\t,;]+/).map((t) => t.trim()).filter(Boolean);
    const candidateId = (tokens[0] || '').toLowerCase();
    if (!candidateId) continue;

    const found =
      byBioId.get(candidateId) ||
      byEnrollment.get(candidateId) ||
      byNationalOrBarcode.get(candidateId);

    if (found) {
      matchedMap.set(found.id, found);
    } else {
      unmatchedSet.add(tokens[0]);
    }
  }

  return {
    matched: Array.from(matchedMap.values()),
    unmatchedTokens: Array.from(unmatchedSet),
  };
}

export async function removePresentCheckin(
  date: string,
  session: AbsenceSession,
  studentId: string,
): Promise<void> {
  const checkinId = buildCheckinDocId(date, session, studentId);
  const path = `checkins/${checkinId}`;
  try {
    await deleteDoc(doc(db, 'checkins', checkinId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordAbsence(
  uid: string,
  student: Student,
  params: {
    date: string;
    session: AbsenceSession;
    type: AbsenceType;
    status: AbsenceStatus;
    reason?: string;
  },
): Promise<string> {
  const absRef = doc(collection(db, 'absences'));
  const path = `absences/${absRef.id}`;
  const reason = sanitizeText(params.reason || '', FIELD_LIMITS.REASON_MAX);

  try {
    const studentRef = doc(db, 'students', student.id);
    const studentSnap = await getDoc(studentRef);

    const batch = writeBatch(db);
    batch.set(absRef, {
      schoolId: SCHOOL_ID,
      studentId: student.id,
      studentName: sanitizeText(student.fullName, FIELD_LIMITS.FULL_NAME_MAX),
      className: sanitizeText(student.className, FIELD_LIMITS.CLASS_NAME_MAX),
      barcode: normalizeBarcode(student.barcode),
      parentName: sanitizeText(student.parentName, FIELD_LIMITS.FULL_NAME_MAX),
      parentPhone: normalizePhone(student.parentPhone),
      date: params.date,
      session: params.session,
      type: params.type,
      status: params.status,
      reason,
      notified: false,
      notifiedChannel: 'none',
      recordedBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (!studentSnap.exists()) {
      batch.set(
        studentRef,
        buildStudentFirestoreCreateDoc(uid, student, {
          absenceCount: params.type === 'absence' ? 1 : 0,
          lateCount: params.type === 'late' ? 1 : 0,
        }),
      );
    } else if (params.type === 'absence') {
      batch.update(studentRef, {
        absenceCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(studentRef, {
        lateCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return absRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function recordBatchAbsences(
  uid: string,
  students: Student[],
  params: {
    date: string;
    session: AbsenceSession;
    type: AbsenceType;
    status: AbsenceStatus;
    reason?: string;
  },
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const path = 'absences';
  const reason = sanitizeText(params.reason || '', FIELD_LIMITS.REASON_MAX);
  const CHUNK_SIZE = 150; // 150 * 2 writes = 300 ops <= 500 Firestore batch limit

  try {
    const existingSnap = await getDocs(
      query(collection(db, 'students'), where('schoolId', '==', SCHOOL_ID), limit(2000)),
    );
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));

    let done = 0;
    for (let i = 0; i < students.length; i += CHUNK_SIZE) {
      const chunk = students.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);

      for (const student of chunk) {
        const absRef = doc(collection(db, 'absences'));
        batch.set(absRef, {
          schoolId: SCHOOL_ID,
          studentId: student.id,
          studentName: sanitizeText(student.fullName, FIELD_LIMITS.FULL_NAME_MAX),
          className: sanitizeText(student.className, FIELD_LIMITS.CLASS_NAME_MAX),
          barcode: normalizeBarcode(student.barcode),
          parentName: sanitizeText(student.parentName, FIELD_LIMITS.FULL_NAME_MAX),
          parentPhone: normalizePhone(student.parentPhone),
          date: params.date,
          session: params.session,
          type: params.type,
          status: params.status,
          reason,
          notified: false,
          notifiedChannel: 'none',
          recordedBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const studentRef = doc(db, 'students', student.id);
        if (!existingIds.has(student.id)) {
          batch.set(
            studentRef,
            buildStudentFirestoreCreateDoc(uid, student, {
              absenceCount: params.type === 'absence' ? 1 : 0,
              lateCount: params.type === 'late' ? 1 : 0,
            }),
          );
          existingIds.add(student.id);
        } else if (params.type === 'absence') {
          batch.update(studentRef, {
            absenceCount: increment(1),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.update(studentRef, {
            lateCount: increment(1),
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();
      done += chunk.length;
      onProgress?.(done, students.length);
    }

    return students.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateAbsenceStatus(
  absenceId: string,
  status: AbsenceStatus,
  reason: string,
): Promise<void> {
  const path = `absences/${absenceId}`;
  try {
    await updateDoc(doc(db, 'absences', absenceId), {
      status,
      reason: sanitizeText(reason, FIELD_LIMITS.REASON_MAX),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAbsence(absence: AbsenceRecord): Promise<void> {
  const path = `absences/${absence.id}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'absences', absence.id));
    const studentSnap = await getDoc(doc(db, 'students', absence.studentId));
    if (studentSnap.exists()) {
      const data = studentSnap.data() as Student;
      if (absence.type === 'absence' && data.absenceCount > 0) {
        batch.update(doc(db, 'students', absence.studentId), {
          absenceCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      } else if (absence.type === 'late' && data.lateCount > 0) {
        batch.update(doc(db, 'students', absence.studentId), {
          lateCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function sendParentNotification(
  uid: string,
  absence: AbsenceRecord,
  params: {
    channel: Exclude<NotificationChannel, 'none'>;
    noticeType: NoticeSeverity;
    message: string;
  },
): Promise<string> {
  const notifRef = doc(collection(db, 'notifications'));
  const path = `notifications/${notifRef.id}`;
  const cleanMessage = sanitizeText(params.message, FIELD_LIMITS.MESSAGE_MAX);

  if (cleanMessage.length < FIELD_LIMITS.MESSAGE_MIN) {
    throw new Error('نص الإشعار قصير جداً.');
  }

  try {
    const batch = writeBatch(db);
    batch.set(notifRef, {
      schoolId: SCHOOL_ID,
      absenceId: absence.id,
      studentId: absence.studentId,
      studentName: sanitizeText(absence.studentName, FIELD_LIMITS.FULL_NAME_MAX),
      className: sanitizeText(absence.className, FIELD_LIMITS.CLASS_NAME_MAX),
      parentName: sanitizeText(absence.parentName, FIELD_LIMITS.FULL_NAME_MAX),
      parentPhone: normalizePhone(absence.parentPhone),
      channel: params.channel,
      noticeType: params.noticeType,
      message: cleanMessage,
      sentBy: uid,
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'absences', absence.id), {
      notified: true,
      notifiedChannel: params.channel,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return notifRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markStudentStruckOff(
  studentId: string,
  params: {
    date?: string;
    reason?: string;
  },
): Promise<void> {
  const path = `students/${studentId}`;
  const cleanDate =
    params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)
      ? params.date
      : new Date().toISOString().slice(0, 10);
  const cleanReason = sanitizeText(
    params.reason || 'الشطب من القوائم الرسمية لتجاوز 32 يوماً من الغياب غير المبرر',
    200,
  );
  try {
    await updateDoc(doc(db, 'students', studentId), {
      enrollmentStatus: 'struck_off',
      struckOffDate: cleanDate,
      struckOffReason: cleanReason,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function restoreStudentEnrollment(studentId: string): Promise<void> {
  const path = `students/${studentId}`;
  try {
    await updateDoc(doc(db, 'students', studentId), {
      enrollmentStatus: 'active',
      struckOffDate: '',
      struckOffReason: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function seedDemoSchoolData(uid: string): Promise<number> {
  const result = await syncAllOfficialStudentsToFirestore(uid);
  return result.inserted;
}

export function subscribeStaff(
  onData: (staff: StaffMember[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'staff';
  const q = query(collection(db, path), where('uid', '>', ''), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as StaffMember);
      onData(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    },
  );
}

export async function saveStaffMember(
  adminUid: string,
  member: {
    uid: string;
    email: string;
    displayName: string;
    role: StaffRole;
    rankTitle?: string;
    categoryCode?: string;
    active: boolean;
  },
  isNew: boolean,
): Promise<void> {
  const cleanUid = member.uid.trim();
  const path = `staff/${cleanUid}`;
  const cleanRank = sanitizeText(member.rankTitle || '', FIELD_LIMITS.RANK_TITLE_MAX);
  const cleanCategory = sanitizeText(member.categoryCode || '', FIELD_LIMITS.CATEGORY_CODE_MAX);
  try {
    if (isNew) {
      await setDoc(doc(db, 'staff', cleanUid), {
        uid: cleanUid,
        email: sanitizeText(member.email, 160),
        displayName: sanitizeText(member.displayName, 100),
        role: member.role,
        rankTitle: cleanRank,
        categoryCode: cleanCategory,
        active: member.active,
        createdBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'staff', cleanUid), {
        email: sanitizeText(member.email, 160),
        displayName: sanitizeText(member.displayName, 100),
        role: member.role,
        rankTitle: cleanRank,
        categoryCode: cleanCategory,
        active: member.active,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeStaffMember(uid: string): Promise<void> {
  const path = `staff/${uid}`;
  try {
    await deleteDoc(doc(db, 'staff', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface AwlyaaExternalInput {
  nationalId?: string;
  lastName: string;
  firstName: string;
  fullName?: string;
  birthDate?: string;
  className?: string;
  parentPhone?: string;
  portalEmail: string;
  portalPassword: string;
  bemFeeStatus?: BemFeeStatus;
  streamBranch?: string;
  portalStatus?: PortalStatus;
  sourceLabel?: string;
  notes?: string;
}

function hashStringHex(value: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= code + ((h2 << 6) >>> 0) + (h2 >>> 2);
    h2 = h2 >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}_${h2.toString(16).padStart(8, '0')}`;
}

export function buildAwlyaaExternalDocId(input: {
  nationalId?: string;
  portalEmail?: string;
  fullName: string;
}): string {
  const nid = normalizeBarcode(input.nationalId || '');
  if (nid.length >= 6) {
    return `ext_id_${nid}`;
  }
  const email = (input.portalEmail || '').trim().toLowerCase();
  const key = `${normalizeArabicMatchKey(input.fullName)}|${email}`;
  return `ext_${hashStringHex(key)}`;
}

function buildValidatedAwlyaaExternalFields(input: AwlyaaExternalInput) {
  const rawFull = sanitizeText(
    input.fullName || `${input.lastName || ''} ${input.firstName || ''}`,
    FIELD_LIMITS.FULL_NAME_MAX,
  );
  const tokens = rawFull.split(/\s+/).filter(Boolean);
  const lastName = sanitizeText(
    input.lastName || tokens[0] || rawFull,
    FIELD_LIMITS.SHORT_NAME_MAX,
  );
  const firstName = sanitizeText(
    input.firstName || tokens.slice(1).join(' ') || '—',
    FIELD_LIMITS.SHORT_NAME_MAX,
  );
  const combinedFull = sanitizeText(
    input.fullName || `${lastName} ${firstName === '—' ? '' : firstName}`.trim(),
    FIELD_LIMITS.FULL_NAME_MAX,
  );

  if (lastName.length < 1 || firstName.length < 1 || combinedFull.length < FIELD_LIMITS.FULL_NAME_MIN) {
    throw new Error('يرجى إدخال اللقب والاسم بشكل صحيح.');
  }

  const nationalId = normalizeBarcode(input.nationalId || '');
  const birthDate = sanitizeText(input.birthDate || '', 10);
  const className = sanitizeText(input.className || '', FIELD_LIMITS.CLASS_NAME_MAX);
  const parentPhone = normalizeStrictOptionalPhone(input.parentPhone || '');
  const portalEmail = normalizePortalEmail(input.portalEmail || '');
  const portalPassword = normalizePortalPassword(input.portalPassword || '');
  const bemFeeStatus = normalizeBemFeeStatus(input.bemFeeStatus || '');
  const streamBranch = normalizeStreamBranch(input.streamBranch || '');
  const explicitStatus = normalizePortalStatus(input.portalStatus || '');
  const portalStatus: PortalStatus =
    explicitStatus || (portalEmail && portalPassword ? 'مسجل' : 'غير مسجل');
  const sourceLabel = sanitizeText(input.sourceLabel || 'استيراد Excel', FIELD_LIMITS.SOURCE_LABEL_MAX);
  const notes = sanitizeText(input.notes || '', FIELD_LIMITS.NOTES_MAX);

  return {
    schoolId: SCHOOL_ID,
    nationalId,
    lastName,
    firstName,
    fullName: combinedFull,
    birthDate,
    className,
    parentPhone,
    portalEmail,
    portalPassword,
    bemFeeStatus,
    streamBranch,
    portalStatus,
    sourceLabel,
    notes,
  };
}

export function subscribeAwlyaaExternalAccounts(
  onData: (accounts: AwlyaaExternalAccount[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'awlyaaAccounts';
  const q = query(
    collection(db, path),
    where('schoolId', '==', SCHOOL_ID),
    limit(2000),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: AwlyaaExternalAccount[] = snapshot.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          schoolId: SCHOOL_ID,
          nationalId: String(raw.nationalId || ''),
          lastName: String(raw.lastName || ''),
          firstName: String(raw.firstName || ''),
          fullName: String(raw.fullName || ''),
          birthDate: String(raw.birthDate || ''),
          className: String(raw.className || ''),
          parentPhone: String(raw.parentPhone || ''),
          portalEmail: String(raw.portalEmail || ''),
          portalPassword: String(raw.portalPassword || ''),
          bemFeeStatus: normalizeBemFeeStatus(String(raw.bemFeeStatus || '')),
          streamBranch: String(raw.streamBranch || ''),
          portalStatus: normalizePortalStatus(String(raw.portalStatus || '')),
          sourceLabel: String(raw.sourceLabel || ''),
          notes: String(raw.notes || ''),
          createdBy: String(raw.createdBy || ''),
          createdAt: raw.createdAt,
          updatedAt: raw.updatedAt,
        };
      });
      items.sort((a, b) => a.fullName.localeCompare(b.fullName, 'ar'));
      onData(items);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    },
  );
}

export async function batchUpsertAwlyaaExternalAccounts(
  uid: string,
  rows: AwlyaaExternalInput[],
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const path = 'awlyaaAccounts';
  if (rows.length === 0) return 0;

  try {
    const existingSnap = await getDocs(
      query(collection(db, path), where('schoolId', '==', SCHOOL_ID), limit(2000)),
    );
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const existingDataMap = new Map<string, Record<string, unknown>>(
      existingSnap.docs.map((d) => [d.id, d.data() as Record<string, unknown>]),
    );

    // Deduplicate incoming rows by deterministic ID and merge non-empty fields so one row never erases email/password from another
    const deduped = new Map<string, ReturnType<typeof buildValidatedAwlyaaExternalFields>>();
    for (const row of rows) {
      const fields = buildValidatedAwlyaaExternalFields(row);
      const docId = buildAwlyaaExternalDocId(fields);
      const prev = deduped.get(docId);
      if (!prev) {
        deduped.set(docId, fields);
      } else {
        const mergedEmail = fields.portalEmail || prev.portalEmail;
        const mergedPassword = fields.portalPassword || prev.portalPassword;
        const mergedStatus: PortalStatus =
          normalizePortalStatus(fields.portalStatus) ||
          normalizePortalStatus(prev.portalStatus) ||
          (mergedEmail && mergedPassword ? 'مسجل' : 'غير مسجل');
        deduped.set(docId, {
          ...prev,
          nationalId: fields.nationalId || prev.nationalId,
          birthDate: fields.birthDate || prev.birthDate,
          className:
            fields.className && fields.className !== 'خارج القائمة الحالية'
              ? fields.className
              : prev.className || fields.className,
          parentPhone: fields.parentPhone || prev.parentPhone,
          portalEmail: mergedEmail,
          portalPassword: mergedPassword,
          bemFeeStatus: fields.bemFeeStatus || prev.bemFeeStatus,
          streamBranch: fields.streamBranch || prev.streamBranch,
          portalStatus: mergedStatus,
          sourceLabel: fields.sourceLabel || prev.sourceLabel,
          notes: fields.notes || prev.notes,
        });
      }
    }

    const entries = Array.from(deduped.entries());
    const CHUNK_SIZE = 300;
    let done = 0;

    for (let i = 0; i < entries.length; i += CHUNK_SIZE) {
      const chunk = entries.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);

      for (const [docId, fields] of chunk) {
        const ref = doc(db, path, docId);
        if (!existingIds.has(docId)) {
          batch.set(ref, {
            ...fields,
            createdBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          existingIds.add(docId);
        } else {
          const prevDoc = existingDataMap.get(docId) || {};
          const prevEmail = String(prevDoc.portalEmail || '');
          const prevPassword = String(prevDoc.portalPassword || '');
          const mergedEmail = fields.portalEmail || prevEmail;
          const mergedPassword = fields.portalPassword || prevPassword;
          const mergedStatus: PortalStatus =
            fields.portalStatus ||
            normalizePortalStatus(String(prevDoc.portalStatus || '')) ||
            (mergedEmail && mergedPassword ? 'مسجل' : 'غير مسجل');

          batch.update(ref, {
            ...fields,
            nationalId: fields.nationalId || String(prevDoc.nationalId || ''),
            birthDate: fields.birthDate || String(prevDoc.birthDate || ''),
            className:
              fields.className && fields.className !== 'خارج القائمة الحالية'
                ? fields.className
                : String(prevDoc.className || '') || fields.className,
            parentPhone: fields.parentPhone || String(prevDoc.parentPhone || ''),
            portalEmail: mergedEmail,
            portalPassword: mergedPassword,
            bemFeeStatus: fields.bemFeeStatus || normalizeBemFeeStatus(String(prevDoc.bemFeeStatus || '')),
            streamBranch: fields.streamBranch || String(prevDoc.streamBranch || ''),
            portalStatus: mergedStatus,
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();
      done += chunk.length;
      onProgress?.(done, entries.length);
    }

    return entries.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateAwlyaaExternalAccount(
  account: AwlyaaExternalAccount,
  patch: Partial<AwlyaaExternalInput>,
): Promise<void> {
  const path = `awlyaaAccounts/${account.id}`;
  const fields = buildValidatedAwlyaaExternalFields({
    nationalId: patch.nationalId !== undefined ? patch.nationalId : account.nationalId,
    lastName: patch.lastName !== undefined ? patch.lastName : account.lastName,
    firstName: patch.firstName !== undefined ? patch.firstName : account.firstName,
    fullName:
      patch.fullName !== undefined
        ? patch.fullName
        : patch.lastName !== undefined || patch.firstName !== undefined
          ? `${patch.lastName ?? account.lastName} ${patch.firstName ?? account.firstName}`.trim()
          : account.fullName,
    birthDate: patch.birthDate !== undefined ? patch.birthDate : account.birthDate,
    className: patch.className !== undefined ? patch.className : account.className,
    parentPhone: patch.parentPhone !== undefined ? patch.parentPhone : account.parentPhone,
    portalEmail: patch.portalEmail !== undefined ? patch.portalEmail : account.portalEmail,
    portalPassword:
      patch.portalPassword !== undefined ? patch.portalPassword : account.portalPassword,
    bemFeeStatus:
      patch.bemFeeStatus !== undefined ? patch.bemFeeStatus : account.bemFeeStatus,
    streamBranch:
      patch.streamBranch !== undefined ? patch.streamBranch : account.streamBranch,
    portalStatus:
      patch.portalStatus !== undefined ? patch.portalStatus : account.portalStatus,
    sourceLabel: patch.sourceLabel !== undefined ? patch.sourceLabel : account.sourceLabel,
    notes: patch.notes !== undefined ? patch.notes : account.notes,
  });

  try {
    await updateDoc(doc(db, 'awlyaaAccounts', account.id), {
      ...fields,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAwlyaaExternalAccount(accountId: string): Promise<void> {
  const path = `awlyaaAccounts/${accountId}`;
  try {
    await deleteDoc(doc(db, 'awlyaaAccounts', accountId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function getChannelArabicLabel(channel: NotificationChannel): string {
  if (channel === 'none') return 'لم يتم الإشعار';
  return CHANNEL_LABELS[channel];
}
