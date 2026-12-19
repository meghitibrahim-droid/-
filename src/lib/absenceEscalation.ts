import {
  ABSENCE_ESCALATION_DAYS,
  type AbsenceEscalationStage,
  type AbsenceRecord,
  type NoticeSeverity,
  type ParentNotification,
  type Student,
} from '../types/school';

export interface StudentEscalationInfo {
  student: Student;
  unjustifiedDays: number;
  unjustifiedRecordsCount: number;
  justifiedDays: number;
  totalAbsenceCount: number;
  firstAbsenceDate: string;
  lastAbsenceDate: string;
  /** Exact date when the 1st notice becomes due to be sent (4th day after reaching 3 absence days). */
  firstNoticeSendDate: string;
  stage: AbsenceEscalationStage;
  isStruckOff: boolean;
  hasSentNotice: Record<NoticeSeverity, boolean>;
  latestAbsence: AbsenceRecord | null;
  stageLabel: string;
  stageShortLabel: string;
  actionRequiredLabel: string;
  nextMilestoneLabel: string;
}

export interface EscalationSummaryBuckets {
  allRows: StudentEscalationInfo[];
  dueFirstNotice: StudentEscalationInfo[];
  dueSecondNotice: StudentEscalationInfo[];
  dueRegisteredWarning: StudentEscalationInfo[];
  dueStruckOff: StudentEscalationInfo[];
  alreadyStruckOff: StudentEscalationInfo[];
  anyActionDue: StudentEscalationInfo[];
}

function addDaysIso(isoDate: string, days: number): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function getEscalationStageFromDays(days: number): AbsenceEscalationStage {
  if (days >= ABSENCE_ESCALATION_DAYS.STRUCK_OFF) return 'struck_off';
  if (days >= ABSENCE_ESCALATION_DAYS.REGISTERED_WARNING) return 'summons';
  if (days >= ABSENCE_ESCALATION_DAYS.SECOND_NOTICE) return 'warning';
  if (days >= ABSENCE_ESCALATION_DAYS.FIRST_NOTICE) return 'first_notice';
  return 'normal';
}

export function getEscalationStageMeta(stage: AbsenceEscalationStage): {
  label: string;
  shortLabel: string;
  badgeClass: string;
  borderClass: string;
  ruleText: string;
} {
  switch (stage) {
    case 'struck_off':
      return {
        label: 'الشطب من القوائم الرسمية (32 يوماً فأكثر)',
        shortLabel: 'شطب رسمي (32+ يوم)',
        badgeClass: 'bg-rose-700 text-white border-rose-800',
        borderClass: 'border-rose-300 bg-rose-50/60',
        ruleText: '32 يوماً غياب غير مبرر ← يشطب التلميذ من القوائم الرسمية مع تحميل القائمة PDF',
      };
    case 'summons':
      return {
        label: 'إعذار مضمون (الأسبوع الثاني - 14 يوماً)',
        shortLabel: 'إعذار مضمون (14+ يوم)',
        badgeClass: 'bg-red-100 text-red-900 border-red-300',
        borderClass: 'border-red-200 bg-red-50/50',
        ruleText: '14 يوماً (الأسبوع الثاني) ← إرسال إعذار مضمون مع وصل الاستلام',
      };
    case 'warning':
      return {
        label: 'الإشعار الثاني (أسبوع غياب - 7 أيام)',
        shortLabel: 'الإشعار الثاني (7+ أيام)',
        badgeClass: 'bg-orange-100 text-orange-900 border-orange-300',
        borderClass: 'border-orange-200 bg-orange-50/50',
        ruleText: '7 أيام (أسبوع غياب) ← إرسال الإشعار الثاني لولي الأمر',
      };
    case 'first_notice':
      return {
        label: 'الإشعار الأول (3 أيام - يُرسل في اليوم الرابع)',
        shortLabel: 'الإشعار الأول (3+ أيام)',
        badgeClass: 'bg-amber-100 text-amber-900 border-amber-300',
        borderClass: 'border-amber-200 bg-amber-50/50',
        ruleText: '3 أيام غياب ← يُرسل الإشعار الأول في اليوم الرابع',
      };
    default:
      return {
        label: 'متابعة عادية (أقل من 3 أيام)',
        shortLabel: 'متابعة عادية',
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
        borderClass: 'border-slate-200 bg-white',
        ruleText: 'أقل من 3 أيام غياب غير مبرر',
      };
  }
}

