import {
  collection,
  deleteDoc,
  doc,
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
import * as XLSX from 'xlsx';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  FIELD_LIMITS,
  MIDDLE_SCHOOL_SUBJECTS,
  SCHOOL_ID,
  SUBJECT_KEYS,
  type ClassAnalysisSummary,
  type MiddleLevel,
  type Student,
  type SubjectAnalysisSummary,
  type SubjectDefinition,
  type SubjectGradeRecord,
  type SubjectKey,
  type SubjectScoresMap,
  type TermKey,
} from '../types/school';
import {
  normalizeBarcode,
  normalizeGradeAverage,
  sanitizeText,
  tryParseGradeAverage,
} from './schoolService';
import officialSubjectGradesRaw from '../data/officialSubjectGrades.json';

interface OfficialSubjectGradeJsonRow {
  studentId: string;
  nationalId: string;
  className: string;
  level: MiddleLevel;
  term: TermKey;
  scores: SubjectScoresMap;
}

const OFFICIAL_SUBJECT_GRADES_LIST: SubjectGradeRecord[] = (
  officialSubjectGradesRaw as OfficialSubjectGradeJsonRow[]
).map((row) => ({
  id: `${row.studentId}_${row.term}`,
  schoolId: SCHOOL_ID,
  studentId: row.studentId,
  nationalId: row.nationalId,
  className: row.className,
  level: row.level,
  term: row.term,
  scores: row.scores || {},
  createdBy: 'official_pdf_bundle',
}));

export function buildOfficialSubjectGrades(): SubjectGradeRecord[] {
  return OFFICIAL_SUBJECT_GRADES_LIST;
}

export function mergeSubjectGrades(
  bundled: SubjectGradeRecord[],
  cloud: SubjectGradeRecord[],
): SubjectGradeRecord[] {
  const map = new Map<string, SubjectGradeRecord>();
  for (const r of bundled) {
    map.set(`${r.studentId}__${r.term}`, r);
  }
  for (const r of cloud) {
    map.set(`${r.studentId}__${r.term}`, r);
  }
  return Array.from(map.values());
}

const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const MAX_IMPORT_ROWS = 1200;

export function buildSubjectGradeDocId(studentId: string, term: TermKey): string {
  const safeId = studentId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 110);
  return `${safeId}_${term}`;
}

export function getTermAverageField(
  term: TermKey,
): 'term1Average' | 'term2Average' | 'term3Average' {
  if (term === 'term1') return 'term1Average';
  if (term === 'term2') return 'term2Average';
  return 'term3Average';
}

export function sanitizeScoresMap(raw: SubjectScoresMap): SubjectScoresMap {
  const clean: SubjectScoresMap = {};
  for (const key of SUBJECT_KEYS) {
    const val = raw[key];
    if (val === undefined) continue;
    const trimmed = String(val).trim();
    if (!trimmed) continue;
    clean[key] = normalizeGradeAverage(trimmed);
  }
  return clean;
}

