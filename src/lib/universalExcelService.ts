import * as XLSX from 'xlsx';
import {
  ACADEMIC_YEAR_STATUS_LABELS,
  CHECKIN_METHOD_LABELS,
  LEVEL_SHORT_PREFIX,
  LEVEL_TO_YEAR_LABEL,
  MIDDLE_SCHOOL_SUBJECTS,
  TERM_KEY_LABELS,
  type AbsenceRecord,
  type AbsenceSession,
  type AbsenceStatus,
  type AbsenceType,
  type AcademicYearRecord,
  type AttendanceCheckin,
  type AwlyaaExternalAccount,
  type MiddleLevel,
  type ParentNotification,
  type SchoolSettings,
  type SchoolingSystem,
  type Student,
  type StudentGender,
  type SubjectGradeRecord,
  type TermKey,
} from '../types/school';

const SESSION_LABELS: Record<AbsenceSession, string> = {
  morning: 'الفترة الصباحية',
  afternoon: 'الفترة المسائية',
  full_day: 'يوم كامل',
};
const ABS_TYPE_LABELS: Record<AbsenceType, string> = {
  absence: 'غياب',
  late: 'تأخر',
};
const ABS_STATUS_LABELS: Record<AbsenceStatus, string> = {
  justified: 'مبرر',
  unjustified: 'غير مبرر',
};
import {
  batchUpdateStudentGrades,
  batchUpsertAwlyaaExternalAccounts,
  generateBarcodeCode,
  getChannelArabicLabel,
  importStudentsBulk,
  normalizeBarcode,
  normalizeStrictOptionalPhone,
  recordBatchAbsences,
  recordBatchPresentCheckins,
  sanitizeText,
  tryParseGradeAverage,
  type StudentUpsertInput,
} from './schoolService';
import {
  batchUpsertSubjectGrades,
  buildClassesAnalysis,
  buildSubjectsAnalysis,
  parseSubjectGradesSpreadsheetFile,
} from './resultsAnalysisService';
import { parseAwlyaaSpreadsheetFile } from './awlyaaExcelParser';
import { getLocalDateKey } from './activityLogService';

export type AppSectionId =
  | 'dashboard'
  | 'scanner'
  | 'fingerprint'
  | 'face'
  | 'students'
  | 'grades'
  | 'analysis'
  | 'awlyaa'
  | 'notifications'
  | 'years'
  | 'settings';

export interface SectionExcelContext {
  uid: string;
  section: AppSectionId;
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
  students: Student[];
  checkins: AttendanceCheckin[];
  absences: AbsenceRecord[];
  notifications: ParentNotification[];
  externalAwlyaaAccounts: AwlyaaExternalAccount[];
  subjectGrades: SubjectGradeRecord[];
  years: AcademicYearRecord[];
  activeTerm?: TermKey;
}

export const SECTION_EXCEL_META: Record<
  AppSectionId,
  {
    title: string;
    supportsImport: boolean;
    importHint: string;
    exportLabel: string;
  }
> = {
  dashboard: {
    title: 'لوحة المتابعة اليومية',
    supportsImport: true,
    importHint: 'جلب غيابات أو حضور اليوم مباشرة إلى السجل',
    exportLabel: 'تصدير ملخص اليوم (Excel)',
  },
  scanner: {
    title: 'الحضور والغياب بالكود بار',
    supportsImport: true,
    importHint: 'جلب قائمة الحضور أو الغيابات (كود بار / رقم التعريف / الاسم)',
    exportLabel: 'تصدير الحضور والغيابات',
  },
  fingerprint: {
    title: 'تسجيل وحضور البصمة',
    supportsImport: true,
    importHint: 'جلب سجل الحضور (معرف البصمة / الاسم / كود بار)',
    exportLabel: 'تصدير حضور البصمة',
  },
  face: {
    title: 'التسجيل والحضور بالوجه',
    supportsImport: true,
    importHint: 'جلب قائمة حضور مباشرة إلى سجل اليوم',
    exportLabel: 'تصدير حضور الوجه',
  },
  students: {
    title: 'التلاميذ ودفتر المراسلة',
    supportsImport: true,
    importHint: 'جلب لوائح التلاميذ من Excel وحجزهم مباشرة في القائمة',
    exportLabel: 'تصدير قائمة التلاميذ',
  },
  grades: {
    title: 'المعدلات والنتائج الفصلية',
    supportsImport: true,
    importHint: 'جلب المعدلات (فصل 1، 2، 3، السنوي، BEM) مباشرة لكل تلميذ',
    exportLabel: 'تصدير المعدلات الفصلية',
  },
  analysis: {
    title: 'تحليل النتائج (الأقسام والمواد)',
    supportsImport: true,
    importHint: 'جلب نقاط المواد المفصلة من ملف Excel وحساب التحليل مباشرة',
    exportLabel: 'تصدير تحليل النتائج والمواد',
  },
  awlyaa: {
    title: 'فضاء الأولياء (Awlyaa)',
    supportsImport: true,
    importHint: 'جلب البريد الإلكتروني وكلمة السر ورقم الهاتف بالمطابقة الذكية',
    exportLabel: 'تصدير حسابات الأولياء',
  },
  notifications: {
    title: 'إشعار الأولياء',
    supportsImport: false,
    importHint: 'تصدير سجل إشعارات الأولياء وأرقام الهواتف',
    exportLabel: 'تصدير سجل الإشعارات',
  },
  years: {
    title: 'السنوات الدراسية والأرشيف',
    supportsImport: false,
    importHint: 'تصدير ملخص جميع السنوات الدراسية المحفوظة',
    exportLabel: 'تصدير ملخص السنوات',
  },
  settings: {
    title: 'الإعدادات والطاقم',
    supportsImport: false,
    importHint: 'تصدير نسخة Excel شاملة من بيانات المؤسسة والتلاميذ',
    exportLabel: 'تصدير نسخة المؤسسة',
  },
};