export function getSuggestedNoticeTypeForDays(unjustifiedDays: number): NoticeSeverity {
  if (unjustifiedDays >= ABSENCE_ESCALATION_DAYS.STRUCK_OFF) return 'struck_off';
  if (unjustifiedDays >= ABSENCE_ESCALATION_DAYS.REGISTERED_WARNING) return 'summons';
  if (unjustifiedDays >= ABSENCE_ESCALATION_DAYS.SECOND_NOTICE) return 'warning';
  return 'first_notice';
}

export function computeStudentEscalation(
  student: Student,
  absences: AbsenceRecord[],
  notifications: ParentNotification[],
): StudentEscalationInfo {
  const stuAbs = absences
    .filter((a) => a.studentId === student.id && a.type === 'absence')
    .sort((a, b) => b.date.localeCompare(a.date));

  const unjustifiedDates = new Set<string>();
  const justifiedDates = new Set<string>();

  for (const rec of stuAbs) {
    if (rec.status === 'justified') {
      justifiedDates.add(rec.date);
    } else {
      unjustifiedDates.add(rec.date);
    }
  }

  // Respect either recorded distinct unjustified absence dates OR manual legacy student.absenceCount
  const unjustifiedRecordsCount = stuAbs.filter((a) => a.status === 'unjustified').length;
  const legacyBaseline = Math.max(0, (student.absenceCount || 0) - justifiedDates.size);
  const unjustifiedDays = Math.max(unjustifiedDates.size, legacyBaseline);
  const totalAbsenceCount = Math.max(student.absenceCount || 0, stuAbs.length);

  const sortedUnjustifiedDates = Array.from(unjustifiedDates).sort((a, b) => a.localeCompare(b));
  const firstAbsenceDate = sortedUnjustifiedDates[0] || stuAbs[stuAbs.length - 1]?.date || '';
  const lastAbsenceDate = sortedUnjustifiedDates[sortedUnjustifiedDates.length - 1] || stuAbs[0]?.date || '';

  // Day 3 reached date + 1 day => Day 4 send date
  const thirdDayDate =
    sortedUnjustifiedDates.length >= ABSENCE_ESCALATION_DAYS.FIRST_NOTICE
      ? sortedUnjustifiedDates[ABSENCE_ESCALATION_DAYS.FIRST_NOTICE - 1]
      : lastAbsenceDate;
  const firstNoticeSendDate = thirdDayDate ? addDaysIso(thirdDayDate, 1) : '';

  const stuNotifs = notifications.filter((n) => n.studentId === student.id);
  const hasSentNotice: Record<NoticeSeverity, boolean> = {
    first_notice: stuNotifs.some((n) => n.noticeType === 'first_notice'),
    warning: stuNotifs.some((n) => n.noticeType === 'warning'),
    summons: stuNotifs.some((n) => n.noticeType === 'summons'),
    struck_off: stuNotifs.some((n) => n.noticeType === 'struck_off'),
  };

  const isStruckOff = student.enrollmentStatus === 'struck_off';
  const stage = isStruckOff ? 'struck_off' : getEscalationStageFromDays(unjustifiedDays);
  const meta = getEscalationStageMeta(stage);

  let actionRequiredLabel = 'لا يوجد إشعار مستحق';
  if (isStruckOff) {
    actionRequiredLabel = `مشطوب رسمياً${student.struckOffDate ? ` بتاريخ ${student.struckOffDate}` : ''}`;
  } else if (stage === 'struck_off') {
    actionRequiredLabel = 'يستوجب الشطب الرسمي من القوائم وتحميل قرار الشطب PDF';
  } else if (stage === 'summons') {
    actionRequiredLabel = hasSentNotice.summons
      ? 'تم إرسال الإعذار المضمون'
      : 'مستحق الآن: إعذار مضمون (أسبوعان)';
  } else if (stage === 'warning') {
    actionRequiredLabel = hasSentNotice.warning
      ? 'تم إرسال الإشعار الثاني'
      : 'مستحق الآن: الإشعار الثاني (أسبوع)';
  } else if (stage === 'first_notice') {
    actionRequiredLabel = hasSentNotice.first_notice
      ? 'تم إرسال الإشعار الأول'
      : `مستحق في اليوم الرابع${firstNoticeSendDate ? ` (${firstNoticeSendDate})` : ''}`;
  }

  let nextMilestoneLabel = '';
  if (!isStruckOff) {
    if (unjustifiedDays < ABSENCE_ESCALATION_DAYS.FIRST_NOTICE) {
      nextMilestoneLabel = `بقي ${ABSENCE_ESCALATION_DAYS.FIRST_NOTICE - unjustifiedDays} يوم للإشعار الأول`;
    } else if (unjustifiedDays < ABSENCE_ESCALATION_DAYS.SECOND_NOTICE) {
      nextMilestoneLabel = `بقي ${ABSENCE_ESCALATION_DAYS.SECOND_NOTICE - unjustifiedDays} يوم للإشعار الثاني`;
    } else if (unjustifiedDays < ABSENCE_ESCALATION_DAYS.REGISTERED_WARNING) {
      nextMilestoneLabel = `بقي ${ABSENCE_ESCALATION_DAYS.REGISTERED_WARNING - unjustifiedDays} يوم للإعذار المضمون`;
    } else if (unjustifiedDays < ABSENCE_ESCALATION_DAYS.STRUCK_OFF) {
      nextMilestoneLabel = `بقي ${ABSENCE_ESCALATION_DAYS.STRUCK_OFF - unjustifiedDays} يوم للشطب الرسمي`;
    } else {
      nextMilestoneLabel = 'تجاوز سقف 32 يوماً';
    }
  }

  return {
    student,
    unjustifiedDays,
    unjustifiedRecordsCount,
    justifiedDays: justifiedDates.size,
    totalAbsenceCount,
    firstAbsenceDate,
    lastAbsenceDate,
    firstNoticeSendDate,
    stage,
    isStruckOff,
    hasSentNotice,
    latestAbsence: stuAbs[0] || null,
    stageLabel: meta.label,
    stageShortLabel: meta.shortLabel,
    actionRequiredLabel,
    nextMilestoneLabel,
  };
}