export function subscribeSubjectGrades(
  onData: (records: SubjectGradeRecord[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = 'subjectGrades';
  const q = query(
    collection(db, path),
    where('schoolId', '==', SCHOOL_ID),
    limit(2500),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: SubjectGradeRecord[] = snapshot.docs.map((d) => {
        const data = d.data() as Omit<SubjectGradeRecord, 'id'>;
        return {
          id: d.id,
          schoolId: SCHOOL_ID,
          studentId: data.studentId || '',
          nationalId: data.nationalId || '',
          className: data.className || '',
          level: data.level || '1AM',
          term: data.term || 'term1',
          scores: data.scores && typeof data.scores === 'object' ? data.scores : {},
          createdBy: data.createdBy || '',
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        };
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
  );
}

export async function saveStudentSubjectGrades(
  uid: string,
  student: Student,
  term: TermKey,
  scores: SubjectScoresMap,
  existingRecord?: SubjectGradeRecord,
): Promise<string> {
  const docId = existingRecord?.id || buildSubjectGradeDocId(student.id, term);
  const path = `subjectGrades/${docId}`;
  const cleanScores = sanitizeScoresMap(scores);
  const safeNationalId = normalizeBarcode(student.nationalId);
  const safeClassName = sanitizeText(student.className, FIELD_LIMITS.CLASS_NAME_MAX);

  const isPersistedInCloud = Boolean(
    existingRecord && existingRecord.createdBy !== 'official_pdf_bundle',
  );

  try {
    if (isPersistedInCloud) {
      await updateDoc(doc(db, 'subjectGrades', docId), {
        nationalId: safeNationalId,
        className: safeClassName,
        level: student.level,
        scores: cleanScores,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'subjectGrades', docId), {
        schoolId: SCHOOL_ID,
        studentId: student.id,
        nationalId: safeNationalId,
        className: safeClassName,
        level: student.level,
        term,
        scores: cleanScores,
        createdBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return docId;
  } catch (error) {
    handleFirestoreError(error, isPersistedInCloud ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export interface SubjectGradeImportPatch {
  student: Student;
  scores: SubjectScoresMap;
  detectedAverage?: string;
}

export async function batchUpsertSubjectGrades(
  uid: string,
  term: TermKey,
  patches: SubjectGradeImportPatch[],
  existingByStudentTerm: Map<string, SubjectGradeRecord>,
  syncStudentTermAverage: boolean,
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  if (patches.length === 0) return 0;
  const path = 'subjectGrades';
  const chunkSize = 180; // safe margin under 500 ops/batch when also updating student term avg
  let done = 0;

  try {
    for (let i = 0; i < patches.length; i += chunkSize) {
      const slice = patches.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      const avgField = getTermAverageField(term);

      for (const item of slice) {
        const key = `${item.student.id}__${term}`;
        const existing = existingByStudentTerm.get(key);
        const docId = existing?.id || buildSubjectGradeDocId(item.student.id, term);
        const mergedScores: SubjectScoresMap = {
          ...(existing?.scores || {}),
          ...sanitizeScoresMap(item.scores),
        };
        const safeNationalId = normalizeBarcode(item.student.nationalId);
        const safeClassName = sanitizeText(item.student.className, FIELD_LIMITS.CLASS_NAME_MAX);

        const isPersisted = Boolean(existing && existing.createdBy !== 'official_pdf_bundle');
        if (isPersisted) {
          batch.update(doc(db, path, docId), {
            nationalId: safeNationalId,
            className: safeClassName,
            level: item.student.level,
            scores: mergedScores,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, path, docId), {
            schoolId: SCHOOL_ID,
            studentId: item.student.id,
            nationalId: safeNationalId,
            className: safeClassName,
            level: item.student.level,
            term,
            scores: mergedScores,
            createdBy: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (syncStudentTermAverage) {
          const avgStr =
            item.detectedAverage ||
            (() => {
              const computed = computeWeightedSubjectAverage(mergedScores, item.student.level);
              return computed !== null ? computed.toFixed(2) : '';
            })();
          if (avgStr) {
            const safeAvg = normalizeGradeAverage(avgStr);
            batch.update(doc(db, 'students', item.student.id), {
              [avgField]: safeAvg,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      await batch.commit();
      done += slice.length;
      onProgress?.(done, patches.length);
    }
    return done;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSubjectGradeRecord(recordId: string): Promise<void> {
  const path = `subjectGrades/${recordId}`;
  try {
    await deleteDoc(doc(db, 'subjectGrades', recordId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------------------------------------------------------
// Statistical & Pedagogical Analytics Helpers
// ---------------------------------------------------------

export function computeWeightedSubjectAverage(
  scores: SubjectScoresMap | undefined,
  level: MiddleLevel,
): number | null {
  if (!scores) return null;
  let weightedSum = 0;
  let totalCoef = 0;

  for (const subj of MIDDLE_SCHOOL_SUBJECTS) {
    const raw = scores[subj.key];
    if (!raw) continue;
    const parsed = tryParseGradeAverage(String(raw));
    if (parsed === null) continue;
    const val = Number(parsed);
    const coef = subj.coefficients[level] || 1;
    weightedSum += val * coef;
    totalCoef += coef;
  }

  if (totalCoef === 0) return null;
  return Math.round((weightedSum / totalCoef) * 100) / 100;
}

export function computeNumericStats(values: number[]) {
  if (values.length === 0) {
    return {
      evaluatedCount: 0,
      average: null as number | null,
      highest: null as number | null,
      lowest: null as number | null,
      passCount: 0,
      passRate: null as number | null,
      failCount: 0,
      excellenceCount: 0,
      strugglingCount: 0,
      stdDev: null as number | null,
    };
  }

  let sum = 0;
  let highest = -Infinity;
  let lowest = Infinity;
  let passCount = 0;
  let failCount = 0;
  let excellenceCount = 0;
  let strugglingCount = 0;

  for (const v of values) {
    sum += v;
    if (v > highest) highest = v;
    if (v < lowest) lowest = v;
    if (v >= 10) passCount += 1;
    else failCount += 1;
    if (v >= 14) excellenceCount += 1;
    if (v < 8) strugglingCount += 1;
  }

  const average = sum / values.length;
  const variance =
    values.reduce((acc, v) => acc + (v - average) * (v - average), 0) / values.length;

  return {
    evaluatedCount: values.length,
    average: Math.round(average * 100) / 100,
    highest: Math.round(highest * 100) / 100,
    lowest: Math.round(lowest * 100) / 100,
    passCount,
    passRate: Math.round((passCount / values.length) * 1000) / 10,
    failCount,
    excellenceCount,
    strugglingCount,
    stdDev: Math.round(Math.sqrt(variance) * 100) / 100,
  };
}

export type EvaluationMetricKey =
  | 'term1Average'
  | 'term2Average'
  | 'term3Average'
  | 'annualAverage'
  | 'bemAverage';

export function buildClassesAnalysis(
  students: Student[],
  metric: EvaluationMetricKey,
): ClassAnalysisSummary[] {
  const groups = new Map<string, { level: MiddleLevel; students: Student[] }>();
  const levelOrder: Record<MiddleLevel, number> = { '1AM': 1, '2AM': 2, '3AM': 3, '4AM': 4 };

  for (const s of students) {
    const existing = groups.get(s.className);
    if (existing) {
      existing.students.push(s);
    } else {
      groups.set(s.className, { level: s.level, students: [s] });
    }
  }

  const summaries: ClassAnalysisSummary[] = [];
  for (const [className, group] of groups.entries()) {
    const vals: number[] = [];
    for (const stu of group.students) {
      const parsed = tryParseGradeAverage(stu[metric] || '');
      if (parsed !== null) vals.push(Number(parsed));
    }
    const stats = computeNumericStats(vals);
    summaries.push({
      className,
      level: group.level,
      totalStudents: group.students.length,
      ...stats,
    });
  }

  return summaries.sort((a, b) => {
    if (a.average !== null && b.average !== null && b.average !== a.average) {
      return b.average - a.average;
    }
    if (a.average !== null && b.average === null) return -1;
    if (a.average === null && b.average !== null) return 1;
    return levelOrder[a.level] - levelOrder[b.level] || a.className.localeCompare(b.className, 'ar');
  });
}

export function buildSubjectsAnalysis(
  students: Student[],
  term: TermKey,
  recordsByStudentTerm: Map<string, SubjectGradeRecord>,
): SubjectAnalysisSummary[] {
  const summaries: SubjectAnalysisSummary[] = [];

  for (const subject of MIDDLE_SCHOOL_SUBJECTS) {
    const vals: number[] = [];
    for (const stu of students) {
      const rec = recordsByStudentTerm.get(`${stu.id}__${term}`);
      const raw = rec?.scores?.[subject.key];
      if (!raw) continue;
      const parsed = tryParseGradeAverage(String(raw));
      if (parsed !== null) vals.push(Number(parsed));
    }
    if (vals.length === 0 && subject.optional) continue;
    const stats = computeNumericStats(vals);
    summaries.push({
      subject,
      ...stats,
    });
  }

  return summaries.sort((a, b) => {
    if (a.average !== null && b.average !== null) return b.average - a.average;
    if (a.average !== null) return -1;
    if (b.average !== null) return 1;
    return 0;
  });
}

export function classifyAppreciation(score: number | null): {
  label: string;
  shortLabel: string;
  toneClass: string;
  rowTint: string;
} {
  if (score === null) {
    return {
      label: 'بدون نقطة مسجلة',
      shortLabel: 'بدون نقطة',
      toneClass: 'text-slate-500',
      rowTint: '',
    };
  }
  if (score >= 16) {
    return {
      label: 'لوحة شرف · امتياز',
      shortLabel: 'امتياز',
      toneClass: 'text-emerald-800 font-bold',
      rowTint: 'bg-emerald-50/40',
    };
  }
  if (score >= 14) {
    return {
      label: 'تهنئة · جيد جداً',
      shortLabel: 'تهنئة',
      toneClass: 'text-teal-800 font-semibold',
      rowTint: 'bg-teal-50/30',
    };
  }
  if (score >= 12) {
    return {
      label: 'تشجيع · مستحسن',
      shortLabel: 'تشجيع',
      toneClass: 'text-cyan-800 font-semibold',
      rowTint: '',
    };
  }
  if (score >= 10) {
    return {
      label: 'ناجح · مقبول',
      shortLabel: 'مقبول',
      toneClass: 'text-sky-800 font-medium',
      rowTint: '',
    };
  }
  if (score >= 8) {
    return {
      label: 'قريب من النجاح · استدراك',
      shortLabel: 'استدراك',
      toneClass: 'text-amber-800 font-semibold',
      rowTint: 'bg-amber-50/30',
    };
  }
  return {
    label: 'تعثر · دعم بيداغوجي',
    shortLabel: 'دعم عاجل',
    toneClass: 'text-rose-800 font-bold',
    rowTint: 'bg-rose-50/35',
  };
}

export function getSubjectPerformanceLabel(avg: number | null, passRate: number | null): {
  label: string;
  colorClass: string;
} {
  if (avg === null || passRate === null) {
    return { label: 'غير مقيمة', colorClass: 'text-slate-400' };
  }
  if (avg >= 13 && passRate >= 75) {
    return { label: 'أداء متفوق', colorClass: 'text-emerald-700 font-semibold' };
  }
  if (avg >= 11 && passRate >= 55) {
    return { label: 'أداء مقبول', colorClass: 'text-teal-700 font-semibold' };
  }
  if (avg >= 9.5 || passRate >= 45) {
    return { label: 'تحتاج متابعة', colorClass: 'text-amber-700 font-semibold' };
  }
  return { label: 'أولوية دعم', colorClass: 'text-rose-700 font-bold' };
}

// ---------------------------------------------------------
// Smart Subject Grades Import Parser (Excel / CSV / HTML / Text)
// ---------------------------------------------------------

function cleanCell(raw: unknown): string {
  return String(raw ?? '')
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeArabicText(raw: string): string {
  return cleanCell(raw)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[ؤئ]/g, 'ء')
    .replace(/[^a-z0-9\u0621-\u064A\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectSubjectFromHeader(rawHeader: string): SubjectKey | null {
  const h = normalizeArabicText(rawHeader);
  if (!h) return null;
  const compact = h.replace(/\s+/g, '');

  if (h.includes('عربيه') || h.includes('اللغه العربيه') || h === 'عرب' || h.includes('arabe') || h === 'ar') {
    return 'arabic';
  }
  if (h.includes('رياضيات') || h.includes('الرياضيات') || h.includes('math') || h === 'maths') {
    return 'math';
  }
  if (h.includes('فرنسيه') || h.includes('اللغه الفرنسيه') || h.includes('francais') || h.includes('french') || h === 'fr') {
    return 'french';
  }
  if (h.includes('انجليزيه') || h.includes('اللغه الانجليزيه') || h.includes('anglais') || h.includes('english') || h === 'ang') {
    return 'english';
  }
  if (
    h.includes('طبيعه') ||
    h.includes('علوم طبيعيه') ||
    h.includes('علوم ط') ||
    h.includes('علوم الحياه') ||
    compact.includes('علومطبيعيه') ||
    h.includes('svt') ||
    h.includes('sciences naturelles') ||
    h === 'علوم'
  ) {
    return 'sciences';
  }
  if (
    h.includes('فيزياء') ||
    h.includes('فيزيائيه') ||
    h.includes('تكنولوجيا') ||
    h.includes('physique') ||
    h === 'pc' ||
    h === 'sp'
  ) {
    return 'physics';
  }
  if (
    h.includes('تاريخ') ||
    h.includes('جغرافيا') ||
    h.includes('اجتماعيات') ||
    h.includes('histoire') ||
    h.includes('geo') ||
    h.includes('hg')
  ) {
    return 'history_geo';
  }
  if (
    h.includes('اسلاميه') ||
    h.includes('ت اسلاميه') ||
    h.includes('التربيه الاسلاميه') ||
    h.includes('اسلام') ||
    h.includes('islam')
  ) {
    return 'islamic';
  }
  if (
    h.includes('مدنيه') ||
    h.includes('ت مدنيه') ||
    h.includes('التربيه المدنيه') ||
    h.includes('civique') ||
    h.includes('civic')
  ) {
    return 'civic';
  }
  if (
    h.includes('بدنيه') ||
    h.includes('رياضيه') ||
    h.includes('تربيه بدنيه') ||
    h.includes('ت بدنيه') ||
    h === 'رياضه' ||
    h === 'eps' ||
    h.includes('sport')
  ) {
    return 'sport';
  }
  if (h.includes('اعلام الي') || h.includes('معلوماتيه') || h.includes('informatique') || h === 'info') {
    return 'info';
  }
  if (h.includes('تشكيليه') || h.includes('رسم') || h.includes('فنيه') || h.includes('dessin') || h.includes('art')) {
    return 'art';
  }
  if (h.includes('موسيقيه') || h.includes('موسيقي') || h.includes('musique') || h.includes('music')) {
    return 'music';
  }
  if (h.includes('امازيغيه') || h.includes('تامازيغت') || h.includes('tamazight') || h.includes('amazigh')) {
    return 'amazigh';
  }

  return null;
}

function isScoreHeader(rawHeader: string): boolean {
  const h = normalizeArabicText(rawHeader);
  return (
    h.includes('المعدل') ||
    h.includes('معدل') ||
    h.includes('النقطه') ||
    h.includes('نقطه') ||
    h.includes('العلامه') ||
    h.includes('علامه') ||
    h.includes('moyenne') ||
    h.includes('note') ||
    h.includes('score')
  );
}

function isAverageSummaryHeader(rawHeader: string): boolean {
  const h = normalizeArabicText(rawHeader);
  return (
    h.includes('المعدل العام') ||
    h.includes('معدل الفصل') ||
    h.includes('المعدل الفصلي') ||
    h === 'المعدل' ||
    h === 'معدل' ||
    h.includes('moyenne generale') ||
    h.includes('moy gen')
  );
}

export interface SubjectImportParseResult {
  matched: SubjectGradeImportPatch[];
  unmatchedLines: string[];
  detectedSubjects: SubjectDefinition[];
  sourceLabel: string;
  totalRowsScanned: number;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cleanCell(cur));
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cleanCell(cur));
  return cells;
}

function parseRawTextToGrid(rawText: string): string[][] {
  if (!rawText.trim()) return [];
  if (/<tr[\s>]/i.test(rawText) && /<t[dh][\s>]/i.test(rawText)) {
    const docHtml = new DOMParser().parseFromString(rawText, 'text/html');
    return Array.from(docHtml.querySelectorAll('table tr'))
      .map((tr) => Array.from(tr.querySelectorAll('td,th')).map((el) => cleanCell(el.textContent)))
      .filter((row) => row.some(Boolean));
  }
  return rawText
    .split(/\r?\n/)
    .map((l) => l.replace(INVISIBLE_CHARS_RE, '').trim())
    .filter(Boolean)
    .map((line) => {
      if (line.includes('\t')) return line.split('\t').map(cleanCell);
      if (line.includes(';')) return splitDelimitedLine(line, ';');
      if (line.includes('|')) return line.split('|').map(cleanCell);
      if (line.includes(',')) return splitDelimitedLine(line, ',');
      return [cleanCell(line)];
    });
}

function buildSheetGrid(sheet: XLSX.WorkSheet): string[][] {
  const ref = sheet['!ref'];
  if (!ref) return [];
  const range = XLSX.utils.decode_range(ref);
  const maxR = Math.min(range.e.r, range.s.r + MAX_IMPORT_ROWS + 30);
  const maxC = Math.min(range.e.c, range.s.c + 40);
  const grid: string[][] = [];
  for (let r = range.s.r; r <= maxR; r += 1) {
    const row: string[] = [];
    for (let c = range.s.c; c <= maxC; c += 1) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
      if (!cell || cell.t === 'e') {
        row.push('');
        continue;
      }
      const w = cleanCell(cell.w ?? '');
      const val = /^#+$/.test(w) ? cleanCell(cell.v ?? '') : cleanCell(cell.w ?? cell.v ?? '');
      row.push(val);
    }
    if (row.some(Boolean)) grid.push(row);
  }
  return grid;
}

export async function parseSubjectGradesSpreadsheetFile(
  file: File,
  allStudents: Student[],
  options: {
    levelFilter: 'all' | MiddleLevel;
    classFilter: string;
    mode: 'multi' | 'single';
    singleSubjectKey: SubjectKey;
  },
): Promise<SubjectImportParseResult> {
  const buffer = await file.arrayBuffer();
  const lower = file.name.toLowerCase();
  const utf8 = new TextDecoder('utf-8').decode(buffer);
  const looksLikeText =
    lower.endsWith('.csv') ||
    lower.endsWith('.tsv') ||
    lower.endsWith('.txt') ||
    lower.endsWith('.html') ||
    lower.endsWith('.htm') ||
    (/<tr[\s>]/i.test(utf8.slice(0, 3000)) && /<t[dh][\s>]/i.test(utf8.slice(0, 3000)));

  if (looksLikeText) {
    const grid = parseRawTextToGrid(utf8);
    return parseSubjectGradesGrid(grid, allStudents, { ...options, sourceLabel: file.name });
  }

  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  const merged = new Map<string, SubjectGradeImportPatch>();
  const unmatched: string[] = [];
  const detectedSet = new Set<SubjectKey>();
  let totalRowsScanned = 0;

  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws || !ws['!ref']) continue;
    const grid = buildSheetGrid(ws);
    if (grid.length === 0) continue;
    const res = parseSubjectGradesGrid(grid, allStudents, {
      ...options,
      sourceLabel: wb.SheetNames.length > 1 ? `${file.name} (${name})` : file.name,
    });
    totalRowsScanned += res.totalRowsScanned;
    for (const d of res.detectedSubjects) detectedSet.add(d.key);
    for (const m of res.matched) {
      const prev = merged.get(m.student.id);
      merged.set(m.student.id, {
        student: m.student,
        scores: { ...(prev?.scores || {}), ...m.scores },
        detectedAverage: m.detectedAverage || prev?.detectedAverage,
      });
    }
    unmatched.push(...res.unmatchedLines);
  }

  return {
    matched: Array.from(merged.values()),
    unmatchedLines: unmatched,
    detectedSubjects: MIDDLE_SCHOOL_SUBJECTS.filter((s) => detectedSet.has(s.key)),
    sourceLabel: file.name,
    totalRowsScanned,
  };
}

export function parseSubjectGradesTextInput(
  rawText: string,
  allStudents: Student[],
  options: {
    levelFilter: 'all' | MiddleLevel;
    classFilter: string;
    mode: 'multi' | 'single';
    singleSubjectKey: SubjectKey;
  },
): SubjectImportParseResult {
  const grid = parseRawTextToGrid(rawText);
  return parseSubjectGradesGrid(grid, allStudents, { ...options, sourceLabel: 'نص ملصق' });
}

export function parseSubjectGradesGrid(
  grid: string[][],
  allStudents: Student[],
  options: {
    levelFilter: 'all' | MiddleLevel;
    classFilter: string;
    mode: 'multi' | 'single';
    singleSubjectKey: SubjectKey;
    sourceLabel: string;
  },
): SubjectImportParseResult {
  const scoped = allStudents.filter((s) => {
    if (options.levelFilter !== 'all' && s.level !== options.levelFilter) return false;
    if (options.classFilter !== 'all' && s.className !== options.classFilter) return false;
    return true;
  });

  const byNationalId = new Map<string, Student>();
  const byName = new Map<string, Student[]>();
  for (const s of scoped) {
    if (s.nationalId) byNationalId.set(s.nationalId.toLowerCase(), s);
    if (s.enrollmentNumber) byNationalId.set(s.enrollmentNumber.toLowerCase(), s);
    if (s.barcode) byNationalId.set(s.barcode.toLowerCase(), s);
    const keys = [
      normalizeArabicText(s.fullName),
      normalizeArabicText(`${s.lastName} ${s.firstName}`),
      normalizeArabicText(`${s.firstName} ${s.lastName}`),
    ];
    for (const k of keys) {
      if (!k) continue;
      const arr = byName.get(k) || [];
      if (!arr.includes(s)) arr.push(s);
      byName.set(k, arr);
    }
  }

  let headerRow = -1;
  let subjectColMap = new Map<number, SubjectKey>();
  let idCol = -1;
  let lastCol = -1;
  let firstCol = -1;
  let fullCol = -1;
  let avgCol = -1;
  let singleScoreCol = -1;

  for (let r = 0; r < Math.min(grid.length, 40); r += 1) {
    const row = grid[r];
    const tmpSubj = new Map<number, SubjectKey>();
    let tId = -1;
    let tLast = -1;
    let tFirst = -1;
    let tFull = -1;
    let tAvg = -1;
    let tScore = -1;

    for (let c = 0; c < row.length; c += 1) {
      const cell = row[c];
      const h = normalizeArabicText(cell);
      if (!h) continue;
      const subj = detectSubjectFromHeader(cell);
      if (subj && !Array.from(tmpSubj.values()).includes(subj)) {
        tmpSubj.set(c, subj);
        continue;
      }
      if (tAvg < 0 && isAverageSummaryHeader(cell)) {
        tAvg = c;
        continue;
      }
      if (tScore < 0 && isScoreHeader(cell)) {
        tScore = c;
        continue;
      }
      if (tId < 0 && (h.includes('تعريف') || h.includes('قيد') || h.includes('تسجيل') || h.includes('matricule') || h === 'nin')) {
        tId = c;
        continue;
      }
      if (tFull < 0 && ((h.includes('لقب') && h.includes('اسم')) || (h.includes('nom') && h.includes('prenom')) || h === 'التلميذ')) {
        tFull = c;
        continue;
      }
      if (tLast < 0 && (h.includes('لقب') || h === 'nom')) {
        tLast = c;
        continue;
      }
      if (tFirst < 0 && ((h.includes('اسم') && !h.includes('موسس')) || h.includes('prenom'))) {
        tFirst = c;
        continue;
      }
    }

    const hasName = tFull >= 0 || (tLast >= 0 && tFirst >= 0) || tLast >= 0 || tId >= 0;
    if (hasName && (tmpSubj.size >= 1 || (options.mode === 'single' && (tScore >= 0 || tAvg >= 0)))) {
      headerRow = r;
      subjectColMap = tmpSubj;
      idCol = tId;
      lastCol = tLast;
      firstCol = tFirst;
      fullCol = tFull;
      avgCol = tAvg;
      singleScoreCol = tScore >= 0 ? tScore : tAvg;
      break;
    }
  }

  const startRow = headerRow >= 0 ? headerRow + 1 : 0;
  const matchedMap = new Map<string, SubjectGradeImportPatch>();
  const unmatchedLines: string[] = [];
  const detectedSet = new Set<SubjectKey>();
  let totalRowsScanned = 0;

  for (let r = startRow; r < grid.length && totalRowsScanned < MAX_IMPORT_ROWS; r += 1) {
    const row = grid[r];
    if (!row.some(Boolean)) continue;
    totalRowsScanned += 1;

    let nid = idCol >= 0 ? normalizeBarcode(row[idCol] || '') : '';
    let last = lastCol >= 0 ? row[lastCol] || '' : '';
    let first = firstCol >= 0 ? row[firstCol] || '' : '';
    let full = fullCol >= 0 ? row[fullCol] || '' : '';

    // Heuristic ID/Name extraction when header row wasn't recognized
    if (headerRow < 0) {
      for (const cell of row) {
        if (!nid && /^\d{10,20}$/.test(cell.replace(/\s+/g, ''))) {
          nid = normalizeBarcode(cell);
        } else if (!full && /[\u0621-\u064A]{2,}/.test(cell)) {
          full = cell;
        }
      }
    }

    let student: Student | null = null;
    if (nid && byNationalId.has(nid.toLowerCase())) {
      student = byNationalId.get(nid.toLowerCase())!;
    }
    if (!student) {
      const candidateKeys = [
        normalizeArabicText(`${last} ${first}`),
        normalizeArabicText(`${first} ${last}`),
        normalizeArabicText(full),
      ].filter(Boolean);
      for (const k of candidateKeys) {
        const hits = byName.get(k);
        if (hits && hits.length === 1) {
          student = hits[0];
          break;
        }
      }
    }

    if (!student) {
      if (full || last || nid) {
        unmatchedLines.push(`${full || `${last} ${first}`.trim() || nid}`);
      }
      continue;
    }

    const scores: SubjectScoresMap = {};
    let detectedAverage: string | undefined;

    if (options.mode === 'multi' && subjectColMap.size > 0) {
      for (const [colIdx, subjKey] of subjectColMap.entries()) {
        const parsed = tryParseGradeAverage(row[colIdx] || '');
        if (parsed !== null) {
          scores[subjKey] = parsed;
          detectedSet.add(subjKey);
        }
      }
      if (avgCol >= 0) {
        const avgParsed = tryParseGradeAverage(row[avgCol] || '');
        if (avgParsed !== null) detectedAverage = avgParsed;
      }
    } else {
      // Single-subject mode
      let scoreVal: string | null = null;
      if (singleScoreCol >= 0) {
        scoreVal = tryParseGradeAverage(row[singleScoreCol] || '');
      }
      if (scoreVal === null) {
        for (let c = row.length - 1; c >= 0; c -= 1) {
          if (c === idCol || c === fullCol || c === lastCol || c === firstCol) continue;
          const val = tryParseGradeAverage(row[c] || '');
          if (val !== null) {
            scoreVal = val;
            break;
          }
        }
      }
      if (scoreVal !== null) {
        scores[options.singleSubjectKey] = scoreVal;
        detectedSet.add(options.singleSubjectKey);
      }
    }

    if (Object.keys(scores).length > 0 || detectedAverage) {
      const prev = matchedMap.get(student.id);
      matchedMap.set(student.id, {
        student,
        scores: { ...(prev?.scores || {}), ...scores },
        detectedAverage: detectedAverage || prev?.detectedAverage,
      });
    }
  }

  return {
    matched: Array.from(matchedMap.values()),
    unmatchedLines,
    detectedSubjects: MIDDLE_SCHOOL_SUBJECTS.filter((s) => detectedSet.has(s.key)),
    sourceLabel: options.sourceLabel,
    totalRowsScanned,
  };
}
