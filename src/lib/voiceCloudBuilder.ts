import {
  LEVEL_LABELS,
  MIDDLE_SCHOOL_SUBJECTS,
  TERM_KEY_LABELS,
  type AbsenceRecord,
  type AttendanceCheckin,
  type MiddleLevel,
  type Student,
  type SubjectGradeRecord,
  type SubjectKey,
  type TermKey,
} from '../types/school';
import {
  buildClassesAnalysis,
  buildSubjectsAnalysis,
  classifyAppreciation,
} from './resultsAnalysisService';
import { tryParseGradeAverage } from './schoolService';
import type { AppSectionId } from './universalExcelService';
import type { AnalyticsVoiceQueryType } from './voiceAssistant';

export type CloudResultKind =
  | 'student_grade'
  | 'student_profile'
  | 'student_attendance'
  | 'class_analysis'
  | 'subject_analysis'
  | 'navigation'
  | 'notice';

export interface CloudSubjectScoreItem {
  key: SubjectKey;
  label: string;
  score: string;
  numeric: number | null;
  highlighted: boolean;
}

export interface CloudMultiMatchItem {
  studentId: string;
  name: string;
  className: string;
  primaryValue: string;
  absenceCount: number;
  struckOff?: boolean;
  tone: 'excellent' | 'good' | 'warn' | 'danger' | 'neutral';
}

export interface FloatingCloudPayload {
  id: number;
  kind: CloudResultKind;
  source: 'gemini' | 'local';
  spokenQuery: string;
  title: string;
  subtitle: string;
  badgeText: string;
  primaryMetricLabel: string;
  primaryMetricValue: string;
  primaryMetricTone: 'excellent' | 'good' | 'warn' | 'danger' | 'neutral';
  details: Array<{ label: string; value: string }>;
  subjectScores?: CloudSubjectScoreItem[];
  topStudents?: Array<{ name: string; className: string; value: string }>;
  multiMatches?: CloudMultiMatchItem[];
  multiMatchActionKind?: 'grade' | 'profile' | 'attendance';
  multiMatchTerm?: TermKey;
  multiMatchSubjectKey?: SubjectKey | null;
  targetSection?: AppSectionId | 'secret_audit';
  targetLabel?: string;
  searchQuery?: string;
  spokenSummary: string;
  warningNote?: string;
}

function parseScoreNum(raw: string): number | null {
  const parsed = tryParseGradeAverage(raw);
  if (parsed === null) return null;
  const num = Number(parsed);
  return Number.isFinite(num) ? num : null;
}

function getToneFromScore(score: number | null): FloatingCloudPayload['primaryMetricTone'] {
  if (score === null) return 'neutral';
  if (score >= 16) return 'excellent';
  if (score >= 10) return 'good';
  if (score >= 8) return 'warn';
  return 'danger';
}

function getStudentTermAverageValue(student: Student, term: TermKey): string {
  if (term === 'term2') return student.term2Average || '';
  if (term === 'term3') return student.term3Average || '';
  return student.term1Average || '';
}

function computeStudentRankInClass(
  student: Student,
  allStudents: Student[],
  term: TermKey,
): { rank: number; total: number } | null {
  const classmates = allStudents.filter((s) => s.className === student.className);
  const scored = classmates
    .map((s) => ({
      id: s.id,
      val: parseScoreNum(getStudentTermAverageValue(s, term)),
    }))
    .filter((item): item is { id: string; val: number } => item.val !== null)
    .sort((a, b) => b.val - a.val);

  const idx = scored.findIndex((item) => item.id === student.id);
  if (idx === -1) return null;
  let rank = idx + 1;
  while (rank > 1 && scored[rank - 2].val === scored[idx].val) {
    rank -= 1;
  }
  return { rank, total: scored.length };
}

function computeComputedAverageFromSubjects(scores?: Record<string, string>): number | null {
  if (!scores) return null;
  const nums: number[] = [];
  for (const subj of MIDDLE_SCHOOL_SUBJECTS) {
    const raw = scores[subj.key];
    if (!raw) continue;
    const p = parseScoreNum(String(raw));
    if (p !== null) nums.push(p);
  }
  if (nums.length === 0) return null;
  const avg = nums.reduce((acc, v) => acc + v, 0) / nums.length;
  return Number(avg.toFixed(2));
}

