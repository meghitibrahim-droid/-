import { useEffect, useMemo, useState } from 'react';
import { VoiceSearchButton } from './VoiceSearchButton';
import { useVoice } from '../contexts/VoiceContext';
import {
  Barcode as BarcodeIcon,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  Phone,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ScanFace,
  Search,
  Share2,
  Trash2,
  Undo2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  BEM_FEE_STATUS_OPTIONS,
  CHECKIN_METHOD_LABELS,
  DEFAULT_CLASSES_BY_LEVEL,
  LEVEL_LABELS,
  LEVEL_SHORT_PREFIX,
  LEVEL_TO_YEAR_LABEL,
  PORTAL_STATUS_OPTIONS,
  SESSION_LABELS,
  STREAM_BRANCH_SUGGESTIONS,
  type AbsenceSession,
  type AttendanceCheckin,
  type BemFeeStatus,
  type MiddleLevel,
  type NotebookCodeFormat,
  type PortalStatus,
  type SchoolSettings,
  type SchoolingSystem,
  type Student,
  type StudentGender,
  type YesNoArabic,
} from '../types/school';
import {
  compressStudentPhotoFile,
  createStudent,
  deleteStudent,
  formatTimestampTime,
  generateBarcodeCode,
  getTimestampMillis,
  getTodayDateString,
  importStudentsBulk,
  normalizeBarcode,
  normalizeBiometricId,
  normalizeGradeAverage,
  parseMinistryHtmlOrDelimited,
  quickUpdateStudentMediaAndPhone,
  recordPresentCheckin,
  removePresentCheckin,
  syncAllOfficialStudentsToFirestore,
  updateStudent,
} from '../lib/schoolService';
import { BarcodeSvg } from './BarcodeSvg';
import { QrCodeCanvas } from './QrCodeCanvas';
import { CorrespondenceBarcodeCards } from './BarcodePrintSheet';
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
import {
  generateBarcodeCardsPdf,
  shareOrDownloadPdf,
  triggerPdfDownload,
  type PdfGenerationProgress,
} from '../lib/barcodePdfExport';
import {
  copyStudentCodeForNotebook,
  getSavedNotebookCodeFormat,
  saveNotebookCodeFormat,
} from '../lib/codeCopyExport';

interface StudentsBarcodeViewProps {
  uid: string;
  students: Student[];
  checkins: AttendanceCheckin[];
  syncedCount: number;
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
  isAdmin: boolean;
  onEnrollFace?: (student: Student) => void;
  onPrintBarcodes: (studentsToPrint: Student[], codeFormat: NotebookCodeFormat) => void;
  onOpenFullScanner?: (openCamera?: boolean) => void;
}

const PAGE_SIZE = 40;

