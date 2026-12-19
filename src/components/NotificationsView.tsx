import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileDown,
  MessageCircle,
  Phone,
  Printer,
  RotateCcw,
  Send,
  UserX,
  X,
} from 'lucide-react';
import {
  CHANNEL_LABELS,
  NOTICE_TYPE_LABELS,
  NOTICE_TYPE_SHORT_LABELS,
  SESSION_LABELS,
  TYPE_LABELS,
  type AbsenceRecord,
  type NoticeSeverity,
  type NotificationChannel,
  type ParentNotification,
  type SchoolSettings,
  type Student,
} from '../types/school';
import {
  buildEscalationSummaryBuckets,
  getEscalationStageMeta,
  getSuggestedNoticeTypeForDays,
  type StudentEscalationInfo,
} from '../lib/absenceEscalation';
import {
  downloadGeneratedPdf,
  generateSingleNoticePdf,
  generateStruckOffListPdf,
} from '../lib/absenceNoticesPdfExport';
import {
  buildParentNoticeMessage,
  formatSmsUrl,
  formatWhatsAppUrl,
  markStudentStruckOff,
  restoreStudentEnrollment,
  sendParentNotification,
} from '../lib/schoolService';
import { OfficialParentNoticeSheet } from './BarcodePrintSheet';
import { StudentAvatar } from './StudentAvatar';
import {
  applyAlphaSort,
  TableSortSelect,
  type AlphaSortDirection,
} from './TableSortSelect';
import {
  applyTableColumnControls,
  ColumnTh,
  EMPTY_TABLE_COLUMN_STATE,
  TableActiveControlsBar,
  type TableColumnDef,
  type TableColumnState,
} from './ColumnFilterHeader';

interface NotificationsViewProps {
  uid: string;
  absences: AbsenceRecord[];
  students: Student[];
  notifications: ParentNotification[];
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
  focusedAbsence: AbsenceRecord | null;
  onClearFocusedAbsence: () => void;
  onPrintNotice: (params: {
    absence: AbsenceRecord;
    student: Student | undefined;
    noticeType: NoticeSeverity;
    message: string;
  }) => void;
}

type ViewTab = 'escalation' | 'struck_off' | 'pending' | 'all' | 'history';
type EscalationStageFilter = 'all_due' | 'first_notice' | 'warning' | 'summons' | 'struck_off';

function buildSyntheticAbsenceForStudent(student: Student, lastDate: string): AbsenceRecord {
  const date = lastDate || new Date().toISOString().slice(0, 10);
  return {
    id: '',
    schoolId: student.schoolId,
    studentId: student.id,
    studentName: student.fullName,
    className: student.className,
    barcode: student.barcode,
    parentName: student.parentName,
    parentPhone: student.parentPhone,
    date,
    session: 'full_day',
    type: 'absence',
    status: 'unjustified',
    reason: 'متابعة تراكم الغيابات غير المبررة',
    notified: false,
    notifiedChannel: 'none',
    recordedBy: '',
  };
}