export function buildStudentGradeCloud(params: {
  student: Student;
  students: Student[];
  subjectGrades: SubjectGradeRecord[];
  term: TermKey;
  subjectKey?: SubjectKey | null;
  source: 'gemini' | 'local';
  spokenQuery: string;
  targetSection?: AppSectionId | 'secret_audit';
  spokenSummary?: string;
}): FloatingCloudPayload {
  const { student, students, subjectGrades, term, subjectKey, source, spokenQuery } = params;
  const termLabel = TERM_KEY_LABELS[term];
  const record = subjectGrades.find((r) => r.studentId === student.id && r.term === term);
  const scoresMap = record?.scores || {};

  const subjectScores: CloudSubjectScoreItem[] = MIDDLE_SCHOOL_SUBJECTS.map((subj) => {
    const raw = scoresMap[subj.key] ? String(scoresMap[subj.key]).trim() : '';
    const num = raw ? parseScoreNum(raw) : null;
    return {
      key: subj.key,
      label: subj.label,
      score: raw,
      numeric: num,
      highlighted: Boolean(subjectKey && subj.key === subjectKey),
    };
  }).filter((item) => item.score !== '' || item.highlighted);

  const rawTermAvg = getStudentTermAverageValue(student, term);
  const parsedTermAvg = rawTermAvg ? parseScoreNum(rawTermAvg) : computeComputedAverageFromSubjects(scoresMap);
  const requestedSubject = subjectKey
    ? MIDDLE_SCHOOL_SUBJECTS.find((s) => s.key === subjectKey) || null
    : null;
  const requestedRawScore = subjectKey && scoresMap[subjectKey] ? String(scoresMap[subjectKey]).trim() : '';
  const requestedNumScore = requestedRawScore ? parseScoreNum(requestedRawScore) : null;

  const isSubjectFocus = Boolean(requestedSubject);
  const primaryNum = isSubjectFocus ? requestedNumScore : parsedTermAvg;
  const primaryValue = isSubjectFocus
    ? requestedRawScore
      ? `${requestedRawScore} / 20`
      : 'غير مسجلة'
    : parsedTermAvg !== null
      ? `${parsedTermAvg.toFixed(2)} / 20`
      : 'غير مسجل';

  const appreciation = classifyAppreciation(primaryNum);
  const rank = computeStudentRankInClass(student, students, term);

  const details: Array<{ label: string; value: string }> = [
    { label: 'القسم', value: student.className },
    { label: 'الفصل', value: termLabel },
  ];

  if (isSubjectFocus && parsedTermAvg !== null) {
    details.push({ label: `المعدل العام (${termLabel})`, value: `${parsedTermAvg.toFixed(2)} / 20` });
  }
  if (rank) {
    details.push({ label: 'الترتيب في القسم', value: `${rank.rank} من ${rank.total}` });
  }
  if (student.term1Average) details.push({ label: 'ف1', value: student.term1Average });
  if (student.term2Average) details.push({ label: 'ف2', value: student.term2Average });
  if (student.term3Average) details.push({ label: 'ف3', value: student.term3Average });
  if (student.parentPhone) details.push({ label: 'هاتف الولي', value: student.parentPhone });
  details.push({
    label: 'الغيابات / التأخرات',
    value: `${student.absenceCount || 0} غياب · ${student.lateCount || 0} تأخر`,
  });

  const summary =
    params.spokenSummary ||
    (isSubjectFocus && requestedSubject
      ? requestedRawScore
        ? `نقطة التلميذ ${student.fullName} في ${requestedSubject.label} هي ${requestedRawScore} من 20.`
        : `لا توجد نقطة مسجلة للتلميذ ${student.fullName} في ${requestedSubject.label} حالياً.`
      : parsedTermAvg !== null
        ? `معدل التلميذ ${student.fullName} في ${termLabel} هو ${parsedTermAvg.toFixed(2)} من 20 (${appreciation.shortLabel}).`
        : `تم فتح بطاقة نتائج التلميذ ${student.fullName} في قسم ${student.className}.`);

  return {
    id: Date.now() + Math.floor(Math.random() * 1000),
    kind: 'student_grade',
    source,
    spokenQuery,
    title: student.fullName,
    subtitle: `قسم ${student.className} · ${termLabel}${student.nationalId ? ` · ${student.nationalId}` : ''}`,
    badgeText: appreciation.shortLabel,
    primaryMetricLabel:
      isSubjectFocus && requestedSubject
        ? `نقطة ${requestedSubject.label}`
        : `معدل ${termLabel}`,
    primaryMetricValue: primaryValue,
    primaryMetricTone: getToneFromScore(primaryNum),
    details,
    subjectScores: subjectScores.length > 0 ? subjectScores : undefined,
    targetSection: params.targetSection || (isSubjectFocus ? 'analysis' : 'grades'),
    targetLabel: isSubjectFocus ? 'تحليل النتائج والمواد' : 'المعدلات والنتائج الفصلية',
    searchQuery: student.fullName,
    spokenSummary: summary,
  };
}

export function buildStudentProfileCloud(params: {
  student: Student;
  source: 'gemini' | 'local';
  spokenQuery: string;
  targetSection?: AppSectionId;
  spokenSummary?: string;
}): FloatingCloudPayload {
  const { student, source, spokenQuery, targetSection } = params;
  const isAwlyaa = targetSection === 'awlyaa';
  const details: Array<{ label: string; value: string }> = [
    { label: 'القسم', value: student.className },
    { label: 'رقم التعريف', value: student.nationalId || '—' },
    { label: 'هاتف الولي', value: student.parentPhone || 'غير مسجل' },
    { label: 'النظام', value: student.schoolingSystem || '—' },
    { label: 'الغيابات', value: `${student.absenceCount || 0}` },
    { label: 'التأخرات', value: `${student.lateCount || 0}` },
  ];
  if (isAwlyaa) {
    details.push({ label: 'بريد فضاء الأولياء', value: student.portalEmail || 'غير مسجل' });
    details.push({ label: 'حالة التسجيل', value: student.portalStatus || 'غير محدد' });
  } else if (student.birthDate) {
    details.push({ label: 'تاريخ الميلاد', value: student.birthDate });
  }

  return {
    id: Date.now() + Math.floor(Math.random() * 1000),
    kind: 'student_profile',
    source,
    spokenQuery,
    title: student.fullName,
    subtitle: `قسم ${student.className} · ${isAwlyaa ? 'فضاء الأولياء (Awlyaa)' : 'ملف التلميذ'}`,
    badgeText: student.portalStatus || student.schoolingSystem || 'مسجل',
    primaryMetricLabel: isAwlyaa ? 'حالة فضاء الأولياء' : 'رقم الهاتف / التواصل',
    primaryMetricValue: isAwlyaa
      ? student.portalEmail || 'بدون بريد'
      : student.parentPhone || student.barcode || '—',
    primaryMetricTone: 'neutral',
    details,
    targetSection: targetSection || 'students',
    targetLabel: isAwlyaa ? 'فضاء الأولياء (Awlyaa)' : 'التلاميذ ودفتر المراسلة',
    searchQuery: student.fullName,
    spokenSummary:
      params.spokenSummary ||
      `تم فتح ملف التلميذ ${student.fullName} في قسم ${student.className}.`,
  };
}