export function buildEscalationSummaryBuckets(
  students: Student[],
  absences: AbsenceRecord[],
  notifications: ParentNotification[],
): EscalationSummaryBuckets {
  const allRows = students
    .map((s) => computeStudentEscalation(s, absences, notifications))
    .sort((a, b) => {
      if (a.isStruckOff !== b.isStruckOff) return a.isStruckOff ? -1 : 1;
      if (b.unjustifiedDays !== a.unjustifiedDays) return b.unjustifiedDays - a.unjustifiedDays;
      return a.student.fullName.localeCompare(b.student.fullName, 'ar');
    });

  const dueFirstNotice = allRows.filter((r) => !r.isStruckOff && r.stage === 'first_notice');
  const dueSecondNotice = allRows.filter((r) => !r.isStruckOff && r.stage === 'warning');
  const dueRegisteredWarning = allRows.filter((r) => !r.isStruckOff && r.stage === 'summons');
  const dueStruckOff = allRows.filter((r) => !r.isStruckOff && r.stage === 'struck_off');
  const alreadyStruckOff = allRows.filter((r) => r.isStruckOff);
  const anyActionDue = allRows.filter((r) => r.isStruckOff || r.stage !== 'normal');

  return {
    allRows,
    dueFirstNotice,
    dueSecondNotice,
    dueRegisteredWarning,
    dueStruckOff,
    alreadyStruckOff,
    anyActionDue,
  };
}