function setSheetRtl(sheet: XLSX.WorkSheet, colWidths: number[]) {
  sheet['!cols'] = colWidths.map((wch) => ({ wch }));
  (sheet as XLSX.WorkSheet & { '!views'?: Array<{ rightToLeft: boolean }> })['!views'] = [
    { rightToLeft: true },
  ];
}

function makeSheetFromObjects(rows: Array<Record<string, string | number>>, colWidths: number[]): XLSX.WorkSheet {
  const sheet =
    rows.length > 0
      ? XLSX.utils.json_to_sheet(rows)
      : XLSX.utils.aoa_to_sheet([['لا توجد بيانات متاحة حالياً.']]);
  setSheetRtl(sheet, colWidths);
  return sheet;
}

export function normalizeArabicKey(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectMiddleLevel(raw: string): MiddleLevel {
  const s = normalizeArabicKey(raw);
  if (/4am|4م|4|رابع/.test(s)) return '4AM';
  if (/3am|3م|3|ثالث/.test(s)) return '3AM';
  if (/2am|2م|2|ثاني/.test(s)) return '2AM';
  return '1AM';
}

function extractSectionNumber(raw: string): string {
  const m = String(raw || '').match(/(\d+)\s*$/);
  if (m) return m[1];
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (digits.length >= 2) return digits.slice(1, 2);
  return '1';
}

function normalizeGender(raw: string): StudentGender {
  const s = normalizeArabicKey(raw);
  if (/انثي|بنت|female|f\b|fille/.test(s)) return 'أنثى';
  return 'ذكر';
}

function normalizeSchoolingSystem(raw: string): SchoolingSystem {
  const s = normalizeArabicKey(raw);
  if (/نصف/.test(s)) return 'نصف داخلي';
  if (/داخلي/.test(s)) return 'داخلي';
  return 'خارجي';
}

function normalizeClassFromInputs(levelRaw: string, sectionRaw: string, classRaw: string): {
  level: MiddleLevel;
  sectionNumber: string;
  className: string;
} {
  const combined = classRaw || `${levelRaw} ${sectionRaw}`;
  const level = detectMiddleLevel(levelRaw || classRaw || combined);
  const sectionNumber = (sectionRaw || extractSectionNumber(classRaw || combined) || '1').replace(/[^\d]/g, '') || '1';
  const className = `${LEVEL_SHORT_PREFIX[level]}${sectionNumber}`;
  return { level, sectionNumber, className };
}

function matchStudentFromRow(
  rowObj: Record<string, string>,
  students: Student[],
): Student | null {
  const barcode = normalizeBarcode(
    rowObj.barcode || rowObj['كود بار'] || rowObj['الباركود'] || '',
  );
  const nationalId = normalizeBarcode(
    rowObj.nationalid || rowObj['رقم التعريف'] || rowObj['رقم التعريف المدرسي'] || rowObj.matricule || '',
  );
  const bioId = String(
    rowObj.biometricid || rowObj['معرف البصمة'] || rowObj['رقم البصمة'] || '',
  ).trim();

  if (barcode) {
    const m = students.find((s) => s.barcode === barcode);
    if (m) return m;
  }
  if (nationalId) {
    const m = students.find((s) => s.nationalId === nationalId);
    if (m) return m;
  }
  if (bioId) {
    const m = students.find((s) => s.biometricId === bioId);
    if (m) return m;
  }

  const lastName = rowObj.lastname || rowObj['اللقب'] || rowObj.nom || '';
  const firstName = rowObj.firstname || rowObj['الاسم'] || rowObj.prenom || '';
  const fullName =
    rowObj.fullname ||
    rowObj['اللقب والاسم'] ||
    rowObj['الاسم الكامل'] ||
    rowObj['لقب واسم التلميذ'] ||
    rowObj['التلميذ'] ||
    `${lastName} ${firstName}`.trim();

  const target = normalizeArabicKey(fullName);
  if (!target) return null;

  const exact = students.find(
    (s) =>
      normalizeArabicKey(s.fullName) === target ||
      normalizeArabicKey(`${s.lastName} ${s.firstName}`) === target ||
      normalizeArabicKey(`${s.firstName} ${s.lastName}`) === target,
  );
  if (exact) return exact;

  const tokens = target.split(' ').filter((t) => t.length >= 2);
  if (tokens.length >= 2) {
    return (
      students.find((s) => {
        const stuKey = normalizeArabicKey(s.fullName);
        return tokens.every((tk) => stuKey.includes(tk));
      }) || null
    );
  }
  return null;
}

function normalizeHeaderLookup(rawRow: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawRow)) {
    const cleanKey = normalizeArabicKey(k);
    const val = String(v ?? '').trim();
    out[cleanKey] = val;
    // Also map compact alphanumeric key
    out[k.trim().toLowerCase().replace(/[\s_-]+/g, '')] = val;
  }
  return out;
}