export function NotificationsView({
  uid,
  absences,
  students,
  notifications,
  school,
  focusedAbsence,
  onClearFocusedAbsence,
  onPrintNotice,
}: NotificationsViewProps) {
  const [filter, setFilter] = useState<ViewTab>('escalation');
  const [stageFilter, setStageFilter] = useState<EscalationStageFilter>('all_due');
  const [sortDir, setSortDir] = useState<AlphaSortDirection>('default');
  const [absencesColState, setAbsencesColState] = useState<TableColumnState>(
    EMPTY_TABLE_COLUMN_STATE,
  );
  const [historyColState, setHistoryColState] = useState<TableColumnState>(
    EMPTY_TABLE_COLUMN_STATE,
  );
  const [composerAbsence, setComposerAbsence] = useState<AbsenceRecord | null>(null);
  const [noticeType, setNoticeType] = useState<NoticeSeverity>('first_notice');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [exportingPdf, setExportingPdf] = useState<string | null>(null);
  const [confirmStrikeStudentId, setConfirmStrikeStudentId] = useState<string | null>(null);
  const [busyStudentId, setBusyStudentId] = useState<string | null>(null);

  const studentById = useMemo(() => {
    const map = new Map<string, Student>();
    students.forEach((s) => map.set(s.id, s));
    return map;
  }, [students]);

  const buckets = useMemo(
    () => buildEscalationSummaryBuckets(students, absences, notifications),
    [students, absences, notifications],
  );

  const escalationByStudentId = useMemo(() => {
    const map = new Map<string, StudentEscalationInfo>();
    buckets.allRows.forEach((row) => map.set(row.student.id, row));
    return map;
  }, [buckets.allRows]);

  const struckOffAndDueList = useMemo(() => {
    return [...buckets.alreadyStruckOff, ...buckets.dueStruckOff];
  }, [buckets.alreadyStruckOff, buckets.dueStruckOff]);

  const flashStatus = (kind: 'ok' | 'err', text: string) => {
    setStatusToast({ kind, text });
    window.setTimeout(() => {
      setStatusToast((prev) => (prev && prev.text === text ? null : prev));
    }, 4500);
  };

  const openComposer = (absence: AbsenceRecord, forcedSeverity?: NoticeSeverity) => {
    const esc = escalationByStudentId.get(absence.studentId);
    const stu = studentById.get(absence.studentId);
    const days = esc ? esc.unjustifiedDays : stu?.absenceCount ?? 1;
    const defaultSeverity = forcedSeverity || getSuggestedNoticeTypeForDays(days);

    setComposerAbsence(absence);
    setNoticeType(defaultSeverity);
    setMessage(
      buildParentNoticeMessage({
        school,
        studentName: absence.studentName,
        className: absence.className,
        parentName: absence.parentName,
        date: absence.date,
        session: absence.session,
        type: absence.type,
        noticeType: defaultSeverity,
        totalAbsences: Math.max(days, 1),
      }),
    );
    setErrorMsg(null);
    setCopied(false);
  };

  const openComposerForEscalation = (info: StudentEscalationInfo) => {
    const abs = info.latestAbsence || buildSyntheticAbsenceForStudent(info.student, info.lastAbsenceDate);
    const suggested = info.isStruckOff
      ? 'struck_off'
      : getSuggestedNoticeTypeForDays(info.unjustifiedDays);
    openComposer(abs, suggested);
  };

  useEffect(() => {
    if (focusedAbsence) {
      openComposer(focusedAbsence);
      onClearFocusedAbsence();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedAbsence]);

  const handleNoticeTypeChange = (nextSeverity: NoticeSeverity) => {
    setNoticeType(nextSeverity);
    if (!composerAbsence) return;
    const esc = escalationByStudentId.get(composerAbsence.studentId);
    const stu = studentById.get(composerAbsence.studentId);
    const days = esc ? esc.unjustifiedDays : stu?.absenceCount ?? 1;
    setMessage(
      buildParentNoticeMessage({
        school,
        studentName: composerAbsence.studentName,
        className: composerAbsence.className,
        parentName: composerAbsence.parentName,
        date: composerAbsence.date,
        session: composerAbsence.session,
        type: composerAbsence.type,
        noticeType: nextSeverity,
        totalAbsences: Math.max(days, 1),
      }),
    );
  };

  const handleDispatch = async (channel: Exclude<NotificationChannel, 'none'>) => {
    if (!composerAbsence) return;
    setSending(true);
    setErrorMsg(null);
    try {
      if (composerAbsence.id) {
        await sendParentNotification(uid, composerAbsence, {
          channel,
          noticeType,
          message,
        });
      }

      if (channel === 'print') {
        const stu = studentById.get(composerAbsence.studentId);
        onPrintNotice({
          absence: composerAbsence,
          student: stu,
          noticeType,
          message,
        });
      }
      flashStatus('ok', 'تم تسجيل وتجهيز الإشعار بنجاح.');
      setComposerAbsence(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تسجيل الإشعار.');
    } finally {
      setSending(false);
    }
  };

  const handleDownloadSinglePdf = async (params: {
    absence?: AbsenceRecord;
    student?: Student;
    noticeType: NoticeSeverity;
    message: string;
    unjustifiedDays: number;
    lastAbsenceDate?: string;
    key: string;
  }) => {
    setExportingPdf(params.key);
    setErrorMsg(null);
    try {
      const pdf = await generateSingleNoticePdf({
        school,
        student: params.student,
        absence: params.absence?.id ? params.absence : undefined,
        noticeType: params.noticeType,
        message: params.message,
        unjustifiedDays: params.unjustifiedDays,
        lastAbsenceDate: params.lastAbsenceDate,
      });
      downloadGeneratedPdf(pdf);
      flashStatus('ok', `تم تحميل ملف PDF: ${pdf.fileName}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر إنشاء ملف PDF.';
      setErrorMsg(msg);
      flashStatus('err', msg);
    } finally {
      setExportingPdf(null);
    }
  };

  const handleDownloadStruckOffListPdf = async () => {
    setExportingPdf('struck_off_list');
    try {
      const pdf = await generateStruckOffListPdf({
        school,
        items: struckOffAndDueList,
      });
      downloadGeneratedPdf(pdf);
      flashStatus('ok', `تم تحميل قائمة المشطوبين PDF (${struckOffAndDueList.length} تلميذ).`);
    } catch (err) {
      flashStatus('err', err instanceof Error ? err.message : 'تعذر تحميل قائمة المشطوبين PDF.');
    } finally {
      setExportingPdf(null);
    }
  };

  const handleStrikeOffStudent = async (info: StudentEscalationInfo) => {
    setBusyStudentId(info.student.id);
    try {
      await markStudentStruckOff(info.student.id, {
        date: new Date().toISOString().slice(0, 10),
        reason: `تجاوز ${info.unjustifiedDays} يوماً من الغياب غير المبرر (السقف الرسمي 32 يوماً)`,
      });
      setConfirmStrikeStudentId(null);
      flashStatus('ok', `تم شطب التلميذ(ة) ${info.student.fullName} من القوائم الرسمية (السجل محفوظ).`);
    } catch (err) {
      flashStatus('err', err instanceof Error ? err.message : 'تعذر تنفيذ الشطب الرسمي.');
    } finally {
      setBusyStudentId(null);
    }
  };

  const handleRestoreStudent = async (info: StudentEscalationInfo) => {
    setBusyStudentId(info.student.id);
    try {
      await restoreStudentEnrollment(info.student.id);
      flashStatus('ok', `تمت إعادة إدماج التلميذ(ة) ${info.student.fullName} في القوائم الرسمية.`);
    } catch (err) {
      flashStatus('err', err instanceof Error ? err.message : 'تعذر إعادة إدماج التلميذ.');
    } finally {
      setBusyStudentId(null);
    }
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const pendingAbsences = useMemo(
    () => absences.filter((a) => !a.notified),
    [absences],
  );

  const displayedEscalationRows = useMemo(() => {
    let source = buckets.anyActionDue;
    if (stageFilter === 'first_notice') source = buckets.dueFirstNotice;
    else if (stageFilter === 'warning') source = buckets.dueSecondNotice;
    else if (stageFilter === 'summons') source = buckets.dueRegisteredWarning;
    else if (stageFilter === 'struck_off') source = struckOffAndDueList;
    return applyAlphaSort(source, sortDir, (r) => r.student.fullName);
  }, [buckets, stageFilter, sortDir, struckOffAndDueList]);

  const baseAbsences = useMemo(() => {
    const base = filter === 'pending' ? pendingAbsences : absences;
    return applyAlphaSort(base, sortDir, (a) => a.studentName);
  }, [filter, pendingAbsences, absences, sortDir]);

  const absenceColumns = useMemo<TableColumnDef<AbsenceRecord>[]>(
    () => [
      {
        id: 'studentName',
        label: 'التلميذ والقسم',
        kind: 'text',
        getValue: (a) => a.studentName,
        getFilterLabel: (a) => a.className,
      },
      {
        id: 'dateSession',
        label: 'التاريخ والفترة',
        kind: 'date',
        getValue: (a) => a.date,
        getFilterLabel: (a) => SESSION_LABELS[a.session],
      },
      {
        id: 'parent',
        label: 'ولي الأمر والهاتف',
        kind: 'text',
        getValue: (a) => a.parentName,
        getColorTone: (a) => (a.parentPhone ? 'green' : 'amber'),
        colorLabels: { green: 'أخضر (مسجل)', amber: 'برتقالي (بدون هاتف)' },
      },
      {
        id: 'totalAbsences',
        label: 'الغياب غير المبرر / المرحلة',
        kind: 'number',
        getValue: (a) => escalationByStudentId.get(a.studentId)?.unjustifiedDays ?? 1,
        getColorTone: (a) => {
          const d = escalationByStudentId.get(a.studentId)?.unjustifiedDays ?? 1;
          return d >= 14 ? 'red' : d >= 3 ? 'amber' : 'green';
        },
        colorLabels: {
          green: 'أقل من 3 أيام',
          amber: '3 إلى 13 يوماً (إشعار 1 / 2)',
          red: '14+ يوم (إعذار / شطب)',
        },
      },
      {
        id: 'notified',
        label: 'حالة الإشعار',
        kind: 'color_status',
        getValue: (a) =>
          a.notified
            ? `تم (${a.notifiedChannel !== 'none' ? CHANNEL_LABELS[a.notifiedChannel] : ''})`
            : 'في الانتظار',
        getColorTone: (a) => (a.notified ? 'green' : 'amber'),
        colorLabels: { green: 'أخضر (تم الإشعار)', amber: 'برتقالي (في الانتظار)' },
      },
    ],
    [escalationByStudentId],
  );

  const displayedAbsences = useMemo(
    () => applyTableColumnControls(baseAbsences, absenceColumns, absencesColState),
    [baseAbsences, absenceColumns, absencesColState],
  );

  const baseNotifications = useMemo(
    () => applyAlphaSort(notifications, sortDir, (n) => n.studentName),
    [notifications, sortDir],
  );

  const historyColumns = useMemo<TableColumnDef<ParentNotification>[]>(
    () => [
      {
        id: 'studentName',
        label: 'التلميذ والقسم',
        kind: 'text',
        getValue: (n) => n.studentName,
        getFilterLabel: (n) => n.className,
      },
      {
        id: 'noticeType',
        label: 'نوع الإشعار',
        kind: 'color_status',
        getValue: (n) => NOTICE_TYPE_LABELS[n.noticeType],
        getColorTone: (n) =>
          n.noticeType === 'summons' || n.noticeType === 'struck_off'
            ? 'red'
            : n.noticeType === 'warning'
              ? 'amber'
              : 'blue',
        colorLabels: {
          blue: 'الإشعار الأول (3 أيام)',
          amber: 'الإشعار الثاني (7 أيام)',
          red: 'إعذار مضمون / شطب رسمي',
        },
      },
      {
        id: 'channel',
        label: 'القناة',
        kind: 'category',
        getValue: (n) => CHANNEL_LABELS[n.channel],
      },
      {
        id: 'parentName',
        label: 'ولي الأمر',
        kind: 'text',
        getValue: (n) => n.parentName,
        getColorTone: (n) => (n.parentPhone ? 'green' : 'amber'),
        colorLabels: { green: 'أخضر (مسجل)', amber: 'برتقالي (بدون هاتف)' },
      },
      {
        id: 'message',
        label: 'نص الإشعار',
        kind: 'text',
        getValue: (n) => n.message,
      },
    ],
    [],
  );

  const sortedNotifications = useMemo(
    () => applyTableColumnControls(baseNotifications, historyColumns, historyColState),
    [baseNotifications, historyColumns, historyColState],
  );

  const composerEscalation = composerAbsence
    ? escalationByStudentId.get(composerAbsence.studentId)
    : undefined;

  return (
    <div className="space-y-5">
      {/* Header & Main Action Bar */}
      <section className="card-sculpted bg-white/95 border border-teal-200/80 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              متابعة الغيابات والإشعارات الرسمية وقائمة الشطب
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              3 أيام غياب ← الإشعار الأول (يُرسل في اليوم الرابع) · 7 أيام ← الإشعار الثاني · 14 يوماً ← إعذار مضمون · 32 يوماً ← الشطب الرسمي PDF
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportingPdf === 'struck_off_list'}
              onClick={handleDownloadStruckOffListPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-700 text-white text-xs font-bold hover:bg-rose-800 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <FileDown className="w-4 h-4" />
              <span>
                {exportingPdf === 'struck_off_list'
                  ? 'جاري إنشاء PDF...'
                  : `تحميل قائمة المشطوبين PDF (${struckOffAndDueList.length})`}
              </span>
            </button>
            <TableSortSelect value={sortDir} onChange={setSortDir} />
          </div>
        </div>

        {/* Official Algerian Escalation Timeline KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <button
            type="button"
            onClick={() => {
              setFilter('escalation');
              setStageFilter('first_notice');
            }}
            className={`text-right rounded-xl border p-3 transition-all ${
              filter === 'escalation' && stageFilter === 'first_notice'
                ? 'border-amber-500 bg-amber-50 ring-1 ring-amber-400'
                : 'border-amber-200 bg-amber-50/40 hover:bg-amber-50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-amber-900">الإشعار الأول</span>
              <span className="font-mono text-base font-extrabold text-amber-800 tabular-nums">
                {buckets.dueFirstNotice.length}
              </span>
            </div>
            <div className="text-[11px] text-amber-800/80 mt-0.5">
              3 أيام غياب ← يُرسل في اليوم 4
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setFilter('escalation');
              setStageFilter('warning');
            }}
            className={`text-right rounded-xl border p-3 transition-all ${
              filter === 'escalation' && stageFilter === 'warning'
                ? 'border-orange-500 bg-orange-50 ring-1 ring-orange-400'
                : 'border-orange-200 bg-orange-50/40 hover:bg-orange-50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-orange-900">الإشعار الثاني</span>
              <span className="font-mono text-base font-extrabold text-orange-800 tabular-nums">
                {buckets.dueSecondNotice.length}
              </span>
            </div>
            <div className="text-[11px] text-orange-800/80 mt-0.5">
              أسبوع غياب كامل (7 أيام)
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setFilter('escalation');
              setStageFilter('summons');
            }}
            className={`text-right rounded-xl border p-3 transition-all ${
              filter === 'escalation' && stageFilter === 'summons'
                ? 'border-red-500 bg-red-50 ring-1 ring-red-400'
                : 'border-red-200 bg-red-50/40 hover:bg-red-50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-red-900">إعذار مضمون</span>
              <span className="font-mono text-base font-extrabold text-red-800 tabular-nums">
                {buckets.dueRegisteredWarning.length}
              </span>
            </div>
            <div className="text-[11px] text-red-800/80 mt-0.5">
              الأسبوع الثاني (14 يوماً)
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setFilter('struck_off');
              setStageFilter('struck_off');
            }}
            className={`text-right rounded-xl border p-3 transition-all ${
              filter === 'struck_off'
                ? 'border-rose-700 bg-rose-100/80 ring-1 ring-rose-500'
                : 'border-rose-300 bg-rose-50/60 hover:bg-rose-100/60'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-rose-950">الشطب الرسمي</span>
              <span className="font-mono text-base font-extrabold text-rose-800 tabular-nums">
                {struckOffAndDueList.length}
              </span>
            </div>
            <div className="text-[11px] text-rose-800/90 mt-0.5">
              32 يوماً ← شطب من القوائم + PDF
            </div>
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-teal-50/80 border border-teal-200/70 rounded-xl w-fit">
          <button
            type="button"
            onClick={() => {
              setFilter('escalation');
              setStageFilter('all_due');
            }}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              filter === 'escalation'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-teal-900 hover:bg-teal-100/70'
            }`}
          >
            المستحقون حسب المدة ({buckets.anyActionDue.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('struck_off')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              filter === 'struck_off'
                ? 'bg-rose-700 text-white shadow-xs'
                : 'text-rose-900 hover:bg-rose-100/70'
            }`}
          >
            المشطوبون / 32+ يوم ({struckOffAndDueList.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('pending')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              filter === 'pending'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-teal-900 hover:bg-teal-100/70'
            }`}
          >
            بانتظار الإشعار ({pendingAbsences.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              filter === 'all'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-teal-900 hover:bg-teal-100/70'
            }`}
          >
            كل الغيابات ({absences.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('history')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              filter === 'history'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-teal-900 hover:bg-teal-100/70'
            }`}
          >
            سجل الإشعارات ({notifications.length})
          </button>
        </div>

        {statusToast && (
          <div
            className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
              statusToast.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <span>{statusToast.text}</span>
            <button type="button" onClick={() => setStatusToast(null)} className="text-current/70">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* Escalation & Struck-Off View */}
      {(filter === 'escalation' || filter === 'struck_off') && (
        <section className="card-sculpted bg-white/95 border border-teal-200/80 overflow-hidden">
          {filter === 'struck_off' && (
            <div className="px-4 py-3 bg-rose-50/80 border-b border-rose-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
              <div className="flex items-start gap-2 text-rose-950">
                <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    قائمة الشطب الرسمي (32 يوماً فأكثر من الغياب غير المبرر)
                  </div>
                  <div className="text-rose-800">
                    الشطب يُخرج التلميذ من القوائم الرسمية النشطة مع حفظ كامل سجله التاريخي وإمكانية إعادة الإدماج في أي وقت.
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={exportingPdf === 'struck_off_list'}
                onClick={handleDownloadStruckOffListPdf}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 text-white font-bold hover:bg-rose-800 whitespace-nowrap disabled:opacity-60"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>تصدير القائمة PDF</span>
              </button>
            </div>
          )}

          {(filter === 'struck_off' ? struckOffAndDueList : displayedEscalationRows).length === 0 ? (
            <div className="p-10 text-center">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-800">
                {filter === 'struck_off'
                  ? 'لا يوجد تلاميذ مشطوبون أو تجاوزوا 32 يوماً من الغياب غير المبرر حالياً.'
                  : 'لا توجد حالات تستدعي إشعاراً رسمياً ضمن هذا التصنيف حالياً.'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                تُحتسب المراحل آلياً من الغيابات غير المبررة: 3 أيام (اليوم 4)، 7 أيام، 14 يوماً، و32 يوماً.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 text-xs font-semibold text-teal-950">
                    <th className="py-3 px-4">التلميذ والقسم</th>
                    <th className="py-3 px-4 whitespace-nowrap">أيام الغياب غير المبرر</th>
                    <th className="py-3 px-4">المرحلة الرسمية</th>
                    <th className="py-3 px-4">الإجراء المطلوب / الموعد</th>
                    <th className="py-3 px-4 text-left whitespace-nowrap">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {(filter === 'struck_off'
                    ? applyAlphaSort(struckOffAndDueList, sortDir, (r) => r.student.fullName)
                    : displayedEscalationRows
                  ).map((info) => {
                    const meta = getEscalationStageMeta(info.stage);
                    const pdfKey = `row_${info.student.id}`;
                    const suggestedNotice: NoticeSeverity = info.isStruckOff
                      ? 'struck_off'
                      : getSuggestedNoticeTypeForDays(info.unjustifiedDays);
                    const isConfirming = confirmStrikeStudentId === info.student.id;
                    const isBusy = busyStudentId === info.student.id;

                    return (
                      <tr key={info.student.id} className="hover:bg-slate-50/80">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <StudentAvatar
                              name={info.student.fullName}
                              photoUrl={info.student.photoUrl}
                              gender={info.student.gender}
                              size="sm"
                            />
                            <div>
                              <div className="text-sm font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                                <span>{info.student.fullName}</span>
                                {info.isStruckOff && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-700 text-white">
                                    مشطوب
                                  </span>
                                )}
                              </div>
                              <div className="text-slate-500">
                                {info.student.className} · ولي الأمر: {info.student.parentName}
                                {info.student.parentPhone ? ` · ${info.student.parentPhone}` : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono text-base font-extrabold text-rose-700 tabular-nums">
                            {info.unjustifiedDays} يوم
                          </div>
                          {info.lastAbsenceDate && (
                            <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                              آخر غياب: {info.lastAbsenceDate}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-block text-[11px] font-bold px-2.5 py-1 rounded-lg border whitespace-nowrap ${meta.badgeClass}`}
                          >
                            {meta.shortLabel}
                          </span>
                          {info.nextMilestoneLabel && !info.isStruckOff && (
                            <div className="text-[11px] text-slate-500 mt-1">
                              {info.nextMilestoneLabel}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {info.actionRequiredLabel}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap gap-1.5">
                            {info.hasSentNotice.first_notice && (
                              <span className="text-emerald-700 font-semibold">✓ إشعار 1</span>
                            )}
                            {info.hasSentNotice.warning && (
                              <span className="text-emerald-700 font-semibold">✓ إشعار 2</span>
                            )}
                            {info.hasSentNotice.summons && (
                              <span className="text-emerald-700 font-semibold">✓ إعذار مضمون</span>
                            )}
                            {info.hasSentNotice.struck_off && (
                              <span className="text-rose-700 font-semibold">✓ قرار شطب</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-left">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openComposerForEscalation(info)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-700 text-white font-semibold hover:bg-teal-800 whitespace-nowrap"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>{NOTICE_TYPE_SHORT_LABELS[suggestedNotice]}</span>
                            </button>

                            <button
                              type="button"
                              disabled={exportingPdf === pdfKey}
                              onClick={() => {
                                const msg = buildParentNoticeMessage({
                                  school,
                                  studentName: info.student.fullName,
                                  className: info.student.className,
                                  parentName: info.student.parentName,
                                  date: info.lastAbsenceDate || new Date().toISOString().slice(0, 10),
                                  session: info.latestAbsence?.session || 'full_day',
                                  type: 'absence',
                                  noticeType: suggestedNotice,
                                  totalAbsences: Math.max(info.unjustifiedDays, 1),
                                });
                                void handleDownloadSinglePdf({
                                  key: pdfKey,
                                  student: info.student,
                                  absence: info.latestAbsence || undefined,
                                  noticeType: suggestedNotice,
                                  message: msg,
                                  unjustifiedDays: info.unjustifiedDays,
                                  lastAbsenceDate: info.lastAbsenceDate,
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-300 bg-white text-teal-900 font-semibold hover:bg-teal-50 whitespace-nowrap disabled:opacity-60"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                              <span>PDF</span>
                            </button>

                            {!info.isStruckOff && info.stage === 'struck_off' && (
                              isConfirming ? (
                                <div className="inline-flex items-center gap-1 bg-rose-100 border border-rose-300 rounded-lg px-2 py-1">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleStrikeOffStudent(info)}
                                    className="px-2 py-0.5 rounded bg-rose-700 text-white font-bold text-[11px] hover:bg-rose-800 disabled:opacity-60"
                                  >
                                    {isBusy ? '...' : 'تأكيد الشطب'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmStrikeStudentId(null)}
                                    className="px-1.5 py-0.5 rounded text-rose-900 text-[11px] hover:bg-rose-200"
                                  >
                                    إلغاء
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmStrikeStudentId(info.student.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-700 text-white font-bold hover:bg-rose-800 whitespace-nowrap"
                                >
                                  <UserX className="w-3.5 h-3.5" />
                                  <span>شطب رسمي</span>
                                </button>
                              )
                            )}

                            {info.isStruckOff && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRestoreStudent(info)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-900 font-semibold hover:bg-emerald-100 whitespace-nowrap disabled:opacity-60"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>إعادة الإدماج</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Pending / All Absences View */}
      {(filter === 'pending' || filter === 'all') && (
        <section className="card-sculpted bg-white/95 border border-teal-200/80 overflow-hidden">
          <TableActiveControlsBar
            columns={absenceColumns}
            state={absencesColState}
            onResetAll={() => setAbsencesColState(EMPTY_TABLE_COLUMN_STATE)}
          />
          {displayedAbsences.length === 0 ? (
            <div className="p-10 text-center">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-800">
                {baseAbsences.length === 0
                  ? 'لا توجد غيابات بانتظار إشعار الولي حالياً'
                  : 'لا توجد غيابات مطابقة لفلاتر الأعمدة المحددة'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 text-xs font-semibold text-teal-950">
                    <ColumnTh
                      column={absenceColumns[0]}
                      allRows={baseAbsences}
                      state={absencesColState}
                      onChangeState={setAbsencesColState}
                      className="py-3 px-4"
                    />
                    <ColumnTh
                      column={absenceColumns[1]}
                      allRows={baseAbsences}
                      state={absencesColState}
                      onChangeState={setAbsencesColState}
                      className="py-3 px-4"
                    />
                    <ColumnTh
                      column={absenceColumns[2]}
                      allRows={baseAbsences}
                      state={absencesColState}
                      onChangeState={setAbsencesColState}
                      className="py-3 px-4"
                    />
                    <ColumnTh
                      column={absenceColumns[3]}
                      allRows={baseAbsences}
                      state={absencesColState}
                      onChangeState={setAbsencesColState}
                      className="py-3 px-4"
                    />
                    <ColumnTh
                      column={absenceColumns[4]}
                      allRows={baseAbsences}
                      state={absencesColState}
                      onChangeState={setAbsencesColState}
                      className="py-3 px-4"
                    />
                    <th className="py-3 px-4 text-left whitespace-nowrap">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {displayedAbsences.map((item) => {
                    const stu = studentById.get(item.studentId);
                    const esc = escalationByStudentId.get(item.studentId);
                    const days = esc?.unjustifiedDays ?? stu?.absenceCount ?? 1;
                    const stageMeta = esc ? getEscalationStageMeta(esc.stage) : null;
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3">
                            <StudentAvatar
                              name={item.studentName}
                              photoUrl={stu?.photoUrl}
                              gender={stu?.gender}
                              size="sm"
                            />
                            <div>
                              <div className="text-sm font-semibold text-slate-900">
                                {item.studentName}
                              </div>
                              <div className="text-slate-500">
                                {item.className} · {TYPE_LABELS[item.type]}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono tabular-nums text-slate-800">{item.date}</div>
                          <div className="text-slate-500">{SESSION_LABELS[item.session]}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-800">{item.parentName}</div>
                          <div className="font-mono text-slate-500 tabular-nums" dir="ltr">
                            {item.parentPhone || 'غير مسجل'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono tabular-nums font-bold text-slate-900">
                            {days} يوم
                          </div>
                          {stageMeta && esc && esc.stage !== 'normal' && (
                            <span
                              className={`inline-block mt-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded border ${stageMeta.badgeClass}`}
                            >
                              {stageMeta.shortLabel}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          {item.notified ? (
                            <span className="text-emerald-700 font-medium">
                              تم ({item.notifiedChannel !== 'none' ? CHANNEL_LABELS[item.notifiedChannel] : ''})
                            </span>
                          ) : (
                            <span className="text-amber-700 font-medium">في الانتظار</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-left">
                          <button
                            type="button"
                            onClick={() => openComposer(item)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 transition-colors whitespace-nowrap"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>{item.notified ? 'إعادة الإشعار' : 'إشعار الولي'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Sent Notifications History */}
      {filter === 'history' && (
        <section className="card-sculpted bg-white/95 border border-teal-200/80 overflow-hidden">
          <TableActiveControlsBar
            columns={historyColumns}
            state={historyColState}
            onResetAll={() => setHistoryColState(EMPTY_TABLE_COLUMN_STATE)}
          />
          {sortedNotifications.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-600">
              {notifications.length === 0
                ? 'لم يتم إرسال أو طباعة أي إشعارات بعد.'
                : 'لا توجد إشعارات مطابقة لفلاتر الأعمدة المحددة.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse">
                <thead>
                  <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 text-xs font-semibold text-teal-950">
                    <ColumnTh
                      column={historyColumns[0]}
                      allRows={baseNotifications}
                      state={historyColState}
                      onChangeState={setHistoryColState}
                      className="py-3 px-4"
                    />
                    <ColumnTh
                      column={historyColumns[1]}
                      allRows={baseNotifications}
                      state={historyColState}
                      onChangeState={setHistoryColState}
                      className="py-3 px-4"
                    />
                    <ColumnTh
                      column={historyColumns[2]}
                      allRows={baseNotifications}
                      state={historyColState}
                      onChangeState={setHistoryColState}
                      className="py-3 px-4"
                    />
                    <ColumnTh
                      column={historyColumns[3]}
                      allRows={baseNotifications}
                      state={historyColState}
                      onChangeState={setHistoryColState}
                      className="py-3 px-4"
                    />
                    <ColumnTh
                      column={historyColumns[4]}
                      allRows={baseNotifications}
                      state={historyColState}
                      onChangeState={setHistoryColState}
                      className="py-3 px-4"
                    />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {sortedNotifications.map((n) => (
                    <tr key={n.id}>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{n.studentName}</div>
                        <div className="text-slate-500">{n.className}</div>
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-800">
                        {NOTICE_TYPE_LABELS[n.noticeType]}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{CHANNEL_LABELS[n.channel]}</td>
                      <td className="py-3 px-4">
                        <div>{n.parentName}</div>
                        <div className="font-mono text-slate-500 tabular-nums" dir="ltr">
                          {n.parentPhone || 'غير مسجل'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 max-w-md truncate" title={n.message}>
                        {n.message}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Composer & PDF/Print Modal */}
      {composerAbsence && (
        <div className="fixed inset-0 z-50 bg-teal-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="card-sculpted bg-white border border-teal-200 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-teal-100 bg-gradient-to-l from-teal-50/70 to-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  إعداد إشعار ولي الأمر — {composerAbsence.studentName} ({composerAbsence.className})
                </h3>
                <p className="text-xs text-slate-600">
                  الولي: {composerAbsence.parentName} · الهاتف: {composerAbsence.parentPhone || 'غير مسجل'} · الغياب غير المبرر:{' '}
                  <strong className="text-rose-700">
                    {composerEscalation?.unjustifiedDays ?? 1} يوم
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposerAbsence(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 space-y-4 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    درجة الإشعار الرسمي (حسب المدة)
                  </label>
                  <div className="grid grid-cols-1 gap-2">
                    {(Object.keys(NOTICE_TYPE_LABELS) as NoticeSeverity[]).map((sev) => (
                      <button
                        key={sev}
                        type="button"
                        onClick={() => handleNoticeTypeChange(sev)}
                        className={`text-right px-3 py-2 rounded-xl border font-semibold transition-colors ${
                          noticeType === sev
                            ? sev === 'struck_off'
                              ? 'bg-rose-50 border-rose-600 text-rose-950'
                              : 'bg-teal-50 border-teal-600 text-teal-950'
                            : 'bg-white border-teal-200/70 text-slate-700 hover:bg-teal-50/40'
                        }`}
                      >
                        {NOTICE_TYPE_LABELS[sev]}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="font-semibold text-slate-700">نص الإشعار</label>
                    <button
                      type="button"
                      onClick={handleCopyText}
                      className="inline-flex items-center gap-1 text-teal-700 font-semibold hover:underline"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied ? 'تم النسخ' : 'نسخ النص'}</span>
                    </button>
                  </div>
                  <textarea
                    rows={7}
                    maxLength={1000}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className="w-full p-3 border field-aqua leading-relaxed"
                  />
                </div>

                {errorMsg && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-800">
                    {errorMsg}
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={exportingPdf === 'modal'}
                    onClick={() => {
                      const stu = studentById.get(composerAbsence.studentId);
                      void handleDownloadSinglePdf({
                        key: 'modal',
                        absence: composerAbsence,
                        student: stu,
                        noticeType,
                        message,
                        unjustifiedDays: composerEscalation?.unjustifiedDays ?? stu?.absenceCount ?? 1,
                        lastAbsenceDate: composerEscalation?.lastAbsenceDate || composerAbsence.date,
                      });
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-700 text-white font-bold hover:bg-rose-800 disabled:opacity-60"
                  >
                    <FileDown className="w-4 h-4" />
                    <span>
                      {exportingPdf === 'modal'
                        ? 'جاري تجهيز PDF...'
                        : 'تحميل الوثيقة الرسمية PDF'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => handleDispatch('print')}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-60"
                  >
                    <Printer className="w-4 h-4" />
                    <span>طباعة إشعار رسمي لدفتر المراسلة</span>
                  </button>

                  {composerAbsence.parentPhone ? (
                    <div className="grid grid-cols-2 gap-2">
                      <a
                        href={formatWhatsAppUrl(composerAbsence.parentPhone, message)}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          void handleDispatch('whatsapp');
                        }}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-800 transition-colors"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>إرسال واتساب</span>
                      </a>

                      <a
                        href={formatSmsUrl(composerAbsence.parentPhone, message)}
                        onClick={() => {
                          void handleDispatch('sms');
                        }}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 font-semibold hover:bg-slate-50 transition-colors"
                      >
                        <Phone className="w-4 h-4" />
                        <span>رسالة SMS</span>
                      </a>
                    </div>
                  ) : (
                    <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900">
                      رقم هاتف ولي الأمر غير مسجل بعد؛ يمكنك تحميل PDF أو طباعة الإشعار الورقي.
                    </div>
                  )}

                  {composerAbsence.id && (
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => handleDispatch('call')}
                      className="w-full py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 font-medium hover:bg-slate-100"
                    >
                      توثيق التواصل عبر مكالمة هاتفية
                    </button>
                  )}
                </div>
              </div>

              <div className="lg:col-span-7 bg-slate-100 p-4 rounded-xl border border-slate-200 overflow-y-auto max-h-[65vh]">
                <OfficialParentNoticeSheet
                  absence={composerAbsence}
                  student={studentById.get(composerAbsence.studentId)}
                  school={school}
                  noticeType={noticeType}
                  message={message}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
