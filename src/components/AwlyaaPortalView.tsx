import { useEffect, useMemo, useState } from 'react';
import { VoiceSearchButton } from './VoiceSearchButton';
import { useVoice } from '../contexts/VoiceContext';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Globe,
  Phone,
  Printer,
  RotateCcw,
  Save,
  Search,
  Share2,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  AWLYAA_PORTAL_URL,
  BEM_FEE_STATUS_OPTIONS,
  FIELD_LIMITS,
  LEVEL_LABELS,
  PORTAL_STATUS_OPTIONS,
  STREAM_BRANCH_SUGGESTIONS,
  type AwlyaaColumnKey,
  type AwlyaaExternalAccount,
  type AwlyaaSlipItem,
  type BemFeeStatus,
  type MiddleLevel,
  type PortalStatus,
  type SchoolSettings,
  type Student,
} from '../types/school';
import {
  batchUpdateStudentAwlyaa,
  batchUpsertAwlyaaExternalAccounts,
  deleteAwlyaaExternalAccount,
  normalizeBemFeeStatus,
  normalizePortalEmail,
  normalizePortalPassword,
  normalizePortalStatus,
  normalizeStreamBranch,
  normalizeStrictOptionalPhone,
  quickUpdateStudentMediaAndPhone,
  updateAwlyaaExternalAccount,
  type AwlyaaExternalInput,
  type StudentAwlyaaPatch,
} from '../lib/schoolService';
import {
  parseAwlyaaSpreadsheetFile,
  parseAwlyaaTextInput,
  type AwlyaaImportMode,
  type AwlyaaParsedImportResult,
} from '../lib/awlyaaExcelParser';
import {
  generateAwlyaaSlipsPdf,
  shareOrDownloadPdf,
  triggerPdfDownload,
} from '../lib/awlyaaSlipsPdfExport';
import type { GeneratedPdfResult } from '../lib/barcodePdfExport';
import { AwlyaaSlipsPrintSheet } from './AwlyaaSlipsPrintSheet';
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

interface AwlyaaPortalViewProps {
  uid: string;
  students: Student[];
  externalAccounts: AwlyaaExternalAccount[];
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
  onPrintAwlyaaSlips: (items: AwlyaaSlipItem[]) => void;
}

type DraftMap = Record<string, Partial<Record<AwlyaaColumnKey, string>>>;
type SourceScope = 'all' | 'current' | 'external';

interface UnifiedAwlyaaRow {
  id: string;
  isExternal: boolean;
  nationalId: string;
  lastName: string;
  firstName: string;
  fullName: string;
  birthDate: string;
  className: string;
  level: MiddleLevel | 'external';
  gender?: 'ذكر' | 'أنثى';
  photoUrl?: string;
  parentPhone: string;
  portalEmail: string;
  portalPassword: string;
  bemFeeStatus: BemFeeStatus;
  streamBranch: string;
  portalStatus: PortalStatus;
  sourceLabel?: string;
  studentRef?: Student;
  externalRef?: AwlyaaExternalAccount;
}

const PAGE_SIZE = 40;

const AWLYAA_KEYS: AwlyaaColumnKey[] = [
  'parentPhone',
  'portalEmail',
  'portalPassword',
  'bemFeeStatus',
  'streamBranch',
  'portalStatus',
];