function pickField(row: Record<string, string>, candidates: string[]): string {
  for (const c of candidates) {
    const k1 = normalizeArabicKey(c);
    const k2 = c.trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (row[k1]) return row[k1];
    if (row[k2]) return row[k2];
  }
  // Partial match fallback
  for (const c of candidates) {
    const nc = normalizeArabicKey(c);
    for (const [rk, rv] of Object.entries(row)) {
      if (rv && rk.includes(nc)) return rv;
    }
  }
  return '';
}

// ---------------------------------------------------------
// Export Active Section to Real Excel (.xlsx)
// ---------------------------------------------------------

export function exportSectionToExcel(ctx: SectionExcelContext): { fileName: string; rowCount: number } {
  const wb = XLSX.utils.book_new();
  const dateKey = getLocalDateKey();
  let fileName = `تصدير-${ctx.section}-${dateKey}.xlsx`;
  let rowCount = 0;

  if (ctx.section === 'students' || ctx.section === 'settings') {
    const rows = ctx.students.map((s, idx) => ({
      '#': idx + 1,
      'رقم التعريف': s.nationalId,
      'اللقب': s.lastName,
      'الاسم': s.firstName,
      'الجنس': s.gender,
      'تاريخ الازدياد': s.birthDate,
      'مكان الازدياد': s.birthPlace,
      'المستوى': s.yearLabel,
      'القسم': s.className,
      'نظام التمدرس': s.schoolingSystem,
      'كود بار': s.barcode,
      'معرف البصمة': s.biometricId || '',
      'اسم الولي': s.parentName,
      'هاتف الولي': s.parentPhone || '',
      'معدل ف1': s.term1Average || '',
      'معدل ف2': s.term2Average || '',
      'معدل ف3': s.term3Average || '',
      'المعدل السنوي': s.annualAverage || '',
      'معدل BEM': s.bemAverage || '',
      'عدد الغيابات': s.absenceCount,
      'عدد التأخرات': s.lateCount,
      'ملاحظات': s.notes || '',
    }));
    const sheet = makeSheetFromObjects(rows, [
      5, 18, 16, 18, 8, 13, 18, 10, 8, 12, 16, 12, 22, 15, 9, 9, 9, 11, 10, 10, 10, 25,
    ]);
    XLSX.utils.book_append_sheet(wb, sheet, 'قائمة التلاميذ');
    rowCount = rows.length;
    fileName = `قائمة-التلاميذ-${dateKey}.xlsx`;

    if (ctx.section === 'settings') {
      const infoSheet = XLSX.utils.aoa_to_sheet([
        ['معلومات المؤسسة التربوية'],
        ['اسم المؤسسة', ctx.school.schoolName],
        ['البلدية', ctx.school.municipality],
        ['الولاية', ctx.school.wilaya],
        ['السنة الدراسية', ctx.school.academicYear],
        ['المدير', ctx.school.directorName],
        ['عدد التلاميذ', ctx.students.length],
        ['عدد سجلات الحضور', ctx.checkins.length],
        ['عدد الغيابات', ctx.absences.length],
        ['عدد الإشعارات', ctx.notifications.length],
        ['تاريخ التصدير', dateKey],
      ]);
      setSheetRtl(infoSheet, [24, 38]);
      XLSX.utils.book_append_sheet(wb, infoSheet, 'بيانات المؤسسة');
    }
  } else if (ctx.section === 'grades') {
    const rows = ctx.students.map((s, idx) => ({
      '#': idx + 1,
      'رقم التعريف': s.nationalId,
      'اللقب': s.lastName,
      'الاسم': s.firstName,
      'القسم': s.className,
      'المستوى': s.yearLabel,
      'الفصل الأول': s.term1Average || '',
      'الفصل الثاني': s.term2Average || '',
      'الفصل الثالث': s.term3Average || '',
      'المعدل السنوي': s.annualAverage || '',
      'شهادة التعليم المتوسط BEM': s.bemAverage || '',
    }));
    const sheet = makeSheetFromObjects(rows, [5, 18, 16, 18, 9, 10, 12, 12, 12, 13, 16]);
    XLSX.utils.book_append_sheet(wb, sheet, 'المعدلات الفصلية');
    rowCount = rows.length;
    fileName = `المعدلات-الفصلية-${dateKey}.xlsx`;
  } else if (ctx.section === 'analysis') {
    const term: TermKey = ctx.activeTerm || 'term1';
    const recordsByStudentTerm = new Map<string, SubjectGradeRecord>();
    for (const g of ctx.subjectGrades) {
      recordsByStudentTerm.set(`${g.studentId}__${g.term}`, g);
    }
    const metricKey =
      term === 'term1' ? 'term1Average' : term === 'term2' ? 'term2Average' : 'term3Average';
    const classStats = buildClassesAnalysis(ctx.students, metricKey);
    const subjStats = buildSubjectsAnalysis(ctx.students, term, recordsByStudentTerm);

    const classRows = classStats.map((c, idx) => ({
      '#': idx + 1,
      'القسم': c.className,
      'المستوى': LEVEL_TO_YEAR_LABEL[c.level],
      'عدد التلاميذ': c.totalStudents,
      'المقوّمون': c.evaluatedCount,
      'معدل القسم': c.average !== null ? Number(c.average.toFixed(2)) : '',
      'أعلى معدل': c.highest !== null ? Number(c.highest.toFixed(2)) : '',
      'أدنى معدل': c.lowest !== null ? Number(c.lowest.toFixed(2)) : '',
      'الناجحون': c.passCount,
      'نسبة النجاح (%)': c.passRate !== null ? Number(c.passRate.toFixed(1)) : '',
      'المتفوقون (≥15)': c.excellenceCount,
      'المتعثرون (<8)': c.strugglingCount,
    }));

    const subjRows = subjStats.map((sub, idx) => ({
      '#': idx + 1,
      'المادة': sub.subject.label,
      'المقوّمون': sub.evaluatedCount,
      'المعدل العام': sub.average !== null ? Number(sub.average.toFixed(2)) : '',
      'أعلى نقطة': sub.highest !== null ? Number(sub.highest.toFixed(2)) : '',
      'أدنى نقطة': sub.lowest !== null ? Number(sub.lowest.toFixed(2)) : '',
      'نسبة النجاح (%)': sub.passRate !== null ? Number(sub.passRate.toFixed(1)) : '',
      'الناجحون': sub.passCount,
      'الراسبون': sub.failCount,
    }));

    const gradeMap = new Map<string, SubjectGradeRecord>();
    for (const g of ctx.subjectGrades) {
      if (g.term === term) gradeMap.set(g.studentId, g);
    }
    const studentDetailRows = ctx.students.map((s, idx) => {
      const rec = gradeMap.get(s.id);
      const base: Record<string, string | number> = {
        '#': idx + 1,
        'القسم': s.className,
        'اللقب والاسم': s.fullName,
        'رقم التعريف': s.nationalId,
      };
      for (const sub of MIDDLE_SCHOOL_SUBJECTS) {
        base[sub.shortLabel] = rec?.scores[sub.key] ?? '';
      }
      base['المعدل الفصلي'] = s.term1Average || '';
      return base;
    });

    XLSX.utils.book_append_sheet(wb, makeSheetFromObjects(classRows, [5, 10, 10, 11, 10, 11, 10, 10, 10, 13, 12, 12]), 'تحليل الأقسام');
    XLSX.utils.book_append_sheet(wb, makeSheetFromObjects(subjRows, [5, 28, 10, 12, 10, 10, 13, 10, 10]), 'تحليل المواد');
    XLSX.utils.book_append_sheet(
      wb,
      makeSheetFromObjects(studentDetailRows, [5, 9, 24, 18, ...MIDDLE_SCHOOL_SUBJECTS.map(() => 9), 12]),
      `نقاط ${TERM_KEY_LABELS[term]}`,
    );
    rowCount = studentDetailRows.length;
    fileName = `تحليل-النتائج-${TERM_KEY_LABELS[term]}-${dateKey}.xlsx`;
  } else if (ctx.section === 'awlyaa') {
    const extByNat = new Map<string, AwlyaaExternalAccount>();
    const extByName = new Map<string, AwlyaaExternalAccount>();
    for (const a of ctx.externalAwlyaaAccounts) {
      if (a.nationalId) extByNat.set(a.nationalId, a);
      extByName.set(normalizeArabicKey(a.fullName), a);
    }

    const rows = ctx.students.map((s, idx) => {
      const ext = extByNat.get(s.nationalId) || extByName.get(normalizeArabicKey(s.fullName));
      return {
        '#': idx + 1,
        'رقم التعريف': s.nationalId,
        'اللقب': s.lastName,
        'الاسم': s.firstName,
        'القسم': s.className,
        'هاتف الولي': s.parentPhone || ext?.parentPhone || '',
        'البريد الإلكتروني': s.portalEmail || ext?.portalEmail || '',
        'كلمة المرور': s.portalPassword || ext?.portalPassword || '',
        'مستحقات BEM': s.bemFeeStatus || ext?.bemFeeStatus || '',
        'التوجيه': s.streamBranch || ext?.streamBranch || '',
        'حالة التسجيل': s.portalStatus || ext?.portalStatus || '',
      };
    });
    XLSX.utils.book_append_sheet(
      wb,
      makeSheetFromObjects(rows, [5, 18, 16, 18, 9, 15, 30, 16, 13, 18, 12]),
      'فضاء الأولياء',
    );
    rowCount = rows.length;
    fileName = `فضاء-الأولياء-${dateKey}.xlsx`;
  } else if (ctx.section === 'notifications') {
    const rows = ctx.notifications.map((n, idx) => ({
      '#': idx + 1,
      'التلميذ': n.studentName,
      'القسم': n.className,
      'الولي': n.parentName,
      'الهاتف': n.parentPhone,
      'القناة': getChannelArabicLabel(n.channel),
      'نوع الإشعار':
        n.noticeType === 'summons' ? 'استدعاء' : n.noticeType === 'warning' ? 'إنذار' : 'إشعار أول',
      'نص الرسالة': n.message,
    }));
    XLSX.utils.book_append_sheet(
      wb,
      makeSheetFromObjects(rows, [5, 22, 9, 22, 15, 12, 12, 50]),
      'سجل الإشعارات',
    );
    rowCount = rows.length;
    fileName = `سجل-إشعارات-الأولياء-${dateKey}.xlsx`;
  } else if (ctx.section === 'years') {
    const rows = ctx.years.map((y, idx) => ({
      '#': idx + 1,
      'السنة الدراسية': y.yearLabel,
      'الحالة': ACADEMIC_YEAR_STATUS_LABELS[y.status] || y.status,
      'سنة حالية': y.isCurrent ? 'نعم' : 'لا',
      'التلاميذ': y.studentCount,
      'نقاط المواد': y.subjectGradesCount,
      'الحضور': y.checkinCount,
      'الغيابات': y.absenceCount,
      'الإشعارات': y.notificationCount,
      'فضاء الأولياء': y.awlyaaCount,
      'ملاحظات': y.notes || '',
    }));
    XLSX.utils.book_append_sheet(
      wb,
      makeSheetFromObjects(rows, [5, 15, 18, 10, 10, 12, 10, 10, 10, 13, 30]),
      'السنوات الدراسية',
    );
    rowCount = rows.length;
    fileName = `السنوات-الدراسية-${dateKey}.xlsx`;
  } else {
    // dashboard, scanner, fingerprint, face -> Attendance & Absences
    const checkinRows = ctx.checkins.map((c, idx) => ({
      '#': idx + 1,
      'التاريخ': c.date,
      'الفترة': SESSION_LABELS[c.session] || c.session,
      'التلميذ': c.studentName,
      'القسم': c.className,
      'كود بار': c.barcode,
      'طريقة التسجيل': c.method ? CHECKIN_METHOD_LABELS[c.method] : 'كود بار',
    }));
    const absenceRows = ctx.absences.map((a, idx) => ({
      '#': idx + 1,
      'التاريخ': a.date,
      'الفترة': SESSION_LABELS[a.session] || a.session,
      'النوع': ABS_TYPE_LABELS[a.type] || a.type,
      'الحالة': ABS_STATUS_LABELS[a.status] || a.status,
      'التلميذ': a.studentName,
      'القسم': a.className,
      'الولي': a.parentName,
      'هاتف الولي': a.parentPhone || '',
      'السبب / الملاحظة': a.reason || '',
      'تم الإشعار': a.notified ? 'نعم' : 'لا',
    }));
    XLSX.utils.book_append_sheet(
      wb,
      makeSheetFromObjects(checkinRows, [5, 12, 12, 24, 9, 16, 16]),
      'سجل الحضور',
    );
    XLSX.utils.book_append_sheet(
      wb,
      makeSheetFromObjects(absenceRows, [5, 12, 12, 10, 12, 24, 9, 22, 15, 28, 10]),
      'الغيابات والتأخرات',
    );
    rowCount = checkinRows.length + absenceRows.length;
    fileName = `سجل-الحضور-والغيابات-${dateKey}.xlsx`;
  }

  XLSX.writeFile(wb, fileName);
  return { fileName, rowCount };
}