export function buildStudentAttendanceCloud(params: {
  student: Student;
  checkins: AttendanceCheckin[];
  absences: AbsenceRecord[];
  source: 'gemini' | 'local';
  spokenQuery: string;
  spokenSummary?: string;
}): FloatingCloudPayload {
  const { student, checkins, absences, source, spokenQuery } = params;
  const stuAbsences = absences.filter((a) => a.studentId === student.id);
  const stuCheckins = checkins.filter((c) => c.studentId === student.id);
  const totalAbs = Math.max(student.absenceCount || 0, stuAbsences.filter((a) => a.type === 'absence').length);
  const totalLate = Math.max(student.lateCount || 0, stuAbsences.filter((a) => a.type === 'late').length);
  const justified = stuAbsences.filter((a) => a.status === 'justified').length;
  const latestAbs = stuAbsences[0];
  const latestCheck = stuCheckins[0];

  const tone: FloatingCloudPayload['primaryMetricTone'] =
    totalAbs >= 5 ? 'danger' : totalAbs >= 2 ? 'warn' : 'good';

  return {
    id: Date.now() + Math.floor(Math.random() * 1000),
    kind: 'student_attendance',
    source,
    spokenQuery,
    title: student.fullName,
    subtitle: `سجل الحضور والغياب · قسم ${student.className}`,
    badgeText: totalAbs === 0 ? 'مواظب' : `${totalAbs} غياب`,
    primaryMetricLabel: 'إجمالي الغيابات',
    primaryMetricValue: `${totalAbs} غياب · ${totalLate} تأخر`,
    primaryMetricTone: tone,
    details: [
      { label: 'الغيابات المبررة', value: `${justified}` },
      { label: 'آخر حضور مسجل', value: latestCheck ? `${latestCheck.date}` : 'لا يوجد' },
      { label: 'آخر غياب/تأخر', value: latestAbs ? `${latestAbs.date} (${latestAbs.type === 'late' ? 'تأخر' : 'غياب'})` : 'لا يوجد' },
      { label: 'هاتف الولي', value: student.parentPhone || 'غير مسجل' },
    ],
    targetSection: 'dashboard',
    targetLabel: 'لوحة المتابعة اليومية',
    searchQuery: student.fullName,
    spokenSummary:
      params.spokenSummary ||
      `التلميذ ${student.fullName} لديه ${totalAbs} غيابات و${totalLate} تأخرات.`,
  };
}

export function buildClassAnalysisCloud(params: {
  className: string;
  students: Student[];
  term: TermKey;
  source: 'gemini' | 'local';
  spokenQuery: string;
  spokenSummary?: string;
}): FloatingCloudPayload | null {
  const { className, students, term, source, spokenQuery } = params;
  const metric = term === 'term2' ? 'term2Average' : term === 'term3' ? 'term3Average' : 'term1Average';
  const summaries = buildClassesAnalysis(students, metric);
  const found = summaries.find((c) => c.className === className);
  if (!found) return null;

  const topStudents = students
    .filter((s) => s.className === className)
    .map((s) => ({
      name: s.fullName,
      className: s.className,
      num: parseScoreNum(getStudentTermAverageValue(s, term)),
    }))
    .filter((item): item is { name: string; className: string; num: number } => item.num !== null)
    .sort((a, b) => b.num - a.num)
    .slice(0, 3)
    .map((i) => ({ name: i.name, className: i.className, value: `${i.num.toFixed(2)}` }));

  return {
    id: Date.now() + Math.floor(Math.random() * 1000),
    kind: 'class_analysis',
    source,
    spokenQuery,
    title: `نتائج وتحليل قسم ${found.className}`,
    subtitle: `${TERM_KEY_LABELS[term]} · ${found.totalStudents} تلميذ (${found.evaluatedCount} مقيّم)`,
    badgeText: found.passRate !== null ? `نجاح ${found.passRate.toFixed(1)}%` : 'تحليل قسم',
    primaryMetricLabel: 'معدل القسم العام',
    primaryMetricValue: found.average !== null ? `${found.average.toFixed(2)} / 20` : 'غير متوفر',
    primaryMetricTone: getToneFromScore(found.average),
    details: [
      { label: 'أعلى معدل', value: found.highest !== null ? found.highest.toFixed(2) : '—' },
      { label: 'أدنى معدل', value: found.lowest !== null ? found.lowest.toFixed(2) : '—' },
      { label: 'الناجحون (≥10)', value: `${found.passCount}` },
      { label: 'المتفوقون (≥16)', value: `${found.excellenceCount}` },
    ],
    topStudents: topStudents.length > 0 ? topStudents : undefined,
    targetSection: 'analysis',
    targetLabel: 'تحليل النتائج (الأقسام)',
    searchQuery: found.className,
    spokenSummary:
      params.spokenSummary ||
      `معدل قسم ${found.className} هو ${found.average !== null ? found.average.toFixed(2) : 'غير متوفر'} بنسبة نجاح ${found.passRate !== null ? found.passRate.toFixed(1) : '0'} بالمائة.`,
  };
}

