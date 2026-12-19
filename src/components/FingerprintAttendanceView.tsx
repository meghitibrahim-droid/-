import { useEffect, useMemo, useRef, useState } from 'react';
import { VoiceSearchButton } from './VoiceSearchButton';
import { useVoice } from '../contexts/VoiceContext';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  FileUp,
  Fingerprint,
  Info,
  Search,
  ShieldCheck,
  Undo2,
  Usb,
  UserCheck,
  UserMinus,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import {
  CHECKIN_METHOD_LABELS,
  LEVEL_LABELS,
  SESSION_LABELS,
  STATUS_LABELS,
  type AbsenceRecord,
  type AbsenceSession,
  type AttendanceCheckin,
  type MiddleLevel,
  type Student,
} from '../types/school';
import {
  batchAssignBiometricIds,
  getTodayDateString,
  normalizeBiometricId,
  parseFingerprintTerminalLog,
  quickUpdateStudentMediaAndPhone,
  recordAbsence,
  recordBatchAbsences,
  recordBatchPresentCheckins,
  recordPresentCheckin,
  removePresentCheckin,
} from '../lib/schoolService';
import {
  checkBiometricSupport,
  connectSerialFingerprintReader,
  enrollStudentWebAuthnFingerprint,
  verifyStudentWebAuthnFingerprint,
  type BiometricSupportStatus,
} from '../lib/biometricAuth';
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

interface FingerprintAttendanceViewProps {
  uid: string;
  students: Student[];
  checkins: AttendanceCheckin[];
  absences: AbsenceRecord[];
  onNotifyAbsence: (absence: AbsenceRecord) => void;
}

const PAGE_SIZE = 40;