export function downloadSectionExcelTemplate(section: AppSectionId): string {
  const wb = XLSX.utils.book_new();
  let rows: Array<Record<string, string | number>> = [];
  let sheetName = 'نموذج';
  let fileName = `نموذج-${section}.xlsx`;

  if (section === 'students') {
    sheetName = 'التلاميذ';
    fileName = 'نموذج-استيراد-التلاميذ.xlsx';
    rows = [
      {
        'رقم التعريف': '1234567890123456',
        'اللقب': 'بن عودة',
        'الاسم': 'أحمد',
        'الجنس': 'ذكر',
        'تاريخ الازدياد': '2014-05-12',
        'مكان الازدياد': 'غليزان',
        'القسم': '1م1',
        'نظام التمدرس': 'خارجي',
        'اسم الولي': 'بن عودة محمد',
        'هاتف الولي': '0661000000',
        'كود بار': '',
      },
    ];
  } else if (section === 'grades') {
    sheetName = 'المعدلات';
    fileName = 'نموذج-استيراد-المعدلات.xlsx';
    rows = [
      {
        'اللقب والاسم': 'مغيت محمد أيمن',
        'رقم التعريف': '',
        'القسم': '2م2',
        'الفصل الأول': 15.5,
        'الفصل الثاني': '',
        'الفصل الثالث': '',
        'المعدل السنوي': '',
      },
    ];
  } else if (section === 'analysis') {
    sheetName = 'نقاط المواد';
    fileName = 'نموذج-استيراد-نقاط-المواد.xlsx';
    rows = [
      {
        'اللقب والاسم': 'مغيت محمد أيمن',
        'القسم': '2م2',
        'اللغة العربية': 15.5,
        'الرياضيات': 17,
        'اللغة الفرنسية': 14.25,
        'اللغة الإنجليزية': 16,
        'علوم الطبيعة والحياة': 15.75,
        'العلوم الفيزيائية': 16.5,
        'التاريخ والجغرافيا': 14.5,
        'التربية الإسلامية': 18,
        'التربية المدنية': 17,
        'الإعلام الآلي': 18,
      },
    ];
  } else if (section === 'awlyaa') {
    sheetName = 'فضاء الأولياء';
    fileName = 'نموذج-استيراد-فضاء-الأولياء.xlsx';
    rows = [
      {
        'اللقب': 'مغيت',
        'الاسم': 'محمد أيمن',
        'القسم': '2م2',
        'رقم الهاتف': '0661000000',
        'البريد الإلكتروني': 'parent@example.com',
        'الرقم السري': '123456',
      },
    ];
  } else {
    sheetName = 'الحضور والغياب';
    fileName = 'نموذج-الحضور-والغياب.xlsx';
    rows = [
      {
        'اللقب والاسم': 'مغيت محمد أيمن',
        'كود بار': '',
        'الحالة': 'حاضر', // أو: غائب / متأخر
        'التاريخ': getLocalDateKey(),
        'الفترة': 'صباح', // أو: مساء / يوم كامل
        'السبب': '',
      },
    ];
  }

  const sheet = XLSX.utils.json_to_sheet(rows);
  setSheetRtl(sheet, Object.keys(rows[0] || {}).map(() => 18));
  XLSX.utils.book_append_sheet(wb, sheet, sheetName);
  XLSX.writeFile(wb, fileName);
  return fileName;
}