export function buildSubjectAnalysisCloud(params: {
  subjectKey: SubjectKey;
  className?: string;
  students: Student[];
  subjectGrades: SubjectGradeRecord[];
  term: TermKey;
  source: 'gemini' | 'local';
  spokenQuery: string;
  spokenSummary?: string;
}): FloatingCloudPayload | null {
  const { subjectKey, className, students, subjectGrades, term, source, spokenQuery } = params;
  const scopedStudents = className ? students.filter((s) => s.className === className) : students;
  const map = new Map<string, SubjectGradeRecord>();
  for (const r of subjectGrades) {
    map.set(`${r.studentId}__${r.term}`, r);
  }
  const summaries = buildSubjectsAnalysis(scopedStudents, term, map);
  const found = summaries.find((s) => s.subject.key === subjectKey);
  const subjDef = MIDDLE_SCHOOL_SUBJECTS.find((s) => s.key === subjectKey);
  if (!subjDef) return null;

  const topStudents = scopedStudents
    .map((s) => {
      const rec = map.get(`${s.id}__${term}`);
      const raw = rec?.scores?.[subjectKey] ? String(rec.scores[subjectKey]) : '';
      const num = raw ? parseScoreNum(raw) : null;
      return { name: s.fullName, className: s.className, num };
    })
    .filter((i): i is { name: string; className: string; num: number } => i.num !== null)
    .sort((a, b) => b.num - a.num)
    .slice(0, 3)
    .map((i) => ({ name: i.name, className: i.className, value: `${i.num.toFixed(2)}` }));

  return {
    id: Date.now() + Math.floor(Math.random() * 1000),
    kind: 'subject_analysis',
    source,
    spokenQuery,
    title: `نتائج مادة ${subjDef.label}`,
    subtitle: `${className ? `قسم ${className}` : 'كل المتوسطة'} · ${TERM_KEY_LABELS[term]}`,
    badgeText: found?.passRate !== null && found?.passRate !== undefined ? `نجاح ${found.passRate.toFixed(1)}%` : 'تحليل مادة',
    primaryMetricLabel: 'معدل المادة العام',
    primaryMetricValue: found?.average !== null && found?.average !== undefined ? `${found.average.toFixed(2)} / 20` : 'غير متوفر',
    primaryMetricTone: getToneFromScore(found?.average ?? null),
    details: [
      { label: 'عدد المقيّمين', value: `${found?.evaluatedCount ?? 0}` },
      { label: 'أعلى نقطة', value: found?.highest !== null && found?.highest !== undefined ? found.highest.toFixed(2) : '—' },
      { label: 'أدنى نقطة', value: found?.lowest !== null && found?.lowest !== undefined ? found.lowest.toFixed(2) : '—' },
      { label: 'المتفوقون (≥16)', value: `${found?.excellenceCount ?? 0}` },
    ],
    topStudents: topStudents.length > 0 ? topStudents : undefined,
    targetSection: 'analysis',
    targetLabel: 'تحليل النتائج (المواد)',
    searchQuery: subjDef.label,
    spokenSummary:
      params.spokenSummary ||
      `معدل مادة ${subjDef.label} هو ${found?.average !== null && found?.average !== undefined ? found.average.toFixed(2) : 'غير متوفر'} من 20.`,
  };
}

export function buildMultiStudentMatchCloud(params: {
  matchedStudents: Student[];
  actionKind: 'grade' | 'profile' | 'attendance';
  subjectGrades: SubjectGradeRecord[];
  term: TermKey;
  subjectKey?: SubjectKey | null;
  source: 'gemini' | 'local';
  spokenQuery: string;
  displayQuery: string;
  targetSection: AppSectionId | 'secret_audit';
  targetLabel: string;
}): FloatingCloudPayload {
  const {
    matchedStudents,
    actionKind,
    subjectGrades,
    term,
    subjectKey,
    source,
    spokenQuery,
    displayQuery,
    targetSection,
    targetLabel,
  } = params;

  const termLabel = TERM_KEY_LABELS[term];
  const subjDef = subjectKey
    ? MIDDLE_SCHOOL_SUBJECTS.find((s) => s.key === subjectKey) || null
    : null;

  const items: CloudMultiMatchItem[] = matchedStudents.map((stu) => {
    let primaryValue = '—';
    let tone: CloudMultiMatchItem['tone'] = 'neutral';

    if (actionKind === 'attendance') {
      const abs = stu.absenceCount || 0;
      primaryValue = `${abs} غياب`;
      tone = abs >= 14 ? 'danger' : abs >= 3 ? 'warn' : 'good';
    } else if (actionKind === 'profile') {
      primaryValue = stu.parentPhone || stu.className;
      tone = stu.parentPhone ? 'good' : 'neutral';
    } else if (subjDef && subjectKey) {
      const rec = subjectGrades.find((r) => r.studentId === stu.id && r.term === term);
      const raw = rec?.scores?.[subjectKey] ? String(rec.scores[subjectKey]).trim() : '';
      const num = raw ? parseScoreNum(raw) : null;
      primaryValue = raw ? `${raw} / 20` : 'غير مسجل';
      tone = getToneFromScore(num);
    } else {
      const rawAvg = getStudentTermAverageValue(stu, term);
      const num = rawAvg ? parseScoreNum(rawAvg) : null;
      primaryValue = num !== null ? `${num.toFixed(2)} / 20` : 'غير مسجل';
      tone = getToneFromScore(num);
    }

    return {
      studentId: stu.id,
      name: stu.fullName,
      className: stu.className,
      primaryValue,
      absenceCount: stu.absenceCount || 0,
      struckOff: stu.enrollmentStatus === 'struck_off',
      tone,
    };
  });

  const subtitle =
    actionKind === 'attendance'
      ? `اضغط على أي تلميذ لعرض تفاصيل غياباته`
      : actionKind === 'profile'
        ? `اضغط على أي تلميذ لعرض ملفه ومعلومات الولي`
        : subjDef
          ? `${subjDef.label} · ${termLabel} — اضغط على التلميذ لعرض كل نقاطه`
          : `${termLabel} — اضغط على التلميذ لعرض تفاصيل نتائجه`;

  return {
    id: Date.now() + Math.floor(Math.random() * 1000),
    kind:
      actionKind === 'attendance'
        ? 'student_attendance'
        : actionKind === 'profile'
          ? 'student_profile'
          : 'student_grade',
    source,
    spokenQuery,
    title: `تم العثور على ${matchedStudents.length} تلاميذ مطابقين`,
    subtitle,
    badgeText: `${matchedStudents.length} نتائج`,
    primaryMetricLabel: 'الاسم / اللقب المنطوق',
    primaryMetricValue: displayQuery || spokenQuery,
    primaryMetricTone: 'good',
    details: [],
    multiMatches: items,
    multiMatchActionKind: actionKind,
    multiMatchTerm: term,
    multiMatchSubjectKey: subjectKey || null,
    targetSection,
    targetLabel,
    searchQuery: displayQuery || spokenQuery,
    spokenSummary: `تم العثور على ${matchedStudents.length} تلاميذ مطابقين لـ ${displayQuery || spokenQuery}. اختر التلميذ المطلوب من القائمة.`,
  };
}