export function StudentsBarcodeView({
  uid,
  students,
  checkins,
  syncedCount,
  school,
  isAdmin,
  onEnrollFace,
  onPrintBarcodes,
  onOpenFullScanner,
}: StudentsBarcodeViewProps) {
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<'all' | MiddleLevel>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [genderFilter, setGenderFilter] = useState<'all' | StudentGender>('all');
  const [systemFilter, setSystemFilter] = useState<'all' | SchoolingSystem>('all');
  const [enrollmentFilter, setEnrollmentFilter] = useState<'active' | 'all' | 'struck_off'>('active');
  const [sortDir, setSortDir] = useState<AlphaSortDirection>('default');
  const [colState, setColState] = useState<TableColumnState>(EMPTY_TABLE_COLUMN_STATE);
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const { voiceSearchTarget, clearVoiceSearchTarget } = useVoice();

  useEffect(() => {
    if (!voiceSearchTarget || voiceSearchTarget.tab !== 'students') return;
    setSearch(voiceSearchTarget.query);
    setLevelFilter('all');
    setClassFilter('all');
    setEnrollmentFilter('all');
    setPage(1);
    clearVoiceSearchTarget(voiceSearchTarget.id);
  }, [voiceSearchTarget, clearVoiceSearchTarget]);

  // Correspondence-notebook barcode attendance station modal state
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [scanCameraActive, setScanCameraActive] = useState(true);
  const [scanDate, setScanDate] = useState(getTodayDateString());
  const [scanSession, setScanSession] = useState<AbsenceSession>('morning');
  const [scanQuery, setScanQuery] = useState('');
  const [scanBusy, setScanBusy] = useState(false);
  const [scanLastStudent, setScanLastStudent] = useState<Student | null>(null);
  const [scanBanner, setScanBanner] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  // Cloud sync state
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [syncStatusMsg, setSyncStatusMsg] = useState<string | null>(null);
  const [syncErrorMsg, setSyncErrorMsg] = useState<string | null>(null);

  // Inline quick phone/photo edit state
  const [inlinePhoneId, setInlinePhoneId] = useState<string | null>(null);
  const [inlineParentNameDraft, setInlineParentNameDraft] = useState('');
  const [inlinePhoneDraft, setInlinePhoneDraft] = useState('');
  const [inlineSavingId, setInlineSavingId] = useState<string | null>(null);
  const [rowErrorMsg, setRowErrorMsg] = useState<string | null>(null);

  // Add/Edit Student modal state (all 15 official columns + photo + parent & barcode)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [nationalId, setNationalId] = useState('');
  const [lastName, setLastName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [gender, setGender] = useState<StudentGender>('ذكر');
  const [birthDate, setBirthDate] = useState('');
  const [bornByJudgment, setBornByJudgment] = useState<YesNoArabic>('لا');
  const [birthCertType, setBirthCertType] = useState('عادي');
  const [birthRegYear, setBirthRegYear] = useState('');
  const [birthCertNumber, setBirthCertNumber] = useState('');
  const [birthPlace, setBirthPlace] = useState('');
  const [level, setLevel] = useState<MiddleLevel>('1AM');
  const [sectionNumber, setSectionNumber] = useState('1');
  const [className, setClassName] = useState('1م1');
  const [schoolingSystem, setSchoolingSystem] = useState<SchoolingSystem>('خارجي');
  const [enrollmentNumber, setEnrollmentNumber] = useState('');
  const [registrationDate, setRegistrationDate] = useState(getTodayDateString());
  const [barcode, setBarcode] = useState('');
  const [parentName, setParentName] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [biometricId, setBiometricId] = useState('');
  const [term1Average, setTerm1Average] = useState('');
  const [term2Average, setTerm2Average] = useState('');
  const [term3Average, setTerm3Average] = useState('');
  const [annualAverage, setAnnualAverage] = useState('');
  const [bemAverage, setBemAverage] = useState('');
  const [portalEmail, setPortalEmail] = useState('');
  const [portalPassword, setPortalPassword] = useState('');
  const [bemFeeStatus, setBemFeeStatus] = useState<BemFeeStatus>('');
  const [streamBranch, setStreamBranch] = useState('');
  const [portalStatus, setPortalStatus] = useState<PortalStatus>('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Bulk import modal state
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importLevel, setImportLevel] = useState<MiddleLevel>('1AM');
  const [importClass, setImportClass] = useState('1م1');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccessMsg, setImportSuccessMsg] = useState<string | null>(null);

  // Barcode preview & PDF export modal & chosen notebook format
  const [codeFormat, setCodeFormat] = useState<NotebookCodeFormat>(() => getSavedNotebookCodeFormat());
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);
  const [copyFeedbackMsg, setCopyFeedbackMsg] = useState<string | null>(null);
  const [previewStudents, setPreviewStudents] = useState<Student[] | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState<'download' | 'share' | null>(null);
  const [pdfProgress, setPdfProgress] = useState<PdfGenerationProgress | null>(null);
  const [pdfFeedback, setPdfFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );
  const [rowPdfId, setRowPdfId] = useState<string | null>(null);

  const handleCodeFormatChange = (next: NotebookCodeFormat) => {
    setCodeFormat(next);
    saveNotebookCodeFormat(next);
    setCopyFeedbackMsg(null);
  };

  const handleCopyForNotebook = async (stu: Student) => {
    setRowErrorMsg(null);
    try {
      const res = await copyStudentCodeForNotebook(stu, codeFormat);
      setCopiedRowId(stu.id);
      setCopyFeedbackMsg(
        res.outcome === 'copied_image'
          ? `تم نسخ صورة ${codeFormat === 'qr' ? 'رمز QR' : 'الكود بار'} للتلميذ ${stu.fullName} — جاهزة للصق مباشرة على دفتر المراسلة أو صفحة الطباعة.`
          : `تم تحميل ملصق ${codeFormat === 'qr' ? 'رمز QR' : 'الكود بار'} (${res.fileName}) لوضعه على دفتر المراسلة، كما تم نسخ الرمز.`,
      );
      window.setTimeout(() => {
        setCopiedRowId((prev) => (prev === stu.id ? null : prev));
      }, 2500);
    } catch (err) {
      setRowErrorMsg(err instanceof Error ? err.message : 'تعذر نسخ الرمز لدفتر المراسلة.');
    }
  };

  const classOptions = useMemo(() => {
    const relevant =
      levelFilter === 'all' ? students : students.filter((s) => s.level === levelFilter);
    const map = new Map<string, { className: string; level: MiddleLevel; sec: number }>();
    for (const s of relevant) {
      if (!map.has(s.className)) {
        map.set(s.className, {
          className: s.className,
          level: s.level,
          sec: Number.parseInt(s.sectionNumber || '0', 10) || 0,
        });
      }
    }
    const order: Record<MiddleLevel, number> = { '1AM': 1, '2AM': 2, '3AM': 3, '4AM': 4 };
    return Array.from(map.values())
      .sort((a, b) => order[a.level] - order[b.level] || a.sec - b.sec)
      .map((x) => x.className);
  }, [students, levelFilter]);

  const baseFilteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matched = students.filter((s) => {
      if (levelFilter !== 'all' && s.level !== levelFilter) return false;
      if (classFilter !== 'all' && s.className !== classFilter) return false;
      if (genderFilter !== 'all' && s.gender !== genderFilter) return false;
      if (systemFilter !== 'all' && s.schoolingSystem !== systemFilter) return false;
      const isStruck = s.enrollmentStatus === 'struck_off';
      if (enrollmentFilter === 'active' && isStruck) return false;
      if (enrollmentFilter === 'struck_off' && !isStruck) return false;
      if (q) {
        return (
          s.fullName.toLowerCase().includes(q) ||
          s.lastName.toLowerCase().includes(q) ||
          s.firstName.toLowerCase().includes(q) ||
          s.nationalId.toLowerCase().includes(q) ||
          s.barcode.toLowerCase().includes(q) ||
          s.enrollmentNumber.toLowerCase().includes(q) ||
          s.birthPlace.toLowerCase().includes(q) ||
          s.parentName.toLowerCase().includes(q) ||
          s.parentPhone.includes(q)
        );
      }
      return true;
    });
    return applyAlphaSort(matched, sortDir, (s) => s.fullName);
  }, [students, levelFilter, classFilter, genderFilter, systemFilter, enrollmentFilter, search, sortDir]);

  const todayCheckinsSet = useMemo(() => {
    const todayStr = getTodayDateString();
    return new Set(checkins.filter((c) => c.date === todayStr).map((c) => c.studentId));
  }, [checkins]);

  const studentColumns = useMemo<TableColumnDef<Student>[]>(() => {
    const gradeColors = {
      green: 'أخضر (ناجح ≥ 10)',
      red: 'أحمر (دون 10)',
      slate: 'رمادي (بدون معدل)',
    };
    return [
      {
        id: 'photoUrl',
        label: 'الصورة',
        kind: 'color_status',
        getValue: (s) => (s.photoUrl ? 'بصورة' : 'بدون صورة'),
        getColorTone: (s) => (s.photoUrl ? 'green' : 'slate'),
        colorLabels: { green: 'أخضر (توجد صورة)', slate: 'رمادي (بدون صورة)' },
      },
      {
        id: 'nationalId',
        label: 'رقم التعريف',
        kind: 'text',
        getValue: (s) => s.nationalId,
      },
      {
        id: 'lastName',
        label: 'اللقب',
        kind: 'text',
        getValue: (s) => s.lastName,
      },
      {
        id: 'firstName',
        label: 'الاسم',
        kind: 'text',
        getValue: (s) => s.firstName,
      },
      {
        id: 'parentPhone',
        label: 'هاتف ولي الأمر',
        kind: 'color_status',
        getValue: (s) => s.parentPhone || '',
        getColorTone: (s) => (s.parentPhone.trim() ? 'green' : 'amber'),
        colorLabels: { green: 'أخضر (هاتف مسجل)', amber: 'برتقالي (هاتف غير مسجل)' },
      },
      {
        id: 'gender',
        label: 'الجنس',
        kind: 'category',
        getValue: (s) => s.gender,
        getColorTone: (s) => (s.gender === 'ذكر' ? 'blue' : 'red'),
        colorLabels: { blue: 'أزرق (ذكر)', red: 'أحمر (أنثى)' },
      },
      {
        id: 'birthDate',
        label: 'تاريخ الازدياد',
        kind: 'date',
        getValue: (s) => s.birthDate,
      },
      {
        id: 'bornByJudgment',
        label: 'مولود بحكم',
        kind: 'category',
        getValue: (s) => s.bornByJudgment,
      },
      {
        id: 'birthCertType',
        label: 'عقد الميلاد',
        kind: 'category',
        getValue: (s) => s.birthCertType,
      },
      {
        id: 'birthRegYear',
        label: 'سنة التسجيل في سجل الولادات',
        kind: 'number',
        getValue: (s) => s.birthRegYear,
      },
      {
        id: 'birthCertNumber',
        label: 'رقم عقد الميلاد',
        kind: 'text',
        getValue: (s) => s.birthCertNumber,
      },
      {
        id: 'birthPlace',
        label: 'مكان الازدياد',
        kind: 'category',
        getValue: (s) => s.birthPlace,
      },
      {
        id: 'yearLabel',
        label: 'السنة',
        kind: 'category',
        getValue: (s) => s.yearLabel || LEVEL_TO_YEAR_LABEL[s.level],
      },
      {
        id: 'className',
        label: 'القسم',
        kind: 'category',
        getValue: (s) => s.className,
      },
      {
        id: 'schoolingSystem',
        label: 'نظام التمدرس',
        kind: 'category',
        getValue: (s) => s.schoolingSystem,
      },
      {
        id: 'enrollmentNumber',
        label: 'رقم القيد',
        kind: 'text',
        getValue: (s) => s.enrollmentNumber,
      },
      {
        id: 'registrationDate',
        label: 'تاريخ التسجيل',
        kind: 'date',
        getValue: (s) => s.registrationDate,
      },
      {
        id: 'barcode',
        label: codeFormat === 'qr' ? 'رمز QR دفتر المراسلة' : 'كود بار دفتر المراسلة',
        kind: 'color_status',
        getValue: (s) => s.barcode,
        getColorTone: (s) => (todayCheckinsSet.has(s.id) ? 'green' : 'blue'),
        colorLabels: { green: 'أخضر (حاضر اليوم)', blue: 'أزرق (غير ممسوح اليوم)' },
      },
      {
        id: 'term1Average',
        label: 'معدل ف1',
        kind: 'grade',
        getValue: (s) => s.term1Average,
        colorLabels: gradeColors,
      },
      {
        id: 'term2Average',
        label: 'معدل ف2',
        kind: 'grade',
        getValue: (s) => s.term2Average,
        colorLabels: gradeColors,
      },
      {
        id: 'term3Average',
        label: 'معدل ف3',
        kind: 'grade',
        getValue: (s) => s.term3Average,
        colorLabels: gradeColors,
      },
      {
        id: 'annualAverage',
        label: 'المعدل السنوي',
        kind: 'grade',
        getValue: (s) => s.annualAverage,
        colorLabels: gradeColors,
      },
      {
        id: 'bemAverage',
        label: 'معدل الشهادة (4م)',
        kind: 'grade',
        getValue: (s) => s.bemAverage,
        colorLabels: gradeColors,
      },
      {
        id: 'absenceCount',
        label: 'الغيابات',
        kind: 'number',
        getValue: (s) => s.absenceCount,
        getColorTone: (s) =>
          s.absenceCount >= 3 ? 'red' : s.absenceCount > 0 ? 'amber' : 'green',
        colorLabels: {
          green: 'أخضر (0 غياب)',
          amber: 'برتقالي (1 - 2 غياب)',
          red: 'أحمر (3+ غيابات)',
        },
      },
    ];
  }, [todayCheckinsSet, codeFormat]);

  const filteredStudents = useMemo(
    () => applyTableColumnControls(baseFilteredStudents, studentColumns, colState),
    [baseFilteredStudents, studentColumns, colState],
  );

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    setPage(1);
  }, [search, levelFilter, classFilter, genderFilter, systemFilter, enrollmentFilter, sortDir, colState]);

  const sessionCheckinsMap = useMemo(() => {
    const map = new Map<string, AttendanceCheckin>();
    for (const c of checkins) {
      if (c.date === scanDate && c.session === scanSession) {
        map.set(c.studentId, c);
      }
    }
    return map;
  }, [checkins, scanDate, scanSession]);

  const recentModalCheckins = useMemo(() => {
    return checkins
      .filter((c) => c.date === scanDate && c.session === scanSession)
      .slice()
      .sort((a, b) => getTimestampMillis(b.scannedAt) - getTimestampMillis(a.scannedAt))
      .slice(0, 12);
  }, [checkins, scanDate, scanSession]);

  const scanSuggestions = useMemo(() => {
    const q = scanQuery.trim().toLowerCase();
    if (!q) return [];
    const stripped = q.replace(/^stu[_-]?/i, '');
    return students
      .filter(
        (s) =>
          s.barcode.toLowerCase().includes(q) ||
          s.nationalId.toLowerCase().includes(stripped) ||
          s.enrollmentNumber.toLowerCase().includes(stripped) ||
          s.fullName.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [scanQuery, students]);

  const findStudentByBarcodeToken = (rawText: string): Student | null => {
    const cleaned = rawText.trim();
    if (!cleaned) return null;
    const normalized = normalizeBarcode(cleaned);
    const stripped = cleaned.replace(/^STU[_-]?/i, '').trim();
    const strippedUpper = stripped.toUpperCase();

    const exact = students.find(
      (s) =>
        s.barcode.toUpperCase() === normalized ||
        s.barcode.toUpperCase() === strippedUpper ||
        s.nationalId.toUpperCase() === normalized ||
        s.nationalId.toUpperCase() === strippedUpper ||
        (s.enrollmentNumber && s.enrollmentNumber.toUpperCase() === strippedUpper),
    );
    if (exact) return exact;

    const byName = students.filter((s) =>
      s.fullName.toLowerCase().includes(cleaned.toLowerCase()),
    );
    if (byName.length === 1) return byName[0];
    return null;
  };

  const handleScanMarkPresent = async (stu: Student) => {
    setScanBusy(true);
    setScanError(null);
    try {
      const res = await recordPresentCheckin(uid, stu, {
        date: scanDate,
        session: scanSession,
        method: 'barcode',
      });
      setScanLastStudent(stu);
      setScanBanner(
        res.alreadyCheckedIn
          ? `تم تسجيل حضور التلميذ(ة) ${stu.fullName} (${stu.className}) مسبقاً في هذه الفترة.`
          : `تم تسجيل حضور ${stu.fullName} (${stu.className}) بنجاح بكود بار دفتر المراسلة.`,
      );
      setScanQuery('');
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'تعذر تسجيل الحضور.');
    } finally {
      setScanBusy(false);
    }
  };

  const handleScanUndoPresent = async (stu: Student) => {
    setScanBusy(true);
    setScanError(null);
    try {
      await removePresentCheckin(scanDate, scanSession, stu.id);
      setScanBanner(`تم إلغاء تسجيل حضور ${stu.fullName} (${stu.className}).`);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'تعذر إلغاء الحضور.');
    } finally {
      setScanBusy(false);
    }
  };

  const handleModalCameraDetected = async (code: string) => {
    setScanQuery(code);
    const found = findStudentByBarcodeToken(code);
    if (!found) {
      setScanLastStudent(null);
      setScanError(`الكود بار الممسوح غير مرتبط بأي تلميذ: "${code}"`);
      return;
    }
    await handleScanMarkPresent(found);
  };

  const handleModalManualSubmit = async () => {
    const q = scanQuery.trim();
    if (!q) return;
    setScanError(null);
    const found = findStudentByBarcodeToken(q);
    if (!found) {
      setScanError(`لم يتم العثور على تلميذ مطابق للرمز أو الاسم: "${q}"`);
      return;
    }
    await handleScanMarkPresent(found);
  };

  const paginatedStudents = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredStudents.slice(start, start + PAGE_SIZE);
  }, [filteredStudents, safePage]);

  const selectedStudents = useMemo(
    () => filteredStudents.filter((s) => selectedIds[s.id]),
    [filteredStudents, selectedIds],
  );

  const unsyncedCount = useMemo(
    () => students.filter((s) => !s.syncedToCloud).length,
    [students],
  );

  const handleSyncAllToCloud = async () => {
    setSyncingCloud(true);
    setSyncErrorMsg(null);
    setSyncStatusMsg('جاري التحقق وتحضير الدفعات...');
    try {
      const res = await syncAllOfficialStudentsToFirestore(uid, (done, target) => {
        setSyncStatusMsg(`تم تسجيل ${done} من أصل ${target} تلميذ في قاعدة البيانات السحابية...`);
      });
      if (res.inserted === 0) {
        setSyncStatusMsg(`جميع التلاميذ (${res.total}) مسجلون ومزامنون في السحابة بالفعل.`);
      } else {
        setSyncStatusMsg(
          `تم تسجيل ${res.inserted} تلميذ إضافي بنجاح (الإجمالي في السحابة: ${res.total}).`,
        );
      }
    } catch (err) {
      setSyncErrorMsg(err instanceof Error ? err.message : 'تعذر إتمام المزامنة السحابية.');
      setSyncStatusMsg(null);
    } finally {
      setSyncingCloud(false);
    }
  };

  const handleQuickRowPhotoUpload = async (
    stu: Student,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRowErrorMsg(null);
    setInlineSavingId(stu.id);
    try {
      const compressed = await compressStudentPhotoFile(file);
      await quickUpdateStudentMediaAndPhone(uid, stu, { photoUrl: compressed });
    } catch (err) {
      setRowErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ صورة التلميذ.');
    } finally {
      setInlineSavingId(null);
    }
  };

  const handleSaveInlinePhone = async (stu: Student) => {
    setRowErrorMsg(null);
    setInlineSavingId(stu.id);
    try {
      await quickUpdateStudentMediaAndPhone(uid, stu, {
        parentName: inlineParentNameDraft.trim() || stu.parentName,
        parentPhone: inlinePhoneDraft.trim(),
      });
      setInlinePhoneId(null);
    } catch (err) {
      setRowErrorMsg(err instanceof Error ? err.message : 'تعذر تحديث رقم الهاتف.');
    } finally {
      setInlineSavingId(null);
    }
  };

  const openCreateModal = () => {
    const code = generateBarcodeCode('1AM');
    setEditingStudent(null);
    setNationalId(code);
    setLastName('');
    setFirstName('');
    setGender('ذكر');
    setBirthDate('');
    setBornByJudgment('لا');
    setBirthCertType('عادي');
    setBirthRegYear('');
    setBirthCertNumber('');
    setBirthPlace('غليزان');
    setLevel('1AM');
    setSectionNumber('1');
    setClassName('1م1');
    setSchoolingSystem('خارجي');
    setEnrollmentNumber('');
    setRegistrationDate(getTodayDateString());
    setBarcode(code);
    setParentName('');
    setParentPhone('');
    setPhotoUrl('');
    setBiometricId('');
    setTerm1Average('');
    setTerm2Average('');
    setTerm3Average('');
    setAnnualAverage('');
    setBemAverage('');
    setPortalEmail('');
    setPortalPassword('');
    setBemFeeStatus('');
    setStreamBranch('');
    setPortalStatus('');
    setNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (stu: Student) => {
    setEditingStudent(stu);
    setNationalId(stu.nationalId || stu.barcode);
    setLastName(stu.lastName);
    setFirstName(stu.firstName);
    setGender(stu.gender || 'ذكر');
    setBirthDate(stu.birthDate || '');
    setBornByJudgment(stu.bornByJudgment || 'لا');
    setBirthCertType(stu.birthCertType || 'عادي');
    setBirthRegYear(stu.birthRegYear || '');
    setBirthCertNumber(stu.birthCertNumber || '');
    setBirthPlace(stu.birthPlace || '');
    setLevel(stu.level);
    setSectionNumber(stu.sectionNumber || '1');
    setClassName(stu.className);
    setSchoolingSystem(stu.schoolingSystem || 'خارجي');
    setEnrollmentNumber(stu.enrollmentNumber || '');
    setRegistrationDate(stu.registrationDate || getTodayDateString());
    setBarcode(stu.barcode);
    setParentName(stu.parentName);
    setParentPhone(stu.parentPhone);
    setPhotoUrl(stu.photoUrl || '');
    setBiometricId(stu.biometricId || '');
    setTerm1Average(stu.term1Average || '');
    setTerm2Average(stu.term2Average || '');
    setTerm3Average(stu.term3Average || '');
    setAnnualAverage(stu.annualAverage || '');
    setBemAverage(stu.bemAverage || '');
    setPortalEmail(stu.portalEmail || '');
    setPortalPassword(stu.portalPassword || '');
    setBemFeeStatus(stu.bemFeeStatus || '');
    setStreamBranch(stu.streamBranch || '');
    setPortalStatus(stu.portalStatus || '');
    setNotes(stu.notes);
    setFormError(null);
    setModalOpen(true);
  };

  const handleModalPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);
    try {
      const compressed = await compressStudentPhotoFile(file);
      setPhotoUrl(compressed);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر معالجة الصورة.');
    }
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    const fullName = `${lastName.trim()} ${firstName.trim()}`.trim();

    try {
      const payload = {
        nationalId: nationalId || barcode,
        lastName,
        firstName,
        fullName,
        gender,
        birthDate,
        bornByJudgment,
        birthCertType,
        birthRegYear,
        birthCertNumber,
        birthPlace,
        yearLabel: LEVEL_TO_YEAR_LABEL[level],
        sectionNumber,
        level,
        className,
        schoolingSystem,
        enrollmentNumber,
        registrationDate,
        barcode,
        parentName: parentName.trim() || `ولي التلميذ (${lastName.trim()})`,
        parentPhone,
        photoUrl,
        biometricId,
        biometricCredentialId: editingStudent?.biometricCredentialId || '',
        faceDescriptor: editingStudent?.faceDescriptor || '',
        term1Average: normalizeGradeAverage(term1Average),
        term2Average: normalizeGradeAverage(term2Average),
        term3Average: normalizeGradeAverage(term3Average),
        annualAverage: normalizeGradeAverage(annualAverage),
        bemAverage: level === '4AM' ? normalizeGradeAverage(bemAverage) : '',
        portalEmail,
        portalPassword,
        bemFeeStatus,
        streamBranch,
        portalStatus,
        notes,
      };

      if (editingStudent) {
        await updateStudent(uid, editingStudent, payload);
      } else {
        await createStudent(uid, payload);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'تعذر حفظ بيانات التلميذ.');
    } finally {
      setSaving(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportSuccessMsg(null);
    const text = await file.text();
    setImportText(text);
  };

  const handleBulkImport = async () => {
    setImportError(null);
    setImportSuccessMsg(null);
    if (!importText.trim()) {
      setImportError('يرجى اختيار ملف قائمة التلاميذ أو لصق البيانات أولاً.');
      return;
    }

    const parsed = parseMinistryHtmlOrDelimited(importText, importLevel, importClass);
    if (parsed.length === 0) {
      setImportError('لم يتم العثور على أسطر صالحة للاستيراد.');
      return;
    }

    setImporting(true);
    try {
      const count = await importStudentsBulk(uid, parsed);
      if (count === 0) {
        setImportError('تعذر استيراد التلاميذ؛ تحقق من صيغة البيانات.');
      } else {
        setImportSuccessMsg(`تم استيراد وتسجيل (${count}) تلميذ في قاعدة البيانات بنجاح.`);
        setImportText('');
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'فشل الاستيراد.');
    } finally {
      setImporting(false);
    }
  };

  const allPageSelected =
    paginatedStudents.length > 0 && paginatedStudents.every((s) => selectedIds[s.id]);

  const toggleSelectPage = () => {
    const next = { ...selectedIds };
    if (allPageSelected) {
      paginatedStudents.forEach((s) => delete next[s.id]);
    } else {
      paginatedStudents.forEach((s) => {
        next[s.id] = true;
      });
    }
    setSelectedIds(next);
  };

  const getBatchPrintTargets = (): Student[] => {
    const targets = selectedStudents.length > 0 ? selectedStudents : filteredStudents;
    return targets.length > 120 ? targets.slice(0, 120) : targets;
  };

  const handlePreviewPrint = () => {
    setPdfFeedback(null);
    setPreviewStudents(getBatchPrintTargets());
  };

  const handleExportPdf = async (
    mode: 'download' | 'share',
    targetList: Student[],
    singleRowId?: string,
  ) => {
    if (targetList.length === 0) return;
    setPdfFeedback(null);
    setRowErrorMsg(null);
    setPdfBusy(mode);
    setPdfProgress({ currentPage: 1, totalPages: Math.ceil(targetList.length / 8) });
    if (singleRowId) {
      setRowPdfId(singleRowId);
    }

    try {
      const result = await generateBarcodeCardsPdf(
        targetList,
        school,
        (prog) => {
          setPdfProgress(prog);
        },
        codeFormat,
      );

      if (mode === 'download') {
        triggerPdfDownload(result.blob, result.fileName);
        setPdfFeedback({
          kind: 'success',
          text: `تم إنشاء وتنزيل ملف PDF بنجاح (${result.pageCount} ${result.pageCount === 1 ? 'صفحة' : 'صفحات'} · ${result.fileName}).`,
        });
      } else {
        const outcome = await shareOrDownloadPdf(result, school.schoolName);
        if (outcome === 'shared') {
          setPdfFeedback({
            kind: 'success',
            text: `تمت مشاركة ملف PDF (${result.fileName}) بنجاح.`,
          });
        } else if (outcome === 'downloaded') {
          setPdfFeedback({
            kind: 'success',
            text: `تم تنزيل ملف PDF (${result.fileName}) على جهازك.`,
          });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر إنشاء ملف PDF لملصقات كود البار.';
      setPdfFeedback({ kind: 'error', text: msg });
      if (singleRowId) {
        setRowErrorMsg(msg);
      }
    } finally {
      setPdfBusy(null);
      setPdfProgress(null);
      setRowPdfId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <section className="card-sculpted bg-white/95 border border-teal-200/80 shadow-2xs p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              القائمة الرسمية للتلاميذ مع الصور وأرقام الأولياء ({students.length} تلميذ)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              جميع الأعمدة الـ 15 · إضافة صورة شخصية مباشرة · تعديل سريع لهاتف ولي الأمر · طباعة ونسخ كود بار أو QR لدفتر المراسلة ·{' '}
              <span className="font-mono tabular-nums text-teal-800 font-semibold">
                في السحابة: {syncedCount} / {students.length}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {unsyncedCount > 0 && (
              <button
                type="button"
                disabled={syncingCloud}
                onClick={handleSyncAllToCloud}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl rounded-tr-2xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                <CloudUpload className="w-4 h-4" />
                <span>
                  {syncingCloud
                    ? 'جاري تسجيل الأسماء في السحابة...'
                    : `حفظ ومزامنة الكل (${unsyncedCount})`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setScanError(null);
                setScanBanner(null);
                setScanCameraActive(true);
                setScanModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-emerald-600 to-teal-600 text-white text-xs font-semibold hover:from-emerald-700 hover:to-teal-700 transition-colors whitespace-nowrap shrink-0"
            >
              <QrCode className="w-4 h-4" />
              <span>مسح كود بار الحضور</span>
            </button>

            <button
              type="button"
              onClick={handlePreviewPrint}
              disabled={filteredStudents.length === 0 || pdfBusy !== null}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-amber-200 bg-amber-50 text-amber-950 text-xs font-semibold hover:bg-amber-100 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4 text-amber-700" />
              <span>
                {selectedStudents.length > 0
                  ? `معاينة وطباعة المحددين (${selectedStudents.length})`
                  : filteredStudents.length > 120
                    ? `معاينة أول 120 (${filteredStudents.length})`
                    : `معاينة وطباعة المعروض (${filteredStudents.length})`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportPdf('download', getBatchPrintTargets())}
              disabled={filteredStudents.length === 0 || pdfBusy !== null}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-cyan-200 bg-cyan-50 text-cyan-950 text-xs font-semibold hover:bg-cyan-100 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4 text-cyan-700" />
              <span>
                {pdfBusy === 'download' && pdfProgress && !previewStudents
                  ? `جاري PDF (${pdfProgress.currentPage}/${pdfProgress.totalPages})...`
                  : selectedStudents.length > 0
                    ? `تنزيل PDF (${selectedStudents.length})`
                    : filteredStudents.length > 120
                      ? `تنزيل PDF (أول 120)`
                      : `تنزيل PDF (${filteredStudents.length})`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setImportError(null);
                setImportSuccessMsg(null);
                setImportOpen(true);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-950 text-xs font-semibold hover:bg-indigo-100 transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-indigo-700" />
              <span>استيراد (Excel / HTML)</span>
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700 transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة تلميذ</span>
            </button>
          </div>
        </div>

        {/* Code Type Chooser for Correspondence Notebook */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-gradient-to-l from-teal-50 via-cyan-50/60 to-emerald-50/60 border border-teal-200/80">
          <div className="text-xs">
            <div className="font-bold text-teal-950">
              صيغة الرمز المستقل لدفتر المراسلة (اختر واحداً فقط للنسخ أو الطباعة)
            </div>
            <div className="text-teal-800/80 mt-0.5">
              يمكنك اختيار الكود بار التقليدي أو رمز QR السريع ثم نسخ بطاقة كل تلميذ مباشرة للصقها على دفتر المراسلة.
            </div>
          </div>

          <div
            className="inline-flex items-center gap-1.5 p-1 rounded-xl bg-white border border-teal-200 shadow-xs"
            role="group"
            aria-label="اختيار صيغة الرمز لدفتر المراسلة"
          >
            <button
              type="button"
              onClick={() => handleCodeFormatChange('barcode')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                codeFormat === 'barcode'
                  ? 'bg-teal-700 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-teal-50'
              }`}
            >
              <BarcodeIcon className="w-3.5 h-3.5" />
              <span>كود بار (خطوط)</span>
            </button>
            <button
              type="button"
              onClick={() => handleCodeFormatChange('qr')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                codeFormat === 'qr'
                  ? 'bg-teal-700 text-white shadow-xs'
                  : 'text-slate-700 hover:bg-teal-50'
              }`}
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>رمز QR (مربع)</span>
            </button>
          </div>
        </div>

        {(syncStatusMsg || copyFeedbackMsg || (!previewStudents && pdfFeedback?.kind === 'success')) && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 font-medium">
            {copyFeedbackMsg || syncStatusMsg || pdfFeedback?.text}
          </div>
        )}
        {(syncErrorMsg || rowErrorMsg || (!previewStudents && pdfFeedback?.kind === 'error')) && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
            {syncErrorMsg || rowErrorMsg || pdfFeedback?.text}
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-teal-100">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث باللقب، الاسم، رقم التعريف، الهاتف، مكان الازدياد..."
              className="w-full pr-9 pl-9 py-2 text-xs border field-aqua"
            />
            <VoiceSearchButton onTranscript={(txt) => setSearch(txt)} />
          </div>

          <select
            value={levelFilter}
            onChange={(e) => {
              setLevelFilter(e.target.value as 'all' | MiddleLevel);
              setClassFilter('all');
            }}
            className="px-3 py-2 text-xs border field-aqua font-medium text-teal-950"
            aria-label="تصفية حسب السنة"
          >
            <option value="all">كل السنوات ({students.length})</option>
            {Object.entries(LEVEL_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="px-3 py-2 text-xs border field-aqua font-medium text-teal-950"
            aria-label="تصفية حسب القسم"
          >
            <option value="all">كل الأقسام ({classOptions.length})</option>
            {classOptions.map((cls) => (
              <option key={cls} value={cls}>
                {cls}
              </option>
            ))}
          </select>

          <select
            value={genderFilter}
            onChange={(e) => setGenderFilter(e.target.value as 'all' | StudentGender)}
            className="px-3 py-2 text-xs border field-aqua font-medium text-teal-950"
            aria-label="تصفية حسب الجنس"
          >
            <option value="all">الجنس: الكل</option>
            <option value="ذكر">ذكر</option>
            <option value="أنثى">أنثى</option>
          </select>

          <select
            value={systemFilter}
            onChange={(e) => setSystemFilter(e.target.value as 'all' | SchoolingSystem)}
            className="px-3 py-2 text-xs border field-aqua font-medium text-teal-950"
            aria-label="تصفية حسب نظام التمدرس"
          >
            <option value="all">النظام: الكل</option>
            <option value="خارجي">خارجي</option>
            <option value="نصف داخلي">نصف داخلي</option>
          </select>

          <select
            value={enrollmentFilter}
            onChange={(e) => setEnrollmentFilter(e.target.value as 'active' | 'all' | 'struck_off')}
            className="px-3 py-2 text-xs border field-aqua font-medium text-teal-950"
            aria-label="تصفية حسب الوضعية في القوائم الرسمية"
          >
            <option value="active">القائمة الرسمية (النشطون)</option>
            <option value="struck_off">المشطوبون فقط</option>
            <option value="all">الكل (مع المشطوبين)</option>
          </select>

          <TableSortSelect value={sortDir} onChange={setSortDir} />

          <span className="text-xs font-semibold text-teal-900 mr-auto tabular-nums">
            المعروض: {filteredStudents.length} تلميذ
          </span>
        </div>
      </section>

      {/* Full 15-Column + Photo + Inline Phone Table */}
      <section className="card-sculpted bg-white/95 border border-teal-200/80 shadow-2xs overflow-hidden">
        <TableActiveControlsBar
          columns={studentColumns}
          state={colState}
          onResetAll={() => setColState(EMPTY_TABLE_COLUMN_STATE)}
        />
        {filteredStudents.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700 mb-1">لا توجد نتائج مطابقة</p>
            <p className="text-xs text-slate-500">
              عدّل خيارات البحث والتصفية أو أضف تلميذاً جديداً.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse whitespace-nowrap">
                <thead>
                  <tr className="bg-teal-50/60 border-b border-teal-200/80 text-[11px] font-bold text-teal-950">
                    <th className="py-3 px-3 w-10">
                      <button
                        type="button"
                        onClick={toggleSelectPage}
                        aria-label="تحديد الصفحة الحالية"
                        className={`w-5 h-5 rounded border inline-flex items-center justify-center ${
                          allPageSelected
                            ? 'bg-teal-700 border-teal-700 text-white'
                            : 'bg-white border-teal-300'
                        }`}
                      >
                        {allPageSelected && <Check className="w-3.5 h-3.5" />}
                      </button>
                    </th>
                    <th className="py-3 px-3">#</th>
                    {studentColumns.map((col) => (
                      <ColumnTh
                        key={col.id}
                        column={col}
                        allRows={baseFilteredStudents}
                        state={colState}
                        onChangeState={setColState}
                      />
                    ))}
                    <th className="py-3 px-3 text-left">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {paginatedStudents.map((stu, idx) => {
                    const isChecked = Boolean(selectedIds[stu.id]);
                    const rowNumber = (safePage - 1) * PAGE_SIZE + idx + 1;
                    const isEditingPhone = inlinePhoneId === stu.id;
                    const isSavingRow = inlineSavingId === stu.id;
                    return (
                      <tr key={stu.id} className="hover:bg-teal-50/40 transition-colors">
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedIds((prev) => ({ ...prev, [stu.id]: !prev[stu.id] }))
                            }
                            aria-label={`تحديد ${stu.fullName}`}
                            className={`w-5 h-5 rounded border inline-flex items-center justify-center ${
                              isChecked
                                ? 'bg-teal-700 border-teal-700 text-white'
                                : 'bg-white border-teal-300'
                            }`}
                          >
                            {isChecked && <Check className="w-3.5 h-3.5" />}
                          </button>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-400 tabular-nums">
                          {rowNumber}
                        </td>
                        <td className="py-2.5 px-3">
                          <label
                            className="relative inline-flex items-center group cursor-pointer"
                            title="تغيير أو إضافة صورة التلميذ"
                          >
                            <StudentAvatar
                              name={stu.fullName}
                              photoUrl={stu.photoUrl}
                              gender={stu.gender}
                              size="sm"
                            />
                            <span className="absolute -bottom-1 -left-1 w-4 h-4 rounded-full bg-white border border-teal-300 flex items-center justify-center text-teal-700 group-hover:bg-teal-700 group-hover:text-white group-hover:border-teal-700 transition-colors">
                              <Camera className="w-2.5 h-2.5" />
                            </span>
                            <input
                              type="file"
                              accept="image/*"
                              disabled={isSavingRow}
                              onChange={(e) => void handleQuickRowPhotoUpload(stu, e)}
                              className="hidden"
                            />
                          </label>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-800 tabular-nums" dir="ltr">
                          {stu.nationalId}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-slate-900">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span>{stu.lastName}</span>
                            {stu.enrollmentStatus === 'struck_off' && (
                              <span
                                className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-700 text-white"
                                title={stu.struckOffReason || 'مشطوب من القوائم الرسمية'}
                              >
                                مشطوب
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">{stu.firstName}</td>
                        <td className="py-2.5 px-3">
                          {isEditingPhone ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={inlineParentNameDraft}
                                onChange={(e) => setInlineParentNameDraft(e.target.value)}
                                placeholder="اسم الولي"
                                className="px-2 py-1 border field-aqua text-xs w-28"
                              />
                              <input
                                type="text"
                                value={inlinePhoneDraft}
                                onChange={(e) => setInlinePhoneDraft(e.target.value)}
                                placeholder="055..."
                                className="px-2 py-1 border field-aqua font-mono text-xs w-28"
                                dir="ltr"
                                autoFocus
                              />
                              <button
                                type="button"
                                disabled={isSavingRow}
                                onClick={() => void handleSaveInlinePhone(stu)}
                                className="px-2.5 py-1 rounded-lg bg-teal-700 text-white font-semibold hover:bg-teal-800"
                              >
                                حفظ
                              </button>
                              <button
                                type="button"
                                onClick={() => setInlinePhoneId(null)}
                                className="p-1 text-slate-500 hover:text-slate-800"
                                aria-label="إلغاء"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setInlinePhoneId(stu.id);
                                setInlineParentNameDraft(stu.parentName);
                                setInlinePhoneDraft(stu.parentPhone);
                              }}
                              className="text-right group hover:bg-slate-100 rounded-lg px-2 py-1 -mx-2 transition-colors"
                              title="اضغط لإضافة أو تعديل رقم هاتف الولي"
                            >
                              <div className="font-medium text-slate-800 flex items-center gap-1">
                                <span>{stu.parentName}</span>
                              </div>
                              <div className="font-mono tabular-nums flex items-center gap-1 mt-0.5" dir="ltr">
                                <Phone className="w-3 h-3 text-slate-400 group-hover:text-blue-700" />
                                <span
                                  className={
                                    stu.parentPhone
                                      ? 'text-slate-700 font-medium'
                                      : 'text-amber-700 font-sans'
                                  }
                                >
                                  {stu.parentPhone || 'إضافة رقم الهاتف'}
                                </span>
                              </div>
                            </button>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">{stu.gender}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-700 tabular-nums" dir="ltr">
                          {stu.birthDate || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">{stu.bornByJudgment}</td>
                        <td className="py-2.5 px-3 text-slate-700">{stu.birthCertType}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-700 tabular-nums">
                          {stu.birthRegYear || '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-700 tabular-nums" dir="ltr">
                          {stu.birthCertNumber || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">{stu.birthPlace || '—'}</td>
                        <td className="py-2.5 px-3 font-medium text-slate-800">{stu.yearLabel}</td>
                        <td className="py-2.5 px-3 font-semibold text-blue-900">
                          {stu.sectionNumber} ({stu.className})
                        </td>
                        <td className="py-2.5 px-3 text-slate-700">{stu.schoolingSystem}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-800 tabular-nums">
                          {stu.enrollmentNumber || '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-700 tabular-nums" dir="ltr">
                          {stu.registrationDate || '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="inline-flex items-center gap-2 bg-white border border-teal-200/80 rounded-xl px-2.5 py-1.5 shadow-2xs">
                            {codeFormat === 'barcode' ? (
                              <BarcodeSvg value={stu.barcode} height={26} width={1.0} fontSize={8} />
                            ) : (
                              <div className="flex items-center gap-2">
                                <QrCodeCanvas value={stu.barcode} size={42} />
                                <span className="font-mono text-[10px] font-semibold text-slate-700" dir="ltr">
                                  {stu.barcode}
                                </span>
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleCopyForNotebook(stu)}
                              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 ${
                                copiedRowId === stu.id
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-teal-50 text-teal-900 border border-teal-200 hover:bg-teal-100'
                              }`}
                              title={
                                codeFormat === 'qr'
                                  ? 'نسخ رمز QR للصق على دفتر المراسلة'
                                  : 'نسخ الكود بار للصق على دفتر المراسلة'
                              }
                            >
                              {copiedRowId === stu.id ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>تم النسخ</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>نسخ للدفتر</span>
                                </>
                              )}
                            </button>
                          </div>
                          {sessionCheckinsMap.has(stu.id) && (
                            <div className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                              <CheckCircle2 className="w-3 h-3 shrink-0" />
                              <span>حاضر اليوم</span>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums" dir="ltr">
                          {stu.term1Average ? (
                            <span
                              className={
                                Number(stu.term1Average) >= 10
                                  ? 'text-emerald-800 font-semibold'
                                  : 'text-red-700 font-semibold'
                              }
                            >
                              {stu.term1Average}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700" dir="ltr">
                          {stu.term2Average || <span className="text-slate-400">—</span>}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700" dir="ltr">
                          {stu.term3Average || <span className="text-slate-400">—</span>}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums font-semibold text-slate-900" dir="ltr">
                          {stu.annualAverage || <span className="text-slate-400 font-normal">—</span>}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums" dir="ltr">
                          {stu.level === '4AM' ? (
                            stu.bemAverage ? (
                              <span className="text-blue-900 font-semibold">{stu.bemAverage}</span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )
                          ) : (
                            <span className="font-sans text-[11px] text-slate-400">خاص بـ 4م</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums">
                          <span className={stu.absenceCount >= 3 ? 'text-red-700 font-bold' : 'text-slate-800'}>
                            {stu.absenceCount} غياب
                          </span>
                          <span className="mx-1 text-slate-400">·</span>
                          <span className="text-slate-600">{stu.lateCount} تأخر</span>
                        </td>
                        <td className="py-2.5 px-3 text-left">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setPdfFeedback(null);
                                setPreviewStudents([stu]);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50/70 text-amber-950 hover:bg-amber-100 font-medium whitespace-nowrap"
                              title="معاينة أو طباعة بطاقة دفتر المراسلة"
                            >
                              <Printer className="w-3.5 h-3.5 text-amber-700" />
                              <span>طباعة</span>
                            </button>
                            <button
                              type="button"
                              disabled={pdfBusy !== null}
                              onClick={() => void handleExportPdf('download', [stu], stu.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cyan-200 bg-cyan-50 text-cyan-950 hover:bg-cyan-100 font-semibold disabled:opacity-50 whitespace-nowrap"
                              title="تنزيل بطاقة كود بار التلميذ بصيغة PDF"
                            >
                              <Download className="w-3.5 h-3.5 text-cyan-700" />
                              <span>{rowPdfId === stu.id ? '...' : 'PDF'}</span>
                            </button>
                            {onEnrollFace && (
                              <button
                                type="button"
                                onClick={() => onEnrollFace(stu)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-medium ${
                                  stu.faceDescriptor
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                    : 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                                }`}
                                title={
                                  stu.faceDescriptor
                                    ? 'ملامح الوجه مسجلة (انقر للتحديث)'
                                    : 'تسجيل ملامح الوجه لهذا التلميذ'
                                }
                              >
                                <ScanFace className="w-3.5 h-3.5" />
                                <span>{stu.faceDescriptor ? 'ملامح مسجلة' : 'تسجيل الملامح'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(stu)}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                              aria-label="تعديل بيانات التلميذ"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            {isAdmin && stu.syncedToCloud && (
                              confirmDeleteId === stu.id ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await deleteStudent(stu.id);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="px-2 py-1 rounded bg-red-700 text-white text-xs font-medium"
                                >
                                  تأكيد
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(stu.id)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50"
                                  aria-label="حذف التلميذ"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-4 py-3 border-t border-teal-200/70 bg-teal-50/60 flex flex-wrap items-center justify-between gap-3 text-xs text-teal-900">
              <div className="tabular-nums">
                عرض {(safePage - 1) * PAGE_SIZE + 1} إلى{' '}
                {Math.min(safePage * PAGE_SIZE, filteredStudents.length)} من أصل{' '}
                {filteredStudents.length} تلميذ
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-teal-200 bg-white text-teal-900 hover:bg-teal-50 disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                  <span>السابق</span>
                </button>
                <span className="font-mono tabular-nums px-2">
                  صفحة {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-teal-200 bg-white text-teal-900 hover:bg-teal-50 disabled:opacity-40"
                >
                  <span>التالي</span>
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Add/Edit Student Modal (All 15 Official Columns + Photo + Parent Contact) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-teal-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="card-sculpted bg-white border border-teal-200 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-5 border-b border-teal-100 bg-gradient-to-l from-teal-50/70 to-white flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingStudent ? 'تعديل ملف التلميذ (الصورة والهاتف والبيانات الرسمية)' : 'إضافة تلميذ جديد'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStudent} className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Photo Upload Row */}
              <div className="flex flex-wrap items-center gap-4 p-4 rounded-2xl bg-gradient-to-l from-teal-50/70 to-cyan-50/40 border border-teal-200">
                <StudentAvatar
                  name={`${lastName} ${firstName}`.trim() || 'تلميذ'}
                  photoUrl={photoUrl}
                  gender={gender}
                  size="xl"
                />
                <div className="flex-1 min-w-[200px] space-y-2">
                  <div className="font-bold text-slate-900">الصورة الشخصية للتلميذ</div>
                  <p className="text-slate-600">
                    تظهر الصورة في قائمة التلاميذ، بطاقة المسح بالهاتف، وملصق دفتر المراسلة.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-700 text-white font-semibold hover:bg-teal-800 cursor-pointer">
                      <Camera className="w-3.5 h-3.5" />
                      <span>اختيار أو التقاط صورة</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleModalPhotoUpload}
                        className="hidden"
                      />
                    </label>
                    {editingStudent && onEnrollFace && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = editingStudent;
                          setModalOpen(false);
                          onEnrollFace(target);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-cyan-300 bg-cyan-50 text-cyan-950 font-semibold hover:bg-cyan-100"
                      >
                        <ScanFace className="w-3.5 h-3.5" />
                        <span>
                          {editingStudent.faceDescriptor
                            ? 'تحديث ملامح الوجه بالكاميرا'
                            : 'خانة تسجيل ملامح الوجه'}
                        </span>
                      </button>
                    )}
                    {photoUrl && (
                      <button
                        type="button"
                        onClick={() => setPhotoUrl('')}
                        className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                      >
                        حذف الصورة
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">رقم التعريف</label>
                  <input
                    type="text"
                    required
                    maxLength={32}
                    value={nationalId}
                    onChange={(e) => {
                      const val = normalizeBarcode(e.target.value);
                      setNationalId(val);
                      if (!editingStudent) setBarcode(val);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">اللقب</label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">الاسم</label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">الجنس</label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as StudentGender)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="ذكر">ذكر</option>
                    <option value="أنثى">أنثى</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">تاريخ الازدياد</label>
                  <input
                    type="date"
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">مولود بحكم</label>
                  <select
                    value={bornByJudgment}
                    onChange={(e) => setBornByJudgment(e.target.value as YesNoArabic)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="لا">لا</option>
                    <option value="نعم">نعم</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">عقد الميلاد</label>
                  <input
                    type="text"
                    maxLength={20}
                    value={birthCertType}
                    onChange={(e) => setBirthCertType(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    سنة التسجيل في سجل الولادات
                  </label>
                  <input
                    type="text"
                    maxLength={10}
                    value={birthRegYear}
                    onChange={(e) => setBirthRegYear(e.target.value)}
                    placeholder="مثال: 2012"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">رقم عقد الميلاد</label>
                  <input
                    type="text"
                    maxLength={20}
                    value={birthCertNumber}
                    onChange={(e) => setBirthCertNumber(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">مكان الازدياد</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={birthPlace}
                    onChange={(e) => setBirthPlace(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">السنة</label>
                  <select
                    value={level}
                    onChange={(e) => {
                      const nextLevel = e.target.value as MiddleLevel;
                      setLevel(nextLevel);
                      setClassName(`${LEVEL_SHORT_PREFIX[nextLevel]}${sectionNumber || '1'}`);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                  >
                    {Object.entries(LEVEL_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">القسم (الرقم)</label>
                  <input
                    type="text"
                    required
                    maxLength={10}
                    value={sectionNumber}
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      setSectionNumber(val);
                      if (val) {
                        setClassName(`${LEVEL_SHORT_PREFIX[level]}${val}`);
                      }
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">نظام التمدرس</label>
                  <select
                    value={schoolingSystem}
                    onChange={(e) => setSchoolingSystem(e.target.value as SchoolingSystem)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="خارجي">خارجي</option>
                    <option value="نصف داخلي">نصف داخلي</option>
                    <option value="داخلي">داخلي</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">رقم القيد</label>
                  <input
                    type="text"
                    maxLength={20}
                    value={enrollmentNumber}
                    onChange={(e) => setEnrollmentNumber(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">تاريخ التسجيل</label>
                  <input
                    type="date"
                    value={registrationDate}
                    onChange={(e) => setRegistrationDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <label className="block font-semibold text-slate-700">
                    رمز {codeFormat === 'qr' ? 'QR' : 'كود البار'} لدفتر المراسلة (الافتراضي: رقم التعريف)
                  </label>
                  <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-teal-50 border border-teal-200">
                    <button
                      type="button"
                      onClick={() => handleCodeFormatChange('barcode')}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                        codeFormat === 'barcode'
                          ? 'bg-teal-700 text-white'
                          : 'text-teal-900 hover:bg-teal-100'
                      }`}
                    >
                      كود بار
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCodeFormatChange('qr')}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                        codeFormat === 'qr'
                          ? 'bg-teal-700 text-white'
                          : 'text-teal-900 hover:bg-teal-100'
                      }`}
                    >
                      QR
                    </button>
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    maxLength={32}
                    value={barcode}
                    onChange={(e) => setBarcode(normalizeBarcode(e.target.value))}
                    className="flex-1 px-3 py-2 border border-slate-300 rounded-xl font-mono"
                    dir="ltr"
                  />
                  <button
                    type="button"
                    onClick={() => setBarcode(nationalId || generateBarcodeCode(level))}
                    className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>مزامنة</span>
                  </button>
                </div>
                {barcode.trim() && (
                  <div className="mt-2 p-3 rounded-xl bg-teal-50/40 border border-teal-200 flex items-center justify-center">
                    {codeFormat === 'barcode' ? (
                      <BarcodeSvg value={barcode.trim()} height={36} width={1.35} fontSize={11} />
                    ) : (
                      <div className="flex items-center gap-3">
                        <QrCodeCanvas value={barcode.trim()} size={64} />
                        <span className="font-mono text-xs font-bold text-slate-800" dir="ltr">
                          {barcode.trim()}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">اسم ولي الأمر</label>
                  <input
                    type="text"
                    maxLength={100}
                    value={parentName}
                    onChange={(e) => setParentName(e.target.value)}
                    placeholder={`ولي التلميذ (${lastName || '...'})`}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    هاتف ولي الأمر (للواتساب و SMS)
                  </label>
                  <input
                    type="text"
                    maxLength={20}
                    value={parentPhone}
                    onChange={(e) => setParentPhone(e.target.value)}
                    placeholder="0551000000"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                    dir="ltr"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="font-bold text-slate-800">المعدلات الفصلية والشهادة (من 20)</div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">الفصل الأول</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      maxLength={6}
                      value={term1Average}
                      onChange={(e) => setTerm1Average(e.target.value)}
                      placeholder="0.00 - 20"
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-xl bg-white font-mono tabular-nums"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">الفصل الثاني</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      maxLength={6}
                      value={term2Average}
                      onChange={(e) => setTerm2Average(e.target.value)}
                      placeholder="جاهز للإدخال"
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-xl bg-white font-mono tabular-nums"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">الفصل الثالث</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      maxLength={6}
                      value={term3Average}
                      onChange={(e) => setTerm3Average(e.target.value)}
                      placeholder="جاهز للإدخال"
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-xl bg-white font-mono tabular-nums"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">المعدل السنوي</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      maxLength={6}
                      value={annualAverage}
                      onChange={(e) => setAnnualAverage(e.target.value)}
                      placeholder="جاهز للإدخال"
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-xl bg-white font-mono tabular-nums"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">الشهادة (4م)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      maxLength={6}
                      disabled={level !== '4AM'}
                      value={level === '4AM' ? bemAverage : ''}
                      onChange={(e) => setBemAverage(e.target.value)}
                      placeholder={level === '4AM' ? 'BEM 0-20' : 'خاص بـ 4م'}
                      className="w-full px-2.5 py-2 border border-slate-300 rounded-xl bg-white font-mono tabular-nums disabled:bg-slate-100 disabled:text-slate-400"
                      dir="ltr"
                    />
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="font-bold text-slate-800">بيانات فضاء الأولياء (Awlyaa) و BEM</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">البريد الإلكتروني</label>
                    <input
                      type="email"
                      maxLength={160}
                      value={portalEmail}
                      onChange={(e) => setPortalEmail(e.target.value)}
                      placeholder="parent@example.dz"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-mono"
                      dir="ltr"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">الرقم السري</label>
                    <input
                      type="password"
                      maxLength={100}
                      value={portalPassword}
                      onChange={(e) => setPortalPassword(e.target.value)}
                      placeholder="••••••••"
                      autoComplete="off"
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-mono"
                      dir="ltr"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">دفع حقوق BEM</label>
                    <select
                      value={bemFeeStatus}
                      onChange={(e) => setBemFeeStatus(e.target.value as BemFeeStatus)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    >
                      {BEM_FEE_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value || 'empty'} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">الشعبة</label>
                    <input
                      type="text"
                      maxLength={80}
                      list="student-modal-branches"
                      value={streamBranch}
                      onChange={(e) => setStreamBranch(e.target.value)}
                      placeholder="علوم وتكنولوجيا / آداب..."
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    />
                    <datalist id="student-modal-branches">
                      {STREAM_BRANCH_SUGGESTIONS.map((item) => (
                        <option key={item} value={item} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">حالة التسجيل بالموقع</label>
                    <select
                      value={portalStatus}
                      onChange={(e) => setPortalStatus(e.target.value as PortalStatus)}
                      className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white"
                    >
                      {PORTAL_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.value || 'empty'} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    رقم البصمة في الجهاز (اختياري)
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    value={biometricId}
                    onChange={(e) => setBiometricId(normalizeBiometricId(e.target.value))}
                    placeholder="مثال: 1042 أو رقم القيد"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">ملاحظات إدارية (اختياري)</label>
                  <input
                    type="text"
                    maxLength={300}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              {formError && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-60"
                >
                  {saving ? 'جاري الحفظ...' : 'حفظ بيانات التلميذ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Import Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 bg-teal-950/45 flex items-center justify-center p-4">
          <div className="card-sculpted bg-white border border-teal-200 max-w-xl w-full p-6">
            <div className="flex items-center justify-between pb-4 border-b border-teal-100 mb-4">
              <h3 className="text-base font-bold text-slate-900">
                استيراد وتحديث قائمة التلاميذ (ملف الرقمنة .xls أو Excel)
              </h3>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <p className="text-slate-600 leading-relaxed">
                يمكنك رفع ملف قائمة التلاميذ المستخرج من منصة الرقمنة (<span className="font-mono">Eleve.xls</span> / <span className="font-mono">.html</span>) مباشرة بجميع الأعمدة الـ 15، أو لصق الأسطر من Excel.
              </p>

              <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2 border-dashed border-teal-300 bg-teal-50/50 hover:bg-teal-50 cursor-pointer text-teal-950 font-semibold">
                <Upload className="w-4 h-4 text-teal-700" />
                <span>اختيار ملف (.xls / .html / .csv)</span>
                <input
                  type="file"
                  accept=".xls,.html,.htm,.csv,.txt"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    المستوى الافتراضي
                  </label>
                  <select
                    value={importLevel}
                    onChange={(e) => {
                      const next = e.target.value as MiddleLevel;
                      setImportLevel(next);
                      setImportClass(DEFAULT_CLASSES_BY_LEVEL[next][0]);
                    }}
                    className="w-full px-3 py-2 border field-aqua"
                  >
                    {Object.entries(LEVEL_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    القسم الافتراضي (إذا لم يُذكر)
                  </label>
                  <input
                    type="text"
                    value={importClass}
                    onChange={(e) => setImportClass(e.target.value)}
                    className="w-full px-3 py-2 border field-aqua"
                  />
                </div>
              </div>

              <textarea
                rows={6}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder="محتوى الملف أو الأسطر المنسوخة..."
                className="w-full p-3 border field-aqua font-sans"
              />

              {importSuccessMsg && (
                <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
                  {importSuccessMsg}
                </div>
              )}

              {importError && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800">
                  {importError}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700"
                >
                  إغلاق
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={handleBulkImport}
                  className="px-5 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-60"
                >
                  {importing ? 'جاري الاستيراد...' : 'استيراد وتسجيل التلاميذ'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Barcode Sheet Print & PDF Export Preview Modal */}
      {previewStudents && (
        <div className="fixed inset-0 z-50 bg-teal-950/45 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4">
          <div className="card-sculpted bg-white border border-teal-200 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="p-4 border-b border-teal-100 bg-gradient-to-l from-teal-50/70 to-white space-y-3">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900 tabular-nums">
                    معاينة وتصدير ملصقات {codeFormat === 'qr' ? 'رمز QR' : 'كود بار'} دفتر المراسلة ({previewStudents.length} بطاقة ·{' '}
                    {Math.ceil(previewStudents.length / 8)}{' '}
                    {Math.ceil(previewStudents.length / 8) === 1 ? 'صفحة' : 'صفحات'} A4)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    بطاقتان في كل صف (8 بطاقات في صفحة A4) · اختر الصيغة المفضلة ثم نزّل PDF أو اطبع مباشرة
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-teal-50 border border-teal-200">
                    <button
                      type="button"
                      onClick={() => handleCodeFormatChange('barcode')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                        codeFormat === 'barcode'
                          ? 'bg-teal-700 text-white'
                          : 'text-teal-900 hover:bg-teal-100'
                      }`}
                    >
                      كود بار
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCodeFormatChange('qr')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                        codeFormat === 'qr'
                          ? 'bg-teal-700 text-white'
                          : 'text-teal-900 hover:bg-teal-100'
                      }`}
                    >
                      QR فقط
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={pdfBusy !== null}
                    onClick={() => void handleExportPdf('download', previewStudents)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 min-h-[40px]"
                  >
                    <Download className="w-4 h-4" />
                    <span>
                      {pdfBusy === 'download' && pdfProgress
                        ? `تجهيز صفحة ${pdfProgress.currentPage}/${pdfProgress.totalPages}...`
                        : 'تنزيل PDF للهاتف'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={pdfBusy !== null}
                    onClick={() => void handleExportPdf('share', previewStudents)}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-900 text-xs font-semibold hover:bg-emerald-100 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 min-h-[40px]"
                  >
                    <Share2 className="w-4 h-4 text-emerald-700" />
                    <span>
                      {pdfBusy === 'share' && pdfProgress
                        ? `تجهيز ${pdfProgress.currentPage}/${pdfProgress.totalPages}...`
                        : 'مشاركة (واتساب / ملفات)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={pdfBusy !== null}
                    onClick={() => {
                      onPrintBarcodes(previewStudents, codeFormat);
                      setPreviewStudents(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 min-h-[40px]"
                  >
                    <Printer className="w-4 h-4 text-slate-600" />
                    <span>طباعة (A4)</span>
                  </button>

                  <button
                    type="button"
                    disabled={pdfBusy !== null}
                    onClick={() => {
                      setPdfFeedback(null);
                      setPreviewStudents(null);
                    }}
                    className="p-2 rounded-lg text-slate-400 hover:text-slate-700 disabled:opacity-40"
                    aria-label="إغلاق المعاينة"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {pdfFeedback && (
                <div
                  className={`p-2.5 rounded-xl border text-xs font-medium ${
                    pdfFeedback.kind === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-red-50 border-red-200 text-red-800'
                  }`}
                >
                  {pdfFeedback.text}
                </div>
              )}

              {selectedStudents.length === 0 && filteredStudents.length > 120 && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  تم تحديد أول 120 تلميذاً للحفاظ على سرعة الهاتف؛ يمكنك التصفية حسب القسم لتصدير كل قسم في ملف مستقل.
                </div>
              )}
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto bg-teal-50/40">
              <CorrespondenceBarcodeCards
                students={previewStudents}
                school={school}
                codeFormat={codeFormat}
              />
            </div>
          </div>
        </div>
      )}

      {/* Correspondence-Notebook Barcode Attendance Station Modal */}
      {scanModalOpen && (
        <div className="fixed inset-0 z-50 bg-teal-950/45 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4">
          <div className="card-sculpted bg-white border border-teal-200 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-teal-100 bg-gradient-to-l from-teal-50/70 to-white flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <QrCode className="w-5 h-5 text-emerald-700 shrink-0" />
                  <span>محطة مسح كود بار دفتر المراسلة لتسجيل الحضور</span>
                </h3>
                <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                  وجه كاميرا الهاتف أو قارئ الباركود نحو ملصق دفتر المراسلة · الحاضرون المسجلون:{' '}
                  <strong className="text-emerald-800">{sessionCheckinsMap.size}</strong> تلميذ
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <input
                  type="date"
                  value={scanDate}
                  onChange={(e) => setScanDate(e.target.value)}
                  className="px-2.5 py-1.5 border field-aqua font-mono tabular-nums"
                  aria-label="تاريخ تسجيل الحضور"
                />
                <select
                  value={scanSession}
                  onChange={(e) => setScanSession(e.target.value as AbsenceSession)}
                  className="px-2.5 py-1.5 border field-aqua"
                  aria-label="فترة الحضور"
                >
                  {Object.entries(SESSION_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
                {onOpenFullScanner && (
                  <button
                    type="button"
                    onClick={() => {
                      setScanModalOpen(false);
                      onOpenFullScanner(false);
                    }}
                    className="px-3 py-1.5 rounded-xl border border-cyan-300 bg-cyan-50 text-cyan-950 font-semibold hover:bg-cyan-100 whitespace-nowrap"
                  >
                    مقارنة الحضور والغياب
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setScanModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                  aria-label="إغلاق نافذة المسح"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
              {scanBanner && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2.5 text-xs text-emerald-900 font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>{scanBanner}</span>
                </div>
              )}

              {scanError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                  {scanError}
                </div>
              )}

              {scanCameraActive && (
                <CameraBarcodeScanner
                  onDetected={(code) => void handleModalCameraDetected(code)}
                  onClose={() => setScanCameraActive(false)}
                  continuous
                  lastScanMessage={scanBanner}
                />
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div className="lg:col-span-7 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800">
                      الإدخال اليدوي أو قارئ الباركود USB
                    </span>
                    {!scanCameraActive && (
                      <button
                        type="button"
                        onClick={() => setScanCameraActive(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>تشغيل الكاميرا المباشرة</span>
                      </button>
                    )}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleModalManualSubmit();
                    }}
                    className="flex gap-2"
                  >
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={scanQuery}
                        onChange={(e) => {
                          setScanQuery(e.target.value);
                          setScanError(null);
                        }}
                        placeholder="امسح كود بار دفتر المراسلة أو اكتب اسم التلميذ / رقم التعريف..."
                        className="w-full pr-9 pl-3 py-2.5 text-xs border field-aqua"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={scanBusy}
                      className="px-4 py-2.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-50 whitespace-nowrap"
                    >
                      تسجيل حاضر
                    </button>
                  </form>

                  {scanSuggestions.length > 0 && (
                    <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 bg-white overflow-hidden">
                      {scanSuggestions.map((stu) => {
                        const already = sessionCheckinsMap.has(stu.id);
                        return (
                          <button
                            key={stu.id}
                            type="button"
                            onClick={() => void handleScanMarkPresent(stu)}
                            className="w-full px-3 py-2 text-right flex items-center justify-between gap-2 hover:bg-slate-50 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <StudentAvatar
                                name={stu.fullName}
                                photoUrl={stu.photoUrl}
                                gender={stu.gender}
                                size="xs"
                              />
                              <span className="font-semibold text-slate-900 truncate">
                                {stu.fullName}
                              </span>
                              <span className="text-slate-500">({stu.className})</span>
                              {already && (
                                <span className="text-emerald-700 font-semibold">· حاضر</span>
                              )}
                            </div>
                            <span className="font-mono text-slate-500 shrink-0" dir="ltr">
                              {stu.barcode}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {recentModalCheckins.length > 0 && (
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
                        آخر المسجلين حضوراً ({SESSION_LABELS[scanSession]})
                      </div>
                      <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
                        {recentModalCheckins.map((chk) => (
                          <div
                            key={chk.id}
                            className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-semibold text-slate-900">{chk.studentName}</span>
                              <span className="mx-1.5 text-slate-400">·</span>
                              <span className="text-slate-600">{chk.className}</span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 text-[11px] text-slate-500">
                              <span>
                                {chk.method ? CHECKIN_METHOD_LABELS[chk.method] : 'كود بار'}
                              </span>
                              {formatTimestampTime(chk.scannedAt) && (
                                <span className="font-mono tabular-nums" dir="ltr">
                                  {formatTimestampTime(chk.scannedAt)}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5">
                  {scanLastStudent ? (
                    <div className="border border-slate-200 rounded-2xl p-4 bg-slate-50 space-y-3 text-xs">
                      <div className="flex items-center gap-3">
                        <StudentAvatar
                          name={scanLastStudent.fullName}
                          photoUrl={scanLastStudent.photoUrl}
                          gender={scanLastStudent.gender}
                          size="lg"
                        />
                        <div className="min-w-0">
                          <div className="text-slate-500">آخر تلميذ تم مسحه</div>
                          <div className="text-sm font-bold text-slate-900 truncate">
                            {scanLastStudent.fullName}
                          </div>
                          <div className="text-slate-600">
                            {scanLastStudent.className} · الولي: {scanLastStudent.parentName}
                          </div>
                          {scanLastStudent.parentPhone && (
                            <div className="font-mono text-slate-600 tabular-nums" dir="ltr">
                              {scanLastStudent.parentPhone}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                          <div className="text-slate-500">الغيابات المسجلة</div>
                          <div className="font-bold text-slate-900 tabular-nums mt-0.5">
                            {scanLastStudent.absenceCount}
                          </div>
                        </div>
                        <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                          <div className="text-slate-500">الحالة الآن</div>
                          <div className="font-bold mt-0.5">
                            {sessionCheckinsMap.has(scanLastStudent.id) ? (
                              <span className="text-emerald-700 inline-flex items-center gap-1">
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>حاضر</span>
                              </span>
                            ) : (
                              <span className="text-slate-600">غير مسجل</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {sessionCheckinsMap.has(scanLastStudent.id) && (
                        <button
                          type="button"
                          disabled={scanBusy}
                          onClick={() => void handleScanUndoPresent(scanLastStudent)}
                          className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-100"
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                          <span>إلغاء تسجيل الحضور</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="border border-dashed border-slate-300 rounded-2xl p-6 text-center text-slate-500 text-xs">
                      <QrCode className="w-8 h-8 mx-auto mb-2 text-slate-400" />
                      <p className="font-semibold text-slate-700 mb-1">
                        جاهز لمسح دفتر المراسلة
                      </p>
                      <p>تظهر بطاقة التلميذ هنا فور قراءة الكود بار.</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