export function FingerprintAttendanceView({
  uid,
  students,
  checkins,
  absences,
  onNotifyAbsence,
}: FingerprintAttendanceViewProps) {
  const [subTab, setSubTab] = useState<'checkin' | 'enroll'>('checkin');
  const [date, setDate] = useState(getTodayDateString());
  const [session, setSession] = useState<AbsenceSession>('morning');

  // Support status
  const [bioSupport, setBioSupport] = useState<BiometricSupportStatus>({
    webAuthnSupported: false,
    platformAuthenticatorAvailable: false,
    webSerialSupported: false,
  });

  // Check-in inputs & feedback
  const [bioInput, setBioInput] = useState('');
  const [lastStudent, setLastStudent] = useState<Student | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ text: string; student?: Student } | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Web Serial reader state
  const [serialDisconnect, setSerialDisconnect] = useState<(() => Promise<void>) | null>(null);
  const [serialStatus, setSerialStatus] = useState<string | null>(null);

  // Terminal log import (.dat / .csv / .txt)
  const [importOpen, setImportOpen] = useState(false);
  const [logText, setLogText] = useState('');
  const [parsedLog, setParsedLog] = useState<{
    matched: Student[];
    unmatchedTokens: string[];
  } | null>(null);

  // Comparison scope & table
  const [scopeLevel, setScopeLevel] = useState<'all' | MiddleLevel>('all');
  const [scopeClass, setScopeClass] = useState<string>('all');
  const [compareTab, setCompareTab] = useState<'missing' | 'present'>('missing');
  const [compareSearch, setCompareSearch] = useState('');
  const [comparePage, setComparePage] = useState(1);
  const [compareSort, setCompareSort] = useState<AlphaSortDirection>('default');
  const [compareColState, setCompareColState] = useState<TableColumnState>(
    EMPTY_TABLE_COLUMN_STATE,
  );
  const [confirmAutoAbsent, setConfirmAutoAbsent] = useState(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);

  // Enrollment tab state
  const [enrollSearch, setEnrollSearch] = useState('');
  const { voiceSearchTarget, clearVoiceSearchTarget } = useVoice();

  useEffect(() => {
    if (!voiceSearchTarget || voiceSearchTarget.tab !== 'fingerprint') return;
    setBioInput(voiceSearchTarget.query);
    setCompareSearch(voiceSearchTarget.query);
    setEnrollSearch(voiceSearchTarget.query);
    clearVoiceSearchTarget(voiceSearchTarget.id);
  }, [voiceSearchTarget, clearVoiceSearchTarget]);
  const [enrollLevel, setEnrollLevel] = useState<'all' | MiddleLevel>('all');
  const [enrollClass, setEnrollClass] = useState<string>('all');
  const [enrollFilter, setEnrollFilter] = useState<'all' | 'enrolled' | 'unenrolled'>('all');
  const [enrollPage, setEnrollPage] = useState(1);
  const [enrollSort, setEnrollSort] = useState<AlphaSortDirection>('default');
  const [enrollColState, setEnrollColState] = useState<TableColumnState>(
    EMPTY_TABLE_COLUMN_STATE,
  );
  const [editingBioId, setEditingBioId] = useState<string | null>(null);
  const [bioDraft, setBioDraft] = useState('');
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [batchAssignConfirm, setBatchAssignConfirm] = useState(false);

  useEffect(() => {
    void checkBiometricSupport().then(setBioSupport);
  }, []);

  useEffect(() => {
    return () => {
      if (serialDisconnect) {
        void serialDisconnect();
      }
    };
  }, [serialDisconnect]);

  const classOptions = useMemo(() => {
    const levelChosen = subTab === 'checkin' ? scopeLevel : enrollLevel;
    const relevant =
      levelChosen === 'all' ? students : students.filter((s) => s.level === levelChosen);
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
  }, [students, subTab, scopeLevel, enrollLevel]);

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

  const targetStudents = useMemo(() => {
    return students.filter((s) => {
      if (scopeLevel !== 'all' && s.level !== scopeLevel) return false;
      if (scopeClass !== 'all' && s.className !== scopeClass) return false;
      return true;
    });
  }, [students, scopeLevel, scopeClass]);

  const presentStudents = useMemo(
    () => targetStudents.filter((s) => sessionCheckinsMap.has(s.id)),
    [targetStudents, sessionCheckinsMap],
  );

  const missingStudents = useMemo(
    () => targetStudents.filter((s) => !sessionCheckinsMap.has(s.id)),
    [targetStudents, sessionCheckinsMap],
  );

  const pendingMissingNotAbsent = useMemo(
    () => missingStudents.filter((s) => !sessionAbsencesByStudent.has(s.id)),
    [missingStudents, sessionAbsencesByStudent],
  );

  const attendancePct =
    targetStudents.length > 0
      ? Math.round((presentStudents.length / targetStudents.length) * 100)
      : 0;

  const enrolledWebAuthnStudents = useMemo(
    () => students.filter((s) => Boolean(s.biometricCredentialId)),
    [students],
  );

  const enrolledDeviceIdCount = useMemo(
    () => students.filter((s) => Boolean(s.biometricId)).length,
    [students],
  );

  const bioSuggestions = useMemo(() => {
    const q = bioInput.trim().toLowerCase();
    if (!q) return [];
    return students
      .filter(
        (s) =>
          s.biometricId.toLowerCase().includes(q) ||
          s.nationalId.toLowerCase().includes(q) ||
          s.enrollmentNumber.toLowerCase().includes(q) ||
          s.fullName.toLowerCase().includes(q),
      )
      .slice(0, 7);
  }, [bioInput, students]);

  const findStudentByBiometricToken = (rawToken: string): Student | null => {
    const cleaned = rawToken.trim();
    if (!cleaned) return null;
    const norm = normalizeBiometricId(cleaned).toLowerCase();
    const low = cleaned.toLowerCase();

    const byBio = students.find(
      (s) => s.biometricId && (s.biometricId.toLowerCase() === norm || s.biometricId.toLowerCase() === low),
    );
    if (byBio) return byBio;

    const byIds = students.find(
      (s) =>
        s.nationalId.toLowerCase() === norm ||
        s.barcode.toLowerCase() === norm ||
        (s.enrollmentNumber && s.enrollmentNumber.toLowerCase() === low),
    );
    if (byIds) return byIds;

    const byName = students.filter((s) => s.fullName.toLowerCase().includes(low));
    if (byName.length === 1) return byName[0];

    return null;
  };

  const markStudentPresentByFingerprint = async (
    stu: Student,
    method: 'biometric_sensor' | 'biometric_device',
  ) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await recordPresentCheckin(uid, stu, { date, session, method });
      setLastStudent(stu);
      setBannerMsg({
        text: res.alreadyCheckedIn
          ? `تم تسجيل حضور التلميذ(ة) ${stu.fullName} (${stu.className}) مسبقاً في هذه الفترة.`
          : `تم تسجيل حضور ${stu.fullName} (${stu.className}) بنجاح عبر ${CHECKIN_METHOD_LABELS[method]}.`,
        student: stu,
      });
      setBioInput('');
      inputRef.current?.focus();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تسجيل الحضور بالبصمة.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitBiometricId = async (overrideToken?: string) => {
    const token = (overrideToken ?? bioInput).trim();
    if (!token) return;
    setErrorMsg(null);
    setBannerMsg(null);

    const found = findStudentByBiometricToken(token);
    if (!found) {
      setErrorMsg(`لم يتم العثور على تلميذ مطابق لرقم البصمة أو التعريف: "${token}"`);
      return;
    }
    await markStudentPresentByFingerprint(found, 'biometric_device');
  };

  const handleWebAuthnVerify = async (target?: Student) => {
    setBusy(true);
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      const verifiedStudent = await verifyStudentWebAuthnFingerprint(
        enrolledWebAuthnStudents,
        target,
      );
      await markStudentPresentByFingerprint(verifiedStudent, 'biometric_sensor');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر التحقق بالبصمة.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSerialReader = async () => {
    setErrorMsg(null);
    if (serialDisconnect) {
      await serialDisconnect();
      setSerialDisconnect(null);
      return;
    }
    try {
      const disconnectFn = await connectSerialFingerprintReader(
        (line) => {
          const found = findStudentByBiometricToken(line);
          if (found) {
            void markStudentPresentByFingerprint(found, 'biometric_device');
          } else {
            setErrorMsg(`وصلت قراءة من جهاز البصمة (${line}) لكنها غير مربوطة بأي تلميذ.`);
          }
        },
        (connected, message) => {
          setSerialStatus(message || null);
          if (!connected) {
            setSerialDisconnect(null);
          }
        },
      );
      setSerialDisconnect(() => disconnectFn);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر الاتصال بقارئ البصمة التسلسلي.');
    }
  };

  const handleLogFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    setLogText(text);
    setParsedLog(parseFingerprintTerminalLog(text, date, students));
  };

  const handleParseManualLog = () => {
    if (!logText.trim()) {
      setParsedLog(null);
      return;
    }
    setParsedLog(parseFingerprintTerminalLog(logText, date, students));
  };

  const handleCommitImportedLog = async () => {
    if (!parsedLog || parsedLog.matched.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    setBatchProgress(`جاري تسجيل حضور ${parsedLog.matched.length} تلميذ من سجل البصمة...`);
    try {
      const alreadyIds = new Set(sessionCheckinsMap.keys());
      const count = await recordBatchPresentCheckins(
        uid,
        parsedLog.matched,
        {
          date,
          session,
          method: 'biometric_import',
          alreadyCheckedInIds: alreadyIds,
        },
        (done, total) => {
          setBatchProgress(`تم تسجيل ${done} من أصل ${total} تلميذ حاضر بالبصمة...`);
        },
      );
      setBatchProgress(null);
      setImportOpen(false);
      setLogText('');
      setParsedLog(null);
      setBannerMsg({
        text:
          count === 0
            ? 'جميع التلاميذ في هذا الملف مسجلون كحاضرين مسبقاً.'
            : `تم تسجيل حضور (${count}) تلميذ من سجل جهاز البصمة بنجاح.`,
      });
    } catch (err) {
      setBatchProgress(null);
      setErrorMsg(err instanceof Error ? err.message : 'تعذر استيراد سجل البصمة.');
    } finally {
      setBusy(false);
    }
  };

  const handleCommitMissingAbsent = async () => {
    if (pendingMissingNotAbsent.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    setConfirmAutoAbsent(false);
    setBatchProgress(`جاري تسجيل ${pendingMissingNotAbsent.length} تلميذ غائب...`);
    try {
      const count = await recordBatchAbsences(
        uid,
        pendingMissingNotAbsent,
        {
          date,
          session,
          type: 'absence',
          status: 'unjustified',
          reason: 'غياب مسجل آلياً بعد مقارنة حضور البصمة بالقائمة الكلية',
        },
        (done, total) => {
          setBatchProgress(`تم تسجيل ${done} من أصل ${total} تلميذ غائب...`);
        },
      );
      setBatchProgress(null);
      setBannerMsg({
        text: `تم اعتماد (${count}) تلميذ غير حاضر بالبصمة كغائبين في قائمة المتابعة.`,
      });
    } catch (err) {
      setBatchProgress(null);
      setErrorMsg(err instanceof Error ? err.message : 'تعذر اعتماد الغائبين.');
    } finally {
      setBusy(false);
    }
  };

  const handleEnrollWebAuthnForStudent = async (stu: Student) => {
    setRowBusyId(stu.id);
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      const credentialId = await enrollStudentWebAuthnFingerprint(stu, 'any');
      await quickUpdateStudentMediaAndPhone(uid, stu, {
        biometricCredentialId: credentialId,
        biometricId: stu.biometricId || normalizeBiometricId(stu.enrollmentNumber || stu.nationalId),
      });
      setBannerMsg({
        text: `تم تسجيل بصمة (WebAuthn) للتلميذ(ة) ${stu.fullName} بنجاح.`,
        student: stu,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تسجيل البصمة.');
    } finally {
      setRowBusyId(null);
    }
  };

  const handleClearWebAuthnForStudent = async (stu: Student) => {
    setRowBusyId(stu.id);
    setErrorMsg(null);
    try {
      await quickUpdateStudentMediaAndPhone(uid, stu, { biometricCredentialId: '' });
      setBannerMsg({ text: `تم مسح بصمة (WebAuthn) المسجلة لـ ${stu.fullName}.` });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر مسح البصمة.');
    } finally {
      setRowBusyId(null);
    }
  };

  const handleSaveBioIdDraft = async (stu: Student) => {
    setRowBusyId(stu.id);
    setErrorMsg(null);
    try {
      const cleaned = normalizeBiometricId(bioDraft);
      await quickUpdateStudentMediaAndPhone(uid, stu, { biometricId: cleaned });
      setEditingBioId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ رقم البصمة.');
    } finally {
      setRowBusyId(null);
    }
  };

  const handleBatchAssignIds = async () => {
    setBatchAssignConfirm(false);
    setBusy(true);
    setErrorMsg(null);
    setBatchProgress('جاري تهيئة وتوزيع أرقام البصمة للتلاميذ...');
    try {
      const count = await batchAssignBiometricIds(uid, enrollFilteredStudents, (done, total) => {
        setBatchProgress(`تم تعيين رقم البصمة لـ ${done} من أصل ${total} تلميذ...`);
      });
      setBatchProgress(null);
      setBannerMsg({
        text:
          count === 0
            ? 'جميع التلاميذ في النطاق المحدد لديهم أرقام بصمة مسجلة بالفعل.'
            : `تم تسجيل وتعيين أرقام البصمة تلقائياً لعدد (${count}) تلميذ.`,
      });
    } catch (err) {
      setBatchProgress(null);
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تعيين أرقام البصمة.');
    } finally {
      setBusy(false);
    }
  };

  const baseCompareList = useMemo(() => {
    const base = compareTab === 'present' ? presentStudents : missingStudents;
    const q = compareSearch.trim().toLowerCase();
    const list = !q
      ? base
      : base.filter(
          (s) =>
            s.fullName.toLowerCase().includes(q) ||
            s.className.toLowerCase().includes(q) ||
            s.biometricId.toLowerCase().includes(q) ||
            s.nationalId.toLowerCase().includes(q) ||
            s.parentPhone.includes(q),
        );
    return applyAlphaSort(list, compareSort, (s) => s.fullName);
  }, [compareTab, presentStudents, missingStudents, compareSearch, compareSort]);

  const compareColumns = useMemo<TableColumnDef<Student>[]>(
    () => [
      {
        id: 'student',
        label: 'التلميذ والقسم',
        kind: 'text',
        getValue: (s) => s.fullName,
        getFilterLabel: (s) => s.className,
      },
      {
        id: 'biometricId',
        label: 'رقم البصمة / التعريف',
        kind: 'text',
        getValue: (s) => s.biometricId || s.nationalId,
        getColorTone: (s) => (s.biometricId ? 'green' : 'amber'),
        colorLabels: { green: 'أخضر (رقم بصمة مسجل)', amber: 'برتقالي (بالتعريف فقط)' },
      },
      {
        id: 'parentPhone',
        label: 'هاتف الولي',
        kind: 'color_status',
        getValue: (s) => s.parentPhone || '',
        getColorTone: (s) => (s.parentPhone ? 'green' : 'amber'),
        colorLabels: { green: 'أخضر (مسجل)', amber: 'برتقالي (غير مسجل)' },
      },
      {
        id: 'status',
        label: 'الحالة',
        kind: 'color_status',
        getValue: (s) => {
          const checkin = sessionCheckinsMap.get(s.id);
          if (checkin) {
            return `حاضر (${checkin.method ? CHECKIN_METHOD_LABELS[checkin.method] : 'ممسوح'})`;
          }
          const abs = sessionAbsencesByStudent.get(s.id);
          if (abs) return `غائب (${STATUS_LABELS[abs.status]})`;
          return 'غير مسجل';
        },
        getColorTone: (s) =>
          sessionCheckinsMap.has(s.id)
            ? 'green'
            : sessionAbsencesByStudent.has(s.id)
              ? 'red'
              : 'amber',
        colorLabels: {
          green: 'أخضر (حاضر)',
          red: 'أحمر (غائب)',
          amber: 'برتقالي (غير مسجل)',
        },
      },
    ],
    [sessionCheckinsMap, sessionAbsencesByStudent],
  );

  const filteredCompareList = useMemo(
    () => applyTableColumnControls(baseCompareList, compareColumns, compareColState),
    [baseCompareList, compareColumns, compareColState],
  );

  const totalComparePages = Math.max(1, Math.ceil(filteredCompareList.length / PAGE_SIZE));
  const safeComparePage = Math.min(comparePage, totalComparePages);
  const paginatedCompareList = useMemo(() => {
    const start = (safeComparePage - 1) * PAGE_SIZE;
    return filteredCompareList.slice(start, start + PAGE_SIZE);
  }, [filteredCompareList, safeComparePage]);

  const baseEnrollStudents = useMemo(() => {
    const q = enrollSearch.trim().toLowerCase();
    const list = students.filter((s) => {
      if (enrollLevel !== 'all' && s.level !== enrollLevel) return false;
      if (enrollClass !== 'all' && s.className !== enrollClass) return false;
      const hasBio = Boolean(s.biometricId || s.biometricCredentialId);
      if (enrollFilter === 'enrolled' && !hasBio) return false;
      if (enrollFilter === 'unenrolled' && hasBio) return false;
      if (q) {
        return (
          s.fullName.toLowerCase().includes(q) ||
          s.biometricId.toLowerCase().includes(q) ||
          s.nationalId.toLowerCase().includes(q) ||
          s.enrollmentNumber.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return applyAlphaSort(list, enrollSort, (s) => s.fullName);
  }, [students, enrollLevel, enrollClass, enrollFilter, enrollSearch, enrollSort]);

  const enrollColumns = useMemo<TableColumnDef<Student>[]>(
    () => [
      {
        id: 'student',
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
        id: 'biometricId',
        label: 'رقم البصمة (جهاز البصمة)',
        kind: 'color_status',
        getValue: (s) => s.biometricId || '',
        getColorTone: (s) => (s.biometricId ? 'green' : 'amber'),
        colorLabels: { green: 'أخضر (مسجل)', amber: 'برتقالي (غير معين)' },
      },
      {
        id: 'webAuthn',
        label: 'بصمة مستشعر الجهاز (WebAuthn)',
        kind: 'color_status',
        getValue: (s) => (s.biometricCredentialId ? 'مسجلة بالبصمة' : 'غير مسجلة'),
        getColorTone: (s) => (s.biometricCredentialId ? 'green' : 'slate'),
        colorLabels: { green: 'أخضر (مسجلة)', slate: 'رمادي (غير مسجلة)' },
      },
    ],
    [],
  );

  const enrollFilteredStudents = useMemo(
    () => applyTableColumnControls(baseEnrollStudents, enrollColumns, enrollColState),
    [baseEnrollStudents, enrollColumns, enrollColState],
  );

  const totalEnrollPages = Math.max(1, Math.ceil(enrollFilteredStudents.length / PAGE_SIZE));
  const safeEnrollPage = Math.min(enrollPage, totalEnrollPages);
  const paginatedEnrollStudents = useMemo(() => {
    const start = (safeEnrollPage - 1) * PAGE_SIZE;
    return enrollFilteredStudents.slice(start, start + PAGE_SIZE);
  }, [enrollFilteredStudents, safeEnrollPage]);

  return (
    <div className="space-y-6">
      {/* Top Workspace Bar */}
      <section className="bg-white/95 border border-teal-200/80 card-sculpted p-5 space-y-4 shadow-sm shadow-teal-900/5">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 pb-4 border-b border-teal-100">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-teal-50/80 border border-teal-200/70 rounded-2xl w-fit">
            <button
              type="button"
              onClick={() => {
                setSubTab('checkin');
                setErrorMsg(null);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl transition-all whitespace-nowrap min-h-[40px] ${
                subTab === 'checkin'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-teal-900/75 hover:text-teal-950'
              }`}
            >
              <Fingerprint className={`w-4 h-4 ${subTab === 'checkin' ? 'text-white' : 'text-teal-700'}`} />
              <span>تسجيل الحضور بالبصمة والمقارنة</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSubTab('enroll');
                setErrorMsg(null);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl transition-all whitespace-nowrap min-h-[40px] ${
                subTab === 'enroll'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-teal-900/75 hover:text-teal-950'
              }`}
            >
              <Users className={`w-4 h-4 ${subTab === 'enroll' ? 'text-white' : 'text-teal-700'}`} />
              <span>تسجيل بصمات التلاميذ ({enrolledDeviceIdCount + enrolledWebAuthnStudents.length})</span>
            </button>
          </div>

          {subTab === 'checkin' && (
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
                  {Object.entries(SESSION_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>

        {/* Status / Feedback Banners */}
        {bannerMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center gap-3 text-xs font-medium text-emerald-900">
            {bannerMsg.student ? (
              <StudentAvatar
                name={bannerMsg.student.fullName}
                photoUrl={bannerMsg.student.photoUrl}
                gender={bannerMsg.student.gender}
                size="sm"
              />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            )}
            <span>{bannerMsg.text}</span>
          </div>
        )}

        {serialStatus && (
          <div className="p-3 rounded-2xl bg-cyan-50 border border-cyan-200 text-xs text-cyan-900 font-medium">
            {serialStatus}
          </div>
        )}

        {batchProgress && (
          <div className="p-3 rounded-2xl bg-cyan-50 border border-cyan-200 text-xs text-cyan-900 font-medium">
            {batchProgress}
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
            {errorMsg}
          </div>
        )}

        {/* TAB 1: Attendance Check-in by Fingerprint */}
        {subTab === 'checkin' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 mb-1">
                  تسجيل حضور التلميذ بالبصمة
                </h2>
                <p className="text-xs text-slate-500">
                  استعمل مستشعر البصمة (WebAuthn / مفتاح بصمة USB)، أو قارئ البصمة الخارجي المتصل، أو استورد سجل جهاز البصمة اليومي.
                </p>
              </div>

              {/* Action Buttons Row */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={busy || !bioSupport.webAuthnSupported || enrolledWebAuthnStudents.length === 0}
                  onClick={() => void handleWebAuthnVerify()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700 transition-all disabled:opacity-50 whitespace-nowrap min-h-[44px] shadow-sm"
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>
                    مسح بصمة مسجلة (WebAuthn · {enrolledWebAuthnStudents.length})
                  </span>
                </button>

                {bioSupport.webSerialSupported && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleSerialReader()}
                    className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap min-h-[44px] ${
                      serialDisconnect
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                        : 'border-teal-200 bg-white text-teal-900 hover:bg-teal-50'
                    }`}
                  >
                    <Usb className="w-4 h-4" />
                    <span>
                      {serialDisconnect ? 'فصل قارئ USB Serial' : 'ربط قارئ بصمة USB Serial'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setImportOpen((prev) => !prev)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-teal-200 bg-white text-teal-900 text-xs font-semibold hover:bg-teal-50 transition-colors whitespace-nowrap min-h-[44px]"
                >
                  <FileUp className="w-4 h-4 text-teal-700" />
                  <span>استيراد سجل جهاز البصمة (.dat / .csv)</span>
                </button>
              </div>

              {/* USB / HID / Manual Fingerprint ID Input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSubmitBiometricId();
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1">
                  <Fingerprint className="w-4 h-4 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={bioInput}
                    onChange={(e) => {
                      setBioInput(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder="استقبال رقم البصمة من القارئ الخارجي أو البحث برقم القيد / الاسم..."
                    className="w-full pr-9 pl-10 py-2.5 text-sm border field-aqua text-teal-950 min-h-[44px]"
                  />
                  <VoiceSearchButton
                    size="md"
                    onTranscript={(txt) => {
                      setBioInput(txt);
                      setErrorMsg(null);
                    }}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2.5 rounded-xl rounded-tr-2xl bg-teal-950 text-white text-xs font-semibold hover:bg-teal-900 transition-colors whitespace-nowrap min-h-[44px] disabled:opacity-50"
                >
                  تسجيل حضور
                </button>
              </form>

              {bioSuggestions.length > 0 && (
                <div className="border border-teal-200 rounded-2xl divide-y divide-teal-100 bg-white overflow-hidden shadow-sm">
                  {bioSuggestions.map((stu) => {
                    const checked = sessionCheckinsMap.has(stu.id);
                    return (
                      <div
                        key={stu.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-teal-50/50 text-xs"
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
                            {stu.biometricId && (
                              <>
                                <span className="mx-1.5 text-slate-400">·</span>
                                <span className="font-mono text-slate-500">بصمة: {stu.biometricId}</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {stu.biometricCredentialId && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleWebAuthnVerify(stu)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-teal-900 font-semibold hover:bg-teal-100"
                            >
                              <Fingerprint className="w-3.5 h-3.5" />
                              <span>تحقق</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy || checked}
                            onClick={() => void markStudentPresentByFingerprint(stu, 'biometric_device')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-800 disabled:opacity-50"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>{checked ? 'حاضر' : 'تأكيد'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Terminal Log Importer */}
              {importOpen && (
                <div className="p-4 card-sculpted bg-gradient-to-br from-teal-50/75 via-white to-cyan-50/60 border border-teal-200/80 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <div className="font-bold text-teal-950">
                      استيراد سجل الحضور من جهاز البصمة (ZKTeco / .dat / .csv / .txt)
                    </div>
                    <button
                      type="button"
                      onClick={() => setImportOpen(false)}
                      className="p-1 text-teal-600 hover:text-teal-900"
                      aria-label="إغلاق"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-teal-800/80">
                    ارفع ملف السجل المصدر من جهاز البصمة ليوم <span className="font-mono">{date}</span> أو ألصق أسطر السجل (رقم البصمة/القيد متبوعاً بالتاريخ والوقت).
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-teal-200 bg-white text-teal-900 font-semibold hover:bg-teal-50 cursor-pointer">
                      <FileUp className="w-3.5 h-3.5 text-teal-700" />
                      <span>اختيار ملف سجل البصمة</span>
                      <input
                        type="file"
                        accept=".dat,.txt,.csv,.tsv,.log"
                        onChange={(e) => void handleLogFileChange(e)}
                        className="hidden"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleParseManualLog}
                      className="px-3 py-2 rounded-xl border border-teal-200 bg-white text-teal-800 font-medium hover:bg-teal-50"
                    >
                      معاينة الأسطر
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    value={logText}
                    onChange={(e) => setLogText(e.target.value)}
                    placeholder={`مثال:\n1012\t${date} 07:58:12\n1015\t${date} 08:01:05`}
                    className="w-full p-2.5 border field-aqua text-teal-950 font-mono text-xs"
                    dir="ltr"
                  />
                  {parsedLog && (
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="text-slate-700 tabular-nums">
                        تلاميذ مطابقون: <strong className="text-emerald-700">{parsedLog.matched.length}</strong>
                        {parsedLog.unmatchedTokens.length > 0 && (
                          <span className="text-amber-700 mr-3">
                            رموز غير مطابقة: {parsedLog.unmatchedTokens.length}
                          </span>
                        )}
                      </div>
                      {parsedLog.matched.length > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleCommitImportedLog()}
                          className="px-4 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700"
                        >
                          اعتماد حضور ({parsedLog.matched.length}) تلميذ بالبصمة
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Honest Hardware/Browser Capability Note */}
              <div className="p-3.5 rounded-2xl bg-cyan-50/70 border border-cyan-200/80 flex items-start gap-2.5 text-xs text-cyan-950/85">
                <Info className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-teal-950">ملاحظة تقنية حول أجهزة البصمة: </span>
                  مستشعر الهاتف المدمج (<span className="font-mono">WebAuthn</span>) يتحقق من البصمات المسجلة على الجهاز أو مفتاح بصمة USB FIDO2؛ أما لتسجيل بصمة 1,029 تلميذ بسرعة في المتوسطة فيُوصى بتوصيل قارئ بصمة USB/Serial أو استيراد سجل جهاز البصمة الجداري مباشرة هنا.
                </div>
              </div>
            </div>

            {/* Right Column: Spotlight Card */}
            <div className="lg:col-span-5">
              {lastStudent ? (
                <div className="border border-teal-200/90 card-sculpted p-5 bg-gradient-to-bl from-teal-50/85 via-white to-cyan-50/60 space-y-4 shadow-sm">
                  <div className="flex items-center gap-3.5">
                    <StudentAvatar
                      name={lastStudent.fullName}
                      photoUrl={lastStudent.photoUrl}
                      gender={lastStudent.gender}
                      size="lg"
                    />
                    <div className="min-w-0">
                      <div className="text-xs text-teal-700 font-medium">آخر تلميذ مسجل بالبصمة</div>
                      <h3 className="text-base font-bold text-slate-900 truncate">
                        {lastStudent.fullName}
                      </h3>
                      <div className="text-xs text-slate-600 mt-0.5">
                        <span>{lastStudent.className}</span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="font-mono">
                          بصمة: {lastStudent.biometricId || lastStudent.nationalId}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        <span>الولي: {lastStudent.parentName}</span>
                        {lastStudent.parentPhone && (
                          <>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums" dir="ltr">
                              {lastStudent.parentPhone}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="bg-white/90 border border-teal-200/80 rounded-2xl p-3">
                      <div className="text-teal-700 mb-0.5">طريقة الحضور</div>
                      <div className="font-bold text-emerald-700">
                        {(() => {
                          const c = sessionCheckinsMap.get(lastStudent.id);
                          return c?.method ? CHECKIN_METHOD_LABELS[c.method] : 'بصمة';
                        })()}
                      </div>
                    </div>
                    <div className="bg-white/90 border border-cyan-200/80 rounded-2xl p-3">
                      <div className="text-cyan-700 mb-0.5">مجموع الغيابات</div>
                      <div className="text-base font-bold text-slate-900 tabular-nums">
                        {lastStudent.absenceCount}
                      </div>
                    </div>
                  </div>

                  {sessionCheckinsMap.has(lastStudent.id) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        await removePresentCheckin(date, session, lastStudent.id);
                        setBannerMsg({ text: `تم إلغاء تسجيل حضور ${lastStudent.fullName}.` });
                      }}
                      className="w-full py-2.5 px-3 rounded-xl border border-teal-200 bg-white text-teal-900 text-xs font-semibold hover:bg-teal-50"
                    >
                      إلغاء تسجيل الحضور
                    </button>
                  )}
                </div>
              ) : (
                <div className="border border-dashed border-teal-300 card-sculpted p-8 text-center text-teal-700 bg-teal-50/40">
                  <Fingerprint className="w-9 h-9 mx-auto mb-2 text-teal-500" />
                  <p className="text-sm font-semibold text-teal-950 mb-1">
                    في انتظار قراءة بصمة التلميذ
                  </p>
                  <p className="text-xs text-teal-700/80">
                    تظهر صورة التلميذ وبيانات ولي الأمر فور التعرف على البصمة أو رقمها.
                  </p>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* TAB 2: Student Fingerprint Enrollment */
          <div className="space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  تسجيل وربط البصمة لكل تلميذ ({students.length} تلميذ)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  مسجل برقم بصمة: {enrolledDeviceIdCount} · مسجل ببصمة مستشعر WebAuthn: {enrolledWebAuthnStudents.length}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!batchAssignConfirm ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setBatchAssignConfirm(true)}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700 transition-all whitespace-nowrap shadow-sm"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>توليد أرقام بصمة تلقائياً ({enrollFilteredStudents.filter((s) => !s.biometricId).length})</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2 bg-cyan-50 border border-cyan-200 rounded-2xl px-3 py-1.5 text-xs">
                    <span className="text-cyan-900 font-medium">
                      تعيين رقم القيد/التعريف كرقم بصمة لـ {enrollFilteredStudents.filter((s) => !s.biometricId).length} تلميذ؟
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleBatchAssignIds()}
                      className="px-2.5 py-1 rounded-lg bg-teal-700 text-white font-semibold"
                    >
                      تأكيد
                    </button>
                    <button
                      type="button"
                      onClick={() => setBatchAssignConfirm(false)}
                      className="px-2 py-1 text-slate-600"
                    >
                      إلغاء
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-3.5 h-3.5 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={enrollSearch}
                  onChange={(e) => {
                    setEnrollSearch(e.target.value);
                    setEnrollPage(1);
                  }}
                  placeholder="بحث بالاسم، رقم البصمة، رقم القيد..."
                  className="w-full pr-8 pl-9 py-2 border field-aqua text-teal-950"
                />
                <VoiceSearchButton
                  onTranscript={(txt) => {
                    setEnrollSearch(txt);
                    setEnrollPage(1);
                  }}
                />
              </div>

              <select
                value={enrollLevel}
                onChange={(e) => {
                  setEnrollLevel(e.target.value as 'all' | MiddleLevel);
                  setEnrollClass('all');
                  setEnrollPage(1);
                }}
                className="px-3 py-2 border field-aqua text-teal-950"
              >
                <option value="all">كل السنوات</option>
                {Object.entries(LEVEL_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>

              <select
                value={enrollClass}
                onChange={(e) => {
                  setEnrollClass(e.target.value);
                  setEnrollPage(1);
                }}
                className="px-3 py-2 border field-aqua text-teal-950"
              >
                <option value="all">كل الأقسام</option>
                {classOptions.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>

              <select
                value={enrollFilter}
                onChange={(e) => {
                  setEnrollFilter(e.target.value as 'all' | 'enrolled' | 'unenrolled');
                  setEnrollPage(1);
                }}
                className="px-3 py-2 border field-aqua text-teal-950"
              >
                <option value="all">الكل ({students.length})</option>
                <option value="enrolled">بصمة مسجلة</option>
                <option value="unenrolled">بدون بصمة</option>
              </select>

              <TableSortSelect
                value={enrollSort}
                onChange={(next) => {
                  setEnrollSort(next);
                  setEnrollPage(1);
                }}
              />
            </div>
          </div>
        )}
      </section>

      {/* Bottom Section: Comparison Table (in Check-in tab) OR Enrollment Table (in Enroll tab) */}
      {subTab === 'checkin' ? (
        <section className="bg-white/95 border border-teal-200/80 card-sculpted overflow-hidden shadow-sm shadow-teal-900/5">
          <div className="p-5 border-b border-teal-100 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-teal-950">
                  مقارنة حضور البصمة والماسح بالقائمة الكلية
                </h2>
                <p className="text-xs text-teal-700/80 mt-0.5">
                  تاريخ {date} · {SESSION_LABELS[session]} · أي تلميذ غير مسجل حضوره يظهر في قائمة غير الممسوحين لاعتماده غائباً
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={scopeLevel}
                  onChange={(e) => {
                    setScopeLevel(e.target.value as 'all' | MiddleLevel);
                    setScopeClass('all');
                    setComparePage(1);
                    setConfirmAutoAbsent(false);
                  }}
                  className="px-3 py-2 border field-aqua text-teal-950 font-medium"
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
                    setComparePage(1);
                    setConfirmAutoAbsent(false);
                  }}
                  className="px-3 py-2 border field-aqua text-teal-950 font-medium"
                >
                  <option value="all">كل الأقسام</option>
                  {classOptions.map((cls) => (
                    <option key={cls} value={cls}>
                      قسم {cls}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="p-4 card-sculpted bg-gradient-to-br from-cyan-50/95 via-white to-teal-50/60 border border-cyan-200/90 shadow-sm">
                <div className="text-xs font-medium text-cyan-800">إجمالي القائمة</div>
                <div className="text-2xl font-bold text-cyan-950 tabular-nums mt-1">
                  {targetStudents.length}
                </div>
              </div>
              <div className="p-4 card-sculpted bg-gradient-to-br from-emerald-50/95 via-white to-teal-50/60 border border-emerald-200/90 shadow-sm">
                <div className="text-xs font-medium text-emerald-800">الحاضرون (بصمة / ماسح)</div>
                <div className="text-2xl font-bold text-emerald-950 tabular-nums mt-1">
                  {presentStudents.length}
                </div>
                <div className="text-xs text-emerald-700 mt-0.5 tabular-nums">
                  نسبة الحضور: {attendancePct}%
                </div>
              </div>
              <div className="p-4 card-sculpted bg-gradient-to-br from-rose-50/95 via-white to-amber-50/50 border border-rose-200/90 shadow-sm">
                <div className="text-xs font-medium text-rose-800">غير الحاضرين</div>
                <div className="text-2xl font-bold text-rose-950 tabular-nums mt-1">
                  {missingStudents.length}
                </div>
                <div className="text-xs text-rose-700 mt-0.5 tabular-nums">
                  {pendingMissingNotAbsent.length} بانتظار الاعتماد كغائب
                </div>
              </div>
            </div>

            <div className="w-full h-2.5 bg-teal-100/80 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-l from-teal-600 to-emerald-500 transition-all duration-300"
                style={{ width: `${attendancePct}%` }}
              />
            </div>

            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-teal-50/80 border border-teal-200/70 rounded-2xl w-fit">
                <button
                  type="button"
                  onClick={() => {
                    setCompareTab('missing');
                    setComparePage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                    compareTab === 'missing'
                      ? 'bg-teal-700 text-white shadow-sm'
                      : 'text-teal-900/75 hover:text-teal-950'
                  }`}
                >
                  غير الحاضرين ({missingStudents.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCompareTab('present');
                    setComparePage(1);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                    compareTab === 'present'
                      ? 'bg-teal-700 text-white shadow-sm'
                      : 'text-teal-900/75 hover:text-teal-950'
                  }`}
                >
                  الحاضرون ({presentStudents.length})
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={compareSearch}
                    onChange={(e) => {
                      setCompareSearch(e.target.value);
                      setComparePage(1);
                    }}
                    placeholder="بحث في القائمة..."
                    className="pr-8 pl-9 py-2 text-xs border field-aqua text-teal-950 w-52"
                  />
                  <VoiceSearchButton
                    onTranscript={(txt) => {
                      setCompareSearch(txt);
                      setComparePage(1);
                    }}
                  />
                </div>

                <TableSortSelect
                  value={compareSort}
                  onChange={(next) => {
                    setCompareSort(next);
                    setComparePage(1);
                  }}
                />

                {pendingMissingNotAbsent.length > 0 && !confirmAutoAbsent && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmAutoAbsent(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-700 text-white text-xs font-semibold hover:bg-red-800 transition-colors whitespace-nowrap"
                  >
                    <UserMinus className="w-4 h-4" />
                    <span>تسجيل غير الحاضرين غائبين ({pendingMissingNotAbsent.length})</span>
                  </button>
                )}
              </div>
            </div>

            {confirmAutoAbsent && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
                <div className="flex items-start gap-2 text-amber-950">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    هل تريد تسجيل جميع التلاميذ غير الحاضرين ({pendingMissingNotAbsent.length}) كغائبين في {SESSION_LABELS[session]} بتاريخ {date}؟
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmAutoAbsent(false)}
                    className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-slate-700"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCommitMissingAbsent()}
                    className="px-4 py-1.5 rounded-lg bg-red-700 text-white font-semibold hover:bg-red-800"
                  >
                    تأكيد الغياب
                  </button>
                </div>
              </div>
            )}
          </div>

          <TableActiveControlsBar
            columns={compareColumns}
            state={compareColState}
            onResetAll={() => {
              setCompareColState(EMPTY_TABLE_COLUMN_STATE);
              setComparePage(1);
            }}
          />

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 text-xs font-semibold text-teal-950">
                  <ColumnTh
                    column={compareColumns[0]}
                    allRows={baseCompareList}
                    state={compareColState}
                    onChangeState={(next) => {
                      setCompareColState(next);
                      setComparePage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <ColumnTh
                    column={compareColumns[1]}
                    allRows={baseCompareList}
                    state={compareColState}
                    onChangeState={(next) => {
                      setCompareColState(next);
                      setComparePage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <ColumnTh
                    column={compareColumns[2]}
                    allRows={baseCompareList}
                    state={compareColState}
                    onChangeState={(next) => {
                      setCompareColState(next);
                      setComparePage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <ColumnTh
                    column={compareColumns[3]}
                    allRows={baseCompareList}
                    state={compareColState}
                    onChangeState={(next) => {
                      setCompareColState(next);
                      setComparePage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <th className="py-3 px-4 text-left whitespace-nowrap">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {paginatedCompareList.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      لا يوجد تلاميذ مطابقون للبحث أو فلاتر الأعمدة.
                    </td>
                  </tr>
                )}
                {paginatedCompareList.map((stu) => {
                  const checkin = sessionCheckinsMap.get(stu.id);
                  const abs = sessionAbsencesByStudent.get(stu.id);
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
                            <div className="text-slate-500">{stu.className}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-700 tabular-nums" dir="ltr">
                        {stu.biometricId || stu.nationalId}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600 tabular-nums" dir="ltr">
                        {stu.parentPhone || '—'}
                      </td>
                      <td className="py-2.5 px-4">
                        {checkin ? (
                          <span className="text-emerald-700 font-semibold">
                            حاضر ({checkin.method ? CHECKIN_METHOD_LABELS[checkin.method] : 'ممسوح'})
                          </span>
                        ) : abs ? (
                          <span className="text-red-700 font-semibold">
                            غائب ({STATUS_LABELS[abs.status]})
                          </span>
                        ) : (
                          <span className="text-amber-700 font-medium">غير مسجل</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-left">
                        {checkin ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void removePresentCheckin(date, session, stu.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          >
                            <Undo2 className="w-3.5 h-3.5" />
                            <span>إلغاء</span>
                          </button>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            {stu.biometricCredentialId && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleWebAuthnVerify(stu)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-teal-900 font-semibold hover:bg-teal-100"
                              >
                                <Fingerprint className="w-3.5 h-3.5" />
                                <span>بصمة</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void markStudentPresentByFingerprint(stu, 'biometric_device')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-900 font-semibold hover:bg-emerald-100"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              <span>حاضر</span>
                            </button>
                            {!abs ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  await recordAbsence(uid, stu, {
                                    date,
                                    session,
                                    type: 'absence',
                                    status: 'unjustified',
                                    reason: 'غياب مسجل بعد تفقد البصمة',
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-700 text-white font-semibold hover:bg-red-800"
                              >
                                <UserMinus className="w-3.5 h-3.5" />
                                <span>غائب</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onNotifyAbsence(abs)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700"
                              >
                                <Bell className="w-3.5 h-3.5" />
                                <span>إشعار</span>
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

          {totalComparePages > 1 && (
            <div className="px-4 py-3 border-t border-teal-200/70 bg-teal-50/60 flex items-center justify-between text-xs text-teal-900">
              <span className="tabular-nums">
                صفحة {safeComparePage} / {totalComparePages} ({filteredCompareList.length} تلميذ)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeComparePage <= 1}
                  onClick={() => setComparePage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-xl border border-teal-200 bg-white text-teal-900 hover:bg-teal-50 disabled:opacity-40"
                >
                  السابق
                </button>
                <button
                  type="button"
                  disabled={safeComparePage >= totalComparePages}
                  onClick={() => setComparePage((p) => Math.min(totalComparePages, p + 1))}
                  className="px-3 py-1.5 rounded-xl border border-teal-200 bg-white text-teal-900 hover:bg-teal-50 disabled:opacity-40"
                >
                  التالي
                </button>
              </div>
            </div>
          )}
        </section>
      ) : (
        /* Enrollment Table */
        <section className="bg-white/95 border border-teal-200/80 card-sculpted overflow-hidden shadow-sm shadow-teal-900/5">
          <TableActiveControlsBar
            columns={enrollColumns}
            state={enrollColState}
            onResetAll={() => {
              setEnrollColState(EMPTY_TABLE_COLUMN_STATE);
              setEnrollPage(1);
            }}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 text-xs font-semibold text-teal-950">
                  <ColumnTh
                    column={enrollColumns[0]}
                    allRows={baseEnrollStudents}
                    state={enrollColState}
                    onChangeState={(next) => {
                      setEnrollColState(next);
                      setEnrollPage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <ColumnTh
                    column={enrollColumns[1]}
                    allRows={baseEnrollStudents}
                    state={enrollColState}
                    onChangeState={(next) => {
                      setEnrollColState(next);
                      setEnrollPage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <ColumnTh
                    column={enrollColumns[2]}
                    allRows={baseEnrollStudents}
                    state={enrollColState}
                    onChangeState={(next) => {
                      setEnrollColState(next);
                      setEnrollPage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <ColumnTh
                    column={enrollColumns[3]}
                    allRows={baseEnrollStudents}
                    state={enrollColState}
                    onChangeState={(next) => {
                      setEnrollColState(next);
                      setEnrollPage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <th className="py-3 px-4 text-left whitespace-nowrap">تسجيل / تحديث</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {paginatedEnrollStudents.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      لا يوجد تلاميذ مطابقون للبحث أو فلاتر الأعمدة.
                    </td>
                  </tr>
                )}
                {paginatedEnrollStudents.map((stu) => {
                  const isEditing = editingBioId === stu.id;
                  const isRowBusy = rowBusyId === stu.id;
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
                              {stu.className}
                              {stu.parentPhone && (
                                <>
                                  {' · '}
                                  <span className="font-mono tabular-nums" dir="ltr">
                                    {stu.parentPhone}
                                  </span>
                                </>
                              )}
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
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={bioDraft}
                              onChange={(e) => setBioDraft(normalizeBiometricId(e.target.value))}
                              placeholder="رقم البصمة..."
                              className="px-2.5 py-1 border field-aqua font-mono text-xs w-32"
                              dir="ltr"
                              autoFocus
                            />
                            <button
                              type="button"
                              disabled={isRowBusy}
                              onClick={() => void handleSaveBioIdDraft(stu)}
                              className="px-2.5 py-1 rounded-lg bg-teal-700 text-white font-semibold"
                            >
                              حفظ
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingBioId(null)}
                              className="p-1 text-slate-500"
                              aria-label="إلغاء"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingBioId(stu.id);
                              setBioDraft(stu.biometricId || stu.enrollmentNumber || '');
                            }}
                            className="inline-flex items-center gap-1.5 font-mono text-xs px-2 py-1 -mx-2 rounded-lg hover:bg-teal-50"
                            dir="ltr"
                          >
                            <Edit3 className="w-3 h-3 text-teal-600" />
                            <span className={stu.biometricId ? 'text-slate-900 font-semibold' : 'text-amber-700 font-sans'}>
                              {stu.biometricId || 'تعيين رقم بصمة'}
                            </span>
                          </button>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        {stu.biometricCredentialId ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold">
                            <ShieldCheck className="w-4 h-4" />
                            <span>مسجلة بالبصمة</span>
                          </span>
                        ) : (
                          <span className="text-slate-400">غير مسجلة</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-left">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isRowBusy || !bioSupport.webAuthnSupported}
                            onClick={() => void handleEnrollWebAuthnForStudent(stu)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Fingerprint className="w-3.5 h-3.5" />
                            <span>{stu.biometricCredentialId ? 'إعادة تسجيل' : 'تسجيل البصمة'}</span>
                          </button>
                          {stu.biometricCredentialId && (
                            <button
                              type="button"
                              disabled={isRowBusy}
                              onClick={() => void handleClearWebAuthnForStudent(stu)}
                              className="px-2.5 py-1.5 rounded-lg border border-teal-200 bg-white text-teal-800 hover:bg-teal-50"
                            >
                              حذف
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

          {totalEnrollPages > 1 && (
            <div className="px-4 py-3 border-t border-teal-200/70 bg-teal-50/60 flex items-center justify-between text-xs text-teal-900">
              <span className="tabular-nums">
                صفحة {safeEnrollPage} / {totalEnrollPages} ({enrollFilteredStudents.length} تلميذ)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeEnrollPage <= 1}
                  onClick={() => setEnrollPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-teal-200 bg-white text-teal-900 hover:bg-teal-50 disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                  <span>السابق</span>
                </button>
                <button
                  type="button"
                  disabled={safeEnrollPage >= totalEnrollPages}
                  onClick={() => setEnrollPage((p) => Math.min(totalEnrollPages, p + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-teal-200 bg-white text-teal-900 hover:bg-teal-50 disabled:opacity-40"
                >
                  <span>التالي</span>
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