export function buildAnalyticsQueryCloud(params: {
  analyticsType: AnalyticsVoiceQueryType;
  level?: MiddleLevel;
  className?: string;
  subjectKey?: SubjectKey | null;
  subjectLabel?: string;
  term: TermKey;
  threshold?: number;
  students: Student[];
  subjectGrades: SubjectGradeRecord[];
  source: 'gemini' | 'local';
  spokenQuery: string;
  spokenSummary?: string;
}): FloatingCloudPayload {
  const {
    analyticsType,
    level,
    className,
    subjectKey,
    term,
    threshold,
    students,
    subjectGrades,
    source,
    spokenQuery,
  } = params;

  const termLabel = TERM_KEY_LABELS[term];
  const metric = term === 'term2' ? 'term2Average' : term === 'term3' ? 'term3Average' : 'term1Average';
  const subjDef = subjectKey ? MIDDLE_SCHOOL_SUBJECTS.find((s) => s.key === subjectKey) || null : null;

  const activeStudents = students.filter((s) => s.enrollmentStatus !== 'struck_off');
  const scopedStudents = className
    ? activeStudents.filter((s) => s.className === className)
    : level
      ? activeStudents.filter((s) => s.level === level)
      : activeStudents;

  const scopeLabel = className
    ? `قسم ${className}`
    : level
      ? LEVEL_LABELS[level]
      : 'كل المتوسطة';

  const gradesMap = new Map<string, SubjectGradeRecord>();
  for (const r of subjectGrades) {
    gradesMap.set(`${r.studentId}__${r.term}`, r);
  }

  const getScoreForStudent = (s: Student): number | null => {
    if (subjDef && subjectKey) {
      const rec = gradesMap.get(`${s.id}__${term}`);
      const raw = rec?.scores?.[subjectKey] ? String(rec.scores[subjectKey]).trim() : '';
      return raw ? parseScoreNum(raw) : null;
    }
    return parseScoreNum(getStudentTermAverageValue(s, term));
  };

  const scoredStudents = scopedStudents
    .map((s) => ({ student: s, score: getScoreForStudent(s) }))
    .filter((i): i is { student: Student; score: number } => i.score !== null);

  const avgScore =
    scoredStudents.length > 0
      ? scoredStudents.reduce((acc, i) => acc + i.score, 0) / scoredStudents.length
      : null;
  const passCount = scoredStudents.filter((i) => i.score >= 10).length;
  const passRate = scoredStudents.length > 0 ? (passCount / scoredStudents.length) * 100 : null;
  const failCount = scoredStudents.length - passCount;
  const honorCount = scoredStudents.filter((i) => i.score >= 16).length;
  const strugglingCount = scoredStudents.filter((i) => i.score < 8).length;

  const toMatchItem = (s: Student, score: number): CloudMultiMatchItem => ({
    studentId: s.id,
    name: s.fullName,
    className: s.className,
    primaryValue: `${score.toFixed(2)} / 20`,
    absenceCount: s.absenceCount || 0,
    struckOff: s.enrollmentStatus === 'struck_off',
    tone: getToneFromScore(score),
  });

  // 1. Most absent students
  if (analyticsType === 'most_absent') {
    const byAbs = [...scopedStudents]
      .filter((s) => (s.absenceCount || 0) > 0)
      .sort((a, b) => (b.absenceCount || 0) - (a.absenceCount || 0));
    const topAbs = byAbs[0];
    const items: CloudMultiMatchItem[] = byAbs.slice(0, 12).map((s) => ({
      studentId: s.id,
      name: s.fullName,
      className: s.className,
      primaryValue: `${s.absenceCount || 0} غياب`,
      absenceCount: s.absenceCount || 0,
      struckOff: s.enrollmentStatus === 'struck_off',
      tone: (s.absenceCount || 0) >= 14 ? 'danger' : (s.absenceCount || 0) >= 3 ? 'warn' : 'good',
    }));

    return {
      id: Date.now() + Math.floor(Math.random() * 1000),
      kind: 'student_attendance',
      source,
      spokenQuery,
      title: topAbs ? `الأكثر غياباً: ${topAbs.fullName}` : 'لا توجد غيابات مسجلة',
      subtitle: `${scopeLabel} · ${byAbs.length} تلميذ لديه غيابات`,
      badgeText: topAbs ? `${topAbs.absenceCount} غياب` : 'مواظبة تامة',
      primaryMetricLabel: 'أعلى عدد غيابات',
      primaryMetricValue: topAbs ? `${topAbs.absenceCount} غياب` : '0',
      primaryMetricTone: topAbs && topAbs.absenceCount >= 14 ? 'danger' : topAbs ? 'warn' : 'good',
      details: topAbs
        ? [
            { label: 'التلميذ(ة)', value: topAbs.fullName },
            { label: 'القسم', value: topAbs.className },
          ]
        : [],
      multiMatches: items.length > 0 ? items : undefined,
      multiMatchActionKind: 'attendance',
      multiMatchTerm: term,
      targetSection: 'notifications',
      targetLabel: 'إشعار الأولياء والغيابات',
      spokenSummary:
        topAbs
          ? `أكثر تلميذ غياباً في ${scopeLabel} هو ${topAbs.fullName} من قسم ${topAbs.className} بـ ${topAbs.absenceCount} غياب.`
          : `لا توجد غيابات مسجلة في ${scopeLabel}.`,
    };
  }

  // 2. Best / Worst class
  if (analyticsType === 'best_class' || analyticsType === 'worst_class') {
    const classSummaries = buildClassesAnalysis(scopedStudents, metric).filter((c) => c.average !== null);
    classSummaries.sort((a, b) =>
      analyticsType === 'best_class'
        ? (b.average ?? 0) - (a.average ?? 0)
        : (a.average ?? 0) - (b.average ?? 0),
    );
    const pick = classSummaries[0];
    const isBest = analyticsType === 'best_class';
    return {
      id: Date.now() + Math.floor(Math.random() * 1000),
      kind: 'class_analysis',
      source,
      spokenQuery,
      title: pick
        ? `${isBest ? 'أفضل قسم' : 'أضعف قسم'}: ${pick.className}`
        : 'لا توجد بيانات أقسام متوفرة',
      subtitle: `${scopeLabel} · ${termLabel}`,
      badgeText: pick?.passRate !== null && pick?.passRate !== undefined ? `نجاح ${pick.passRate.toFixed(1)}%` : 'ترتيب الأقسام',
      primaryMetricLabel: isBest ? 'أعلى معدل قسم' : 'أدنى معدل قسم',
      primaryMetricValue: pick?.average !== null && pick?.average !== undefined ? `${pick.average.toFixed(2)} / 20` : '—',
      primaryMetricTone: getToneFromScore(pick?.average ?? null),
      details: pick
        ? [
            { label: 'أعلى معدل في القسم', value: pick.highest !== null ? pick.highest.toFixed(2) : '—' },
            { label: 'أدنى معدل في القسم', value: pick.lowest !== null ? pick.lowest.toFixed(2) : '—' },
            { label: 'الناجحون', value: `${pick.passCount} / ${pick.evaluatedCount}` },
            { label: 'عدد الأقسام', value: `${classSummaries.length}` },
          ]
        : [],
      topStudents: classSummaries.slice(0, 6).map((c) => ({
        name: `قسم ${c.className}`,
        className: `نجاح ${c.passRate?.toFixed(0) ?? 0}%`,
        value: c.average !== null ? c.average.toFixed(2) : '—',
      })),
      targetSection: 'analysis',
      targetLabel: 'تحليل النتائج (الأقسام)',
      searchQuery: pick?.className || undefined,
      spokenSummary:
        pick && pick.average !== null
          ? `${isBest ? 'أفضل' : 'أضعف'} قسم في ${scopeLabel} هو قسم ${pick.className} بمعدل ${pick.average.toFixed(2)} من 20 ونسبة نجاح ${pick.passRate?.toFixed(1) ?? '0'} بالمائة.`
          : 'لا توجد نتائج كافية لترتيب الأقسام.',
    };
  }

  // 3. Best / Worst subject
  if (analyticsType === 'best_subject' || analyticsType === 'worst_subject') {
    const subjSummaries = buildSubjectsAnalysis(scopedStudents, term, gradesMap).filter((s) => s.average !== null);
    subjSummaries.sort((a, b) =>
      analyticsType === 'best_subject'
        ? (b.average ?? 0) - (a.average ?? 0)
        : (a.average ?? 0) - (b.average ?? 0),
    );
    const pick = subjSummaries[0];
    const isBest = analyticsType === 'best_subject';
    return {
      id: Date.now() + Math.floor(Math.random() * 1000),
      kind: 'subject_analysis',
      source,
      spokenQuery,
      title: pick
        ? `${isBest ? 'أعلى مادة' : 'أصعب / أدنى مادة'}: ${pick.subject.label}`
        : 'لا توجد بيانات مواد متوفرة',
      subtitle: `${scopeLabel} · ${termLabel}`,
      badgeText: pick?.passRate !== null && pick?.passRate !== undefined ? `نجاح ${pick.passRate.toFixed(1)}%` : 'ترتيب المواد',
      primaryMetricLabel: isBest ? 'أعلى معدل مادة' : 'أدنى معدل مادة',
      primaryMetricValue: pick?.average !== null && pick?.average !== undefined ? `${pick.average.toFixed(2)} / 20` : '—',
      primaryMetricTone: getToneFromScore(pick?.average ?? null),
      details: pick
        ? [
            { label: 'أعلى نقطة', value: pick.highest !== null ? pick.highest.toFixed(2) : '—' },
            { label: 'أدنى نقطة', value: pick.lowest !== null ? pick.lowest.toFixed(2) : '—' },
            { label: 'عدد المقيّمين', value: `${pick.evaluatedCount}` },
            { label: 'عدد المواد', value: `${subjSummaries.length}` },
          ]
        : [],
      topStudents: subjSummaries.slice(0, 6).map((s) => ({
        name: s.subject.label,
        className: `نجاح ${s.passRate?.toFixed(0) ?? 0}%`,
        value: s.average !== null ? s.average.toFixed(2) : '—',
      })),
      targetSection: 'analysis',
      targetLabel: 'تحليل النتائج (المواد)',
      spokenSummary:
        pick && pick.average !== null
          ? `${isBest ? 'أعلى' : 'أدنى'} مادة في ${scopeLabel} هي ${pick.subject.label} بمعدل ${pick.average.toFixed(2)} من 20 ونسبة نجاح ${pick.passRate?.toFixed(1) ?? '0'} بالمائة.`
          : 'لا توجد نقاط مواد كافية للتحليل.',
    };
  }

  // 4. Highest / Lowest / Top / Honor / Struggling / Pass / Fail / Threshold / School Summary
  const sortedDesc = [...scoredStudents].sort((a, b) => b.score - a.score);
  const sortedAsc = [...scoredStudents].sort((a, b) => a.score - b.score);
  const labelSubject = subjDef ? `في ${subjDef.label}` : '';
  const unitName = subjDef ? 'نقطة' : 'معدل';

  if (analyticsType === 'highest' || analyticsType === 'top_students') {
    const top = sortedDesc[0];
    const items = sortedDesc.slice(0, 12).map((i) => toMatchItem(i.student, i.score));
    return {
      id: Date.now() + Math.floor(Math.random() * 1000),
      kind: 'student_grade',
      source,
      spokenQuery,
      title: top
        ? analyticsType === 'highest'
          ? `أعلى ${unitName}: ${top.student.fullName}`
          : `أوائل ${scopeLabel} ${labelSubject}`.trim()
        : 'لا توجد نقاط مسجلة',
      subtitle: `${scopeLabel} · ${termLabel}${subjDef ? ` · ${subjDef.label}` : ''}`,
      badgeText: top ? classifyAppreciation(top.score).shortLabel : 'غير متوفر',
      primaryMetricLabel: `أعلى ${unitName} ${labelSubject}`.trim(),
      primaryMetricValue: top ? `${top.score.toFixed(2)} / 20` : 'غير متوفر',
      primaryMetricTone: getToneFromScore(top?.score ?? null),
      details: [
        { label: 'الأول (الرتبة 1)', value: top ? `${top.student.className}` : '—' },
        { label: 'معدل النطاق', value: avgScore !== null ? `${avgScore.toFixed(2)} / 20` : '—' },
        { label: 'نسبة النجاح', value: passRate !== null ? `${passRate.toFixed(1)}%` : '—' },
        { label: 'عدد المقيّمين', value: `${scoredStudents.length}` },
      ],
      multiMatches: items.length > 0 ? items : undefined,
      multiMatchActionKind: 'grade',
      multiMatchTerm: term,
      multiMatchSubjectKey: subjectKey || null,
      targetSection: 'analysis',
      targetLabel: 'تحليل النتائج (التلاميذ)',
      spokenSummary:
        top
          ? `أعلى ${unitName} ${labelSubject} في ${scopeLabel} هو ${top.score.toFixed(2)} من 20 للتلميذ ${top.student.fullName} من قسم ${top.student.className}.`
          : `لا توجد نقاط مسجلة في ${scopeLabel}.`,
    };
  }

  if (analyticsType === 'lowest') {
    const low = sortedAsc[0];
    const items = sortedAsc.slice(0, 12).map((i) => toMatchItem(i.student, i.score));
    return {
      id: Date.now() + Math.floor(Math.random() * 1000),
      kind: 'student_grade',
      source,
      spokenQuery,
      title: low ? `أقل ${unitName}: ${low.student.fullName}` : 'لا توجد نقاط مسجلة',
      subtitle: `${scopeLabel} · ${termLabel}${subjDef ? ` · ${subjDef.label}` : ''}`,
      badgeText: low ? classifyAppreciation(low.score).shortLabel : 'غير متوفر',
      primaryMetricLabel: `أدنى ${unitName} ${labelSubject}`.trim(),
      primaryMetricValue: low ? `${low.score.toFixed(2)} / 20` : 'غير متوفر',
      primaryMetricTone: getToneFromScore(low?.score ?? null),
      details: [
        { label: 'القسم', value: low ? `${low.student.className}` : '—' },
        { label: 'معدل النطاق', value: avgScore !== null ? `${avgScore.toFixed(2)} / 20` : '—' },
        { label: 'دون المعدل (<10)', value: `${failCount}` },
        { label: 'عدد المقيّمين', value: `${scoredStudents.length}` },
      ],
      multiMatches: items.length > 0 ? items : undefined,
      multiMatchActionKind: 'grade',
      multiMatchTerm: term,
      multiMatchSubjectKey: subjectKey || null,
      targetSection: 'analysis',
      targetLabel: 'تحليل النتائج (التلاميذ)',
      spokenSummary:
        low
          ? `أقل ${unitName} ${labelSubject} في ${scopeLabel} هو ${low.score.toFixed(2)} من 20 للتلميذ ${low.student.fullName} من قسم ${low.student.className}.`
          : `لا توجد نقاط مسجلة في ${scopeLabel}.`,
    };
  }

  if (analyticsType === 'honor_students') {
    const honorList = sortedDesc.filter((i) => i.score >= 16);
    return {
      id: Date.now() + Math.floor(Math.random() * 1000),
      kind: 'student_grade',
      source,
      spokenQuery,
      title: `المتفوقون (≥16): ${honorList.length} تلميذ`,
      subtitle: `${scopeLabel} · ${termLabel}${subjDef ? ` · ${subjDef.label}` : ''}`,
      badgeText: `${honorList.length} امتياز`,
      primaryMetricLabel: 'عدد المتفوقين (≥16)',
      primaryMetricValue: `${honorList.length} / ${scoredStudents.length}`,
      primaryMetricTone: honorList.length > 0 ? 'excellent' : 'neutral',
      details: [
        { label: 'النسبة', value: scoredStudents.length > 0 ? `${((honorList.length / scoredStudents.length) * 100).toFixed(1)}%` : '—' },
        { label: 'أعلى معدل', value: honorList[0] ? `${honorList[0].score.toFixed(2)}` : '—' },
      ],
      multiMatches: honorList.slice(0, 20).map((i) => toMatchItem(i.student, i.score)),
      multiMatchActionKind: 'grade',
      multiMatchTerm: term,
      multiMatchSubjectKey: subjectKey || null,
      targetSection: 'analysis',
      targetLabel: 'تحليل النتائج (المتفوقون)',
      spokenSummary: `يوجد ${honorList.length} تلميذاً متفوقاً بمعدل 16 فما فوق في ${scopeLabel}${honorList[0] ? `، أعلاهم ${honorList[0].student.fullName} بمعدل ${honorList[0].score.toFixed(2)}` : ''}.`,
    };
  }

  if (analyticsType === 'struggling_students') {
    const list = sortedAsc.filter((i) => i.score < 8);
    return {
      id: Date.now() + Math.floor(Math.random() * 1000),
      kind: 'student_grade',
      source,
      spokenQuery,
      title: `المتعثرون (<8): ${list.length} تلميذ`,
      subtitle: `${scopeLabel} · ${termLabel}${subjDef ? ` · ${subjDef.label}` : ''}`,
      badgeText: `${list.length} متعثر`,
      primaryMetricLabel: 'عدد المتعثرين (<8)',
      primaryMetricValue: `${list.length} / ${scoredStudents.length}`,
      primaryMetricTone: list.length > 0 ? 'danger' : 'good',
      details: [
        { label: 'النسبة', value: scoredStudents.length > 0 ? `${((list.length / scoredStudents.length) * 100).toFixed(1)}%` : '—' },
        { label: 'أدنى معدل', value: list[0] ? `${list[0].score.toFixed(2)}` : '—' },
      ],
      multiMatches: list.slice(0, 20).map((i) => toMatchItem(i.student, i.score)),
      multiMatchActionKind: 'grade',
      multiMatchTerm: term,
      multiMatchSubjectKey: subjectKey || null,
      targetSection: 'analysis',
      targetLabel: 'تحليل النتائج (المتعثرون)',
      spokenSummary: `يوجد ${list.length} تلميذاً متعثراً أقل من 8 في ${scopeLabel}.`,
    };
  }

  if (analyticsType === 'pass_rate' || analyticsType === 'fail_rate') {
    const isPass = analyticsType === 'pass_rate';
    const filtered = isPass
      ? sortedDesc.filter((i) => i.score >= 10)
      : sortedAsc.filter((i) => i.score < 10);
    const rate = scoredStudents.length > 0 ? (filtered.length / scoredStudents.length) * 100 : 0;
    return {
      id: Date.now() + Math.floor(Math.random() * 1000),
      kind: 'class_analysis',
      source,
      spokenQuery,
      title: `${isPass ? 'نسبة النجاح' : 'دون المعدل (<10)'}: ${scopeLabel}`,
      subtitle: `${termLabel}${subjDef ? ` · ${subjDef.label}` : ''} · ${filtered.length} من ${scoredStudents.length}`,
      badgeText: `${rate.toFixed(1)}%`,
      primaryMetricLabel: isPass ? 'نسبة النجاح (≥10)' : 'نسبة دون المعدل (<10)',
      primaryMetricValue: `${rate.toFixed(1)}%`,
      primaryMetricTone: isPass ? (rate >= 70 ? 'excellent' : rate >= 50 ? 'good' : 'warn') : rate >= 40 ? 'danger' : 'warn',
      details: [
        { label: 'الناجحون (≥10)', value: `${passCount}` },
        { label: 'دون المعدل (<10)', value: `${failCount}` },
        { label: 'المعدل العام', value: avgScore !== null ? `${avgScore.toFixed(2)} / 20` : '—' },
        { label: 'المتفوقون (≥16)', value: `${honorCount}` },
      ],
      multiMatches: filtered.slice(0, 15).map((i) => toMatchItem(i.student, i.score)),
      multiMatchActionKind: 'grade',
      multiMatchTerm: term,
      multiMatchSubjectKey: subjectKey || null,
      targetSection: 'analysis',
      targetLabel: 'تحليل النتائج',
      spokenSummary: `${isPass ? 'نسبة النجاح' : 'نسبة دون المعدل'} في ${scopeLabel} ${labelSubject} هي ${rate.toFixed(1)} بالمائة، بواقع ${filtered.length} من أصل ${scoredStudents.length} تلميذ.`,
    };
  }

  if (analyticsType === 'threshold_above' || analyticsType === 'threshold_below') {
    const val = threshold ?? 10;
    const isAbove = analyticsType === 'threshold_above';
    const matched = isAbove
      ? sortedDesc.filter((i) => i.score >= val)
      : sortedAsc.filter((i) => i.score < val);
    const pct = scoredStudents.length > 0 ? (matched.length / scoredStudents.length) * 100 : 0;
    return {
      id: Date.now() + Math.floor(Math.random() * 1000),
      kind: 'student_grade',
      source,
      spokenQuery,
      title: `${isAbove ? 'معدل فوق' : 'معدل أقل من'} ${val}: ${matched.length} تلميذ`,
      subtitle: `${scopeLabel} · ${termLabel}${subjDef ? ` · ${subjDef.label}` : ''}`,
      badgeText: `${pct.toFixed(1)}%`,
      primaryMetricLabel: isAbove ? `عدد المتحصلين على ≥ ${val}` : `عدد الأقل من ${val}`,
      primaryMetricValue: `${matched.length} / ${scoredStudents.length}`,
      primaryMetricTone: isAbove ? 'good' : matched.length > 0 ? 'warn' : 'good',
      details: [
        { label: 'النسبة المئوية', value: `${pct.toFixed(1)}%` },
        { label: 'معدل النطاق', value: avgScore !== null ? `${avgScore.toFixed(2)} / 20` : '—' },
      ],
      multiMatches: matched.slice(0, 20).map((i) => toMatchItem(i.student, i.score)),
      multiMatchActionKind: 'grade',
      multiMatchTerm: term,
      multiMatchSubjectKey: subjectKey || null,
      targetSection: 'analysis',
      targetLabel: 'تحليل النتائج (التلاميذ)',
      spokenSummary: `يوجد ${matched.length} تلميذاً ${isAbove ? 'بمعدل فوق أو يساوي' : 'بمعدل أقل من'} ${val} في ${scopeLabel} (${pct.toFixed(1)} بالمائة).`,
    };
  }

  // Default: school_summary
  const top5 = sortedDesc.slice(0, 8).map((i) => toMatchItem(i.student, i.score));
  return {
    id: Date.now() + Math.floor(Math.random() * 1000),
    kind: 'class_analysis',
    source,
    spokenQuery,
    title: `ملخص تحليل النتائج: ${scopeLabel}`,
    subtitle: `${termLabel} · ${scoredStudents.length} تلميذ مقيّم`,
    badgeText: passRate !== null ? `نجاح ${passRate.toFixed(1)}%` : 'تحليل شامل',
    primaryMetricLabel: 'المعدل العام',
    primaryMetricValue: avgScore !== null ? `${avgScore.toFixed(2)} / 20` : 'غير متوفر',
    primaryMetricTone: getToneFromScore(avgScore),
    details: [
      { label: 'أعلى معدل', value: sortedDesc[0] ? `${sortedDesc[0].score.toFixed(2)}` : '—' },
      { label: 'أدنى معدل', value: sortedAsc[0] ? `${sortedAsc[0].score.toFixed(2)}` : '—' },
      { label: 'الناجحون (≥10)', value: `${passCount} (${passRate?.toFixed(1) ?? 0}%)` },
      { label: 'المتفوقون / المتعثرون', value: `${honorCount} / ${strugglingCount}` },
    ],
    multiMatches: top5.length > 0 ? top5 : undefined,
    multiMatchActionKind: 'grade',
    multiMatchTerm: term,
    multiMatchSubjectKey: subjectKey || null,
    targetSection: 'analysis',
    targetLabel: 'تحليل النتائج الشامل',
    spokenSummary:
      avgScore !== null
        ? `المعدل العام في ${scopeLabel} هو ${avgScore.toFixed(2)} من 20 بنسبة نجاح ${passRate?.toFixed(1) ?? '0'} بالمائة، وأعلى معدل هو ${sortedDesc[0]?.score.toFixed(2)} للتلميذ ${sortedDesc[0]?.student.fullName}.`
        : `لا توجد نتائج مسجلة حالياً في ${scopeLabel}.`,
  };
}


