import { useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowUpRight,
  CalendarPlus,
  CalendarRange,
  CheckCircle2,
  Download,
  FolderOpen,
  History,
  Save,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  ACADEMIC_YEAR_STATUS_LABELS,
  SCHOOL_ID,
  type AbsenceRecord,
  type AcademicYearArchiveData,
  type AcademicYearRecord,
  type AcademicYearStatus,
  type AttendanceCheckin,
  type AwlyaaExternalAccount,
  type ParentNotification,
  type SchoolSettings,
  type Student,
  type SubjectGradeRecord,
} from '../types/school';
import {
  deleteAcademicYearRecord,
  exportYearArchiveJson,
  formatYearLabel,
  loadYearArchiveSnapshot,
  makeYearId,
  parseYearArchiveJsonFile,
  promoteStudentsForNewYear,
  saveYearArchiveSnapshot,
} from '../lib/academicYearsService';

interface AcademicYearsViewProps {
  uid: string;
  isAdmin: boolean;
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
  years: AcademicYearRecord[];
  activeViewYearId: string;
  currentYearId: string;
  liveData: {
    students: Student[];
    checkins: AttendanceCheckin[];
    absences: AbsenceRecord[];
    notifications: ParentNotification[];
    awlyaaAccounts: AwlyaaExternalAccount[];
    subjectGrades: SubjectGradeRecord[];
  };
  onSwitchYear: (year: AcademicYearRecord) => Promise<void>;
  onTrackAction: (section: string, details: string) => void;
}

type InitMode = 'empty' | 'promote' | 'clone';

