import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BarChart3,
  Calculator,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  Save,
  Search,
  Upload,
  X,
} from 'lucide-react';
import {
  GRADE_COLUMN_LABELS,
  LEVEL_LABELS,
  type GradeColumnKey,
  type MiddleLevel,
  type Student,
} from '../types/school';
import {
  batchUpdateStudentGrades,
  computeAnnualAverage,
  computeBemAdmissionAverage,
  normalizeGradeAverage,
  parseClassGradesInput,
  tryParseGradeAverage,
  type StudentGradePatch,
} from '../lib/schoolService';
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
import { VoiceSearchButton } from './VoiceSearchButton';
import { useVoice } from '../contexts/VoiceContext';

interface GradesViewProps {
  uid: string;
  students: Student[];
  onOpenAnalysis?: () => void;
}

type DraftMap = Record<string, Partial<Record<GradeColumnKey, string>>>;

const PAGE_SIZE = 40;

const GRADE_KEYS: GradeColumnKey[] = [
  'term1Average',
  'term2Average',
  'term3Average',
  'annualAverage',
  'bemAverage',
];

export function GradesView({ uid, students, onOpenAnalysis }: GradesViewProps) {
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<'all' | MiddleLevel>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [term1StatusFilter, setTerm1StatusFilter] = useState<'all' | 'entered' | 'missing'>('all');
  const [sortDir, setSortDir] = useState<AlphaSortDirection>('default');
  const [colState, setColState] = useState<TableColumnState>(EMPTY_TABLE_COLUMN_STATE);
  const [page, setPage] = useState(1);
  const { voiceSearchTarget, clearVoiceSearchTarget } = useVoice();

  useEffect(() => {
    if (!voiceSearchTarget || voiceSearchTarget.tab !== 'grades') return;
    setSearch(voiceSearchTarget.query);
    setLevelFilter('all');
    setClassFilter('all');
    setTerm1StatusFilter('all');
    setPage(1);
    clearVoiceSearchTarget(voiceSearchTarget.id);
  }, [voiceSearchTarget, clearVoiceSearchTarget]);

  // Inline edits stored locally until saved in batch
  const [drafts, setDrafts] = useState<DraftMap>({});
  const [saving, setSaving] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Import panel state
  const [importOpen, setImportOpen] = useState(false);
  const [importTargetCol, setImportTargetCol] = useState<GradeColumnKey | 'multi'>('term1Average');
  const [importText, setImportText] = useState('');
  const [pdfReading, setPdfReading] = useState(false);
  const [importPreview, setImportPreview] = useState<{
    matched: StudentGradePatch[];
    unmatchedLines: string[];
    sourceLabel?: string;
    skippedAbsentCount?: number;
  } | null>(null);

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

  const scopedStudents = useMemo(() => {
    return students.filter((s) => {
      if (levelFilter !== 'all' && s.level !== levelFilter) return false;
      if (classFilter !== 'all' && s.className !== classFilter) return false;
      return true;
    });
  }, [students, levelFilter, classFilter]);

  const getCellValue = (stu: Student, key: GradeColumnKey): string => {
    const draft = drafts[stu.id];
    if (draft && draft[key] !== undefined) {
      return draft[key] as string;
    }
    return stu[key] || '';
  };

  const baseFilteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = scopedStudents.filter((s) => {
      const t1 = getCellValue(s, 'term1Average');
      if (term1StatusFilter === 'entered' && !t1) return false;
      if (term1StatusFilter === 'missing' && Boolean(t1)) return false;
      if (q) {
        return (
          s.fullName.toLowerCase().includes(q) ||
          s.nationalId.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q) ||
          s.enrollmentNumber.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return applyAlphaSort(list, sortDir, (s) => s.fullName);
  }, [scopedStudents, search, term1StatusFilter, drafts, sortDir]);

  const gradeColumns = useMemo<TableColumnDef<Student>[]>(() => {
    const gradeColorLabels = {
      green: 'أخضر (ناجح ≥ 10)',
      red: 'أحمر (دون 10)',
      slate: 'رمادي (بدون نقطة)',
    };
    const cols: TableColumnDef<Student>[] = [
      {
        id: 'student',
        label: 'التلميذ والقسم',
        kind: 'text',
        getValue: (s) => s.fullName,
        getFilterLabel: (s) => s.className,
      },
      {
        id: 'term1Average',
        label: 'معدل الفصل الأول',
        kind: 'grade',
        getValue: (s) => getCellValue(s, 'term1Average'),
        colorLabels: gradeColorLabels,
      },
      {
        id: 'term2Average',
        label: 'معدل الفصل الثاني',
        kind: 'grade',
        getValue: (s) => getCellValue(s, 'term2Average'),
        colorLabels: gradeColorLabels,
      },
      {
        id: 'term3Average',
        label: 'معدل الفصل الثالث',
        kind: 'grade',
        getValue: (s) => getCellValue(s, 'term3Average'),
        colorLabels: gradeColorLabels,
      },
      {
        id: 'annualAverage',
        label: 'المعدل السنوي',
        kind: 'grade',
        getValue: (s) => {
          const explicit = getCellValue(s, 'annualAverage');
          if (explicit) return explicit;
          return computeAnnualAverage(
            getCellValue(s, 'term1Average'),
            getCellValue(s, 'term2Average'),
            getCellValue(s, 'term3Average'),
          );
        },
        colorLabels: gradeColorLabels,
      },
      {
        id: 'bemAverage',
        label: 'معدل الشهادة (4م)',
        kind: 'grade',
        getValue: (s) => getCellValue(s, 'bemAverage'),
        colorLabels: gradeColorLabels,
      },
    ];
    return cols;
  }, [drafts]);

  const filteredStudents = useMemo(
    () => applyTableColumnControls(baseFilteredStudents, gradeColumns, colState),
    [baseFilteredStudents, gradeColumns, colState],
  );

  const totalPages = Math.max(1, Math.ceil(filteredStudents.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedStudents = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredStudents.slice(start, start + PAGE_SIZE);
  }, [filteredStudents, safePage]);

  // Metrics for scopedStudents (class / level)
  const kpis = useMemo(() => {
    let t1Entered = 0;
    let t1Sum = 0;
    let t1Passing = 0;
    let bemEligible = 0;
    let bemEntered = 0;

    for (const s of scopedStudents) {
      const v1 = tryParseGradeAverage(s.term1Average);
      if (v1 !== null) {
        const num = Number(v1);
        t1Entered += 1;
        t1Sum += num;
        if (num >= 10) t1Passing += 1;
      }
      if (s.level === '4AM') {
        bemEligible += 1;
        if (s.bemAverage) bemEntered += 1;
      }
    }

    const avgStr = t1Entered > 0 ? (t1Sum / t1Entered).toFixed(2) : '—';
    return {
      total: scopedStudents.length,
      t1Entered,
      avgStr,
      t1Passing,
      bemEligible,
      bemEntered,
    };
  }, [scopedStudents]);

  // Dirty updates prepared for save
  const dirtyUpdates = useMemo(() => {
    const byId = new Map(students.map((s) => [s.id, s]));
    const updates: StudentGradePatch[] = [];

    for (const [stuId, patch] of Object.entries(drafts)) {
      const stu = byId.get(stuId);
      if (!stu) continue;
      const changedPatch: Partial<Record<GradeColumnKey, string>> = {};
      let hasDiff = false;
      for (const key of GRADE_KEYS) {
        if (patch[key] !== undefined && patch[key] !== (stu[key] || '')) {
          changedPatch[key] = patch[key];
          hasDiff = true;
        }
      }
      if (hasDiff) {
        updates.push({ student: stu, patch: changedPatch });
      }
    }
    return updates;
  }, [drafts, students]);

  const handleDraftChange = (stu: Student, key: GradeColumnKey, value: string) => {
    setErrorMsg(null);
    setBannerMsg(null);
    setDrafts((prev) => ({
      ...prev,
      [stu.id]: {
        ...(prev[stu.id] || {}),
        [key]: value,
      },
    }));
  };

  const handleNormalizeOnBlur = (stu: Student, key: GradeColumnKey) => {
    const raw = getCellValue(stu, key);
    if (!raw.trim()) {
      handleDraftChange(stu, key, '');
      return;
    }
    try {
      const normalized = normalizeGradeAverage(raw);
      handleDraftChange(stu, key, normalized);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'صيغة المعدل غير صالحة.');
    }
  };

  const handleSaveDirty = async () => {
    if (dirtyUpdates.length === 0) return;
    setSaving(true);
    setErrorMsg(null);
    setBannerMsg(null);

    try {
      // Pre-validate every modified field before hitting Firestore
      const validatedUpdates: StudentGradePatch[] = dirtyUpdates.map((item) => {
        const cleanPatch: Partial<Record<GradeColumnKey, string>> = {};
        for (const key of GRADE_KEYS) {
          if (item.patch[key] !== undefined) {
            if (key === 'bemAverage' && item.student.level !== '4AM' && item.patch[key]?.trim()) {
              throw new Error(`معدل الشهادة مخصص لأقسام السنة الرابعة متوسط فقط (${item.student.fullName}).`);
            }
            cleanPatch[key] = normalizeGradeAverage(item.patch[key] || '');
          }
        }
        return { student: item.student, patch: cleanPatch };
      });

      setProgressMsg(`جاري حفظ معدلات ${validatedUpdates.length} تلميذ...`);
      const count = await batchUpdateStudentGrades(uid, validatedUpdates, (done, total) => {
        setProgressMsg(`تم حفظ ${done} من أصل ${total} تلميذ...`);
      });
      setProgressMsg(null);
      setDrafts({});
      setBannerMsg(`تم حفظ وتحديث معدلات (${count}) تلميذ بنجاح.`);
    } catch (err) {
      setProgressMsg(null);
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ المعدلات.');
    } finally {
      setSaving(false);
    }
  };

  const handleAutoComputeAnnualDrafts = () => {
    setErrorMsg(null);
    let computedCount = 0;
    const nextDrafts: DraftMap = { ...drafts };

    for (const stu of scopedStudents) {
      const t1 = nextDrafts[stu.id]?.term1Average ?? stu.term1Average;
      const t2 = nextDrafts[stu.id]?.term2Average ?? stu.term2Average;
      const t3 = nextDrafts[stu.id]?.term3Average ?? stu.term3Average;
      const autoVal = computeAnnualAverage(t1, t2, t3);
      if (autoVal) {
        const currentAnnual = nextDrafts[stu.id]?.annualAverage ?? stu.annualAverage;
        if (autoVal !== currentAnnual) {
          nextDrafts[stu.id] = {
            ...(nextDrafts[stu.id] || {}),
            annualAverage: autoVal,
          };
          computedCount += 1;
        }
      }
    }

    setDrafts(nextDrafts);
    setBannerMsg(
      computedCount > 0
        ? `تم حساب المعدل السنوي تلقائياً لـ (${computedCount}) تلميذ — اضغط «حفظ التعديلات» لتثبيته في قاعدة البيانات.`
        : 'لا توجد معدلات جديدة لحساب المعدل السنوي في هذا النطاق.',
    );
  };

  const handleUploadGradeFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setBannerMsg(null);
    if (file.name.toLowerCase().endsWith('.pdf')) {
      await handlePdfFilesList([file]);
      return;
    }
    const text = await file.text();
    setImportText(text);
    const parsed = parseClassGradesInput(text, students, {
      levelFilter,
      classFilter,
      targetColumn: importTargetCol,
    });
    setImportPreview({ ...parsed, sourceLabel: file.name });
  };

  const handlePdfFilesList = async (files: File[]) => {
    if (files.length === 0) return;
    setErrorMsg(null);
    setBannerMsg(null);
    setPdfReading(true);
    setProgressMsg(`جاري قراءة واستخراج المعدلات من (${files.length}) ملف PDF...`);
    try {
      const { parseGradesFromPdfFiles } = await import('../lib/pdfGradesParser');
      const result = await parseGradesFromPdfFiles(
        files,
        students,
        {
          levelFilter,
          classFilter,
          targetColumn: importTargetCol,
        },
        (idx, total, fileName) => {
          setProgressMsg(`جاري قراءة ملف PDF (${idx}/${total}): ${fileName}`);
        },
      );
      setImportOpen(true);
      setImportPreview({
        matched: result.matched,
        unmatchedLines: result.unmatchedLines,
        sourceLabel:
          files.length === 1 ? files[0].name : `${files.length} ملفات PDF`,
        skippedAbsentCount: result.skippedAbsentCount,
      });
      if (result.matched.length === 0) {
        setErrorMsg(
          'لم يتم العثور على معدلات مطابقة في ملف PDF المحدد؛ تحقق من نطاق القسم أو العمود المستهدف.',
        );
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر قراءة ملف PDF واستخراج المعدلات.',
      );
    } finally {
      setProgressMsg(null);
      setPdfReading(false);
    }
  };

  const handleUploadPdfFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    await handlePdfFilesList(fileList);
  };

  const handlePreviewImport = () => {
    setErrorMsg(null);
    if (!importText.trim()) {
      setImportPreview(null);
      return;
    }
    const parsed = parseClassGradesInput(importText, students, {
      levelFilter,
      classFilter,
      targetColumn: importTargetCol,
    });
    setImportPreview({ ...parsed, sourceLabel: 'نص ملصق' });
  };

  const handleCommitImport = async () => {
    if (!importPreview || importPreview.matched.length === 0) return;
    setSaving(true);
    setErrorMsg(null);
    setBannerMsg(null);
    setProgressMsg(`جاري اعتماد معدلات ${importPreview.matched.length} تلميذ...`);
    try {
      const count = await batchUpdateStudentGrades(uid, importPreview.matched, (done, total) => {
        setProgressMsg(`تم حفظ ${done} من أصل ${total} تلميذ...`);
      });
      setProgressMsg(null);
      setImportText('');
      setImportPreview(null);
      setImportOpen(false);
      setBannerMsg(`تم استيراد وحفظ معدلات (${count}) تلميذ في قاعدة البيانات بنجاح.`);
    } catch (err) {
      setProgressMsg(null);
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ المعدلات المستوردة.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const header = [
      'رقم التعريف',
      'اللقب',
      'الاسم',
      'القسم',
      'معدل الفصل الأول',
      'معدل الفصل الثاني',
      'معدل الفصل الثالث',
      'المعدل السنوي',
      'معدل الشهادة (BEM)',
    ];
    const lines = [
      header.join(';'),
      ...filteredStudents.map((s) =>
        [
          s.nationalId,
          s.lastName,
          s.firstName,
          s.className,
          getCellValue(s, 'term1Average'),
          getCellValue(s, 'term2Average'),
          getCellValue(s, 'term3Average'),
          getCellValue(s, 'annualAverage'),
          s.level === '4AM' ? getCellValue(s, 'bemAverage') : '',
        ].join(';'),
      ),
    ];
    const bom = '\uFEFF';
    const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      classFilter !== 'all'
        ? `معدلات-قسم-${classFilter}.csv`
        : levelFilter !== 'all'
          ? `معدلات-${levelFilter}.csv`
          : 'معدلات-كل-التلاميذ.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const showBemColumn = levelFilter === 'all' || levelFilter === '4AM';

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <section aria-label="إحصائيات المعدلات" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card-sculpted bg-gradient-to-br from-teal-50/95 via-white to-emerald-50/60 border border-teal-200/90 p-5">
          <div className="text-xs font-semibold text-teal-900 mb-1.5">التلاميذ في النطاق المحدد</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{kpis.total}</div>
          <div className="text-xs text-teal-800/80 mt-1">
            {classFilter !== 'all'
              ? `القسم: ${classFilter}`
              : levelFilter !== 'all'
                ? LEVEL_LABELS[levelFilter]
                : 'جميع أقسام المتوسطة'}
          </div>
        </div>

        <div className="card-sculpted bg-gradient-to-br from-cyan-50/95 via-white to-sky-50/60 border border-cyan-200/90 p-5">
          <div className="text-xs font-semibold text-cyan-900 mb-1.5">مسجلو معدل الفصل الأول</div>
          <div className="text-2xl font-bold text-cyan-950 tabular-nums">
            {kpis.t1Entered}{' '}
            <span className="text-sm font-normal text-slate-500">/ {kpis.total}</span>
          </div>
          <div className="text-xs text-cyan-800/80 mt-1 tabular-nums">
            المتبقّي بدون معدل: {Math.max(0, kpis.total - kpis.t1Entered)}
          </div>
        </div>

        <div className="card-sculpted bg-gradient-to-br from-emerald-50/95 via-white to-teal-50/60 border border-emerald-200/90 p-5">
          <div className="text-xs font-semibold text-emerald-900 mb-1.5">متوسط الفصل الأول والناجحون</div>
          <div className="text-2xl font-bold text-emerald-800 tabular-nums font-mono" dir="ltr">
            {kpis.avgStr}
          </div>
          <div className="text-xs text-emerald-800/80 mt-1 tabular-nums">
            متحصلون على 10 فأكثر: {kpis.t1Passing} تلميذ
          </div>
        </div>

        <div className="card-sculpted bg-gradient-to-br from-amber-50/95 via-white to-orange-50/50 border border-amber-200/90 p-5">
          <div className="text-xs font-semibold text-amber-900 mb-1.5">أقسام السنة الرابعة (شهادة BEM)</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">
            {kpis.bemEntered}{' '}
            <span className="text-sm font-normal text-slate-500">/ {kpis.bemEligible}</span>
          </div>
          <div className="text-xs text-amber-900/75 mt-1">
            أعمدة ف2 وف3 والمعدل السنوي والشهادة جاهزة
          </div>
        </div>
      </section>

      {/* Toolbar & Filters */}
      <section className="card-sculpted bg-white/95 border border-teal-200/80 p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              المعدلات الفصلية والمعدل السنوي وشهادة التعليم المتوسط
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              استيراد قوائم معدل الفصل الأول لكل قسم مع أعمدة جاهزة للفصل الثاني والثالث والمعدل السنوي ومعدل الشهادة لأقسام 4م
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700 transition-colors whitespace-nowrap shrink-0 min-h-[40px] cursor-pointer">
              <FileText className="w-4 h-4" />
              <span>{pdfReading ? 'جاري قراءة PDF...' : 'جلب من ملف PDF'}</span>
              <input
                type="file"
                accept=".pdf,application/pdf"
                multiple
                disabled={pdfReading || saving}
                onChange={(e) => void handleUploadPdfFiles(e)}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={() => setImportOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl rounded-tr-2xl border border-cyan-300 bg-cyan-50 text-cyan-950 text-xs font-semibold hover:bg-cyan-100 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <FileSpreadsheet className="w-4 h-4 text-cyan-700" />
              <span>استيراد (Excel / PDF / HTML)</span>
            </button>

            <button
              type="button"
              disabled={saving || scopedStudents.length === 0}
              onClick={handleAutoComputeAnnualDrafts}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl rounded-tr-2xl border border-amber-300 bg-amber-50 text-amber-950 text-xs font-semibold hover:bg-amber-100 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Calculator className="w-4 h-4 text-amber-700" />
              <span>حساب السنوي تلقائياً</span>
            </button>

            <button
              type="button"
              disabled={filteredStudents.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl rounded-tr-2xl border border-teal-200 bg-teal-50/60 text-teal-950 text-xs font-semibold hover:bg-teal-100 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Download className="w-4 h-4 text-teal-700" />
              <span>تصدير Excel (CSV)</span>
            </button>

            {onOpenAnalysis && (
              <button
                type="button"
                onClick={onOpenAnalysis}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl rounded-tr-2xl border border-emerald-300 bg-emerald-50 text-emerald-950 text-xs font-semibold hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                <BarChart3 className="w-4 h-4 text-emerald-700" />
                <span>تحليل النتائج</span>
              </button>
            )}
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

        {/* Filters Row */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-teal-100 text-xs">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="بحث بالاسم، اللقب، رقم التعريف..."
              className="w-full pr-9 pl-9 py-2 border field-aqua"
            />
            <VoiceSearchButton
              onTranscript={(txt) => {
                setSearch(txt);
                setPage(1);
              }}
            />
          </div>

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
            <option value="all">كل السنوات ({students.length})</option>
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

          <select
            value={term1StatusFilter}
            onChange={(e) => {
              setTerm1StatusFilter(e.target.value as 'all' | 'entered' | 'missing');
              setPage(1);
            }}
            className="px-3 py-2 border field-aqua"
            aria-label="حالة الفصل الأول"
          >
            <option value="all">الفصل الأول: الكل</option>
            <option value="entered">مسجل معدل ف1</option>
            <option value="missing">بدون معدل ف1</option>
          </select>

          <TableSortSelect
            value={sortDir}
            onChange={(next) => {
              setSortDir(next);
              setPage(1);
            }}
          />

          <span className="text-teal-900 font-semibold mr-auto tabular-nums">
            المعروض: {filteredStudents.length} تلميذ
          </span>
        </div>

        {/* Bulk Grades Importer Panel */}
        {importOpen && (
          <div className="p-5 rounded-2xl bg-gradient-to-br from-teal-50/70 via-white to-cyan-50/40 border border-teal-200 space-y-4 text-xs">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-slate-900">
                  جلب واستيراد معدلات التلاميذ (ملفات PDF أو Excel / CSV / HTML)
                </div>
                <p className="text-slate-600 mt-0.5">
                  اختر العمود المستهدف (ف1، ف2، ف3، سنوي، أو شهادة 4م)، ثم اختر ملف PDF لقسم أو عدة أقسام دفعة واحدة أو ارفع ملف Excel/لصق الجدول.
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  نطاق المطابقة الحالي
                </label>
                <div className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 font-medium">
                  {classFilter !== 'all'
                    ? `القسم: ${classFilter}`
                    : levelFilter !== 'all'
                      ? LEVEL_LABELS[levelFilter]
                      : 'كل الأقسام (استخدم الفلتر لتحديد قسم)'}
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  العمود المراد تعبئته
                </label>
                <select
                  value={importTargetCol}
                  onChange={(e) => {
                    const next = e.target.value as GradeColumnKey | 'multi';
                    setImportTargetCol(next);
                    if (importText.trim()) {
                      setImportPreview(
                        parseClassGradesInput(importText, students, {
                          levelFilter,
                          classFilter,
                          targetColumn: next,
                        }),
                      );
                    }
                  }}
                  className="w-full px-3 py-2 border field-aqua"
                >
                  <option value="term1Average">{GRADE_COLUMN_LABELS.term1Average}</option>
                  <option value="term2Average">{GRADE_COLUMN_LABELS.term2Average}</option>
                  <option value="term3Average">{GRADE_COLUMN_LABELS.term3Average}</option>
                  <option value="annualAverage">{GRADE_COLUMN_LABELS.annualAverage}</option>
                  <option value="bemAverage">{GRADE_COLUMN_LABELS.bemAverage} — 4م فقط</option>
                  <option value="multi">استيراد متعدد (ف1، ف2، ف3، سنوي، شهادة)</option>
                </select>
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl rounded-tr-2xl bg-teal-700 text-white font-semibold hover:bg-teal-800 cursor-pointer whitespace-nowrap">
                  <FileText className="w-4 h-4" />
                  <span>{pdfReading ? 'جاري القراءة...' : 'جلب من ملف PDF'}</span>
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    multiple
                    disabled={pdfReading || saving}
                    onChange={(e) => void handleUploadPdfFiles(e)}
                    className="hidden"
                  />
                </label>
                <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-teal-200 bg-white text-teal-950 font-semibold hover:bg-teal-50 cursor-pointer whitespace-nowrap">
                  <Upload className="w-4 h-4 text-teal-700" />
                  <span>رفع Excel / نص</span>
                  <input
                    type="file"
                    accept=".xls,.html,.htm,.csv,.tsv,.txt,.pdf"
                    onChange={(e) => void handleUploadGradeFile(e)}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={handlePreviewImport}
                  className="px-3.5 py-2 rounded-xl border border-cyan-300 bg-cyan-50 text-cyan-950 font-semibold hover:bg-cyan-100 whitespace-nowrap"
                >
                  معاينة النص
                </button>
              </div>
            </div>

            <textarea
              rows={5}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={`الصق بيانات القسم هنا من Excel (مثال):\nبن علي أحمد\t14.25\nمغيت سارة\t16.50\nأو: رقم التعريف\tاللقب\tالاسم\t13.80`}
              className="w-full p-3 border field-aqua font-sans"
            />

            {importPreview && (
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-slate-700 tabular-nums flex flex-wrap items-center gap-x-3 gap-y-1">
                    {importPreview.sourceLabel && (
                      <span className="font-semibold text-slate-900">
                        المصدر: {importPreview.sourceLabel}
                      </span>
                    )}
                    <span>
                      تلاميذ مطابقون:{' '}
                      <strong className="text-emerald-700">{importPreview.matched.length}</strong>
                    </span>
                    {Boolean(importPreview.skippedAbsentCount) && (
                      <span className="text-slate-600">
                        تلاميذ (غ م / بدون معدل): {importPreview.skippedAbsentCount}
                      </span>
                    )}
                    {importPreview.unmatchedLines.length > 0 && (
                      <span className="text-amber-700">
                        أسطر لم تتطابق: {importPreview.unmatchedLines.length}
                      </span>
                    )}
                  </div>

                  {importPreview.matched.length > 0 && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleCommitImport()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-700 text-white font-semibold hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <Save className="w-4 h-4" />
                      <span>اعتماد وحفظ ({importPreview.matched.length}) تلميذ</span>
                    </button>
                  )}
                </div>

                {importPreview.matched.length > 0 && (
                  <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl bg-white divide-y divide-slate-100">
                    {importPreview.matched.slice(0, 50).map((m) => (
                      <div
                        key={m.student.id}
                        className="px-3 py-2 flex items-center justify-between gap-3"
                      >
                        <div className="font-medium text-slate-900 truncate">
                          {m.student.fullName}{' '}
                          <span className="text-slate-500">({m.student.className})</span>
                        </div>
                        <div className="flex items-center gap-3 font-mono tabular-nums text-emerald-800 font-bold" dir="ltr">
                          {m.patch.term1Average !== undefined && (
                            <span>ف1: {m.patch.term1Average}</span>
                          )}
                          {m.patch.term2Average !== undefined && (
                            <span>ف2: {m.patch.term2Average}</span>
                          )}
                          {m.patch.term3Average !== undefined && (
                            <span>ف3: {m.patch.term3Average}</span>
                          )}
                          {m.patch.annualAverage !== undefined && (
                            <span>سنوي: {m.patch.annualAverage}</span>
                          )}
                          {m.patch.bemAverage !== undefined && (
                            <span>BEM: {m.patch.bemAverage}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {importPreview.unmatchedLines.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                    <div className="font-semibold mb-1">
                      أسطر تعذر ربطها تلقائياً (تأكد من تحديد القسم الصحيح أو مطابقة الاسم):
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

      {/* Pending Unsaved Changes Action Strip */}
      {dirtyUpdates.length > 0 && (
        <div className="p-4 rounded-2xl bg-gradient-to-l from-teal-50 to-cyan-50 border border-teal-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="font-semibold text-teal-950 tabular-nums">
            لديك تعديلات غير محفوظة على ({dirtyUpdates.length}) تلميذ.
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
              <span>{saving ? 'جاري الحفظ...' : `حفظ التعديلات (${dirtyUpdates.length})`}</span>
            </button>
          </div>
        </div>
      )}

      {/* Editable Class Grades Table */}
      <section className="card-sculpted bg-white/95 border border-teal-200/80 overflow-hidden">
        <TableActiveControlsBar
          columns={gradeColumns}
          state={colState}
          onResetAll={() => {
            setColState(EMPTY_TABLE_COLUMN_STATE);
            setPage(1);
          }}
        />
        {filteredStudents.length === 0 ? (
          <div className="p-10 text-center">
            <Award className="w-10 h-10 mx-auto mb-2 text-teal-300" />
            <p className="text-sm font-medium text-slate-700 mb-1">
              لا يوجد تلاميذ مطابقون للتصفية الحالية
            </p>
            <p className="text-xs text-slate-500">
              اختر سنة أو قسماً آخر لعرض وتعبئة المعدلات الفصلية.
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse whitespace-nowrap">
                <thead>
                  <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 text-xs font-bold text-teal-950">
                    <th className="py-3 px-3">#</th>
                    {gradeColumns
                      .filter((c) => showBemColumn || c.id !== 'bemAverage')
                      .map((col) => (
                        <ColumnTh
                          key={col.id}
                          column={col}
                          allRows={baseFilteredStudents}
                          state={colState}
                          onChangeState={(next) => {
                            setColState(next);
                            setPage(1);
                          }}
                          className={col.id === 'student' ? 'px-4' : 'px-3'}
                        />
                      ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {paginatedStudents.map((stu, idx) => {
                    const rowNum = (safePage - 1) * PAGE_SIZE + idx + 1;
                    const t1 = getCellValue(stu, 'term1Average');
                    const t2 = getCellValue(stu, 'term2Average');
                    const t3 = getCellValue(stu, 'term3Average');
                    const ann = getCellValue(stu, 'annualAverage');
                    const bem = getCellValue(stu, 'bemAverage');
                    const computedAnnualHint = !ann ? computeAnnualAverage(t1, t2, t3) : '';
                    const is4Am = stu.level === '4AM';
                    const effectiveAnnual = ann || computedAnnualHint;
                    const bemAdmission = is4Am ? computeBemAdmissionAverage(effectiveAnnual, bem) : '';
                    const isDirty = Boolean(drafts[stu.id]);

                    return (
                      <tr
                        key={stu.id}
                        className={`hover:bg-teal-50/45 transition-colors ${
                          isDirty ? 'bg-teal-50/70' : ''
                        }`}
                      >
                        <td className="py-2.5 px-3 font-mono text-slate-400 tabular-nums">
                          {rowNum}
                        </td>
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
                              <div className="text-[11px] text-slate-500">
                                <span className="font-semibold text-teal-800">{stu.className}</span>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums" dir="ltr">
                                  {stu.nationalId}
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Term 1 */}
                        <td className="py-2.5 px-3">
                          <input
                            type="text"
                            inputMode="decimal"
                            maxLength={6}
                            value={t1}
                            onChange={(e) => handleDraftChange(stu, 'term1Average', e.target.value)}
                            onBlur={() => handleNormalizeOnBlur(stu, 'term1Average')}
                            placeholder="00.00"
                            dir="ltr"
                            className={`w-24 px-2.5 py-1.5 border rounded-lg font-mono text-xs text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700 ${
                              t1
                                ? Number(t1) >= 10
                                  ? 'border-emerald-300 bg-emerald-50/40 text-emerald-900 font-bold'
                                  : 'border-red-300 bg-red-50/40 text-red-800 font-bold'
                                : 'border-slate-200 bg-white text-slate-800'
                            }`}
                          />
                        </td>

                        {/* Term 2 (Ready Column) */}
                        <td className="py-2.5 px-3">
                          <input
                            type="text"
                            inputMode="decimal"
                            maxLength={6}
                            value={t2}
                            onChange={(e) => handleDraftChange(stu, 'term2Average', e.target.value)}
                            onBlur={() => handleNormalizeOnBlur(stu, 'term2Average')}
                            placeholder="ف2"
                            dir="ltr"
                            className={`w-24 px-2.5 py-1.5 border rounded-lg font-mono text-xs text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700 ${
                              t2
                                ? Number(t2) >= 10
                                  ? 'border-emerald-300 bg-emerald-50/40 text-emerald-900 font-bold'
                                  : 'border-red-300 bg-red-50/40 text-red-800 font-bold'
                                : 'border-slate-200 bg-slate-50/70 text-slate-700'
                            }`}
                          />
                        </td>

                        {/* Term 3 (Ready Column) */}
                        <td className="py-2.5 px-3">
                          <input
                            type="text"
                            inputMode="decimal"
                            maxLength={6}
                            value={t3}
                            onChange={(e) => handleDraftChange(stu, 'term3Average', e.target.value)}
                            onBlur={() => handleNormalizeOnBlur(stu, 'term3Average')}
                            placeholder="ف3"
                            dir="ltr"
                            className={`w-24 px-2.5 py-1.5 border rounded-lg font-mono text-xs text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700 ${
                              t3
                                ? Number(t3) >= 10
                                  ? 'border-emerald-300 bg-emerald-50/40 text-emerald-900 font-bold'
                                  : 'border-red-300 bg-red-50/40 text-red-800 font-bold'
                                : 'border-slate-200 bg-slate-50/70 text-slate-700'
                            }`}
                          />
                        </td>

                        {/* Annual Average */}
                        <td className="py-2.5 px-3">
                          <div className="flex flex-col items-start gap-0.5">
                            <input
                              type="text"
                              inputMode="decimal"
                              maxLength={6}
                              value={ann}
                              onChange={(e) =>
                                handleDraftChange(stu, 'annualAverage', e.target.value)
                              }
                              onBlur={() => handleNormalizeOnBlur(stu, 'annualAverage')}
                              placeholder={computedAnnualHint || 'السنوي'}
                              dir="ltr"
                              className={`w-24 px-2.5 py-1.5 border rounded-lg font-mono text-xs text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700 ${
                                ann
                                  ? Number(ann) >= 10
                                    ? 'border-blue-300 bg-blue-50/50 text-blue-900 font-bold'
                                    : 'border-red-300 bg-red-50/40 text-red-800 font-bold'
                                  : 'border-slate-200 bg-slate-50/70 text-slate-700'
                              }`}
                            />
                            {!ann && computedAnnualHint && (
                              <span className="text-[10px] text-slate-500 font-mono tabular-nums">
                                تقديري: {computedAnnualHint}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* BEM Certificate Average (4AM Only) */}
                        {showBemColumn && (
                          <td className="py-2.5 px-3">
                            {is4Am ? (
                              <div className="flex flex-col items-start gap-0.5">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  maxLength={6}
                                  value={bem}
                                  onChange={(e) =>
                                    handleDraftChange(stu, 'bemAverage', e.target.value)
                                  }
                                  onBlur={() => handleNormalizeOnBlur(stu, 'bemAverage')}
                                  placeholder="الشهادة"
                                  dir="ltr"
                                  className={`w-24 px-2.5 py-1.5 border rounded-lg font-mono text-xs text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700 ${
                                    bem
                                      ? Number(bem) >= 10
                                        ? 'border-emerald-300 bg-emerald-50/50 text-emerald-900 font-bold'
                                        : 'border-red-300 bg-red-50/40 text-red-800 font-bold'
                                      : 'border-slate-200 bg-white text-slate-700'
                                  }`}
                                />
                                {bemAdmission && (
                                  <span className="text-[10px] text-slate-600 font-mono tabular-nums">
                                    معدل القبول: {bemAdmission}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">خاص بالرابعة متوسط</span>
                            )}
                          </td>
                        )}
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
    </div>
  );
}