function csvEscapeCell(val: string): string {
  const clean = val.replace(/"/g, '""');
  return /[;\r\n",]/.test(clean) ? `"${clean}"` : clean;
}

export function AwlyaaPortalView({
  uid,
  students,
  externalAccounts,
  school,
  onPrintAwlyaaSlips,
}: AwlyaaPortalViewProps) {
  const [sourceScope, setSourceScope] = useState<SourceScope>('all');
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<'all' | MiddleLevel>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [bemFilter, setBemFilter] = useState<'all' | BemFeeStatus | 'missing'>('all');
  const [portalFilter, setPortalFilter] = useState<
    'all' | PortalStatus | 'ready' | 'missing_pw' | 'has_phone'
  >('all');
  const [sortDir, setSortDir] = useState<AlphaSortDirection>('default');
  const [colState, setColState] = useState<TableColumnState>(EMPTY_TABLE_COLUMN_STATE);
  const [page, setPage] = useState(1);
  const { voiceSearchTarget, clearVoiceSearchTarget } = useVoice();

  useEffect(() => {
    if (!voiceSearchTarget || voiceSearchTarget.tab !== 'awlyaa') return;
    setSearch(voiceSearchTarget.query);
    setSourceScope('all');
    setLevelFilter('all');
    setClassFilter('all');
    setPage(1);
    clearVoiceSearchTarget(voiceSearchTarget.id);
  }, [voiceSearchTarget, clearVoiceSearchTarget]);

  const [drafts, setDrafts] = useState<DraftMap>({});
  const [revealedPasswords, setRevealedPasswords] = useState<Record<string, boolean>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Focused per-row Portal Helper Modal
  const [entryRowId, setEntryRowId] = useState<string | null>(null);
  const [entryModalRevealPw, setEntryModalRevealPw] = useState(false);
  const [entrySaving, setEntrySaving] = useState(false);

  // Bulk Excel / CSV importer panel
  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<AwlyaaImportMode>('auto');
  const [scopeMatchToFilter, setScopeMatchToFilter] = useState(false);
  const [importText, setImportText] = useState('');
  const [importPreview, setImportPreview] = useState<AwlyaaParsedImportResult | null>(null);
  const [importPreviewRevealPw, setImportPreviewRevealPw] = useState(true);

  // Manual add modal for unlisted student
  const [addExternalOpen, setAddExternalOpen] = useState(false);
  const [extForm, setExtForm] = useState<{
    lastName: string;
    firstName: string;
    nationalId: string;
    birthDate: string;
    className: string;
    parentPhone: string;
    portalEmail: string;
    portalPassword: string;
    streamBranch: string;
    bemFeeStatus: BemFeeStatus;
    portalStatus: PortalStatus;
  }>({
    lastName: '',
    firstName: '',
    nationalId: '',
    birthDate: '',
    className: 'خارج القائمة الحالية',
    parentPhone: '',
    portalEmail: '',
    portalPassword: '',
    streamBranch: '',
    bemFeeStatus: '',
    portalStatus: 'مسجل',
  });

  // Slips Preview & PDF Export Modal
  const [slipsPreviewItems, setSlipsPreviewItems] = useState<AwlyaaSlipItem[] | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfProgressText, setPdfProgressText] = useState<string | null>(null);
  const [generatedPdf, setGeneratedPdf] = useState<GeneratedPdfResult | null>(null);

  const unifiedRows = useMemo<UnifiedAwlyaaRow[]>(() => {
    const extRows: UnifiedAwlyaaRow[] = externalAccounts.map((ext) => ({
      id: `ext:${ext.id}`,
      isExternal: true,
      nationalId: ext.nationalId,
      lastName: ext.lastName,
      firstName: ext.firstName,
      fullName: ext.fullName,
      birthDate: ext.birthDate,
      className: ext.className || 'خارج القائمة الحالية',
      level: 'external',
      parentPhone: ext.parentPhone || '',
      portalEmail: ext.portalEmail,
      portalPassword: ext.portalPassword,
      bemFeeStatus: ext.bemFeeStatus,
      streamBranch: ext.streamBranch,
      portalStatus: ext.portalStatus,
      sourceLabel: ext.sourceLabel,
      externalRef: ext,
    }));

    const stuRows: UnifiedAwlyaaRow[] = students.map((stu) => ({
      id: stu.id,
      isExternal: false,
      nationalId: stu.nationalId,
      lastName: stu.lastName,
      firstName: stu.firstName,
      fullName: stu.fullName,
      birthDate: stu.birthDate,
      className: stu.className,
      level: stu.level,
      gender: stu.gender,
      photoUrl: stu.photoUrl,
      parentPhone: stu.parentPhone || '',
      portalEmail: stu.portalEmail,
      portalPassword: stu.portalPassword,
      bemFeeStatus: stu.bemFeeStatus,
      streamBranch: stu.streamBranch,
      portalStatus: stu.portalStatus,
      studentRef: stu,
    }));

    if (sourceScope === 'external') return extRows;
    if (sourceScope === 'current') return stuRows;
    // Show external accounts first when in 'all' if user just imported them or keep consistent sort
    return [...extRows, ...stuRows];
  }, [students, externalAccounts, sourceScope]);

  const classOptions = useMemo(() => {
    const relevant =
      levelFilter === 'all' ? students : students.filter((s) => s.level === levelFilter);
    const order: Record<MiddleLevel, number> = { '1AM': 1, '2AM': 2, '3AM': 3, '4AM': 4 };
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
    return Array.from(map.values())
      .sort((a, b) => order[a.level] - order[b.level] || a.sec - b.sec)
      .map((x) => x.className);
  }, [students, levelFilter]);

  const scopedRows = useMemo(() => {
    return unifiedRows.filter((row) => {
      if (row.isExternal) {
        if (sourceScope === 'current') return false;
        if (levelFilter !== 'all' || classFilter !== 'all') {
          // If user filters specifically by a current class/level in 'all' view, match by className if specified, otherwise hide non-matching unless in 'external' mode
          if (sourceScope !== 'external') {
            if (classFilter !== 'all') return row.className === classFilter;
            return false;
          }
        }
        return true;
      }
      if (levelFilter !== 'all' && row.level !== levelFilter) return false;
      if (classFilter !== 'all' && row.className !== classFilter) return false;
      return true;
    });
  }, [unifiedRows, sourceScope, levelFilter, classFilter]);

  const getCellValue = (row: UnifiedAwlyaaRow, key: AwlyaaColumnKey): string => {
    const draft = drafts[row.id];
    if (draft && draft[key] !== undefined) {
      return draft[key] as string;
    }
    return row[key] || '';
  };

  const baseFilteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = scopedRows.filter((row) => {
      const phone = getCellValue(row, 'parentPhone');
      const email = getCellValue(row, 'portalEmail');
      const password = getCellValue(row, 'portalPassword');
      const bem = getCellValue(row, 'bemFeeStatus');
      const branch = getCellValue(row, 'streamBranch');
      const status = getCellValue(row, 'portalStatus');

      if (bemFilter === 'missing') {
        if (bem) return false;
      } else if (bemFilter !== 'all' && bem !== bemFilter) {
        return false;
      }

      if (portalFilter === 'ready') {
        if (!email.trim() || !password.trim()) return false;
      } else if (portalFilter === 'missing_pw') {
        if (password.trim()) return false;
      } else if (portalFilter === 'has_phone') {
        if (!phone.trim()) return false;
      } else if (portalFilter !== 'all' && status !== portalFilter) {
        return false;
      }

      if (q) {
        return (
          row.fullName.toLowerCase().includes(q) ||
          row.lastName.toLowerCase().includes(q) ||
          row.firstName.toLowerCase().includes(q) ||
          row.nationalId.toLowerCase().includes(q) ||
          row.className.toLowerCase().includes(q) ||
          phone.toLowerCase().includes(q) ||
          email.toLowerCase().includes(q) ||
          branch.toLowerCase().includes(q) ||
          (row.sourceLabel || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
    return applyAlphaSort(list, sortDir, (r) => r.fullName);
  }, [scopedRows, search, bemFilter, portalFilter, drafts, sortDir]);

  const awlyaaColumns = useMemo<TableColumnDef<UnifiedAwlyaaRow>[]>(
    () => [
      {
        id: 'fullName',
        label: 'اللقب والاسم',
        kind: 'text',
        getValue: (r) => r.fullName,
        getColorTone: (r) => (r.isExternal ? 'slate' : 'blue'),
        colorLabels: {
          blue: 'أزرق (تلميذ السنة الحالية)',
          slate: 'رمادي (خارج السنة الحالية)',
        },
      },
      {
        id: 'className',
        label: 'القسم / الفئة',
        kind: 'category',
        getValue: (r) => r.className,
        getColorTone: (r) => (r.isExternal ? 'slate' : 'blue'),
        colorLabels: { blue: 'أزرق (قسم حالي)', slate: 'رمادي (خارج القائمة)' },
      },
      {
        id: 'parentPhone',
        label: 'رقم الهاتف',
        kind: 'color_status',
        getValue: (r) => getCellValue(r, 'parentPhone'),
        getColorTone: (r) => (getCellValue(r, 'parentPhone').trim() ? 'green' : 'slate'),
        colorLabels: { green: 'أخضر (هاتف مسجل)', slate: 'رمادي (بدون هاتف)' },
      },
      {
        id: 'portalEmail',
        label: 'البريد الإلكتروني',
        kind: 'color_status',
        getValue: (r) => getCellValue(r, 'portalEmail'),
        getColorTone: (r) => (getCellValue(r, 'portalEmail').trim() ? 'green' : 'slate'),
        colorLabels: { green: 'أخضر (بريد مسجل)', slate: 'رمادي (بدون بريد)' },
      },
      {
        id: 'portalPassword',
        label: 'الرقم السري',
        kind: 'color_status',
        getValue: (r) => getCellValue(r, 'portalPassword'),
        getColorTone: (r) => (getCellValue(r, 'portalPassword').trim() ? 'green' : 'slate'),
        colorLabels: { green: 'أخضر (رقم سري مسجل)', slate: 'رمادي (فارغ)' },
      },
      {
        id: 'bemFeeStatus',
        label: 'حقوق BEM',
        kind: 'color_status',
        getValue: (r) =>
          getCellValue(r, 'bemFeeStatus') || (r.level === '4AM' ? 'غير محدد' : 'غير معني'),
        getColorTone: (r) => {
          const v = getCellValue(r, 'bemFeeStatus');
          if (v === 'مدفوعة') return 'green';
          if (v === 'غير مدفوعة') return 'amber';
          return 'slate';
        },
        colorLabels: {
          green: 'أخضر (مدفوعة)',
          amber: 'برتقالي (غير مدفوعة)',
          slate: 'رمادي (غير معني / غير محدد)',
        },
      },
      {
        id: 'streamBranch',
        label: 'الشعبة',
        kind: 'category',
        getValue: (r) => getCellValue(r, 'streamBranch'),
      },
      {
        id: 'portalStatus',
        label: 'الحالة',
        kind: 'color_status',
        getValue: (r) => getCellValue(r, 'portalStatus') || 'غير مسجل',
        getColorTone: (r) => {
          const v = getCellValue(r, 'portalStatus');
          if (v === 'تم التحقق') return 'green';
          if (v === 'مسجل') return 'blue';
          return 'slate';
        },
        colorLabels: {
          green: 'أخضر (تم التحقق)',
          blue: 'أزرق (مسجل)',
          slate: 'رمادي (غير مسجل)',
        },
      },
    ],
    [drafts],
  );

  const filteredRows = useMemo(
    () => applyTableColumnControls(baseFilteredRows, awlyaaColumns, colState),
    [baseFilteredRows, awlyaaColumns, colState],
  );

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, safePage]);

  const kpis = useMemo(() => {
    let credentialsReady = 0;
    let registeredCount = 0;
    let bemEligible = 0;
    let bemPaid = 0;

    for (const row of scopedRows) {
      const email = getCellValue(row, 'portalEmail');
      const password = getCellValue(row, 'portalPassword');
      const status = getCellValue(row, 'portalStatus');
      const bem = getCellValue(row, 'bemFeeStatus');

      if (email.trim() && password.trim()) credentialsReady += 1;
      if (status === 'مسجل' || status === 'تم التحقق') registeredCount += 1;
      if (row.level === '4AM') {
        bemEligible += 1;
        if (bem === 'مدفوعة') bemPaid += 1;
      }
    }

    return {
      total: scopedRows.length,
      externalCount: externalAccounts.length,
      credentialsReady,
      registeredCount,
      bemEligible,
      bemPaid,
    };
  }, [scopedRows, externalAccounts.length, drafts]);

  const dirtySummary = useMemo(() => {
    const byId = new Map(unifiedRows.map((r) => [r.id, r]));
    const studentUpdates: StudentAwlyaaPatch[] = [];
    const externalUpdates: Array<{
      account: AwlyaaExternalAccount;
      patch: Partial<Record<AwlyaaColumnKey, string>>;
    }> = [];

    for (const [rowId, patch] of Object.entries(drafts)) {
      const row = byId.get(rowId);
      if (!row) continue;
      const changedPatch: Partial<Record<AwlyaaColumnKey, string>> = {};
      let hasDiff = false;
      for (const key of AWLYAA_KEYS) {
        if (patch[key] !== undefined && patch[key] !== (row[key] || '')) {
          changedPatch[key] = patch[key];
          hasDiff = true;
        }
      }
      if (!hasDiff) continue;
      if (row.isExternal && row.externalRef) {
        externalUpdates.push({ account: row.externalRef, patch: changedPatch });
      } else if (row.studentRef) {
        studentUpdates.push({ student: row.studentRef, patch: changedPatch });
      }
    }

    return {
      studentUpdates,
      externalUpdates,
      totalCount: studentUpdates.length + externalUpdates.length,
    };
  }, [drafts, unifiedRows]);

  const rowToSlipItem = (row: UnifiedAwlyaaRow): AwlyaaSlipItem => ({
    id: row.id,
    fullName: row.fullName,
    lastName: row.lastName,
    firstName: row.firstName,
    className: row.className,
    birthDate: row.birthDate,
    nationalId: row.nationalId,
    portalEmail: getCellValue(row, 'portalEmail'),
    portalPassword: getCellValue(row, 'portalPassword'),
    bemFeeStatus: normalizeBemFeeStatus(getCellValue(row, 'bemFeeStatus')),
    streamBranch: getCellValue(row, 'streamBranch'),
    portalStatus: normalizePortalStatus(getCellValue(row, 'portalStatus')),
    isExternal: row.isExternal,
  });

  const isRegisteredForSlip = (row: UnifiedAwlyaaRow): boolean => {
    const email = getCellValue(row, 'portalEmail').trim();
    const pw = getCellValue(row, 'portalPassword').trim();
    const st = getCellValue(row, 'portalStatus');
    return Boolean((email && pw) || st === 'مسجل' || st === 'تم التحقق');
  };

  const slipTargets = useMemo<AwlyaaSlipItem[]>(() => {
    if (selectedIds.size > 0) {
      const selected = unifiedRows
        .filter((r) => selectedIds.has(r.id))
        .map(rowToSlipItem)
        .filter((x) => x.portalEmail || x.portalPassword);
      if (selected.length > 0) return selected;
    }
    return filteredRows.filter(isRegisteredForSlip).map(rowToSlipItem);
  }, [selectedIds, unifiedRows, filteredRows, drafts]);

  const handleDraftChange = (row: UnifiedAwlyaaRow, key: AwlyaaColumnKey, value: string) => {
    setErrorMsg(null);
    setBannerMsg(null);
    setDrafts((prev) => ({
      ...prev,
      [row.id]: {
        ...(prev[row.id] || {}),
        [key]: value,
      },
    }));
  };

  const handleCopyText = async (value: string, keyId: string, label?: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(keyId);
      if (label) {
        setBannerMsg(`تم نسخ ${label} إلى الحافظة بنجاح.`);
      }
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === keyId ? null : prev));
      }, 2000);
    } catch {
      setErrorMsg('تعذر النسخ التلقائي إلى الحافظة في هذا المتصفح.');
    }
  };

  const handleSaveDirty = async () => {
    if (dirtySummary.totalCount === 0) return;
    setSaving(true);
    setErrorMsg(null);
    setBannerMsg(null);

    try {
      let savedCount = 0;

      if (dirtySummary.studentUpdates.length > 0) {
        const validatedUpdates: StudentAwlyaaPatch[] = dirtySummary.studentUpdates.map((item) => {
          const cleanPatch: Partial<Record<AwlyaaColumnKey, string>> = {};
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
          return { student: item.student, patch: cleanPatch };
        });

        setProgressMsg(`جاري حفظ بيانات ${validatedUpdates.length} تلميذ من السنة الحالية...`);
        savedCount += await batchUpdateStudentAwlyaa(uid, validatedUpdates, (done, total) => {
          setProgressMsg(`تم حفظ ${done} من أصل ${total} تلميذ...`);
        });
      }

      if (dirtySummary.externalUpdates.length > 0) {
        setProgressMsg(
          `جاري حفظ تعديلات ${dirtySummary.externalUpdates.length} حساب من القائمة المستوردة...`,
        );
        for (const extItem of dirtySummary.externalUpdates) {
          await updateAwlyaaExternalAccount(extItem.account, {
            parentPhone: extItem.patch.parentPhone,
            portalEmail: extItem.patch.portalEmail,
            portalPassword: extItem.patch.portalPassword,
            bemFeeStatus:
              extItem.patch.bemFeeStatus !== undefined
                ? normalizeBemFeeStatus(extItem.patch.bemFeeStatus)
                : undefined,
            streamBranch: extItem.patch.streamBranch,
            portalStatus:
              extItem.patch.portalStatus !== undefined
                ? normalizePortalStatus(extItem.patch.portalStatus)
                : undefined,
          });
          savedCount += 1;
        }
      }

      setProgressMsg(null);
      setDrafts({});
      setBannerMsg(`تم حفظ بيانات فضاء الأولياء لـ (${savedCount}) تلميذ بنجاح.`);
    } catch (err) {
      setProgressMsg(null);
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ بيانات فضاء الأولياء.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickMarkStatus = async (row: UnifiedAwlyaaRow, nextStatus: PortalStatus) => {
    setEntrySaving(true);
    setErrorMsg(null);
    try {
      const patch = {
        parentPhone: getCellValue(row, 'parentPhone'),
        portalEmail: getCellValue(row, 'portalEmail'),
        portalPassword: getCellValue(row, 'portalPassword'),
        bemFeeStatus: normalizeBemFeeStatus(getCellValue(row, 'bemFeeStatus')),
        streamBranch: getCellValue(row, 'streamBranch'),
        portalStatus: nextStatus,
      };
      if (row.isExternal && row.externalRef) {
        await updateAwlyaaExternalAccount(row.externalRef, patch);
      } else if (row.studentRef) {
        await quickUpdateStudentMediaAndPhone(uid, row.studentRef, patch);
      }
      setDrafts((prev) => {
        if (!prev[row.id]) return prev;
        const copy = { ...prev };
        delete copy[row.id];
        return copy;
      });
      setBannerMsg(`تم تحديث حالة ${row.fullName} إلى «${nextStatus}».`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تحديث حالة التسجيل.');
    } finally {
      setEntrySaving(false);
    }
  };

  const handleUploadAwlyaaFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      const parsed = await parseAwlyaaSpreadsheetFile(file, students, {
        levelFilter,
        classFilter,
        importMode,
        scopeMatchToFilter,
      });
      setImportPreview(parsed);
      const extCount = parsed.externalAccounts.length;
      const curCount = parsed.matchedCurrentStudents.length;
      if (extCount + curCount === 0) {
        setErrorMsg(
          `تمت قراءة الملف (${file.name}) لكن لم تُكتشف صفوف تحتوي على اللقب والاسم مع رقم الهاتف أو البريد الإلكتروني أو الرقم السري.`,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر قراءة ملف Excel / CSV.');
    }
  };

  const handlePreviewImportText = () => {
    setErrorMsg(null);
    if (!importText.trim()) {
      setImportPreview(null);
      return;
    }
    const parsed = parseAwlyaaTextInput(importText, students, {
      levelFilter,
      classFilter,
      importMode,
      scopeMatchToFilter,
      sourceLabel: 'نص ملصق',
    });
    setImportPreview(parsed);
  };

  const handleCommitImport = async () => {
    if (!importPreview) return;
    const curLen = importPreview.matchedCurrentStudents.length;
    const extLen = importPreview.externalAccounts.length;
    if (curLen === 0 && extLen === 0) return;

    setSaving(true);
    setErrorMsg(null);
    setBannerMsg(null);

    try {
      let updatedCurrent = 0;
      let upsertedExternal = 0;

      if (curLen > 0) {
        setProgressMsg(`جاري حفظ حسابات ${curLen} تلميذ من السنة الحالية...`);
        updatedCurrent = await batchUpdateStudentAwlyaa(
          uid,
          importPreview.matchedCurrentStudents,
          (done, total) => {
            setProgressMsg(`السنة الحالية: تم حفظ ${done} من أصل ${total}...`);
          },
        );
      }

      if (extLen > 0) {
        setProgressMsg(`جاري حفظ ${extLen} حساب لتلاميذ غير موجودين في السنة الحالية...`);
        upsertedExternal = await batchUpsertAwlyaaExternalAccounts(
          uid,
          importPreview.externalAccounts,
          (done, total) => {
            setProgressMsg(`خارج السنة الحالية: تم حفظ ${done} من أصل ${total}...`);
          },
        );
      }

      setProgressMsg(null);
      setDrafts((prev) => {
        if (Object.keys(prev).length === 0) return prev;
        const copy = { ...prev };
        for (const m of importPreview.matchedCurrentStudents) {
          delete copy[m.student.id];
        }
        return copy;
      });
      setImportText('');
      setImportPreview(null);
      setImportOpen(false);
      if (upsertedExternal > 0 && updatedCurrent === 0) {
        setSourceScope('external');
        setLevelFilter('all');
        setClassFilter('all');
      }
      setBannerMsg(
        `تم الاستيراد والمطابقة الذكية بنجاح: ${upsertedExternal} حساب من خارج السنة الحالية و ${updatedCurrent} حساب في السنة الحالية.`,
      );
    } catch (err) {
      setProgressMsg(null);
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ البيانات المستوردة.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateExternalSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      const payload: AwlyaaExternalInput = {
        lastName: extForm.lastName,
        firstName: extForm.firstName,
        nationalId: extForm.nationalId,
        birthDate: extForm.birthDate,
        className: extForm.className,
        parentPhone: extForm.parentPhone,
        portalEmail: extForm.portalEmail,
        portalPassword: extForm.portalPassword,
        streamBranch: extForm.streamBranch,
        bemFeeStatus: extForm.bemFeeStatus,
        portalStatus: extForm.portalStatus,
        sourceLabel: 'إدخال يدوي',
      };
      await batchUpsertAwlyaaExternalAccounts(uid, [payload]);
      setAddExternalOpen(false);
      setExtForm({
        lastName: '',
        firstName: '',
        nationalId: '',
        birthDate: '',
        className: 'خارج القائمة الحالية',
        parentPhone: '',
        portalEmail: '',
        portalPassword: '',
        streamBranch: '',
        bemFeeStatus: '',
        portalStatus: 'مسجل',
      });
      setSourceScope('external');
      setBannerMsg(`تمت إضافة حساب ${payload.lastName} ${payload.firstName} في فضاء الأولياء.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إضافة الحساب.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExternal = async (ext: AwlyaaExternalAccount) => {
    setErrorMsg(null);
    try {
      await deleteAwlyaaExternalAccount(ext.id);
      setConfirmDeleteId(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(`ext:${ext.id}`);
        return next;
      });
      setBannerMsg(`تم حذف حساب «${ext.fullName}» من القائمة المستوردة.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حذف الحساب.');
    }
  };

  const handleOpenSlipsModal = (items: AwlyaaSlipItem[]) => {
    setErrorMsg(null);
    if (items.length === 0) {
      setErrorMsg('لا توجد حسابات مسجلة (تحتوي على البريد الإلكتروني والرقم السري) لإخراج القصاصات.');
      return;
    }
    setGeneratedPdf(null);
    setPdfProgressText(null);
    setSlipsPreviewItems(items);
  };

  const handleGenerateAndExportPdf = async (
    items: AwlyaaSlipItem[],
    action: 'download' | 'share',
  ) => {
    if (items.length === 0) return;
    setPdfBusy(true);
    setErrorMsg(null);
    setPdfProgressText('جاري تجهيز قصاصات فضاء الأولياء بصيغة PDF...');

    try {
      const result =
        generatedPdf && slipsPreviewItems === items
          ? generatedPdf
          : await generateAwlyaaSlipsPdf(items, school, (p) => {
              setPdfProgressText(`جاري إنشاء الصفحة ${p.currentPage} من ${p.totalPages}...`);
            });
      setGeneratedPdf(result);
      setPdfProgressText(null);

      if (action === 'share') {
        const outcome = await shareOrDownloadPdf(result, school.schoolName);
        if (outcome === 'shared') {
          setBannerMsg(`تمت مشاركة ملف القصاصات (${result.fileName}) بنجاح.`);
        } else if (outcome === 'downloaded') {
          setBannerMsg(`تم تنزيل ملف القصاصات (${result.fileName}) على الجهاز.`);
        }
      } else {
        triggerPdfDownload(result.blob, result.fileName);
        setBannerMsg(`تم تنزيل ملف قصاصات PDF (${result.fileName}) بنجاح.`);
      }
    } catch (err) {
      setPdfProgressText(null);
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إنشاء ملف قصاصات PDF.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleExportCsv = () => {
    const header = [
      'المصدر',
      'رقم التعريف',
      'اللقب',
      'الاسم',
      'تاريخ الازدياد',
      'القسم / الفئة',
      'رقم الهاتف',
      'البريد الإلكتروني',
      'الرقم السري',
      'دفع حقوق التسجيل BEM',
      'الشعبة',
      'حالة التسجيل في الموقع',
    ];
    const lines = [
      header.join(';'),
      ...filteredRows.map((row) =>
        [
          row.isExternal ? 'خارج السنة الحالية' : 'السنة الحالية',
          row.nationalId,
          row.lastName,
          row.firstName,
          row.birthDate || '',
          row.className,
          getCellValue(row, 'parentPhone'),
          getCellValue(row, 'portalEmail'),
          getCellValue(row, 'portalPassword'),
          getCellValue(row, 'bemFeeStatus'),
          getCellValue(row, 'streamBranch'),
          getCellValue(row, 'portalStatus'),
        ]
          .map(csvEscapeCell)
          .join(';'),
      ),
    ];
    const bom = '\uFEFF';
    const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      sourceScope === 'external'
        ? 'فضاء-الأولياء-خارج-السنة-الحالية.csv'
        : classFilter !== 'all'
          ? `فضاء-الأولياء-${classFilter}.csv`
          : 'فضاء-الأولياء.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const toggleSelectRow = (rowId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) {
        next.delete(rowId);
      } else {
        next.add(rowId);
      }
      return next;
    });
  };

  const toggleSelectVisibleRegistered = () => {
    const visibleRegIds = paginatedRows.filter(isRegisteredForSlip).map((r) => r.id);
    if (visibleRegIds.length === 0) return;
    const allSelected = visibleRegIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of visibleRegIds) {
        if (allSelected) {
          next.delete(id);
        } else {
          next.add(id);
        }
      }
      return next;
    });
  };

  const activeEntryRow = useMemo(() => {
    if (!entryRowId) return null;
    return unifiedRows.find((r) => r.id === entryRowId) || null;
  }, [entryRowId, unifiedRows]);

  const allVisibleRegSelected =
    paginatedRows.some(isRegisteredForSlip) &&
    paginatedRows.filter(isRegisteredForSlip).every((r) => selectedIds.has(r.id));

  return (
    <div className="space-y-6">
      <datalist id="awlyaa-stream-suggestions">
        {STREAM_BRANCH_SUGGESTIONS.map((item) => (
          <option key={item} value={item} />
        ))}
      </datalist>

      {/* KPI Strip */}
      <section
        aria-label="إحصائيات فضاء الأولياء"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
      >
        <div className="card-sculpted bg-gradient-to-br from-teal-50/95 via-white to-emerald-50/60 border border-teal-200/90 p-5">
          <div className="text-xs font-semibold text-teal-900 mb-1.5">التلاميذ في النطاق المحدد</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{kpis.total}</div>
          <div className="text-xs text-teal-800/80 mt-1">
            {sourceScope === 'external'
              ? 'حسابات مستوردة (خارج السنة الحالية)'
              : classFilter !== 'all'
                ? `القسم: ${classFilter}`
                : levelFilter !== 'all'
                  ? LEVEL_LABELS[levelFilter]
                  : `السنة الحالية + ${kpis.externalCount} خارج القائمة`}
          </div>
        </div>

        <div className="card-sculpted bg-gradient-to-br from-cyan-50/95 via-white to-sky-50/60 border border-cyan-200/90 p-5">
          <div className="text-xs font-semibold text-cyan-900 mb-1.5">حسابات جاهزة للقصاصات</div>
          <div className="text-2xl font-bold text-cyan-950 tabular-nums">
            {kpis.credentialsReady}{' '}
            <span className="text-sm font-normal text-slate-500">/ {kpis.total}</span>
          </div>
          <div className="text-xs text-cyan-800/80 mt-1">
            تتوفر على البريد الإلكتروني والرقم السري
          </div>
        </div>

        <div className="card-sculpted bg-gradient-to-br from-emerald-50/95 via-white to-teal-50/60 border border-emerald-200/90 p-5">
          <div className="text-xs font-semibold text-emerald-900 mb-1.5">مسجلون في فضاء الأولياء</div>
          <div className="text-2xl font-bold text-emerald-800 tabular-nums">
            {kpis.registeredCount}{' '}
            <span className="text-sm font-normal text-slate-500">/ {kpis.total}</span>
          </div>
          <div className="text-xs text-emerald-800/80 mt-1">
            تشمل {kpis.externalCount} حساب خارج السنة الحالية
          </div>
        </div>

        <div className="card-sculpted bg-gradient-to-br from-amber-50/95 via-white to-orange-50/50 border border-amber-200/90 p-5">
          <div className="text-xs font-semibold text-amber-900 mb-1.5">دفع حقوق تسجيل BEM (4م)</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">
            {kpis.bemPaid}{' '}
            <span className="text-sm font-normal text-slate-500">/ {kpis.bemEligible}</span>
          </div>
          <div className="text-xs text-amber-900/75 mt-1">متابعة مستحقات شهادة التعليم المتوسط</div>
        </div>
      </section>

      {/* Toolbar & Official Portal Bridge */}
      <section className="card-sculpted bg-white/95 border border-teal-200/80 p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              فضاء الأولياء (Awlyaa) واستيراد الحسابات وقصاصات التوزيع
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              إدارة حسابات تلاميذ السنة الحالية، استيراد ملفات Excel لتلاميذ غير موجودين في السنة الحالية، وطباعة قصاصات الدخول أو تصديرها PDF
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={AWLYAA_PORTAL_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Globe className="w-4 h-4" />
              <span>فتح موقع فضاء الأولياء</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>

            <button
              type="button"
              onClick={() => setImportOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl rounded-tr-2xl border border-cyan-300 bg-cyan-50 text-cyan-950 text-xs font-semibold hover:bg-cyan-100 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <FileSpreadsheet className="w-4 h-4 text-cyan-700" />
              <span>جلب من Excel</span>
            </button>

            <button
              type="button"
              onClick={() => setAddExternalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl rounded-tr-2xl border border-violet-300 bg-violet-50 text-violet-950 text-xs font-semibold hover:bg-violet-100 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <UserPlus className="w-4 h-4 text-violet-700" />
              <span>إضافة حساب خارجي</span>
            </button>

            <button
              type="button"
              disabled={slipTargets.length === 0}
              onClick={() => handleOpenSlipsModal(slipTargets)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl rounded-tr-2xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition-colors disabled:opacity-45 whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Printer className="w-4 h-4" />
              <span>
                قصاصات PDF والطباعة ({slipTargets.length})
              </span>
            </button>

            <button
              type="button"
              disabled={filteredRows.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl rounded-tr-2xl border border-teal-200 bg-teal-50/60 text-teal-950 text-xs font-semibold hover:bg-teal-100 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Download className="w-4 h-4 text-teal-700" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Status / Progress / Errors */}
        {progressMsg && (
          <div className="p-3 rounded-xl bg-cyan-50 border border-cyan-200 text-xs text-cyan-950 font-medium">
            {progressMsg}
          </div>
        )}
        {bannerMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-xs text-emerald-900 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{bannerMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
            {errorMsg}
          </div>
        )}

        {/* Source Scope Segmented Bar + Filters */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-teal-100 text-xs">
          <div
            className="inline-flex items-center gap-1 p-1 bg-teal-50/80 border border-teal-200/70 rounded-2xl"
            role="group"
            aria-label="نطاق القائمة"
          >
            <button
              type="button"
              onClick={() => {
                setSourceScope('all');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-xl font-semibold transition-colors whitespace-nowrap shrink-0 ${
                sourceScope === 'all'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-teal-900 hover:bg-teal-100/70'
              }`}
            >
              الكل ({students.length + externalAccounts.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceScope('current');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-xl font-semibold transition-colors whitespace-nowrap shrink-0 ${
                sourceScope === 'current'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-teal-900 hover:bg-teal-100/70'
              }`}
            >
              السنة الحالية ({students.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceScope('external');
                setLevelFilter('all');
                setClassFilter('all');
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-xl font-semibold transition-colors whitespace-nowrap shrink-0 ${
                sourceScope === 'external'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-teal-900 hover:bg-teal-100/70'
              }`}
            >
              خارج السنة الحالية ({externalAccounts.length})
            </button>
          </div>

          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-4 h-4 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="بحث باللقب، الاسم، الهاتف، البريد..."
              className="w-full pr-9 pl-9 py-2 border field-aqua"
            />
            <VoiceSearchButton
              onTranscript={(txt) => {
                setSearch(txt);
                setPage(1);
              }}
            />
          </div>

          {sourceScope !== 'external' && (
            <>
              <select
                value={levelFilter}
                onChange={(e) => {
                  setLevelFilter(e.target.value as 'all' | MiddleLevel);
                  setClassFilter('all');
                  setPage(1);
                  setImportPreview(null);
                }}
                className="px-3 py-2 border field-aqua"
                aria-label="تصفية حسب السنة"
              >
                <option value="all">كل السنوات</option>
                {Object.entries(LEVEL_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>

              <select
                value={classFilter}
                onChange={(e) => {
                  setClassFilter(e.target.value);
                  setPage(1);
                  setImportPreview(null);
                }}
                className="px-3 py-2 border field-aqua"
                aria-label="تصفية حسب القسم"
              >
                <option value="all">كل الأقسام ({classOptions.length})</option>
                {classOptions.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls}
                  </option>
                ))}
              </select>
            </>
          )}

          <select
            value={bemFilter}
            onChange={(e) => {
              setBemFilter(e.target.value as 'all' | BemFeeStatus | 'missing');
              setPage(1);
            }}
            className="px-3 py-2 border field-aqua"
            aria-label="تصفية حسب حقوق BEM"
          >
            <option value="all">حقوق BEM: الكل</option>
            <option value="مدفوعة">مدفوعة</option>
            <option value="غير مدفوعة">غير مدفوعة</option>
            <option value="غير معني">غير معني</option>
            <option value="missing">غير محدد</option>
          </select>

          <select
            value={portalFilter}
            onChange={(e) => {
              setPortalFilter(
                e.target.value as 'all' | PortalStatus | 'ready' | 'missing_pw' | 'has_phone',
              );
              setPage(1);
            }}
            className="px-3 py-2 border field-aqua"
            aria-label="تصفية حسب حالة الموقع"
          >
            <option value="all">حالة الموقع: الكل</option>
            <option value="ready">جاهز للقصاصات (بريد + كلمة سر)</option>
            <option value="missing_pw">تلاميذ بدون رقم سري</option>
            <option value="has_phone">يتوفر على رقم الهاتف</option>
            <option value="غير مسجل">غير مسجل</option>
            <option value="مسجل">مسجل في الموقع</option>
            <option value="تم التحقق">تم التحقق والتفعيل</option>
          </select>

          <TableSortSelect
            value={sortDir}
            onChange={(next) => {
              setSortDir(next);
              setPage(1);
            }}
          />

          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="text-teal-700 hover:underline font-semibold whitespace-nowrap shrink-0"
            >
              إلغاء التحديد ({selectedIds.size})
            </button>
          )}
        </div>

        {/* Excel & CSV Bulk Importer Panel */}
        {importOpen && (
          <div className="p-5 rounded-2xl bg-gradient-to-br from-teal-50/70 via-white to-cyan-50/40 border border-teal-200 space-y-4 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-slate-900">
                  جلب أسماء وحسابات فضاء الأولياء من ملف إيكسل (Excel .xlsx / .xls / .csv)
                </div>
                <p className="text-slate-600 mt-0.5 leading-relaxed">
                  يدعم ملفات Excel التي تحتوي على أعمدة: <strong>اللقب</strong>،{' '}
                  <strong>الاسم</strong>، <strong>رقم الهاتف</strong>،{' '}
                  <strong>البريد الإلكتروني</strong>، و<strong>الرقم السري</strong> — مع المطابقة الذكية باللقب والاسم لتلاميذ السنة الحالية وحفظ غير المدرجين تلقائياً.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="إغلاق لوحة الاستيراد"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 cursor-pointer whitespace-nowrap shrink-0">
                <Upload className="w-4 h-4" />
                <span>اختيار ملف إيكسل (.xlsx / .xls / .csv)</span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.xlsm,.ods,.csv,.tsv,.txt,.html,.htm"
                  onChange={(e) => void handleUploadAwlyaaFile(e)}
                  className="hidden"
                />
              </label>

              <select
                value={importMode}
                onChange={(e) => {
                  setImportMode(e.target.value as AwlyaaImportMode);
                  setImportPreview(null);
                }}
                className="px-3 py-2 border field-aqua font-semibold text-slate-800"
                aria-label="وضع استيراد التلاميذ"
              >
                <option value="auto">
                  تلقائي: تحديث السنة الحالية + إدراج غير الموجودين في قائمة خارج السنة الحالية
                </option>
                <option value="external_only">
                  استيراد جميع الصفوف كتلاميذ غير موجودين في السنة الحالية
                </option>
                <option value="current_only">مطابقة تلاميذ السنة الحالية فقط</option>
              </select>

              {importMode !== 'external_only' && (levelFilter !== 'all' || classFilter !== 'all') && (
                <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scopeMatchToFilter}
                    onChange={(e) => setScopeMatchToFilter(e.target.checked)}
                    className="rounded border-teal-300 text-teal-700"
                  />
                  <span>تقييد المطابقة بالقسم المحدد فقط</span>
                </label>
              )}

              <button
                type="button"
                onClick={handlePreviewImportText}
                className="px-3.5 py-2 rounded-xl border border-teal-300 bg-white text-teal-900 font-semibold hover:bg-teal-50 whitespace-nowrap"
              >
                معاينة النص الملصق
              </button>
            </div>

            <textarea
              rows={4}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={`أو انسخ جدولاً من Excel والصقه هنا (اللقب | الاسم | رقم الهاتف | البريد الإلكتروني | الرقم السري):\nبن عودة\tياسين\t0550123456\tyacine@awlyaa.dz\tPass1234`}
              className="w-full p-3 border field-aqua font-sans"
            />

            {importPreview && (
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-slate-700 tabular-nums flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="font-semibold text-slate-900">
                      المصدر: {importPreview.sourceLabel}
                    </span>
                    <span>
                      خارج السنة الحالية:{' '}
                      <strong className="text-blue-900">
                        {importPreview.externalAccounts.length}
                      </strong>
                    </span>
                    <span>
                      تلاميذ السنة الحالية:{' '}
                      <strong className="text-emerald-700">
                        {importPreview.matchedCurrentStudents.length}
                      </strong>
                    </span>
                    {importPreview.emailsExtracted !== undefined && (
                      <span>
                        بريد:{' '}
                        <strong className="text-teal-800">{importPreview.emailsExtracted}</strong>
                      </span>
                    )}
                    {importPreview.passwordsExtracted !== undefined && (
                      <span>
                        رقم سري:{' '}
                        <strong className="text-emerald-800">
                          {importPreview.passwordsExtracted}
                        </strong>
                      </span>
                    )}
                    {importPreview.phonesExtracted !== undefined && (
                      <span>
                        هاتف:{' '}
                        <strong className="text-cyan-800">{importPreview.phonesExtracted}</strong>
                      </span>
                    )}
                    {importPreview.detectedColumns.length > 0 && (
                      <span className="text-slate-500">
                        الأعمدة المكتشفة: {importPreview.detectedColumns.join(' · ')}
                      </span>
                    )}
                    {importPreview.unmatchedLines.length > 0 && (
                      <span className="text-amber-700">
                        أسطر متجاهلة: {importPreview.unmatchedLines.length}
                      </span>
                    )}
                  </div>

                  {(importPreview.externalAccounts.length > 0 ||
                    importPreview.matchedCurrentStudents.length > 0) && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setImportPreviewRevealPw((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-100 whitespace-nowrap"
                      >
                        {importPreviewRevealPw ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {importPreviewRevealPw ? 'إخفاء الأرقام السرية' : 'إظهار الأرقام السرية'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleCommitImport()}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-700 text-white font-semibold hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Save className="w-4 h-4" />
                        <span>
                          اعتماد وحفظ (
                          {importPreview.externalAccounts.length +
                            importPreview.matchedCurrentStudents.length}
                          ) حساب
                        </span>
                      </button>
                    </div>
                  )}
                </div>

                {importPreview.externalAccounts.length > 0 && (
                  <div className="border border-blue-200 rounded-xl bg-white overflow-hidden">
                    <div className="px-3.5 py-2 bg-blue-50 border-b border-blue-200 font-bold text-blue-950">
                      تلاميذ غير موجودين في السنة الحالية ({importPreview.externalAccounts.length})
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
                      {importPreview.externalAccounts.slice(0, 60).map((ext, idx) => (
                        <div
                          key={`${ext.fullName}-${ext.portalEmail}-${idx}`}
                          className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="font-semibold text-slate-900">
                            {ext.lastName} {ext.firstName === '—' ? '' : ext.firstName}{' '}
                            <span className="text-slate-500 font-normal">
                              · {ext.className || 'خارج القائمة الحالية'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-700">
                            {ext.parentPhone && (
                              <span className="font-mono text-cyan-900 font-semibold" dir="ltr">
                                {ext.parentPhone}
                              </span>
                            )}
                            {ext.portalEmail ? (
                              <span className="font-mono text-slate-900" dir="ltr">
                                {ext.portalEmail}
                              </span>
                            ) : (
                              <span className="text-amber-700">بدون بريد</span>
                            )}
                            {ext.portalPassword ? (
                              <span className="font-mono text-emerald-800 font-semibold" dir="ltr">
                                {importPreviewRevealPw ? ext.portalPassword : '••••••'}
                              </span>
                            ) : (
                              <span className="text-amber-700">بدون رقم سري</span>
                            )}
                            {ext.portalStatus && <span>{ext.portalStatus}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {importPreview.matchedCurrentStudents.length > 0 && (
                  <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
                    <div className="px-3.5 py-2 bg-slate-100 border-b border-slate-200 font-bold text-slate-900">
                      تلاميذ مطابقون ذكياً في السنة الحالية ({importPreview.matchedCurrentStudents.length})
                    </div>
                    <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
                      {importPreview.matchedCurrentStudents.slice(0, 50).map((m) => (
                        <div
                          key={m.student.id}
                          className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="font-semibold text-slate-900">
                            {m.student.fullName}{' '}
                            <span className="text-slate-500 font-normal">
                              ({m.student.className}
                              {m.matchReason ? ` · ${m.matchReason}` : ''})
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-700">
                            {m.patch.parentPhone && (
                              <span className="font-mono text-cyan-900 font-semibold" dir="ltr">
                                {m.patch.parentPhone}
                              </span>
                            )}
                            {m.patch.portalEmail ? (
                              <span className="font-mono text-slate-900" dir="ltr">
                                {m.patch.portalEmail}
                              </span>
                            ) : (
                              <span className="text-amber-700">بدون بريد</span>
                            )}
                            {m.patch.portalPassword ? (
                              <span className="font-mono text-emerald-800 font-semibold" dir="ltr">
                                {importPreviewRevealPw ? m.patch.portalPassword : '••••••'}
                              </span>
                            ) : (
                              <span className="text-amber-700">بدون رقم سري</span>
                            )}
                            {m.patch.bemFeeStatus && <span>BEM: {m.patch.bemFeeStatus}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {importPreview.unmatchedLines.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                    <div className="font-semibold mb-1">
                      أسطر لم تستوفِ اللقب والاسم أو بيانات الحساب:
                    </div>
                    <div className="max-h-24 overflow-y-auto space-y-0.5 text-[11px]">
                      {importPreview.unmatchedLines.slice(0, 15).map((line, i) => (
                        <div key={`${line}-${i}`} className="truncate">
                          {line}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Pending Unsaved Changes Strip */}
      {dirtySummary.totalCount > 0 && (
        <div className="p-4 rounded-2xl bg-gradient-to-l from-teal-50 to-cyan-50 border border-teal-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="font-semibold text-teal-950 tabular-nums">
            لديك تعديلات غير محفوظة على ({dirtySummary.totalCount}) حساب.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setDrafts({})}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-teal-300 bg-white text-teal-900 font-medium hover:bg-teal-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>تراجع</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveDirty()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>
                {saving ? 'جاري الحفظ...' : `حفظ التعديلات (${dirtySummary.totalCount})`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Awlyaa Portal Directory Table */}
      <section className="card-sculpted bg-white/95 border border-teal-200/80 overflow-hidden">
        <TableActiveControlsBar
          columns={awlyaaColumns}
          state={colState}
          onResetAll={() => {
            setColState(EMPTY_TABLE_COLUMN_STATE);
            setPage(1);
          }}
        />
        {filteredRows.length === 0 ? (
          <div className="p-10 text-center">
            <Globe className="w-10 h-10 mx-auto mb-2 text-teal-300" />
            <p className="text-sm font-medium text-slate-700 mb-1">
              لا توجد حسابات مطابقة للتصفية الحالية
            </p>
            <p className="text-xs text-slate-500">
              يمكنك استيراد قائمة Excel لتلاميذ غير موجودين في السنة الحالية أو تعديل خيارات البحث.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse whitespace-nowrap">
                <thead>
                  <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 text-xs font-bold text-teal-950">
                    <th className="py-3 px-3">
                      <input
                        type="checkbox"
                        checked={allVisibleRegSelected}
                        onChange={toggleSelectVisibleRegistered}
                        aria-label="تحديد التلاميذ المسجلين في الصفحة"
                        className="rounded border-teal-300 text-teal-700"
                      />
                    </th>
                    <th className="py-3 px-2">#</th>
                    {awlyaaColumns.map((col) => (
                      <ColumnTh
                        key={col.id}
                        column={col}
                        allRows={baseFilteredRows}
                        state={colState}
                        onChangeState={(next) => {
                          setColState(next);
                          setPage(1);
                        }}
                        className={col.id === 'fullName' ? 'px-4' : 'px-3'}
                      />
                    ))}
                    <th className="py-3 px-3 text-left">القصاصة والدخول</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {paginatedRows.map((row, idx) => {
                    const rowNum = (safePage - 1) * PAGE_SIZE + idx + 1;
                    const phone = getCellValue(row, 'parentPhone');
                    const email = getCellValue(row, 'portalEmail');
                    const password = getCellValue(row, 'portalPassword');
                    const bemFee = getCellValue(row, 'bemFeeStatus');
                    const branch = getCellValue(row, 'streamBranch');
                    const status = getCellValue(row, 'portalStatus');
                    const isPwVisible = Boolean(revealedPasswords[row.id]);
                    const isDirty = Boolean(drafts[row.id]);
                    const is4Am = row.level === '4AM';
                    const isSelected = selectedIds.has(row.id);
                    const hasSlipData = isRegisteredForSlip(row);
                    const needsPasswordHighlight = Boolean(email.trim() && !password.trim());

                    return (
                      <tr
                        key={row.id}
                        className={`hover:bg-teal-50/45 transition-colors ${
                          isDirty ? 'bg-teal-50/70' : ''
                        }`}
                      >
                        <td className="py-2.5 px-3">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectRow(row.id)}
                            aria-label={`تحديد ${row.fullName}`}
                            className="rounded border-teal-300 text-teal-700"
                          />
                        </td>

                        <td className="py-2.5 px-2 font-mono text-slate-400 tabular-nums">
                          {rowNum}
                        </td>

                        {/* اللقب والاسم */}
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-3">
                            <StudentAvatar
                              name={row.fullName}
                              photoUrl={row.photoUrl}
                              gender={row.gender}
                              size="sm"
                            />
                            <div>
                              <div className="font-bold text-slate-900">
                                {row.lastName}{' '}
                                {row.firstName === '—' ? '' : row.firstName}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {row.isExternal ? (
                                  <span>
                                    خارج السنة الحالية
                                    {row.sourceLabel ? ` · ${row.sourceLabel}` : ''}
                                  </span>
                                ) : (
                                  <span className="font-mono tabular-nums" dir="ltr">
                                    {row.nationalId}
                                    {row.birthDate ? ` · ${row.birthDate}` : ''}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* القسم / الفئة */}
                        <td className="py-2.5 px-3">
                          <span
                            className={`font-semibold ${
                              row.isExternal ? 'text-slate-700' : 'text-blue-900'
                            }`}
                          >
                            {row.className}
                          </span>
                        </td>

                        {/* رقم الهاتف */}
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1">
                            <input
                              type="tel"
                              maxLength={FIELD_LIMITS.PHONE_MAX}
                              value={phone}
                              onChange={(e) =>
                                handleDraftChange(row, 'parentPhone', e.target.value)
                              }
                              placeholder="05XXXXXXXX"
                              dir="ltr"
                              aria-label={`رقم هاتف ولي التلميذ ${row.fullName}`}
                              className="w-32 px-2.5 py-1.5 border border-teal-200/90 rounded-lg bg-white font-mono text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                            />
                            {phone && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleCopyText(phone, `phone_${row.id}`, 'رقم الهاتف')
                                  }
                                  className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-teal-800 hover:bg-slate-50"
                                  title="نسخ رقم الهاتف"
                                  aria-label="نسخ رقم الهاتف"
                                >
                                  {copiedKey === `phone_${row.id}` ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <a
                                  href={`tel:${phone.replace(/\s+/g, '')}`}
                                  className="p-1.5 rounded-lg border border-teal-200 bg-teal-50/70 text-teal-700 hover:bg-teal-100"
                                  title="اتصال هاتفي"
                                  aria-label={`اتصال بولي التلميذ ${row.fullName}`}
                                >
                                  <Phone className="w-3.5 h-3.5" />
                                </a>
                              </>
                            )}
                          </div>
                        </td>

                        {/* البريد الإلكتروني */}
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1">
                            <input
                              type="email"
                              maxLength={FIELD_LIMITS.PORTAL_EMAIL_MAX}
                              value={email}
                              onChange={(e) =>
                                handleDraftChange(row, 'portalEmail', e.target.value)
                              }
                              placeholder="email@example.dz"
                              dir="ltr"
                              className="w-44 px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                            />
                            {email && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyText(
                                    email,
                                    `email_${row.id}`,
                                    'البريد الإلكتروني',
                                  )
                                }
                                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-blue-800 hover:bg-slate-50"
                                title="نسخ البريد الإلكتروني"
                                aria-label="نسخ البريد الإلكتروني"
                              >
                                {copiedKey === `email_${row.id}` ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        </td>

                        {/* الرقم السري */}
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1">
                            <input
                              type={isPwVisible ? 'text' : 'password'}
                              maxLength={FIELD_LIMITS.PORTAL_PASSWORD_MAX}
                              value={password}
                              onChange={(e) =>
                                handleDraftChange(row, 'portalPassword', e.target.value)
                              }
                              placeholder={needsPasswordHighlight ? 'أدخل الرقم السري' : '••••••••'}
                              dir="ltr"
                              autoComplete="off"
                              className={`w-28 px-2.5 py-1.5 border rounded-lg bg-white font-mono text-xs focus:outline-none focus:ring-2 ${
                                needsPasswordHighlight
                                  ? 'border-amber-300 bg-amber-50/40 focus:ring-amber-500/20 focus:border-amber-600'
                                  : 'border-slate-200 focus:ring-blue-700/20 focus:border-blue-700'
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedPasswords((prev) => ({
                                  ...prev,
                                  [row.id]: !prev[row.id],
                                }))
                              }
                              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-50"
                              title={isPwVisible ? 'إخفاء الرقم السري' : 'إظهار الرقم السري'}
                              aria-label={isPwVisible ? 'إخفاء الرقم السري' : 'إظهار الرقم السري'}
                            >
                              {isPwVisible ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                            {password && (
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyText(password, `pw_${row.id}`, 'الرقم السري')
                                }
                                className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-blue-800 hover:bg-slate-50"
                                title="نسخ الرقم السري"
                                aria-label="نسخ الرقم السري"
                              >
                                {copiedKey === `pw_${row.id}` ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                          </div>
                        </td>

                        {/* حقوق BEM */}
                        <td className="py-2.5 px-3">
                          <select
                            value={bemFee}
                            onChange={(e) =>
                              handleDraftChange(row, 'bemFeeStatus', e.target.value)
                            }
                            aria-label={`حالة حقوق BEM للتلميذ ${row.fullName}`}
                            className={`px-2.5 py-1.5 border rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700 ${
                              bemFee === 'مدفوعة'
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : bemFee === 'غير مدفوعة'
                                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                                  : is4Am
                                    ? 'border-slate-300 bg-white text-slate-800'
                                    : 'border-slate-200 bg-slate-50 text-slate-500'
                            }`}
                          >
                            {BEM_FEE_STATUS_OPTIONS.map((opt) => (
                              <option key={opt.value || 'empty'} value={opt.value}>
                                {opt.value === '' && !is4Am ? 'غير معني' : opt.label}
                              </option>
                            ))}
                          </select>
                        </td>

                        {/* الشعبة */}
                        <td className="py-2.5 px-3">
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.STREAM_BRANCH_MAX}
                            list="awlyaa-stream-suggestions"
                            value={branch}
                            onChange={(e) =>
                              handleDraftChange(row, 'streamBranch', e.target.value)
                            }
                            placeholder={is4Am ? 'اختر الشعبة...' : 'تعليم متوسط عام'}
                            className="w-36 px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                          />
                        </td>

                        {/* الحالة */}
                        <td className="py-2.5 px-3">
                          <select
                            value={status}
                            onChange={(e) =>
                              handleDraftChange(row, 'portalStatus', e.target.value)
                            }
                            aria-label={`حالة تسجيل ${row.fullName} في فضاء الأولياء`}
                            className={`px-2.5 py-1.5 border rounded-lg text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700 ${
                              status === 'تم التحقق'
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : status === 'مسجل'
                                  ? 'border-blue-300 bg-blue-50 text-blue-900'
                                  : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            {PORTAL_STATUS_OPTIONS.map((opt) => (
                              <option key={opt.value || 'empty'} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </td>

                        {/* القصاصة والدخول */}
                        <td className="py-2.5 px-3 text-left">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!hasSlipData}
                              onClick={() => handleOpenSlipsModal([rowToSlipItem(row)])}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-950 font-semibold hover:bg-amber-100 disabled:opacity-40 whitespace-nowrap shrink-0"
                              title="معاينة أو تصدير قصاصة هذا التلميذ PDF / طباعة"
                            >
                              <FileText className="w-3.5 h-3.5 text-amber-700" />
                              <span>قصاصة</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setEntryModalRevealPw(false);
                                setEntryRowId(row.id);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-cyan-200 bg-cyan-50 text-cyan-950 font-semibold hover:bg-cyan-100 transition-colors whitespace-nowrap shrink-0"
                            >
                              <UserCheck className="w-3.5 h-3.5 text-cyan-700" />
                              <span>بطاقة</span>
                            </button>

                            <a
                              href={AWLYAA_PORTAL_URL}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => {
                                if (email) {
                                  void handleCopyText(email, `launch_${row.id}`);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-teal-700 text-white font-semibold hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
                              title="فتح موقع فضاء الأولياء (مع نسخ البريد)"
                            >
                              <span>دخول</span>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>

                            {row.isExternal && row.externalRef && (
                              confirmDeleteId === row.externalRef.id ? (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteExternal(row.externalRef!)}
                                  className="px-2 py-1.5 rounded-lg bg-red-700 text-white font-semibold hover:bg-red-800 whitespace-nowrap shrink-0"
                                >
                                  تأكيد الحذف
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(row.externalRef!.id)}
                                  className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-red-700 hover:border-red-200"
                                  title="حذف من القائمة المستوردة"
                                  aria-label={`حذف ${row.fullName}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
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
                {Math.min(safePage * PAGE_SIZE, filteredRows.length)} من أصل{' '}
                {filteredRows.length} حساب
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 disabled:opacity-40"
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
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-100 disabled:opacity-40"
                >
                  <span>التالي</span>
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Slips Preview, Print (A4) & PDF Export Modal */}
      {slipsPreviewItems && (
        <div className="fixed inset-0 z-50 bg-teal-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="card-sculpted bg-white border border-teal-200 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            <div className="p-5 border-b border-teal-100 bg-gradient-to-l from-teal-50/70 to-white flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  قصاصات فضاء الأولياء الجاهزة للتوزيع ({slipsPreviewItems.length} قصاصة)
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  مرتبة بواقع 8 قصاصات في صفحة A4 مع حدود قص منقطة — صالحة للطباعة المباشرة أو التصدير إلى ملف PDF
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSlipsPreviewItems(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="إغلاق المعاينة"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 py-3 bg-teal-50/60 border-b border-teal-100 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-600 tabular-nums">
                {pdfProgressText ? (
                  <span className="font-semibold text-teal-900">{pdfProgressText}</span>
                ) : generatedPdf ? (
                  <span className="font-semibold text-emerald-800">
                    تم تجهيز الملف: {generatedPdf.fileName} ({generatedPdf.pageCount} صفحة)
                  </span>
                ) : (
                  <span>
                    عدد الصفحات التقريبي: {Math.ceil(slipsPreviewItems.length / 8)} صفحة A4
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={pdfBusy}
                  onClick={() => void handleGenerateAndExportPdf(slipsPreviewItems, 'download')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-50 whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  <span>{pdfBusy ? 'جاري التحويل...' : 'تصدير إلى PDF'}</span>
                </button>

                <button
                  type="button"
                  disabled={pdfBusy}
                  onClick={() => void handleGenerateAndExportPdf(slipsPreviewItems, 'share')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-cyan-300 bg-cyan-50 text-cyan-950 font-semibold hover:bg-cyan-100 disabled:opacity-50 whitespace-nowrap"
                >
                  <Share2 className="w-4 h-4" />
                  <span>مشاركة PDF</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onPrintAwlyaaSlips(slipsPreviewItems);
                    setSlipsPreviewItems(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-950 font-semibold hover:bg-amber-100 whitespace-nowrap"
                >
                  <Printer className="w-4 h-4" />
                  <span>طباعة مباشرة (A4)</span>
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto bg-teal-50/35 flex-1">
              <AwlyaaSlipsPrintSheet items={slipsPreviewItems} school={school} />
            </div>
          </div>
        </div>
      )}

      {/* Add External Unlisted Student Modal */}
      {addExternalOpen && (
        <div className="fixed inset-0 z-50 bg-teal-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleCreateExternalSingle(e)}
            className="card-sculpted bg-white border border-teal-200 max-w-lg w-full overflow-hidden text-xs"
          >
            <div className="p-5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  إضافة تلميذ خارج السنة الحالية (حساب فضاء الأولياء)
                </h3>
                <p className="text-slate-500 mt-0.5">
                  يُضاف في قائمة الحسابات المستقلة دون التأثير على قوائم الحضور والنتائج الحالية
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddExternalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">اللقب *</label>
                <input
                  required
                  maxLength={FIELD_LIMITS.SHORT_NAME_MAX}
                  value={extForm.lastName}
                  onChange={(e) => setExtForm((f) => ({ ...f, lastName: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">الاسم *</label>
                <input
                  required
                  maxLength={FIELD_LIMITS.SHORT_NAME_MAX}
                  value={extForm.firstName}
                  onChange={(e) => setExtForm((f) => ({ ...f, firstName: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  البريد الإلكتروني *
                </label>
                <input
                  required
                  type="email"
                  dir="ltr"
                  maxLength={FIELD_LIMITS.PORTAL_EMAIL_MAX}
                  value={extForm.portalEmail}
                  onChange={(e) => setExtForm((f) => ({ ...f, portalEmail: e.target.value }))}
                  placeholder="parent@awlyaa.dz"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">الرقم السري *</label>
                <input
                  required
                  dir="ltr"
                  maxLength={FIELD_LIMITS.PORTAL_PASSWORD_MAX}
                  value={extForm.portalPassword}
                  onChange={(e) =>
                    setExtForm((f) => ({ ...f, portalPassword: e.target.value }))
                  }
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  القسم السابق / التصنيف
                </label>
                <input
                  maxLength={FIELD_LIMITS.CLASS_NAME_MAX}
                  value={extForm.className}
                  onChange={(e) => setExtForm((f) => ({ ...f, className: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  تاريخ الازدياد (اختياري)
                </label>
                <input
                  maxLength={10}
                  dir="ltr"
                  value={extForm.birthDate}
                  onChange={(e) => setExtForm((f) => ({ ...f, birthDate: e.target.value }))}
                  placeholder="2012-05-14"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">
                  رقم الهاتف (اختياري)
                </label>
                <input
                  type="tel"
                  maxLength={FIELD_LIMITS.PHONE_MAX}
                  dir="ltr"
                  value={extForm.parentPhone}
                  onChange={(e) => setExtForm((f) => ({ ...f, parentPhone: e.target.value }))}
                  placeholder="0550123456"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                />
              </div>
            </div>

            <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddExternalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 font-semibold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-50"
              >
                {saving ? 'جاري الحفظ...' : 'حفظ الحساب'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Focused Per-Student Awlyaa Portal Entry Modal */}
      {activeEntryRow && (
        <div className="fixed inset-0 z-50 bg-teal-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="card-sculpted bg-white border border-teal-200 max-w-lg w-full overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <StudentAvatar
                  name={activeEntryRow.fullName}
                  photoUrl={activeEntryRow.photoUrl}
                  gender={activeEntryRow.gender}
                  size="md"
                />
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 truncate">
                    إدخال التلميذ إلى فضاء الأولياء
                  </h3>
                  <p className="text-xs text-slate-500 truncate">
                    {activeEntryRow.lastName}{' '}
                    {activeEntryRow.firstName === '—' ? '' : activeEntryRow.firstName} ·{' '}
                    {activeEntryRow.className}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEntryRowId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-slate-50/70">
                {activeEntryRow.nationalId && (
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] text-slate-500">رقم التعريف المدرسي</div>
                      <div className="font-mono font-bold text-slate-900 tabular-nums" dir="ltr">
                        {activeEntryRow.nationalId}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(
                          activeEntryRow.nationalId,
                          'modal_nid',
                          'رقم التعريف المدرسي',
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                    >
                      {copiedKey === 'modal_nid' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>نسخ</span>
                    </button>
                  </div>
                )}

                <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] text-slate-500">رقم هاتف ولي الأمر</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums" dir="ltr">
                      {getCellValue(activeEntryRow, 'parentPhone') || 'لم يُدخل بعد'}
                    </div>
                  </div>
                  {getCellValue(activeEntryRow, 'parentPhone') && (
                    <div className="flex items-center gap-1.5">
                      <a
                        href={`tel:${getCellValue(activeEntryRow, 'parentPhone').replace(/\s+/g, '')}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-100"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>اتصال</span>
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(
                            getCellValue(activeEntryRow, 'parentPhone'),
                            'modal_phone',
                            'رقم الهاتف',
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                      >
                        {copiedKey === 'modal_phone' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>نسخ</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-500">
                      البريد الإلكتروني لفضاء الأولياء
                    </div>
                    <div className="font-mono font-semibold text-slate-900 truncate" dir="ltr">
                      {getCellValue(activeEntryRow, 'portalEmail') || 'لم يُدخل بعد'}
                    </div>
                  </div>
                  {getCellValue(activeEntryRow, 'portalEmail') && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(
                          getCellValue(activeEntryRow, 'portalEmail'),
                          'modal_email',
                          'البريد الإلكتروني',
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 shrink-0"
                    >
                      {copiedKey === 'modal_email' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>نسخ</span>
                    </button>
                  )}
                </div>

                <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] text-slate-500">الرقم السري</div>
                    <div className="font-mono font-semibold text-slate-900" dir="ltr">
                      {getCellValue(activeEntryRow, 'portalPassword')
                        ? entryModalRevealPw
                          ? getCellValue(activeEntryRow, 'portalPassword')
                          : '••••••••'
                        : 'لم يُدخل بعد'}
                    </div>
                  </div>
                  {getCellValue(activeEntryRow, 'portalPassword') && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEntryModalRevealPw((prev) => !prev)}
                        className="p-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                        aria-label={entryModalRevealPw ? 'إخفاء الرقم السري' : 'إظهار الرقم السري'}
                      >
                        {entryModalRevealPw ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(
                            getCellValue(activeEntryRow, 'portalPassword'),
                            'modal_pw',
                            'الرقم السري',
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                      >
                        {copiedKey === 'modal_pw' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>نسخ</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={entrySaving}
                    onClick={() => void handleQuickMarkStatus(activeEntryRow, 'مسجل')}
                    className="px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 text-blue-900 font-semibold hover:bg-blue-100 disabled:opacity-50"
                  >
                    تحديد كـ «مسجل»
                  </button>
                  <button
                    type="button"
                    disabled={entrySaving}
                    onClick={() => void handleQuickMarkStatus(activeEntryRow, 'تم التحقق')}
                    className="px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900 font-semibold hover:bg-emerald-100 disabled:opacity-50"
                  >
                    تحديد كـ «تم التحقق»
                  </button>
                </div>

                <a
                  href={AWLYAA_PORTAL_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 transition-colors whitespace-nowrap"
                >
                  <Globe className="w-4 h-4" />
                  <span>فتح موقع فضاء الأولياء</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
