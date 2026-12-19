import { useEffect, useMemo, useRef, useState } from 'react';
import { VoiceSearchButton } from './VoiceSearchButton';
import { useVoice } from '../contexts/VoiceContext';
import {
  AlertTriangle,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  QrCode,
  Search,
  Undo2,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import {
  CHECKIN_METHOD_LABELS,
  LEVEL_LABELS,
  SESSION_LABELS,
  STATUS_LABELS,
  TYPE_LABELS,
  type AbsenceRecord,
  type AbsenceSession,
  type AbsenceStatus,
  type AbsenceType,
  type AttendanceCheckin,
  type MiddleLevel,
  type Student,
} from '../types/school';
import {
  formatTimestampTime,
  getTodayDateString,
  normalizeBarcode,
  recordAbsence,
  recordBatchAbsences,
  recordPresentCheckin,
  removePresentCheckin,
  updateAbsenceStatus,
} from '../lib/schoolService';
import { BarcodeSvg } from './BarcodeSvg';
import { CameraBarcodeScanner } from './CameraBarcodeScanner';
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

interface ScannerAttendanceViewProps {
  uid: string;
  students: Student[];
  checkins: AttendanceCheckin[];
  absences: AbsenceRecord[];
  autoOpenCamera?: boolean;
  onClearAutoOpenCamera?: () => void;
  onNotifyAbsence: (absence: AbsenceRecord) => void;
  onNotifyStudentLastAbsence: (studentId: string) => void;
}

const RECONCILE_PAGE_SIZE = 40;

export function ScannerAttendanceView({
  uid,
  students,
  checkins,
  absences,
  autoOpenCamera = false,
  onClearAutoOpenCamera,
  onNotifyAbsence,
  onNotifyStudentLastAbsence,
}: ScannerAttendanceViewProps) {
  const [mode, setMode] = useState<'reconcile' | 'direct_absence' | 'rollcall'>('reconcile');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [autoRecordOnScan, setAutoRecordOnScan] = useState(true);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [matchedStudent, setMatchedStudent] = useState<Student | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [date, setDate] = useState(getTodayDateString());
  const [session, setSession] = useState<AbsenceSession>('morning');
  const [type, setType] = useState<AbsenceType>('absence');
  const [status, setStatus] = useState<AbsenceStatus>('unjustified');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    message: string;
    student?: Student;
    studentId?: string;
  } | null>(null);

  // Reconciliation scope & sub-tabs
  const [scopeLevel, setScopeLevel] = useState<'all' | MiddleLevel>('all');
  const [scopeClass, setScopeClass] = useState<string>('all');
  const [reconcileTab, setReconcileTab] = useState<'missing' | 'present' | 'followup'>('missing');
  const [reconcileSearch, setReconcileSearch] = useState('');
  const { voiceSearchTarget, clearVoiceSearchTarget } = useVoice();

  useEffect(() => {
    if (!voiceSearchTarget || voiceSearchTarget.tab !== 'scanner') return;
    setBarcodeInput(voiceSearchTarget.query);
    setReconcileSearch(voiceSearchTarget.query);
    clearVoiceSearchTarget(voiceSearchTarget.id);
  }, [voiceSearchTarget, clearVoiceSearchTarget]);
  const [reconcileSort, setReconcileSort] = useState<AlphaSortDirection>('default');
  const [rollcallSort, setRollcallSort] = useState<AlphaSortDirection>('default');
  const [rollcallColState, setRollcallColState] = useState<TableColumnState>(
    EMPTY_TABLE_COLUMN_STATE,
  );
  const [followupColState, setFollowupColState] = useState<TableColumnState>(
    EMPTY_TABLE_COLUMN_STATE,
  );
  const [reconcileColState, setReconcileColState] = useState<TableColumnState>(
    EMPTY_TABLE_COLUMN_STATE,
  );
  const [reconcilePage, setReconcilePage] = useState(1);
  const [confirmAutoAbsent, setConfirmAutoAbsent] = useState(false);
  const [batchProgressText, setBatchProgressText] = useState<string | null>(null);
  const [justifyingId, setJustifyingId] = useState<string | null>(null);
  const [justifyDraft, setJustifyDraft] = useState('');

  useEffect(() => {
    if (autoOpenCamera) {
      setMode('reconcile');
      setCameraOpen(true);
      onClearAutoOpenCamera?.();
    }
  }, [autoOpenCamera, onClearAutoOpenCamera]);

  // Class roll call state
  const availableClasses = useMemo(() => {
    const order: Record<string, number> = { '1AM': 1, '2AM': 2, '3AM': 3, '4AM': 4 };
    const map = new Map<string, { className: string; level: string; sec: number }>();
    for (const s of students) {
      if (!map.has(s.className)) {
        map.set(s.className, {
          className: s.className,
          level: s.level,
          sec: Number.parseInt(s.sectionNumber || '0', 10) || 0,
        });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => (order[a.level] || 9) - (order[b.level] || 9) || a.sec - b.sec)
      .map((x) => x.className);
  }, [students]);

  const scopeClassOptions = useMemo(() => {
    const relevant =
      scopeLevel === 'all' ? students : students.filter((s) => s.level === scopeLevel);
    const order: Record<string, number> = { '1AM': 1, '2AM': 2, '3AM': 3, '4AM': 4 };
    const map = new Map<string, { className: string; level: string; sec: number }>();
    for (const s of relevant) {
      if (!map.has(s.className)) {
        map.set(s.className, {
          className: s.className,
          level: s.level,
          sec: Number.parseInt(s.sectionNumber || '0', 10) || 0,
        });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => (order[a.level] || 9) - (order[b.level] || 9) || a.sec - b.sec)
      .map((x) => x.className);
  }, [students, scopeLevel]);

  const [selectedClass, setSelectedClass] = useState<string>('');
  const activeClass = selectedClass || availableClasses[0] || '';
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});

  const scannerRef = useRef<HTMLInputElement | null>(null);

  const studentById = useMemo(() => {
    const map = new Map<string, Student>();
    students.forEach((s) => map.set(s.id, s));
    return map;
  }, [students]);

  // Reconciliation data for selected (date, session, scope)
  const targetStudents = useMemo(() => {
    return students.filter((s) => {
      if (scopeLevel !== 'all' && s.level !== scopeLevel) return false;
      if (scopeClass !== 'all' && s.className !== scopeClass) return false;
      return true;
    });
  }, [students, scopeLevel, scopeClass]);

  const sessionCheckinsMap = useMemo(() => {
    const map = new Map<string, AttendanceCheckin>();
    for (const c of checkins) {
      if (c.date === date && c.session === session) {
        map.set(c.studentId, c);
      }
    }
    return map;
  }, [checkins, date, session]);

  const sessionAbsencesByStudent = useMemo(() => {
    const map = new Map<string, AbsenceRecord>();
    for (const a of absences) {
      if (a.date === date && a.session === session) {
        map.set(a.studentId, a);
      }
    }
    return map;
  }, [absences, date, session]);

  const presentStudents = useMemo(
    () => targetStudents.filter((s) => sessionCheckinsMap.has(s.id)),
    [targetStudents, sessionCheckinsMap],
  );

  const missingStudents = useMemo(
    () => targetStudents.filter((s) => !sessionCheckinsMap.has(s.id)),
    [targetStudents, sessionCheckinsMap],
  );

  const pendingMissingNotYetMarkedAbsent = useMemo(
    () => missingStudents.filter((s) => !sessionAbsencesByStudent.has(s.id)),
    [missingStudents, sessionAbsencesByStudent],
  );

  const baseFollowupAbsences = useMemo(() => {
    const targetIdSet = new Set(targetStudents.map((s) => s.id));
    const list = absences.filter(
      (a) => a.date === date && a.session === session && targetIdSet.has(a.studentId),
    );
    return applyAlphaSort(list, reconcileSort, (a) => a.studentName);
  }, [absences, targetStudents, date, session, reconcileSort]);

  const followupColumns = useMemo<TableColumnDef<AbsenceRecord>[]>(
    () => [
      {
        id: 'studentName',
        label: 'التلميذ والقسم',
        kind: 'text',
        getValue: (a) => a.studentName,
        getFilterLabel: (a) => a.className,
      },
      {
        id: 'parentName',
        label: 'ولي الأمر والهاتف',
        kind: 'text',
        getValue: (a) => a.parentName,
        getColorTone: (a) =>
          studentById.get(a.studentId)?.parentPhone || a.parentPhone ? 'green' : 'amber',
        colorLabels: { green: 'أخضر (هاتف مسجل)', amber: 'برتقالي (بدون هاتف)' },
      },
      {
        id: 'status',
        label: 'المتابعة والتبرير',
        kind: 'color_status',
        getValue: (a) => STATUS_LABELS[a.status],
        getColorTone: (a) => (a.status === 'justified' ? 'green' : 'red'),
        colorLabels: { green: 'أخضر (مبرر)', red: 'أحمر (غير مبرر)' },
      },
      {
        id: 'notified',
        label: 'حالة الإشعار',
        kind: 'color_status',
        getValue: (a) => (a.notified ? 'تم الإشعار' : 'بانتظار الإشعار'),
        getColorTone: (a) => (a.notified ? 'green' : 'amber'),
        colorLabels: { green: 'أخضر (تم الإشعار)', amber: 'برتقالي (بانتظار الإشعار)' },
      },
    ],
    [studentById],
  );

  const scopeFollowupAbsences = useMemo(
    () => applyTableColumnControls(baseFollowupAbsences, followupColumns, followupColState),
    [baseFollowupAbsences, followupColumns, followupColState],
  );

  const attendancePct =
    targetStudents.length > 0
      ? Math.round((presentStudents.length / targetStudents.length) * 100)
      : 0;

  const searchSuggestions = useMemo(() => {
    const q = barcodeInput.trim().toLowerCase();
    if (!q || matchedStudent?.barcode.toLowerCase() === q) return [];
    return students
      .filter(
        (s) =>
          s.barcode.toLowerCase().includes(q) ||
          s.nationalId.toLowerCase().includes(q) ||
          s.enrollmentNumber.toLowerCase().includes(q) ||
          s.fullName.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [barcodeInput, students, matchedStudent]);

  const findStudentByCodeOrName = (rawText: string): Student | null => {
    const queryText = rawText.trim();
    if (!queryText) return null;
    const normalized = normalizeBarcode(queryText);
    const stripped = queryText.replace(/^STU[_-]?/i, '').trim();
    const strippedUpper = stripped.toUpperCase();

    const exact = students.find(
      (s) =>
        s.barcode.toUpperCase() === normalized ||
        s.barcode.toUpperCase() === strippedUpper ||
        s.nationalId.toUpperCase() === normalized ||
        s.nationalId.toUpperCase() === strippedUpper ||
        s.barcode.toLowerCase() === queryText.toLowerCase(),
    );
    if (exact) return exact;

    const byEnrollment = students.filter(
      (s) =>
        s.enrollmentNumber &&
        (s.enrollmentNumber === queryText || s.enrollmentNumber.toUpperCase() === strippedUpper),
    );
    if (byEnrollment.length === 1) return byEnrollment[0];

    const byName = students.filter((s) =>
      s.fullName.toLowerCase().includes(queryText.toLowerCase()),
    );
    if (byName.length === 1) return byName[0];

    return null;
  };

  const handleMarkPresent = async (stu: Student) => {
    setSubmitting(true);
    setScanError(null);
    try {
      const res = await recordPresentCheckin(uid, stu, { date, session });
      setMatchedStudent(stu);
      setFeedbackBanner({
        message: res.alreadyCheckedIn
          ? `تم مسح التلميذ(ة) ${stu.fullName} (${stu.className}) مسبقاً كحاضر في هذه الفترة.`
          : `تم تسجيل حضور التلميذ(ة): ${stu.fullName} (${stu.className}) بالماسح.`,
        student: stu,
      });
      setBarcodeInput('');
      scannerRef.current?.focus();
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'تعذر تسجيل الحضور.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUndoPresent = async (stu: Student) => {
    setSubmitting(true);
    setScanError(null);
    try {
      await removePresentCheckin(date, session, stu.id);
      setFeedbackBanner({
        message: `تم إلغاء تسجيل حضور ${stu.fullName} (${stu.className}).`,
      });
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'تعذر إلغاء الحضور.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBarcodeLookup = async (rawCode?: string) => {
    const queryText = (rawCode ?? barcodeInput).trim();
    setScanError(null);
    setFeedbackBanner(null);
    if (!queryText) return;

    const found = findStudentByCodeOrName(queryText);
    if (!found) {
      setMatchedStudent(null);
      setScanError(`لم يتم العثور على تلميذ مطابق للرمز أو الاسم: "${queryText}"`);
      return;
    }

    setMatchedStudent(found);

    if (mode === 'reconcile') {
      await handleMarkPresent(found);
    } else if (mode === 'direct_absence' && autoRecordOnScan && rawCode) {
      setSubmitting(true);
      try {
        await recordAbsence(uid, found, { date, session, type, status, reason });
        setFeedbackBanner({
          message: `تم تسجيل ${TYPE_LABELS[type]} تلقائياً للتلميذ(ة): ${found.fullName} (${found.className})`,
          student: found,
          studentId: found.id,
        });
      } catch (err) {
        setScanError(err instanceof Error ? err.message : 'تعذر التسجيل التلقائي.');
      } finally {
        setSubmitting(false);
      }
    }
  };

  const handleCameraDetected = async (scannedCode: string) => {
    setBarcodeInput(scannedCode);
    const found = findStudentByCodeOrName(scannedCode);
    if (!found) {
      setMatchedStudent(null);
      setScanError(`الكود الممسوح غير مسجل في القائمة: "${scannedCode}"`);
      return;
    }

    setMatchedStudent(found);

    if (mode === 'reconcile') {
      await handleMarkPresent(found);
      if (!autoRecordOnScan) {
        setCameraOpen(false);
      }
    } else {
      if (autoRecordOnScan) {
        setSubmitting(true);
        try {
          await recordAbsence(uid, found, { date, session, type, status, reason });
          setFeedbackBanner({
            message: `تم تسجيل ${TYPE_LABELS[type]} تلقائياً للتلميذ(ة): ${found.fullName} (${found.className})`,
            student: found,
            studentId: found.id,
          });
        } catch (err) {
          setScanError(err instanceof Error ? err.message : 'تعذر التسجيل التلقائي.');
        } finally {
          setSubmitting(false);
        }
      } else {
        setCameraOpen(false);
      }
    }
  };

  const handleRecordSingleAbsence = async (targetStu: Student) => {
    setSubmitting(true);
    setScanError(null);
    try {
      await recordAbsence(uid, targetStu, {
        date,
        session,
        type,
        status,
        reason,
      });
      setFeedbackBanner({
        message: `تم تسجيل ${TYPE_LABELS[type]} للتلميذ(ة) ${targetStu.fullName} (${targetStu.className}) بنجاح.`,
        student: targetStu,
        studentId: targetStu.id,
      });
      if (mode === 'direct_absence') {
        setBarcodeInput('');
        setReason('');
        setMatchedStudent(null);
        scannerRef.current?.focus();
      }
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'تعذر تسجيل الغياب.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCommitMissingAsAbsent = async () => {
    if (pendingMissingNotYetMarkedAbsent.length === 0) return;
    setSubmitting(true);
    setScanError(null);
    setConfirmAutoAbsent(false);
    setBatchProgressText(
      `جاري تسجيل ${pendingMissingNotYetMarkedAbsent.length} تلميذ غائب ومزامنتهم للمتابعة...`,
    );
    try {
      const count = await recordBatchAbsences(
        uid,
        pendingMissingNotYetMarkedAbsent,
        {
          date,
          session,
          type: 'absence',
          status: 'unjustified',
          reason: 'غياب مسجل آلياً بعد مقارنة قائمة الحضور بالماسح',
        },
        (done, total) => {
          setBatchProgressText(`تم تسجيل ${done} من أصل ${total} تلميذ غائب...`);
        },
      );
      setBatchProgressText(null);
      setFeedbackBanner({
        message: `تم اعتماد وتسجيل (${count}) تلميذ غير ممسوح كغائبين في قائمة المتابعة بنجاح.`,
      });
      setReconcileTab('followup');
      setReconcilePage(1);
    } catch (err) {
      setBatchProgressText(null);
      setScanError(err instanceof Error ? err.message : 'تعذر تسجيل الغائبين تلقائياً.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleJustifyAbsence = async (absence: AbsenceRecord) => {
    setSubmitting(true);
    try {
      await updateAbsenceStatus(absence.id, 'justified', justifyDraft);
      setJustifyingId(null);
      setJustifyDraft('');
    } finally {
      setSubmitting(false);
    }
  };

  const baseReconcileStudents = useMemo(() => {
    const base = reconcileTab === 'present' ? presentStudents : missingStudents;
    const q = reconcileSearch.trim().toLowerCase();
    const matched = !q
      ? base
      : base.filter(
          (s) =>
            s.fullName.toLowerCase().includes(q) ||
            s.className.toLowerCase().includes(q) ||
            s.nationalId.toLowerCase().includes(q) ||
            s.enrollmentNumber.toLowerCase().includes(q) ||
            s.parentPhone.includes(q),
        );
    return applyAlphaSort(matched, reconcileSort, (s) => s.fullName);
  }, [reconcileTab, presentStudents, missingStudents, reconcileSearch, reconcileSort]);

  const reconcileColumns = useMemo<TableColumnDef<Student>[]>(
    () => [
      {
        id: 'fullName',
        label: 'التلميذ والقسم',
        kind: 'text',
        getValue: (s) => s.fullName,
        getFilterLabel: (s) => s.className,
      },
      {
        id: 'nationalId',
        label: 'رقم التعريف / القيد',
        kind: 'text',
        getValue: (s) => s.nationalId,
      },
      {
        id: 'parentPhone',
        label: 'ولي الأمر والهاتف',
        kind: 'text',
        getValue: (s) => s.parentPhone || s.parentName,
        getColorTone: (s) => (s.parentPhone ? 'green' : 'amber'),
        colorLabels: { green: 'أخضر (هاتف مسجل)', amber: 'برتقالي (بدون هاتف)' },
      },
      {
        id: 'currentStatus',
        label: 'الحالة الحالية',
        kind: 'color_status',
        getValue: (s) => {
          const c = sessionCheckinsMap.get(s.id);
          if (c) {
            const methodLbl = c.method ? CHECKIN_METHOD_LABELS[c.method] : 'ممسوح';
            return `حاضر (${methodLbl})`;
          }
          const absRecord = sessionAbsencesByStudent.get(s.id);
          if (absRecord) return `مسجل غائب (${STATUS_LABELS[absRecord.status]})`;
          return 'غير ممسوح بعد';
        },
        getColorTone: (s) =>
          sessionCheckinsMap.has(s.id)
            ? 'green'
            : sessionAbsencesByStudent.has(s.id)
              ? 'red'
              : 'amber',
        colorLabels: {
          green: 'أخضر (حاضر)',
          red: 'أحمر (مسجل غائب)',
          amber: 'برتقالي (غير ممسوح بعد)',
        },
      },
    ],
    [sessionCheckinsMap, sessionAbsencesByStudent],
  );

  const filteredReconcileStudents = useMemo(
    () => applyTableColumnControls(baseReconcileStudents, reconcileColumns, reconcileColState),
    [baseReconcileStudents, reconcileColumns, reconcileColState],
  );

  const totalReconcilePages = Math.max(
    1,
    Math.ceil(filteredReconcileStudents.length / RECONCILE_PAGE_SIZE),
  );
  const safeReconcilePage = Math.min(reconcilePage, totalReconcilePages);
  const paginatedReconcileStudents = useMemo(() => {
    const start = (safeReconcilePage - 1) * RECONCILE_PAGE_SIZE;
    return filteredReconcileStudents.slice(start, start + RECONCILE_PAGE_SIZE);
  }, [filteredReconcileStudents, safeReconcilePage]);

  const baseClassStudents = useMemo(
    () =>
      applyAlphaSort(
        students.filter((s) => s.className === activeClass),
        rollcallSort,
        (s) => s.fullName,
      ),
    [students, activeClass, rollcallSort],
  );

  const rollcallColumns = useMemo<TableColumnDef<Student>[]>(
    () => [
      {
        id: 'selected',
        label: 'تحديد',
        kind: 'color_status',
        getValue: (s) => (selectedIds[s.id] ? 'محدد' : 'غير محدد'),
        getColorTone: (s) => (selectedIds[s.id] ? 'blue' : 'slate'),
        colorLabels: { blue: 'أزرق (محدد)', slate: 'رمادي (غير محدد)' },
      },
      {
        id: 'fullName',
        label: 'التلميذ',
        kind: 'text',
        getValue: (s) => s.fullName,
      },
      {
        id: 'barcode',
        label: 'الكود بار',
        kind: 'text',
        getValue: (s) => s.barcode,
      },
      {
        id: 'parentPhone',
        label: 'ولي الأمر والهاتف',
        kind: 'text',
        getValue: (s) => s.parentPhone || s.parentName,
        getColorTone: (s) => (s.parentPhone ? 'green' : 'amber'),
        colorLabels: { green: 'أخضر (مسجل)', amber: 'برتقالي (بدون هاتف)' },
      },
      {
        id: 'absenceCount',
        label: 'الغيابات',
        kind: 'number',
        getValue: (s) => s.absenceCount,
        getColorTone: (s) =>
          s.absenceCount >= 3 ? 'red' : s.absenceCount >= 1 ? 'amber' : 'green',
        colorLabels: {
          green: 'أخضر (0 غياب)',
          amber: 'برتقالي (1–2 غياب)',
          red: 'أحمر (3+ غيابات)',
        },
      },
    ],
    [selectedIds],
  );

  const classStudents = useMemo(
    () => applyTableColumnControls(baseClassStudents, rollcallColumns, rollcallColState),
    [baseClassStudents, rollcallColumns, rollcallColState],
  );

  const selectedList = useMemo(
    () => baseClassStudents.filter((s) => selectedIds[s.id]),
    [baseClassStudents, selectedIds],
  );

  const handleBatchSubmit = async () => {
    if (selectedList.length === 0) return;
    setSubmitting(true);
    setScanError(null);
    try {
      const count = await recordBatchAbsences(uid, selectedList, {
        date,
        session,
        type,
        status,
        reason,
      });
      setFeedbackBanner({
        message: `تم تسجيل ${TYPE_LABELS[type]} لعدد (${count}) تلاميذ من قسم ${activeClass}.`,
      });
      setSelectedIds({});
      setReason('');
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'تعذر التسجيل الجماعي.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Mode Switcher & Session Context */}
      <section className="bg-white/95 border border-teal-200/80 card-sculpted p-5 shadow-sm shadow-teal-900/5">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 pb-5 border-b border-teal-100">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-teal-50/80 border border-teal-200/70 rounded-2xl w-fit">
            <button
              type="button"
              onClick={() => {
                setMode('reconcile');
                setScanError(null);
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl transition-all whitespace-nowrap min-h-[40px] ${
                mode === 'reconcile'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-teal-900/75 hover:text-teal-950'
              }`}
            >
              <ClipboardCheck className={`w-4 h-4 ${mode === 'reconcile' ? 'text-white' : 'text-teal-700'}`} />
              <span>تسجيل الحضور ومقارنة القائمة</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('direct_absence');
                setScanError(null);
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl transition-all whitespace-nowrap min-h-[40px] ${
                mode === 'direct_absence'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-teal-900/75 hover:text-teal-950'
              }`}
            >
              <QrCode className={`w-4 h-4 ${mode === 'direct_absence' ? 'text-white' : 'text-teal-700'}`} />
              <span>تسجيل غياب مباشر بالماسح</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('rollcall');
                setCameraOpen(false);
                setScanError(null);
              }}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl transition-all whitespace-nowrap min-h-[40px] ${
                mode === 'rollcall'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-teal-900/75 hover:text-teal-950'
              }`}
            >
              <Users className={`w-4 h-4 ${mode === 'rollcall' ? 'text-white' : 'text-teal-700'}`} />
              <span>تفقد قسم يدوي</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-2">
              <span className="text-teal-800/80 font-medium">التاريخ:</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="px-2.5 py-2 border field-aqua text-teal-950 font-mono tabular-nums"
              />
            </label>

            <label className="flex items-center gap-2">
              <span className="text-teal-800/80 font-medium">الفترة:</span>
              <select
                value={session}
                onChange={(e) => setSession(e.target.value as AbsenceSession)}
                className="px-2.5 py-2 border field-aqua text-teal-950"
              >
                {Object.entries(SESSION_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>

            {mode !== 'reconcile' && (
              <>
                <label className="flex items-center gap-2">
                  <span className="text-teal-800/80 font-medium">النوع:</span>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as AbsenceType)}
                    className="px-2.5 py-2 border field-aqua text-teal-950"
                  >
                    {Object.entries(TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex items-center gap-2">
                  <span className="text-teal-800/80 font-medium">الحالة:</span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as AbsenceStatus)}
                    className="px-2.5 py-2 border field-aqua text-teal-950"
                  >
                    {Object.entries(STATUS_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
          </div>
        </div>

        {feedbackBanner && (
          <div className="mt-4 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 text-xs font-medium text-emerald-900">
              {feedbackBanner.student ? (
                <StudentAvatar
                  name={feedbackBanner.student.fullName}
                  photoUrl={feedbackBanner.student.photoUrl}
                  gender={feedbackBanner.student.gender}
                  size="sm"
                />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              )}
              <span>{feedbackBanner.message}</span>
            </div>
            {feedbackBanner.studentId && (
              <button
                type="button"
                onClick={() => onNotifyStudentLastAbsence(feedbackBanner.studentId!)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-emerald-300 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 transition-colors"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>إرسال أو طباعة إشعار الولي</span>
              </button>
            )}
          </div>
        )}

        {batchProgressText && (
          <div className="mt-4 p-3 rounded-2xl bg-cyan-50 border border-cyan-200 text-xs text-cyan-900 font-medium">
            {batchProgressText}
          </div>
        )}

        {scanError && (
          <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
            {scanError}
          </div>
        )}

        {/* Mode 1 & 2 Scanner Zone */}
        {mode !== 'rollcall' ? (
          <div className="mt-5 space-y-5">
            {cameraOpen && (
              <CameraBarcodeScanner
                onDetected={handleCameraDetected}
                onClose={() => setCameraOpen(false)}
                continuous={autoRecordOnScan}
                lastScanMessage={feedbackBanner?.message || null}
              />
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 space-y-4">
                <div>
                  <label className="block text-sm font-bold text-slate-900 mb-1">
                    {mode === 'reconcile'
                      ? 'مسح كود بار دفتر المراسلة لتسجيل الحضور'
                      : 'مسح كود بار دفتر المراسلة لتسجيل الغياب أو التأخر'}
                  </label>
                  <p className="text-xs text-slate-500 mb-3">
                    {mode === 'reconcile'
                      ? 'وجّه كاميرا الهاتف أو القارئ نحو ملصق دفتر المراسلة عند الدخول لتسجيل التلميذ كحاضر؛ ويُدرج غير الممسوحين تلقائياً في قائمة المتابعة.'
                      : 'افتح كاميرا الهاتف لمسح الملصق وتسجيل الغياب مباشرة أو ابحث بالاسم ورقم التعريف.'}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 mb-4">
                    <button
                      type="button"
                      onClick={() => setCameraOpen((prev) => !prev)}
                      className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl rounded-tr-2xl text-xs font-semibold transition-all min-h-[44px] whitespace-nowrap shadow-sm ${
                        cameraOpen
                          ? 'bg-slate-900 text-white hover:bg-slate-800'
                          : 'bg-gradient-to-l from-teal-700 to-emerald-600 text-white hover:from-teal-800 hover:to-emerald-700'
                      }`}
                    >
                      <Camera className="w-4 h-4" />
                      <span>
                        {cameraOpen ? 'إيقاف كاميرا الهاتف' : 'فتح كاميرا الهاتف للمسح'}
                      </span>
                    </button>

                    <label className="inline-flex items-center gap-2 text-xs text-teal-900 cursor-pointer select-none min-h-[44px]">
                      <input
                        type="checkbox"
                        checked={autoRecordOnScan}
                        onChange={(e) => setAutoRecordOnScan(e.target.checked)}
                        className="w-4 h-4 rounded border-teal-300 text-teal-700 focus:ring-teal-600"
                      />
                      <span>
                        {mode === 'reconcile'
                          ? 'مسح متواصل سريع دون إغلاق الكاميرا'
                          : 'تسجيل الغياب تلقائياً عند المسح'}
                      </span>
                    </label>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleBarcodeLookup();
                    }}
                    className="flex gap-2"
                  >
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        ref={scannerRef}
                        type="text"
                        value={barcodeInput}
                        onChange={(e) => {
                          setBarcodeInput(e.target.value);
                          setScanError(null);
                        }}
                        placeholder={
                          mode === 'reconcile'
                            ? 'امسح الكود بار أو اكتب رقم التعريف / اسم التلميذ لتسجيل حضوره...'
                            : 'أدخل الكود بار / رقم التعريف / اسم التلميذ...'
                        }
                        className="w-full pr-9 pl-10 py-2.5 text-sm border field-aqua text-teal-950 min-h-[44px]"
                      />
                      <VoiceSearchButton
                        size="md"
                        onTranscript={(txt) => {
                          setBarcodeInput(txt);
                          setScanError(null);
                        }}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-2.5 rounded-xl rounded-tr-2xl bg-teal-950 text-white text-xs font-semibold hover:bg-teal-900 transition-colors whitespace-nowrap min-h-[44px] disabled:opacity-50"
                    >
                      {mode === 'reconcile' ? 'تسجيل حضور' : 'بحث'}
                    </button>
                  </form>

                  {searchSuggestions.length > 0 && (
                    <div className="mt-2 border border-teal-200 rounded-2xl divide-y divide-teal-100 bg-white overflow-hidden shadow-sm">
                      {searchSuggestions.map((stu) => {
                        const isPresentAlready = sessionCheckinsMap.has(stu.id);
                        return (
                          <button
                            key={stu.id}
                            type="button"
                            onClick={() => {
                              if (mode === 'reconcile') {
                                void handleMarkPresent(stu);
                              } else {
                                setMatchedStudent(stu);
                                setBarcodeInput(stu.barcode);
                                setScanError(null);
                              }
                            }}
                            className="w-full px-3.5 py-2.5 text-right flex items-center justify-between gap-3 hover:bg-teal-50/60 transition-colors text-xs"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <StudentAvatar
                                name={stu.fullName}
                                photoUrl={stu.photoUrl}
                                gender={stu.gender}
                                size="xs"
                              />
                              <div className="truncate">
                                <span className="font-semibold text-slate-900">{stu.fullName}</span>
                                <span className="mx-1.5 text-slate-400">·</span>
                                <span className="text-slate-600">{stu.className}</span>
                                {mode === 'reconcile' && isPresentAlready && (
                                  <>
                                    <span className="mx-1.5 text-slate-400">·</span>
                                    <span className="text-emerald-700 font-semibold">حاضر</span>
                                  </>
                                )}
                              </div>
                            </div>
                            <span className="font-mono text-slate-500 shrink-0" dir="ltr">
                              {stu.barcode}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {mode === 'direct_absence' && (
                  <div>
                    <label className="block text-xs font-medium text-teal-900 mb-1.5">
                      ملاحظة أو سبب التبرير (اختياري)
                    </label>
                    <input
                      type="text"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      maxLength={300}
                      placeholder="مثال: لم يحضر الحصة الأولى · تأخر عن موعد الدخول..."
                      className="w-full px-3 py-2.5 text-xs border field-aqua text-teal-950"
                    />
                  </div>
                )}
              </div>

              {/* Scanned Student Spotlight Card */}
              <div className="lg:col-span-5">
                {matchedStudent ? (
                  <div className="border border-teal-200/90 card-sculpted p-5 bg-gradient-to-bl from-teal-50/85 via-white to-cyan-50/60 space-y-4 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3.5 min-w-0">
                        <StudentAvatar
                          name={matchedStudent.fullName}
                          photoUrl={matchedStudent.photoUrl}
                          gender={matchedStudent.gender}
                          size="lg"
                        />
                        <div className="min-w-0">
                          <div className="text-xs text-teal-700 font-medium mb-0.5">
                            {mode === 'reconcile' ? 'آخر تلميذ تم مسحه' : 'بطاقة التلميذ المطابقة'}
                          </div>
                          <h3 className="text-base font-bold text-slate-900 truncate">
                            {matchedStudent.fullName}
                          </h3>
                          <div className="text-xs text-slate-600 mt-0.5">
                            <span>{matchedStudent.className}</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>قيد: {matchedStudent.enrollmentNumber || '—'}</span>
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5">
                            <span>الولي: {matchedStudent.parentName}</span>
                            {matchedStudent.parentPhone && (
                              <>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums" dir="ltr">
                                  {matchedStudent.parentPhone}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="bg-white border border-teal-200 rounded-xl px-2 py-1 shrink-0">
                        <BarcodeSvg value={matchedStudent.barcode} height={28} width={1.0} fontSize={9} />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="bg-white/90 border border-teal-200/80 rounded-2xl p-3">
                        <div className="text-teal-700 mb-0.5">الغيابات التراكمية</div>
                        <div className="text-base font-bold text-slate-900 tabular-nums">
                          {matchedStudent.absenceCount}
                        </div>
                      </div>
                      <div className="bg-white/90 border border-cyan-200/80 rounded-2xl p-3">
                        <div className="text-cyan-700 mb-0.5">حالة الفترة الحالية</div>
                        <div className="text-xs font-bold mt-1">
                          {sessionCheckinsMap.has(matchedStudent.id) ? (
                            <span className="text-emerald-700">حاضر (ممسوح)</span>
                          ) : sessionAbsencesByStudent.has(matchedStudent.id) ? (
                            <span className="text-red-700">مسجل غائب</span>
                          ) : (
                            <span className="text-slate-600">غير مسجل بعد</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {mode === 'direct_absence' ? (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleRecordSingleAbsence(matchedStudent)}
                        className="w-full py-3 px-4 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-sm font-semibold hover:from-teal-800 hover:to-emerald-700 transition-all disabled:opacity-60 min-h-[44px] shadow-sm"
                      >
                        {submitting
                          ? 'جاري الحفظ...'
                          : `تأكيد تسجيل ${TYPE_LABELS[type]} (${SESSION_LABELS[session]})`}
                      </button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleMarkPresent(matchedStudent)}
                          className="flex-1 py-2.5 px-3 rounded-xl rounded-tr-2xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors disabled:opacity-60"
                        >
                          تأكيد الحضور
                        </button>
                        {sessionCheckinsMap.has(matchedStudent.id) && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleUndoPresent(matchedStudent)}
                            className="py-2.5 px-3 rounded-xl border border-teal-200 bg-white text-teal-900 text-xs font-semibold hover:bg-teal-50"
                          >
                            إلغاء المسح
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="border border-dashed border-teal-300 card-sculpted p-8 text-center text-teal-700 bg-teal-50/40">
                    <QrCode className="w-8 h-8 mx-auto mb-2 text-teal-500" />
                    <p className="text-sm font-semibold text-teal-950 mb-1">
                      {mode === 'reconcile'
                        ? 'في انتظار مسح كود بار التلميذ لتسجيل حضوره'
                        : 'في انتظار مسح كود بار دفتر المراسلة'}
                    </p>
                    <p className="text-xs text-teal-700/80">
                      تظهر صورة التلميذ وبيانات ولي الأمر فور قراءة الكود بار.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* Mode 3: Manual Class Roll Call */
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-teal-900">اختر القسم:</span>
                {availableClasses.map((cls) => (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => {
                      setSelectedClass(cls);
                      setSelectedIds({});
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all min-h-[38px] ${
                      activeClass === cls
                        ? 'bg-gradient-to-l from-teal-700 to-emerald-600 text-white border-teal-700 shadow-sm'
                        : 'bg-white text-teal-900 border-teal-200 hover:bg-teal-50'
                    }`}
                  >
                    {cls}
                  </button>
                ))}
              </div>

              {selectedList.length > 0 && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleBatchSubmit}
                  className="px-4 py-2.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700 transition-all disabled:opacity-60 whitespace-nowrap min-h-[40px] shadow-sm"
                >
                  {submitting
                    ? 'جاري التسجيل...'
                    : `تسجيل ${TYPE_LABELS[type]} للمحددين (${selectedList.length})`}
                </button>
              )}
            </div>

            {baseClassStudents.length > 0 && (
              <div className="border border-teal-200/80 card-sculpted overflow-hidden">
                <div className="px-4 py-2.5 bg-teal-50/70 border-b border-teal-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-teal-950 tabular-nums">
                    قائمة قسم {activeClass} ({classStudents.length} تلميذ)
                  </span>
                  <TableSortSelect value={rollcallSort} onChange={setRollcallSort} />
                </div>
                <TableActiveControlsBar
                  columns={rollcallColumns}
                  state={rollcallColState}
                  onResetAll={() => setRollcallColState(EMPTY_TABLE_COLUMN_STATE)}
                />
                {classStudents.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    لا توجد نتائج مطابقة لفلاتر الأعمدة المحددة في هذا القسم.
                  </div>
                ) : (
                  <table className="w-full text-right border-collapse">
                    <thead>
                      <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 text-xs font-semibold text-teal-950">
                        <ColumnTh
                          column={rollcallColumns[0]}
                          allRows={baseClassStudents}
                          state={rollcallColState}
                          onChangeState={setRollcallColState}
                          className="py-2.5 px-4 w-20"
                        />
                        <ColumnTh
                          column={rollcallColumns[1]}
                          allRows={baseClassStudents}
                          state={rollcallColState}
                          onChangeState={setRollcallColState}
                          className="py-2.5 px-4"
                        />
                        <ColumnTh
                          column={rollcallColumns[2]}
                          allRows={baseClassStudents}
                          state={rollcallColState}
                          onChangeState={setRollcallColState}
                          className="py-2.5 px-4"
                        />
                        <ColumnTh
                          column={rollcallColumns[3]}
                          allRows={baseClassStudents}
                          state={rollcallColState}
                          onChangeState={setRollcallColState}
                          className="py-2.5 px-4"
                        />
                        <ColumnTh
                          column={rollcallColumns[4]}
                          allRows={baseClassStudents}
                          state={rollcallColState}
                          onChangeState={setRollcallColState}
                          className="py-2.5 px-4"
                        />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {classStudents.map((stu) => {
                        const checked = Boolean(selectedIds[stu.id]);
                        return (
                          <tr
                            key={stu.id}
                            onClick={() =>
                              setSelectedIds((prev) => ({ ...prev, [stu.id]: !prev[stu.id] }))
                            }
                            className={`cursor-pointer transition-colors ${
                              checked ? 'bg-teal-50/80' : 'hover:bg-teal-50/40'
                            }`}
                          >
                            <td className="py-2.5 px-4">
                              <span
                                className={`w-5 h-5 rounded-md border inline-flex items-center justify-center ${
                                  checked
                                    ? 'bg-teal-700 border-teal-700 text-white'
                                    : 'bg-white border-teal-300'
                                }`}
                              >
                                {checked && <Check className="w-3.5 h-3.5" />}
                              </span>
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="flex items-center gap-2.5">
                                <StudentAvatar
                                  name={stu.fullName}
                                  photoUrl={stu.photoUrl}
                                  gender={stu.gender}
                                  size="xs"
                                />
                                <span className="font-semibold text-slate-900">{stu.fullName}</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-4 font-mono text-slate-600 tabular-nums" dir="ltr">
                              {stu.barcode}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600">
                              {stu.parentName}
                              {stu.parentPhone && (
                                <>
                                  {' · '}
                                  <span className="font-mono tabular-nums" dir="ltr">
                                    {stu.parentPhone}
                                  </span>
                                </>
                              )}
                            </td>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">
                              {stu.absenceCount}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Reconciliation & Missing Students Comparison Section (Active in 'reconcile' mode) */}
      {mode === 'reconcile' && (
        <section className="bg-white/95 border border-teal-200/80 card-sculpted overflow-hidden shadow-sm shadow-teal-900/5">
          <div className="p-5 border-b border-teal-100 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-teal-950">
                  مقارنة الحضور الممسوح مع القائمة الكلية للتلاميذ
                </h2>
                <p className="text-xs text-teal-700/80 mt-0.5">
                  تاريخ {date} · {SESSION_LABELS[session]} · يقارن الماسح تلقائياً مع القائمة الكلية لتحديد المتغيبين ومتابعتهم
                </p>
              </div>

              {/* Scope Selectors */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={scopeLevel}
                  onChange={(e) => {
                    setScopeLevel(e.target.value as 'all' | MiddleLevel);
                    setScopeClass('all');
                    setReconcilePage(1);
                    setConfirmAutoAbsent(false);
                  }}
                  className="px-3 py-2 border field-aqua text-teal-950 font-medium"
                  aria-label="نطاق السنة للمقارنة"
                >
                  <option value="all">كل المتوسطة ({students.length})</option>
                  {Object.entries(LEVEL_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>

                <select
                  value={scopeClass}
                  onChange={(e) => {
                    setScopeClass(e.target.value);
                    setReconcilePage(1);
                    setConfirmAutoAbsent(false);
                  }}
                  className="px-3 py-2 border field-aqua text-teal-950 font-medium"
                  aria-label="نطاق القسم للمقارنة"
                >
                  <option value="all">كل الأقسام ({scopeClassOptions.length})</option>
                  {scopeClassOptions.map((cls) => (
                    <option key={cls} value={cls}>
                      قسم {cls}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 3 Comparison Metrics + Attendance Ratio Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="p-4 card-sculpted bg-gradient-to-br from-cyan-50/95 via-white to-teal-50/60 border border-cyan-200/90 shadow-sm">
                <div className="text-xs font-medium text-cyan-800">إجمالي القائمة المستهدفة</div>
                <div className="text-2xl font-bold text-cyan-950 tabular-nums mt-1">
                  {targetStudents.length}
                </div>
                <div className="text-xs text-cyan-700 mt-0.5">
                  {scopeClass !== 'all'
                    ? `قسم ${scopeClass}`
                    : scopeLevel !== 'all'
                      ? LEVEL_LABELS[scopeLevel]
                      : 'كل تلاميذ المتوسطة'}
                </div>
              </div>

              <div className="p-4 card-sculpted bg-gradient-to-br from-emerald-50/95 via-white to-teal-50/60 border border-emerald-200/90 shadow-sm">
                <div className="text-xs font-medium text-emerald-800">الحاضرون بالماسح</div>
                <div className="text-2xl font-bold text-emerald-950 tabular-nums mt-1">
                  {presentStudents.length}
                </div>
                <div className="text-xs text-emerald-700 mt-0.5 tabular-nums">
                  نسبة الحضور: {attendancePct}%
                </div>
              </div>

              <div className="p-4 card-sculpted bg-gradient-to-br from-rose-50/95 via-white to-amber-50/50 border border-rose-200/90 shadow-sm">
                <div className="text-xs font-medium text-rose-800">غير الممسوحين (غائبون)</div>
                <div className="text-2xl font-bold text-rose-950 tabular-nums mt-1">
                  {missingStudents.length}
                </div>
                <div className="text-xs text-rose-700 mt-0.5 tabular-nums">
                  {pendingMissingNotYetMarkedAbsent.length} بانتظار الاعتماد كغائب ·{' '}
                  {baseFollowupAbsences.length} في المتابعة
                </div>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="w-full h-2.5 bg-teal-100/80 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-l from-teal-600 to-emerald-500 transition-all duration-300"
                style={{ width: `${attendancePct}%` }}
              />
            </div>

            {/* Sub-tabs + Auto-Absent CTA */}
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-teal-50/80 border border-teal-200/70 rounded-2xl w-fit">
                <button
                  type="button"
                  onClick={() => {
                    setReconcileTab('missing');
                    setReconcilePage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                    reconcileTab === 'missing'
                      ? 'bg-teal-700 text-white shadow-sm'
                      : 'text-teal-900/75 hover:text-teal-950'
                  }`}
                >
                  غير الممسوحين ({missingStudents.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReconcileTab('present');
                    setReconcilePage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                    reconcileTab === 'present'
                      ? 'bg-teal-700 text-white shadow-sm'
                      : 'text-teal-900/75 hover:text-teal-950'
                  }`}
                >
                  الحاضرون ({presentStudents.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReconcileTab('followup');
                    setReconcilePage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                    reconcileTab === 'followup'
                      ? 'bg-teal-700 text-white shadow-sm'
                      : 'text-teal-900/75 hover:text-teal-950'
                  }`}
                >
                  سجل الغيابات والمتابعة ({baseFollowupAbsences.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {reconcileTab !== 'followup' && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={reconcileSearch}
                      onChange={(e) => {
                        setReconcileSearch(e.target.value);
                        setReconcilePage(1);
                      }}
                      placeholder="تصفية القائمة..."
                      className="pr-8 pl-9 py-2 text-xs border field-aqua text-teal-950 w-52"
                    />
                    <VoiceSearchButton
                      onTranscript={(txt) => {
                        setReconcileSearch(txt);
                        setReconcilePage(1);
                      }}
                    />
                  </div>
                )}

                <TableSortSelect
                  value={reconcileSort}
                  onChange={(next) => {
                    setReconcileSort(next);
                    setReconcilePage(1);
                  }}
                />

                {pendingMissingNotYetMarkedAbsent.length > 0 && !confirmAutoAbsent && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setConfirmAutoAbsent(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-700 text-white text-xs font-semibold hover:bg-red-800 transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    <UserMinus className="w-4 h-4" />
                    <span>
                      تسجيل غير الموجودين غائبين ({pendingMissingNotYetMarkedAbsent.length})
                    </span>
                  </button>
                )}
              </div>
            </div>

            {confirmAutoAbsent && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
                <div className="flex items-start gap-2.5 text-amber-950">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">
                      تأكيد اعتماد الغياب التلقائي لـ ({pendingMissingNotYetMarkedAbsent.length}) تلميذ غير ممسوح
                    </div>
                    <p className="text-amber-800 mt-0.5">
                      سيتم تسجيل كل تلميذ لم يُمسح كود بار حضوره في ({SESSION_LABELS[session]} — {date}) ضمن سجل الغيابات وإضافته لقائمة المتابعة وإشعار الأولياء.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmAutoAbsent(false)}
                    className="px-3 py-2 rounded-lg border border-amber-300 bg-white text-slate-700 font-medium"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleCommitMissingAsAbsent}
                    className="px-4 py-2 rounded-lg bg-red-700 text-white font-semibold hover:bg-red-800"
                  >
                    تأكيد وتسجيل الغائبين الآن
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Comparison & Follow-up Table Body */}
          {reconcileTab === 'followup' ? (
            <>
              <TableActiveControlsBar
                columns={followupColumns}
                state={followupColState}
                onResetAll={() => setFollowupColState(EMPTY_TABLE_COLUMN_STATE)}
              />
              {scopeFollowupAbsences.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  {baseFollowupAbsences.length === 0
                    ? `لم تُسجل غيابات بعد في هذا النطاق (${date} · ${SESSION_LABELS[session]}). بعد مسح الحضور، اضغط على زر «تسجيل غير الموجودين غائبين» لإدراجهم هنا للمتابعة.`
                    : 'لا توجد سجلات مطابقة لفلاتر الأعمدة المحددة.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse">
                    <thead>
                      <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 text-xs font-semibold text-teal-950">
                        <ColumnTh
                          column={followupColumns[0]}
                          allRows={baseFollowupAbsences}
                          state={followupColState}
                          onChangeState={setFollowupColState}
                          className="py-3 px-4"
                        />
                        <ColumnTh
                          column={followupColumns[1]}
                          allRows={baseFollowupAbsences}
                          state={followupColState}
                          onChangeState={setFollowupColState}
                          className="py-3 px-4"
                        />
                        <ColumnTh
                          column={followupColumns[2]}
                          allRows={baseFollowupAbsences}
                          state={followupColState}
                          onChangeState={setFollowupColState}
                          className="py-3 px-4"
                        />
                        <ColumnTh
                          column={followupColumns[3]}
                          allRows={baseFollowupAbsences}
                          state={followupColState}
                          onChangeState={setFollowupColState}
                          className="py-3 px-4"
                        />
                        <th className="py-3 px-4 text-left whitespace-nowrap">إجراءات المتابعة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                    {scopeFollowupAbsences.map((abs) => {
                      const stu = studentById.get(abs.studentId);
                      return (
                        <tr key={abs.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              <StudentAvatar
                                name={abs.studentName}
                                photoUrl={stu?.photoUrl}
                                gender={stu?.gender}
                                size="sm"
                              />
                              <div>
                                <div className="font-bold text-slate-900">{abs.studentName}</div>
                                <div className="text-slate-500">
                                  {abs.className} · مجموع الغيابات: {stu?.absenceCount ?? 1}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-800">{abs.parentName}</div>
                            <div className="font-mono text-slate-500 tabular-nums" dir="ltr">
                              {stu?.parentPhone || abs.parentPhone || 'غير مسجل'}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            {justifyingId === abs.id ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={justifyDraft}
                                  onChange={(e) => setJustifyDraft(e.target.value)}
                                  placeholder="سبب التبرير..."
                                  className="px-2.5 py-1 border border-slate-300 rounded-lg w-40"
                                />
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleJustifyAbsence(abs)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-700 text-white font-semibold"
                                >
                                  حفظ
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setJustifyingId(null)}
                                  className="px-2 py-1 text-slate-600"
                                >
                                  إلغاء
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2">
                                <span
                                  className={
                                    abs.status === 'justified'
                                      ? 'text-emerald-700 font-semibold'
                                      : 'text-red-700 font-semibold'
                                  }
                                >
                                  {STATUS_LABELS[abs.status]}
                                </span>
                                {abs.reason && (
                                  <span className="text-slate-500 truncate max-w-[160px]" title={abs.reason}>
                                    ({abs.reason})
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (abs.status === 'justified') {
                                      void updateAbsenceStatus(abs.id, 'unjustified', '');
                                    } else {
                                      setJustifyingId(abs.id);
                                      setJustifyDraft(abs.reason || '');
                                    }
                                  }}
                                  className="text-teal-700 hover:underline font-medium"
                                >
                                  {abs.status === 'justified' ? 'إلغاء' : 'تبرير'}
                                </button>
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            {abs.notified ? (
                              <span className="text-emerald-700 font-semibold">تم الإشعار</span>
                            ) : (
                              <span className="text-amber-700 font-medium">بانتظار الإشعار</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-left">
                            <button
                              type="button"
                              onClick={() => onNotifyAbsence(abs)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700"
                            >
                              <Bell className="w-3.5 h-3.5" />
                              <span>إشعار الولي</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : (
            <>
              <TableActiveControlsBar
                columns={reconcileColumns}
                state={reconcileColState}
                onResetAll={() => {
                  setReconcileColState(EMPTY_TABLE_COLUMN_STATE);
                  setReconcilePage(1);
                }}
              />
              {paginatedReconcileStudents.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  {baseReconcileStudents.length > 0
                    ? 'لا توجد نتائج مطابقة لفلاتر الأعمدة المحددة.'
                    : reconcileTab === 'present'
                      ? 'لم يتم مسح أي تلميذ كحاضر بعد في هذه الفترة.'
                      : 'جميع التلاميذ في القائمة المستهدفة تم مسحهم حاضرين.'}
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-right border-collapse">
                      <thead>
                        <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 text-xs font-semibold text-teal-950">
                          <ColumnTh
                            column={reconcileColumns[0]}
                            allRows={baseReconcileStudents}
                            state={reconcileColState}
                            onChangeState={(next) => {
                              setReconcileColState(next);
                              setReconcilePage(1);
                            }}
                            className="py-3 px-4"
                          />
                          <ColumnTh
                            column={reconcileColumns[1]}
                            allRows={baseReconcileStudents}
                            state={reconcileColState}
                            onChangeState={(next) => {
                              setReconcileColState(next);
                              setReconcilePage(1);
                            }}
                            className="py-3 px-4"
                          />
                          <ColumnTh
                            column={reconcileColumns[2]}
                            allRows={baseReconcileStudents}
                            state={reconcileColState}
                            onChangeState={(next) => {
                              setReconcileColState(next);
                              setReconcilePage(1);
                            }}
                            className="py-3 px-4"
                          />
                          <ColumnTh
                            column={reconcileColumns[3]}
                            allRows={baseReconcileStudents}
                            state={reconcileColState}
                            onChangeState={(next) => {
                              setReconcileColState(next);
                              setReconcilePage(1);
                            }}
                            className="py-3 px-4"
                          />
                          <th className="py-3 px-4 text-left whitespace-nowrap">إجراء سريع</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                    {paginatedReconcileStudents.map((stu) => {
                      const isPresent = sessionCheckinsMap.has(stu.id);
                      const absRecord = sessionAbsencesByStudent.get(stu.id);
                      return (
                        <tr key={stu.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4">
                            <div className="flex items-center gap-3">
                              <StudentAvatar
                                name={stu.fullName}
                                photoUrl={stu.photoUrl}
                                gender={stu.gender}
                                size="sm"
                              />
                              <div>
                                <div className="font-bold text-slate-900">{stu.fullName}</div>
                                <div className="text-slate-500">
                                  {stu.className} · {stu.schoolingSystem}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-700 tabular-nums" dir="ltr">
                            <div>{stu.nationalId}</div>
                            <div className="text-[11px] text-slate-400">
                              قيد: {stu.enrollmentNumber || '—'}
                            </div>
                          </td>
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-slate-800">{stu.parentName}</div>
                            <div className="font-mono text-slate-500 tabular-nums" dir="ltr">
                              {stu.parentPhone || 'غير مسجل'}
                            </div>
                          </td>
                          <td className="py-2.5 px-4">
                            {isPresent ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>
                                  {(() => {
                                    const c = sessionCheckinsMap.get(stu.id);
                                    const methodLbl = c?.method
                                      ? CHECKIN_METHOD_LABELS[c.method]
                                      : 'ممسوح';
                                    const formatted = formatTimestampTime(c?.scannedAt);
                                    const timeLbl = formatted ? ` · ${formatted}` : '';
                                    return `حاضر (${methodLbl}${timeLbl})`;
                                  })()}
                                </span>
                              </span>
                            ) : absRecord ? (
                              <span className="text-red-700 font-semibold">
                                مسجل غائب ({STATUS_LABELS[absRecord.status]})
                              </span>
                            ) : (
                              <span className="text-amber-700 font-medium">غير ممسوح بعد</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-left">
                            {isPresent ? (
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleUndoPresent(stu)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                              >
                                <Undo2 className="w-3.5 h-3.5" />
                                <span>إلغاء الحضور</span>
                              </button>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleMarkPresent(stu)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-900 font-semibold hover:bg-emerald-100"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  <span>حاضر</span>
                                </button>
                                {!absRecord ? (
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => handleRecordSingleAbsence(stu)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-700 text-white font-semibold hover:bg-red-800"
                                  >
                                    <UserMinus className="w-3.5 h-3.5" />
                                    <span>غائب</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onNotifyAbsence(absRecord)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700"
                                  >
                                    <Bell className="w-3.5 h-3.5" />
                                    <span>متابعة وإشعار</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {totalReconcilePages > 1 && (
                <div className="px-4 py-3 border-t border-teal-200/70 bg-teal-50/60 flex items-center justify-between text-xs text-teal-900">
                  <span className="tabular-nums">
                    صفحة {safeReconcilePage} / {totalReconcilePages} ({filteredReconcileStudents.length} تلميذ)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safeReconcilePage <= 1}
                      onClick={() => setReconcilePage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 rounded-xl border border-teal-200 bg-white text-teal-900 hover:bg-teal-50 disabled:opacity-40"
                    >
                      السابق
                    </button>
                    <button
                      type="button"
                      disabled={safeReconcilePage >= totalReconcilePages}
                      onClick={() => setReconcilePage((p) => Math.min(totalReconcilePages, p + 1))}
                      className="px-3 py-1.5 rounded-xl border border-teal-200 bg-white text-teal-900 hover:bg-teal-50 disabled:opacity-40"
                    >
                      التالي
                    </button>
                  </div>
                </div>
              )}
                </>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