// ---------------------------------------------------------
// Smart Direct Excel Import → Specialized Section (Firestore)
// ---------------------------------------------------------

export interface UniversalExcelImportResult {
  summary: string;
  importedCount: number;
  skippedCount: number;
}

export async function importExcelIntoSection(
  file: File,
  ctx: SectionExcelContext,
  onProgress?: (msg: string) => void,
): Promise<UniversalExcelImportResult> {
  if (ctx.section === 'awlyaa') {
    onProgress?.('جاري قراءة ملف إكسل لفضاء الأولياء...');
    const parsed = await parseAwlyaaSpreadsheetFile(file, ctx.students, {
      levelFilter: 'all',
      classFilter: 'all',
      importMode: 'auto',
    });
    const total = parsed.externalAccounts.length;
    if (total === 0) {
      throw new Error('لم يتم العثور على صفوف صالحة لحسابات الأولياء داخل هذا الملف.');
    }
    onProgress?.(`جاري حفظ ${total} حساب في خانة فضاء الأولياء...`);
    const saved = await batchUpsertAwlyaaExternalAccounts(ctx.uid, parsed.externalAccounts);
    return {
      summary: `تم جلب وحجز (${saved}) حساب في فضاء الأولياء (${parsed.matchedCurrentStudents.length} مطابق لقائمة التلاميذ).`,
      importedCount: saved,
      skippedCount: parsed.unmatchedLines.length,
    };
  }

  if (ctx.section === 'analysis') {
    const term: TermKey = ctx.activeTerm || 'term1';
    onProgress?.(`جاري تحليل ملف نقاط المواد (${TERM_KEY_LABELS[term]})...`);
    const parsed = await parseSubjectGradesSpreadsheetFile(file, ctx.students, {
      levelFilter: 'all',
      classFilter: 'all',
      mode: 'multi',
      singleSubjectKey: 'arabic',
    });
    if (parsed.matched.length === 0) {
      throw new Error('لم تتطابق صفوف ملف Excel مع أي تلميذ. تأكد من عمود اللقب والاسم أو رقم التعريف.');
    }
    const existingMap = new Map<string, SubjectGradeRecord>();
    for (const r of ctx.subjectGrades) {
      existingMap.set(`${r.studentId}__${r.term}`, r);
    }
    onProgress?.(`جاري حفظ نقاط (${parsed.matched.length}) تلميذ مباشرة في تحليل النتائج...`);
    const saved = await batchUpsertSubjectGrades(
      ctx.uid,
      term,
      parsed.matched,
      existingMap,
      true,
    );
    return {
      summary: `تم جلب وحجز نقاط (${saved}) تلميذ في تحليل النتائج (${TERM_KEY_LABELS[term]}).`,
      importedCount: saved,
      skippedCount: parsed.unmatchedLines.length,
    };
  }

  // Read workbook for students, grades, attendance/absences
  onProgress?.('جاري قراءة ملف Excel...');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: false });
  const firstSheetName = wb.SheetNames[0];
  if (!firstSheetName) throw new Error('الملف لا يحتوي على أي ورقة عمل.');
  const sheet = wb.Sheets[firstSheetName];
  const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });
  if (rawObjects.length === 0) {
    throw new Error('ورقة Excel فارغة.');
  }

  if (ctx.section === 'students') {
    const toImport: StudentUpsertInput[] = [];
    let skipped = 0;

    rawObjects.forEach((raw, idx) => {
      const r = normalizeHeaderLookup(raw);
      let lastName = pickField(r, ['اللقب', 'لقب', 'lastname', 'nom']);
      let firstName = pickField(r, ['الاسم', 'اسم', 'firstname', 'prenom']);
      const fullNameCombined = pickField(r, [
        'اللقب والاسم',
        'الاسم الكامل',
        'لقب واسم التلميذ',
        'fullname',
        'التلميذ',
      ]);

      if ((!lastName || !firstName) && fullNameCombined) {
        const parts = fullNameCombined.trim().split(/\s+/);
        if (parts.length >= 2) {
          lastName = lastName || parts[0];
          firstName = firstName || parts.slice(1).join(' ');
        } else {
          lastName = lastName || fullNameCombined;
          firstName = firstName || fullNameCombined;
        }
      }

      if (!lastName || !firstName) {
        skipped += 1;
        return;
      }

      const levelRaw = pickField(r, ['المستوى', 'السنة', 'level']);
      const sectionRaw = pickField(r, ['الفوج', 'رقم القسم', 'section']);
      const classRaw = pickField(r, ['القسم', 'class', 'classe']);
      const { level, sectionNumber, className } = normalizeClassFromInputs(
        levelRaw,
        sectionRaw,
        classRaw,
      );

      const rawPhone = pickField(r, ['هاتف الولي', 'رقم الهاتف', 'الهاتف', 'phone', 'tel']);
      let parentPhone = '';
      try {
        parentPhone = normalizeStrictOptionalPhone(rawPhone);
      } catch {
        parentPhone = '';
      }

      const rawBarcode = pickField(r, ['كود بار', 'الباركود', 'barcode']);
      const rawNationalId = pickField(r, ['رقم التعريف', 'رقم التعريف المدرسي', 'nationalid', 'matricule']);
      const barcode =
        rawBarcode && normalizeBarcode(rawBarcode).length >= 4
          ? normalizeBarcode(rawBarcode)
          : generateBarcodeCode(level, ctx.students.length + idx + 1);
      const nationalId =
        rawNationalId && normalizeBarcode(rawNationalId).length >= 4
          ? normalizeBarcode(rawNationalId)
          : barcode;

      const cleanLast = sanitizeText(lastName, 60);
      const cleanFirst = sanitizeText(firstName, 60);
      toImport.push({
        nationalId,
        lastName: cleanLast,
        firstName: cleanFirst,
        fullName: sanitizeText(`${cleanLast} ${cleanFirst}`, 100),
        gender: normalizeGender(pickField(r, ['الجنس', 'gender', 'sexe'])),
        birthDate: sanitizeText(pickField(r, ['تاريخ الازدياد', 'تاريخ الميلاد', 'birthdate']), 10),
        bornByJudgment: 'لا',
        birthCertType: 'أصلي',
        birthRegYear: '',
        birthCertNumber: '',
        birthPlace: sanitizeText(pickField(r, ['مكان الازدياد', 'مكان الميلاد', 'birthplace']), 60),
        yearLabel: LEVEL_TO_YEAR_LABEL[level],
        sectionNumber,
        level,
        className,
        schoolingSystem: normalizeSchoolingSystem(pickField(r, ['نظام التمدرس', 'النظام'])),
        enrollmentNumber: sanitizeText(pickField(r, ['رقم القيد']), 20),
        registrationDate: getLocalDateKey(),
        barcode,
        parentName: sanitizeText(
          pickField(r, ['اسم الولي', 'الولي', 'parent']) || `ولي ${lastName} ${firstName}`,
          100,
        ),
        parentPhone,
        notes: sanitizeText(pickField(r, ['ملاحظات', 'notes']), 300),
      });
    });

    if (toImport.length === 0) {
      throw new Error('لم يتم العثور على أسماء تلاميذ صالحة داخل الملف.');
    }
    onProgress?.(`جاري حجز (${toImport.length}) تلميذ مباشرة في قائمة التلاميذ...`);
    const saved = await importStudentsBulk(ctx.uid, toImport);
    return {
      summary: `تم جلب وحجز (${saved}) تلميذ في قائمة التلاميذ بنجاح.`,
      importedCount: saved,
      skippedCount: skipped,
    };
  }

  if (ctx.section === 'grades') {
    const patches: Array<{
      student: Student;
      patch: Partial<Record<'term1Average' | 'term2Average' | 'term3Average' | 'annualAverage' | 'bemAverage', string>>;
    }> = [];
    let skipped = 0;

    for (const raw of rawObjects) {
      const r = normalizeHeaderLookup(raw);
      const stu = matchStudentFromRow(r, ctx.students);
      if (!stu) {
        skipped += 1;
        continue;
      }

      const t1 = tryParseGradeAverage(pickField(r, ['الفصل الأول', 'فصل 1', 'ف1', 'term1', 'معدل ف1']));
      const t2 = tryParseGradeAverage(pickField(r, ['الفصل الثاني', 'فصل 2', 'ف2', 'term2', 'معدل ف2']));
      const t3 = tryParseGradeAverage(pickField(r, ['الفصل الثالث', 'فصل 3', 'ف3', 'term3', 'معدل ف3']));
      const ann = tryParseGradeAverage(pickField(r, ['المعدل السنوي', 'السنوي', 'annual']));
      const bem = tryParseGradeAverage(pickField(r, ['شهادة', 'bem', 'بيام']));

      if (t1 === null && t2 === null && t3 === null && ann === null && bem === null) {
        skipped += 1;
        continue;
      }

      patches.push({
        student: stu,
        patch: {
          ...(t1 !== null ? { term1Average: t1 } : {}),
          ...(t2 !== null ? { term2Average: t2 } : {}),
          ...(t3 !== null ? { term3Average: t3 } : {}),
          ...(ann !== null ? { annualAverage: ann } : {}),
          ...(bem !== null ? { bemAverage: bem } : {}),
        },
      });
    }

    if (patches.length === 0) {
      throw new Error('لم تتم مطابقة أي تلميذ مع معدل صالح (0 إلى 20).');
    }

    onProgress?.(`جاري حفظ معدلات (${patches.length}) تلميذ مباشرة...`);
    const saved = await batchUpdateStudentGrades(ctx.uid, patches);
    return {
      summary: `تم جلب وحجز معدلات (${saved}) تلميذ في خانة المعدلات الفصلية.`,
      importedCount: saved,
      skippedCount: skipped,
    };
  }

  // Attendance / Absence import (dashboard, scanner, fingerprint, face)
  const todayKey = getLocalDateKey();
  const presentStudents: Student[] = [];
  const absentStudents: Student[] = [];
  const lateStudents: Student[] = [];
  let skipped = 0;

  for (const raw of rawObjects) {
    const r = normalizeHeaderLookup(raw);
    const stu = matchStudentFromRow(r, ctx.students);
    if (!stu) {
      skipped += 1;
      continue;
    }
    const statusRaw = normalizeArabicKey(
      pickField(r, ['الحالة', 'النوع', 'status', 'type', 'etat']),
    );
    if (/غائب|غياب|absen/.test(statusRaw)) {
      absentStudents.push(stu);
    } else if (/متاخر|تاخر|late|retard/.test(statusRaw)) {
      lateStudents.push(stu);
    } else {
      presentStudents.push(stu);
    }
  }

  const totalMatched = presentStudents.length + absentStudents.length + lateStudents.length;
  if (totalMatched === 0) {
    throw new Error('لم تتم مطابقة أي تلميذ من ملف الحضور/الغياب.');
  }

  const session: AbsenceSession = 'morning';
  const method =
    ctx.section === 'fingerprint'
      ? 'biometric_import'
      : ctx.section === 'face'
      ? 'face_recognition'
      : 'barcode';

  if (presentStudents.length > 0) {
    onProgress?.(`جاري تسجيل حضور (${presentStudents.length}) تلميذ...`);
    await recordBatchPresentCheckins(ctx.uid, presentStudents, {
      date: todayKey,
      session,
      method,
    });
  }
  if (absentStudents.length > 0) {
    onProgress?.(`جاري تسجيل غياب (${absentStudents.length}) تلميذ...`);
    await recordBatchAbsences(ctx.uid, absentStudents, {
      date: todayKey,
      session,
      type: 'absence' as AbsenceType,
      status: 'unjustified' as AbsenceStatus,
      reason: 'استيراد من ملف Excel',
    });
  }
  if (lateStudents.length > 0) {
    onProgress?.(`جاري تسجيل تأخر (${lateStudents.length}) تلميذ...`);
    await recordBatchAbsences(ctx.uid, lateStudents, {
      date: todayKey,
      session,
      type: 'late' as AbsenceType,
      status: 'unjustified' as AbsenceStatus,
      reason: 'استيراد من ملف Excel',
    });
  }

  return {
    summary: `تم جلب وحجز (${presentStudents.length}) حضور · (${absentStudents.length}) غياب · (${lateStudents.length}) تأخر.`,
    importedCount: totalMatched,
    skippedCount: skipped,
  };
}