export function AcademicYearsView({
  uid,
  isAdmin,
  school,
  years,
  activeViewYearId,
  currentYearId,
  liveData,
  onSwitchYear,
  onTrackAction,
}: AcademicYearsViewProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [startYear, setStartYear] = useState<number>(2027);
  const [status, setStatus] = useState<AcademicYearStatus>('upcoming');
  const [initMode, setInitMode] = useState<InitMode>('promote');
  const [includeGraduates, setIncludeGraduates] = useState(false);
  const [notes, setNotes] = useState('');

  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);
  const [importTargetYear, setImportTargetYear] = useState<AcademicYearRecord | null>(null);

  const cloudYearIds = useMemo(
    () => new Set(years.filter((y) => y.createdBy !== 'system').map((y) => y.id)),
    [years],
  );

  const endYear = startYear + 1;
  const newYearId = makeYearId(startYear, endYear);
  const newYearLabel = formatYearLabel(startYear, endYear);

  const handleSaveCurrentSnapshot = async (targetYear: AcademicYearRecord) => {
    setErrorMsg(null);
    setBannerMsg(null);
    setBusyMsg(`جاري حفظ أرشيف كامل للسنة الدراسية ${targetYear.yearLabel}...`);
    try {
      await saveYearArchiveSnapshot(
        uid,
        {
          id: targetYear.id,
          schoolId: SCHOOL_ID,
          yearLabel: targetYear.yearLabel,
          startYear: targetYear.startYear,
          endYear: targetYear.endYear,
          status: targetYear.isCurrent ? 'active' : targetYear.status,
          isCurrent: targetYear.isCurrent,
          notes: targetYear.notes || 'أرشيف محفوظ بالكامل',
        },
        liveData,
        cloudYearIds.has(targetYear.id),
        (msg) => setBusyMsg(msg),
      );
      onTrackAction(
        'السنوات الدراسية',
        `حفظ وأرشفة كاملة للسنة ${targetYear.yearLabel} (${liveData.students.length} تلميذ، ${liveData.subjectGrades.length} سجل نقاط).`,
      );
      setBannerMsg(
        `تم حفظ وتأمين كامل أعمال السنة الدراسية (${targetYear.yearLabel}) بنجاح في السحابة وعلى الجهاز.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ أرشيف السنة الدراسية.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleCreateYear = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBannerMsg(null);

    if (years.some((y) => y.id === newYearId)) {
      setErrorMsg(`السنة الدراسية (${newYearLabel}) موجودة مسبقاً في السجل.`);
      return;
    }

    let snapshotStudents: Student[] = [];
    let snapshotCheckins: AttendanceCheckin[] = [];
    let snapshotAbsences: AbsenceRecord[] = [];
    let snapshotNotifs: ParentNotification[] = [];
    let snapshotAwlyaa: AwlyaaExternalAccount[] = [];
    let snapshotGrades: SubjectGradeRecord[] = [];

    if (initMode === 'promote') {
      snapshotStudents = promoteStudentsForNewYear(liveData.students, includeGraduates);
    } else if (initMode === 'clone') {
      snapshotStudents = liveData.students;
      snapshotCheckins = liveData.checkins;
      snapshotAbsences = liveData.absences;
      snapshotNotifs = liveData.notifications;
      snapshotAwlyaa = liveData.awlyaaAccounts;
      snapshotGrades = liveData.subjectGrades;
    }

    setBusyMsg(`جاري إنشاء السنة الدراسية (${newYearLabel}) وتجهيز سجل الأرشيف...`);
    try {
      await saveYearArchiveSnapshot(
        uid,
        {
          id: newYearId,
          schoolId: SCHOOL_ID,
          yearLabel: newYearLabel,
          startYear,
          endYear,
          status,
          isCurrent: false,
          notes:
            notes.trim() ||
            (status === 'archived'
              ? 'سنة دراسية سابقة (أرشيف محفوظ للرجوع إليها)'
              : initMode === 'promote'
                ? 'سنة دراسية جديدة مع ترقية التلاميذ آلياً'
                : 'سنة دراسية جديدة جاهزة للتسجيل'),
        },
        {
          students: snapshotStudents,
          checkins: snapshotCheckins,
          absences: snapshotAbsences,
          notifications: snapshotNotifs,
          awlyaaAccounts: snapshotAwlyaa,
          subjectGrades: snapshotGrades,
        },
        false,
        (msg) => setBusyMsg(msg),
      );
      onTrackAction(
        'السنوات الدراسية',
        `إضافة سنة دراسية ${newYearLabel} (${ACADEMIC_YEAR_STATUS_LABELS[status]}) — عدد التلاميذ: ${snapshotStudents.length}.`,
      );
      setBannerMsg(
        `تمت إضافة السنة الدراسية (${newYearLabel}) بنجاح! يمكنك فتحها في أي وقت أو استيراد أرشيفها.`,
      );
      setNotes('');
      setCreateOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إنشاء السنة الدراسية الجديدة.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleExportYear = async (year: AcademicYearRecord) => {
    setErrorMsg(null);
    setBusyMsg(`جاري تجهيز ملف النسخة الاحتياطية لسنة ${year.yearLabel}...`);
    try {
      let archive: AcademicYearArchiveData;
      if (year.isCurrent) {
        archive = {
          yearId: year.id,
          yearLabel: year.yearLabel,
          savedAt: new Date().toISOString(),
          ...liveData,
        };
      } else {
        const loaded = await loadYearArchiveSnapshot(year.id, true);
        archive =
          loaded || {
            yearId: year.id,
            yearLabel: year.yearLabel,
            savedAt: new Date().toISOString(),
            students: [],
            checkins: [],
            absences: [],
            notifications: [],
            awlyaaAccounts: [],
            subjectGrades: [],
          };
      }
      exportYearArchiveJson(archive);
      onTrackAction('السنوات الدراسية', `تصدير ملف JSON كامل لسنة ${year.yearLabel}.`);
      setBannerMsg(`تم تنزيل الأرشيف الكامل لسنة (${year.yearLabel}) كملف JSON.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تصدير الأرشيف.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleImportFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = importTargetYear;
    setImportTargetYear(null);
    if (!file || !target) return;

    setErrorMsg(null);
    setBannerMsg(null);
    setBusyMsg(`جاري قراءة واستعادة أرشيف سنة ${target.yearLabel}...`);
    try {
      const parsed = await parseYearArchiveJsonFile(file);
      await saveYearArchiveSnapshot(
        uid,
        {
          id: target.id,
          schoolId: SCHOOL_ID,
          yearLabel: target.yearLabel,
          startYear: target.startYear,
          endYear: target.endYear,
          status: target.isCurrent ? 'active' : 'archived',
          isCurrent: target.isCurrent,
          notes: target.notes || `أرشيف مستورد (${new Date().toLocaleDateString('ar-DZ')})`,
        },
        {
          students: parsed.students,
          checkins: parsed.checkins,
          absences: parsed.absences,
          notifications: parsed.notifications,
          awlyaaAccounts: parsed.awlyaaAccounts,
          subjectGrades: parsed.subjectGrades,
        },
        cloudYearIds.has(target.id),
        (msg) => setBusyMsg(msg),
      );
      onTrackAction(
        'السنوات الدراسية',
        `استيراد ملف أرشيف لسنة ${target.yearLabel} (${parsed.students.length} تلميذ، ${parsed.subjectGrades.length} سجل نقاط).`,
      );
      setBannerMsg(
        `تم استيراد وحفظ أرشيف سنة (${target.yearLabel}) بنجاح (${parsed.students.length} تلميذ).`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر استيراد ملف الأرشيف.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleDeleteYear = async (year: AcademicYearRecord) => {
    if (!isAdmin || year.isCurrent) return;
    setErrorMsg(null);
    setBannerMsg(null);
    setBusyMsg(`جاري حذف سنة ${year.yearLabel} من السجل...`);
    try {
      await deleteAcademicYearRecord(year.id);
      onTrackAction('السنوات الدراسية', `حذف أرشيف السنة الدراسية ${year.yearLabel}.`);
      setBannerMsg(`تم حذف السنة (${year.yearLabel}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حذف السنة الدراسية.');
    } finally {
      setBusyMsg(null);
    }
  };

  const archivedCount = years.filter((y) => y.status === 'archived').length;
  const upcomingCount = years.filter((y) => y.status === 'upcoming').length;

  return (
    <div className="space-y-6">
      <input
        ref={importFileRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => void handleImportFileSelected(e)}
      />

      {/* KPI Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card-sculpted bg-gradient-to-br from-teal-700 via-teal-600 to-cyan-700 text-white p-5">
          <div className="flex items-center justify-between text-xs text-teal-100 mb-1.5">
            <span>السنة الحالية النشطة</span>
            <CalendarRange className="w-4 h-4 text-cyan-200" />
          </div>
          <div className="text-2xl font-bold tabular-nums" dir="ltr">
            {school.academicYear}
          </div>
          <div className="text-xs text-teal-100/90 mt-1 tabular-nums">
            {liveData.students.length} تلميذ · {liveData.subjectGrades.length} سجل نقاط
          </div>
        </div>

        <div className="card-sculpted bg-white/95 border border-teal-200 p-5">
          <div className="text-xs font-semibold text-teal-900 mb-1.5">إجمالي السنوات المسجلة</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{years.length}</div>
          <div className="text-xs text-slate-500 mt-1">كل الأعمال محفوظة للرجوع مستقبلاً</div>
        </div>

        <div className="card-sculpted bg-white/95 border border-amber-200 p-5">
          <div className="text-xs font-semibold text-amber-900 mb-1.5">سنوات قديمة (أرشيف)</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{archivedCount}</div>
          <div className="text-xs text-slate-500 mt-1">قابلة للتصفح والطباعة بأي وقت</div>
        </div>

        <div className="card-sculpted bg-white/95 border border-cyan-200 p-5">
          <div className="text-xs font-semibold text-cyan-900 mb-1.5">سنوات جديدة / قادمة</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{upcomingCount}</div>
          <div className="text-xs text-slate-500 mt-1">جاهزة للترقية التلقائية للتلاميذ</div>
        </div>
      </section>

      {/* Main Header & Actions */}
      <section className="card-sculpted bg-white/95 border border-teal-200/90 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              إدارة السنوات الدراسية والأرشيف الكامل للمؤسسة
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              أضف أي سنة دراسية جديدة أو سابقة، واحفظ جميع قوائم التلاميذ والحضور والغيابات والنتائج والإشعارات وحسابات الأولياء لكل سنة للرجوع إليها في أي وقت
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setStartYear(2027);
                setStatus('upcoming');
                setInitMode('promote');
                setCreateOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700 whitespace-nowrap"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>إضافة سنة جديدة</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setStartYear(2025);
                setStatus('archived');
                setInitMode('empty');
                setCreateOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl rounded-tr-2xl border border-amber-300 bg-amber-50 text-amber-950 text-xs font-semibold hover:bg-amber-100 whitespace-nowrap"
            >
              <History className="w-4 h-4 text-amber-700" />
              <span>إضافة سنة سابقة (أرشيف)</span>
            </button>
          </div>
        </div>

        {busyMsg && (
          <div className="p-3 rounded-xl bg-cyan-50 border border-cyan-200 text-xs text-cyan-950 font-medium">
            {busyMsg}
          </div>
        )}
        {bannerMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs text-emerald-900 font-medium">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              {bannerMsg}
            </span>
            <button type="button" onClick={() => setBannerMsg(null)} className="text-emerald-700">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2 text-xs text-rose-800">
            <span>{errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-700">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Create New / Past Year Form */}
        {createOpen && (
          <form
            onSubmit={(e) => void handleCreateYear(e)}
            className="p-5 rounded-2xl bg-gradient-to-l from-teal-50/90 to-cyan-50/60 border border-teal-200 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-teal-950">إضافة سنة دراسية جديدة أو سابقة</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  سنة البداية (ميلادي)
                </label>
                <input
                  type="number"
                  min={2000}
                  max={2099}
                  value={startYear}
                  onChange={(e) => setStartYear(Number(e.target.value) || 2026)}
                  className="w-full px-3 py-2 border field-aqua font-mono"
                  dir="ltr"
                />
                <div className="text-[11px] text-teal-800 mt-1 font-semibold">
                  التسمية الرسمية: <span dir="ltr">{newYearLabel}</span>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">نوع / حالة السنة</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as AcademicYearStatus)}
                  className="w-full px-3 py-2 border field-aqua"
                >
                  <option value="upcoming">سنة جديدة / قادمة</option>
                  <option value="archived">سنة سابقة (أرشيف قديم)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">طريقة تعبئة البيانات</label>
                <select
                  value={initMode}
                  onChange={(e) => setInitMode(e.target.value as InitMode)}
                  className="w-full px-3 py-2 border field-aqua"
                >
                  <option value="empty">سنة فارغة (لاستيراد أرشيف أو ملفات جديدة)</option>
                  <option value="promote">ترقية التلاميذ آلياً من السنة الحالية (1م→2م→3م→4م)</option>
                  <option value="clone">نسخ كامل بيانات السنة الحالية كنسخة أرشيفية</option>
                </select>
              </div>
            </div>

            {initMode === 'promote' && (
              <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeGraduates}
                  onChange={(e) => setIncludeGraduates(e.target.checked)}
                  className="rounded border-teal-300 text-teal-700"
                />
                <span>الاحتفاظ بتلاميذ السنة الرابعة متوسط (4م) كملاحظة متخرجين داخل القائمة</span>
              </label>
            )}

            <div>
              <label className="block font-semibold text-slate-700 mb-1">ملاحظات (اختياري)</label>
              <input
                type="text"
                maxLength={280}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="مثال: أرشيف الدخول المدرسي 2025/2026 أو تحضير الموسم الجديد..."
                className="w-full px-3 py-2 border field-aqua"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={Boolean(busyMsg)}
                className="px-4 py-2 rounded-xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold disabled:opacity-50"
              >
                حفظ وإضافة السنة {newYearLabel}
              </button>
            </div>
          </form>
        )}

        {/* Academic Years Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {years.map((year) => {
            const isViewing = activeViewYearId === year.id;
            const badgeStyle = year.isCurrent
              ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
              : year.status === 'archived'
                ? 'bg-amber-100 text-amber-900 border-amber-300'
                : 'bg-cyan-100 text-cyan-950 border-cyan-300';

            const displayCounts = year.isCurrent
              ? {
                  students: liveData.students.length,
                  grades: liveData.subjectGrades.length,
                  checkins: liveData.checkins.length,
                  absences: liveData.absences.length,
                  notifs: liveData.notifications.length,
                  awlyaa: liveData.awlyaaAccounts.length,
                }
              : {
                  students: year.studentCount,
                  grades: year.subjectGradesCount,
                  checkins: year.checkinCount,
                  absences: year.absenceCount,
                  notifs: year.notificationCount,
                  awlyaa: year.awlyaaCount,
                };

            return (
              <div
                key={year.id}
                className={`card-sculpted p-5 border space-y-4 transition-all ${
                  isViewing
                    ? 'bg-gradient-to-br from-teal-50/90 via-white to-cyan-50/50 border-teal-400 shadow-sm'
                    : 'bg-white border-slate-200 hover:border-teal-200'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-bold text-slate-900 tabular-nums" dir="ltr">
                        {year.yearLabel}
                      </span>
                      <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-lg border ${badgeStyle}`}>
                        {ACADEMIC_YEAR_STATUS_LABELS[year.status]}
                      </span>
                      {isViewing && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-teal-700 text-white">
                          معروضة الآن
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{year.notes || '—'}</p>
                    {year.lastSnapshotAt && (
                      <div className="text-[11px] text-teal-800 mt-1 tabular-nums">
                        آخر أرشفة كاملة:{' '}
                        {new Date(year.lastSnapshotAt).toLocaleString('ar-DZ', {
                          year: 'numeric',
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Counts grid */}
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="p-2 rounded-xl bg-teal-50/70 border border-teal-100">
                    <div className="font-bold text-teal-950 tabular-nums">{displayCounts.students}</div>
                    <div className="text-[11px] text-slate-600">تلميذ</div>
                  </div>
                  <div className="p-2 rounded-xl bg-cyan-50/70 border border-cyan-100">
                    <div className="font-bold text-cyan-950 tabular-nums">{displayCounts.grades}</div>
                    <div className="text-[11px] text-slate-600">سجل نقاط</div>
                  </div>
                  <div className="p-2 rounded-xl bg-emerald-50/70 border border-emerald-100">
                    <div className="font-bold text-emerald-950 tabular-nums">{displayCounts.absences}</div>
                    <div className="text-[11px] text-slate-600">غياب / تأخر</div>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                    <div className="font-bold text-slate-900 tabular-nums">{displayCounts.checkins}</div>
                    <div className="text-[11px] text-slate-600">حضور مسجل</div>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                    <div className="font-bold text-slate-900 tabular-nums">{displayCounts.notifs}</div>
                    <div className="text-[11px] text-slate-600">إشعار ولي</div>
                  </div>
                  <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                    <div className="font-bold text-slate-900 tabular-nums">{displayCounts.awlyaa}</div>
                    <div className="text-[11px] text-slate-600">حساب خارجي</div>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
                  {!isViewing ? (
                    <button
                      type="button"
                      onClick={() => void onSwitchYear(year)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>{year.isCurrent ? 'العودة للسنة الحالية' : 'فتح وتصفح الأرشيف'}</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  ) : year.id !== currentYearId ? (
                    <button
                      type="button"
                      onClick={() => {
                        const curr = years.find((y) => y.isCurrent);
                        if (curr) void onSwitchYear(curr);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-teal-300 bg-teal-50 text-teal-950 font-semibold"
                    >
                      <Users className="w-3.5 h-3.5" />
                      <span>العودة للعمل المباشر</span>
                    </button>
                  ) : null}

                  {year.isCurrent && (
                    <button
                      type="button"
                      onClick={() => void handleSaveCurrentSnapshot(year)}
                      disabled={Boolean(busyMsg)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-teal-300 bg-teal-50 text-teal-950 font-semibold hover:bg-teal-100 disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5 text-teal-700" />
                      <span>حفظ وأرشفة الأعمال الآن</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleExportYear(year)}
                    disabled={Boolean(busyMsg)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-cyan-300 bg-cyan-50 text-cyan-950 font-semibold hover:bg-cyan-100 disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5 text-cyan-700" />
                    <span>تصدير JSON</span>
                  </button>

                  {!year.isCurrent && (
                    <button
                      type="button"
                      onClick={() => {
                        setImportTargetYear(year);
                        importFileRef.current?.click();
                      }}
                      disabled={Boolean(busyMsg)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-950 font-semibold hover:bg-emerald-100 disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5 text-emerald-700" />
                      <span>استيراد أرشيف</span>
                    </button>
                  )}

                  {isAdmin && !year.isCurrent && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteYear(year)}
                      disabled={Boolean(busyMsg)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-rose-700 hover:bg-rose-50 mr-auto"
                      aria-label={`حذف سنة ${year.yearLabel}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>حذف</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex items-start gap-3 text-xs text-slate-700 leading-relaxed">
          <Archive className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          <div>
            <strong>ملاحظة لحفظ الأعمال للأبد:</strong> عند الضغط على{' '}
            <strong>«حفظ وأرشفة الأعمال الآن»</strong> في السنة الحالية تُحفظ نسخة كاملة من جميع
            التلاميذ ونقاط المواد والغيابات والحضور والإشعارات وحسابات الأولياء داخل السحابة وعلى
            الجهاز (مع إمكانية تنزيل نسخة <strong>JSON</strong> لحفظها في الحاسوب أو Google Drive).
          </div>
        </div>
      </section>
    </div>
  );
}
