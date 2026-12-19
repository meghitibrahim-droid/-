import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Database,
  Plus,
  Printer,
  QrCode,
  Search,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import {
  CHANNEL_LABELS,
  SESSION_LABELS,
  STATUS_LABELS,
  TYPE_LABELS,
  type AbsenceRecord,
  type AbsenceStatus,
  type AttendanceCheckin,
  type Student,
} from '../types/school';
import { deleteAbsence, getTodayDateString, updateAbsenceStatus } from '../lib/schoolService';
import { ModernShowcaseBanner } from './ModernShowcaseBanner';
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

interface DashboardViewProps {
  uid?: string;
  students: Student[];
  checkins: AttendanceCheckin[];
  absences: AbsenceRecord[];
  loading: boolean;
  isAdmin: boolean;
  onSeedDemo: () => Promise<void>;
  onNavigate: (tab: 'scanner' | 'fingerprint' | 'face' | 'students' | 'notifications') => void;
  onNotifyAbsence: (absence: AbsenceRecord) => void;
}

export function DashboardView({
  uid,
  students,
  checkins,
  absences,
  loading,
  isAdmin,
  onSeedDemo,
  onNavigate,
  onNotifyAbsence,
}: DashboardViewProps) {
  const today = getTodayDateString();
  const [selectedDate, setSelectedDate] = useState(today);
  const [statusFilter, setStatusFilter] = useState<'all' | 'unjustified' | 'justified' | 'unnotified'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortDir, setSortDir] = useState<AlphaSortDirection>('default');
  const [colState, setColState] = useState<TableColumnState>(EMPTY_TABLE_COLUMN_STATE);
  const [seeding, setSeeding] = useState(false);
  const [editingAbsenceId, setEditingAbsenceId] = useState<string | null>(null);
  const [reasonDraft, setReasonDraft] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const { voiceSearchTarget, clearVoiceSearchTarget } = useVoice();

  useEffect(() => {
    if (!voiceSearchTarget || voiceSearchTarget.tab !== 'dashboard') return;
    setSearchTerm(voiceSearchTarget.query);
    clearVoiceSearchTarget(voiceSearchTarget.id);
  }, [voiceSearchTarget, clearVoiceSearchTarget]);

  const dayAbsences = useMemo(
    () => absences.filter((a) => a.date === selectedDate),
    [absences, selectedDate],
  );

  const baseFilteredAbsences = useMemo(() => {
    const matched = dayAbsences.filter((item) => {
      if (statusFilter === 'unjustified' && item.status !== 'unjustified') return false;
      if (statusFilter === 'justified' && item.status !== 'justified') return false;
      if (statusFilter === 'unnotified' && item.notified) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        return (
          item.studentName.toLowerCase().includes(q) ||
          item.className.toLowerCase().includes(q) ||
          item.barcode.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return applyAlphaSort(matched, sortDir, (item) => item.studentName);
  }, [dayAbsences, statusFilter, searchTerm, sortDir]);

  const absenceColumns = useMemo<TableColumnDef<AbsenceRecord>[]>(
    () => [
      {
        id: 'student',
        label: 'التلميذ والقسم',
        kind: 'text',
        getValue: (a) => a.studentName,
        getFilterLabel: (a) => a.className,
      },
      {
        id: 'barcode',
        label: 'الكود بار',
        kind: 'text',
        getValue: (a) => a.barcode,
      },
      {
        id: 'typeSession',
        label: 'النوع والفترة',
        kind: 'category',
        getValue: (a) => `${TYPE_LABELS[a.type]} · ${SESSION_LABELS[a.session]}`,
        getColorTone: (a) => (a.type === 'late' ? 'amber' : 'red'),
        colorLabels: { amber: 'برتقالي (تأخر)', red: 'أحمر (غياب)' },
      },
      {
        id: 'status',
        label: 'حالة التبرير',
        kind: 'color_status',
        getValue: (a) => STATUS_LABELS[a.status],
        getColorTone: (a) => (a.status === 'justified' ? 'green' : 'red'),
        colorLabels: { green: 'أخضر (مبرر)', red: 'أحمر (غير مبرر)' },
      },
      {
        id: 'notified',
        label: 'إشعار الولي',
        kind: 'color_status',
        getValue: (a) =>
          a.notified
            ? `تم${a.notifiedChannel !== 'none' ? ` (${CHANNEL_LABELS[a.notifiedChannel]})` : ''}`
            : 'في الانتظار',
        getColorTone: (a) => (a.notified ? 'green' : 'amber'),
        colorLabels: { green: 'أخضر (تم الإشعار)', amber: 'برتقالي (في الانتظار)' },
      },
    ],
    [],
  );

  const filteredAbsences = useMemo(
    () => applyTableColumnControls(baseFilteredAbsences, absenceColumns, colState),
    [baseFilteredAbsences, absenceColumns, colState],
  );

  const studentById = useMemo(() => {
    const map = new Map<string, Student>();
    students.forEach((s) => map.set(s.id, s));
    return map;
  }, [students]);

  const dayPresentCount = useMemo(() => {
    const uniqueIds = new Set(
      checkins.filter((c) => c.date === selectedDate).map((c) => c.studentId),
    );
    return uniqueIds.size;
  }, [checkins, selectedDate]);

  const metrics = useMemo(() => {
    const todayAbsentCount = dayAbsences.filter((a) => a.type === 'absence').length;
    const todayLateCount = dayAbsences.filter((a) => a.type === 'late').length;
    const alertStudentsCount = students.filter((s) => s.absenceCount >= 3).length;
    const unnotifiedCount = absences.filter((a) => !a.notified).length;
    return { todayAbsentCount, todayLateCount, alertStudentsCount, unnotifiedCount };
  }, [dayAbsences, students, absences]);

  const frequentAbsentStudents = useMemo(
    () =>
      [...students]
        .filter((s) => s.absenceCount >= 3)
        .sort((a, b) => b.absenceCount - a.absenceCount)
        .slice(0, 5),
    [students],
  );

  const handleSeedClick = async () => {
    setSeeding(true);
    try {
      await onSeedDemo();
    } finally {
      setSeeding(false);
    }
  };

  const handleToggleStatus = async (absence: AbsenceRecord, nextStatus: AbsenceStatus, reasonText: string) => {
    setSavingId(absence.id);
    try {
      await updateAbsenceStatus(absence.id, nextStatus, reasonText);
      setEditingAbsenceId(null);
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (absence: AbsenceRecord) => {
    setSavingId(absence.id);
    try {
      await deleteAbsence(absence);
      setConfirmDeleteId(null);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <ModernShowcaseBanner
        students={students}
        uid={uid}
        onNavigateScanner={() => onNavigate('scanner')}
        onNavigateStudents={() => onNavigate('students')}
      />

      {/* 4-Column Vibrant Multi-Color Sculpted KPI Strip */}
      <section aria-label="إحصائيات اليوم" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card-sculpted bg-gradient-to-br from-teal-50 via-emerald-50/75 to-white border border-teal-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-teal-900 mb-2">
            <span>الحاضرون ({selectedDate})</span>
            <span className="w-8 h-8 rounded-xl bg-teal-600/15 text-teal-700 flex items-center justify-center shrink-0">
              <UserCheck className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-bold text-teal-950 tabular-nums">
            {dayPresentCount}
          </div>
          <div className="text-xs text-teal-800/80 mt-1 tabular-nums">
            من أصل {students.length} تلميذ مسجل
          </div>
          <button
            type="button"
            onClick={() => onNavigate('scanner')}
            className="text-xs text-teal-700 hover:underline mt-1 font-semibold"
          >
            مسح كود بار دفتر المراسلة
          </button>
        </div>

        <div className="card-sculpted bg-gradient-to-br from-rose-50 via-orange-50/60 to-white border border-rose-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-rose-900 mb-2">
            <span>غيابات وتأخرات اليوم</span>
            <span className="w-8 h-8 rounded-xl bg-rose-600/15 text-rose-700 flex items-center justify-center shrink-0">
              <UserX className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-bold text-rose-950 tabular-nums">
            {metrics.todayAbsentCount}
          </div>
          <div className="text-xs text-rose-800/80 mt-1 tabular-nums">
            {metrics.todayLateCount} تأخرات مسجلة
          </div>
        </div>

        <div className="card-sculpted bg-gradient-to-br from-amber-50 via-yellow-50/70 to-white border border-amber-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-900 mb-2">
            <span>تلاميذ بإنذار (3+ غيابات)</span>
            <span className="w-8 h-8 rounded-xl bg-amber-600/15 text-amber-700 flex items-center justify-center shrink-0">
              <AlertCircle className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-bold text-amber-950 tabular-nums">
            {metrics.alertStudentsCount}
          </div>
          <div className="text-xs text-amber-800/80 mt-1 tabular-nums">
            تستوجب متابعة وإشعار الولي
          </div>
        </div>

        <div className="card-sculpted bg-gradient-to-br from-cyan-50 via-sky-50/75 to-white border border-cyan-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold text-cyan-900 mb-2">
            <span>إشعارات بانتظار الإرسال</span>
            <span className="w-8 h-8 rounded-xl bg-cyan-600/15 text-cyan-700 flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-bold text-cyan-950 tabular-nums">
            {metrics.unnotifiedCount}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('notifications')}
            className="text-xs text-cyan-800 hover:underline mt-1 font-semibold"
          >
            فتح قائمة الإشعارات
          </button>
        </div>
      </section>

      {/* Onboarding Empty State when no students exist */}
      {!loading && students.length === 0 && (
        <section className="card-sculpted bg-white/95 border border-teal-200 p-8 text-center">
          <h2 className="text-lg font-bold text-slate-900 mb-2">
            ابدأ بإعداد قاعدة بيانات تلاميذ متوسطة بوخبزة المشري
          </h2>
          <p className="text-sm text-slate-600 max-w-xl mx-auto mb-6 leading-relaxed">
            لا يوجد تلاميذ مسجلون حالياً. يمكنك إضافة التلاميذ يدوياً أو استيرادهم من ملف القائمة الرقمية لطباعة كود بار دفتر المراسلة، أو إدراج بيانات تجريبية للاختبار الفوري.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('students')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-sm font-medium hover:from-teal-800 hover:to-emerald-700 transition-colors whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة أو استيراد التلاميذ</span>
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedClick}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-teal-200 bg-white text-teal-900 text-sm font-medium hover:bg-teal-50 transition-colors whitespace-nowrap disabled:opacity-60"
            >
              <Database className="w-4 h-4" />
              <span>{seeding ? 'جاري الإدراج...' : 'إدراج بيانات تجريبية (8 تلاميذ)'}</span>
            </button>
          </div>
        </section>
      )}

      {/* Daily Absence Ledger */}
      <section className="card-sculpted bg-white/95 border border-teal-200/80 shadow-2xs overflow-hidden">
        <div className="p-5 border-b border-teal-100 bg-gradient-to-l from-teal-50/50 via-cyan-50/30 to-white flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">سجل الغيابات والتأخرات اليومي</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              تحديث حالة التبرير وإرسال إشعارات الأولياء مباشرة
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="بحث بالاسم، القسم، أو الكود..."
                className="pr-9 pl-9 py-2 text-xs border field-aqua w-60"
              />
              <VoiceSearchButton onTranscript={(txt) => setSearchTerm(txt)} />
            </div>

            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-3 py-2 text-xs border field-aqua font-mono tabular-nums"
              aria-label="تاريخ الغياب"
            />

            <TableSortSelect value={sortDir} onChange={setSortDir} />

            <div className="flex items-center gap-1 p-1 bg-teal-50 border border-teal-200/80 rounded-xl">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'unjustified', label: 'غير مبرر' },
                  { id: 'justified', label: 'مبرر' },
                  { id: 'unnotified', label: 'بانتظار الإشعار' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-teal-700 text-white shadow-xs'
                      : 'text-teal-900 hover:bg-teal-100/70'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <TableActiveControlsBar
          columns={absenceColumns}
          state={colState}
          onResetAll={() => setColState(EMPTY_TABLE_COLUMN_STATE)}
        />

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-11 bg-teal-50 rounded-lg animate-pulse" />
            ))}
          </div>
        ) : filteredAbsences.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-700 mb-1">
              لا توجد غيابات مسجلة مطابقة للتصفية في تاريخ {selectedDate}
            </p>
            <p className="text-xs text-slate-500 mb-4">
              استخدم مسح كود بار دفتر المراسلة لتسجيل حضور الحصص ورصد المتغيبين تلقائياً.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('scanner')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700 transition-colors whitespace-nowrap"
            >
              <QrCode className="w-4 h-4" />
              <span>مسح كود بار دفتر المراسلة</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-teal-100 bg-teal-50/50 text-xs font-semibold text-teal-900">
                  {absenceColumns.map((col) => (
                    <ColumnTh
                      key={col.id}
                      column={col}
                      allRows={baseFilteredAbsences}
                      state={colState}
                      onChangeState={setColState}
                      className="px-4"
                    />
                  ))}
                  <th className="py-3 px-4 text-left">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredAbsences.map((item) => {
                  const stu = studentById.get(item.studentId);
                  return (
                  <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <StudentAvatar
                          name={item.studentName}
                          photoUrl={stu?.photoUrl}
                          gender={stu?.gender}
                          size="sm"
                        />
                        <div>
                          <div className="font-semibold text-slate-900">{item.studentName}</div>
                          <div className="text-xs text-slate-500">
                            <span>{item.className}</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span>{item.parentName}</span>
                            {(stu?.parentPhone || item.parentPhone) && (
                              <>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums" dir="ltr">
                                  {stu?.parentPhone || item.parentPhone}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums" dir="ltr">
                      {item.barcode}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      <span className="font-medium text-slate-900">{TYPE_LABELS[item.type]}</span>
                      <span className="mx-1.5 text-slate-400" aria-hidden="true">·</span>
                      <span>{SESSION_LABELS[item.session]}</span>
                    </td>
                    <td className="py-3 px-4">
                      {editingAbsenceId === item.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={reasonDraft}
                            onChange={(e) => setReasonDraft(e.target.value)}
                            placeholder="سبب التبرير (شهادة طبية، عذر عائلي...)"
                            className="px-2.5 py-1 text-xs border border-slate-300 rounded-md w-44"
                          />
                          <button
                            type="button"
                            disabled={savingId === item.id}
                            onClick={() => handleToggleStatus(item, 'justified', reasonDraft)}
                            className="px-2.5 py-1 text-xs font-medium bg-emerald-700 text-white rounded-md hover:bg-emerald-800 whitespace-nowrap"
                          >
                            حفظ
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingAbsenceId(null)}
                            className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-xs">
                          {item.status === 'justified' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{STATUS_LABELS.justified}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-red-700 font-medium">
                              <AlertCircle className="w-3.5 h-3.5" />
                              <span>{STATUS_LABELS.unjustified}</span>
                            </span>
                          )}
                          {item.reason && (
                            <span className="text-slate-500 truncate max-w-[160px]" title={item.reason}>
                              ({item.reason})
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (item.status === 'justified') {
                                void handleToggleStatus(item, 'unjustified', '');
                              } else {
                                setEditingAbsenceId(item.id);
                                setReasonDraft(item.reason || '');
                              }
                            }}
                            className="text-teal-700 hover:underline font-semibold mr-1"
                          >
                            {item.status === 'justified' ? 'إلغاء التبرير' : 'تبرير'}
                          </button>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      {item.notified ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>
                            تم ({item.notifiedChannel !== 'none' ? CHANNEL_LABELS[item.notifiedChannel] : 'إشعار'})
                          </span>
                        </span>
                      ) : (
                        <span className="text-amber-700 font-medium">لم يتم الإشعار</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-left">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onNotifyAbsence(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-teal-200 bg-teal-50/70 text-xs font-semibold text-teal-900 hover:bg-teal-100 transition-colors whitespace-nowrap"
                        >
                          <Printer className="w-3.5 h-3.5 text-teal-700" />
                          <span>إشعار الولي</span>
                        </button>
                        {isAdmin && (
                          confirmDeleteId === item.id ? (
                            <button
                              type="button"
                              disabled={savingId === item.id}
                              onClick={() => handleDelete(item)}
                              className="px-2.5 py-1.5 rounded-lg bg-red-700 text-white text-xs font-medium hover:bg-red-800 whitespace-nowrap"
                            >
                              تأكيد الحذف
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors"
                              aria-label="حذف السجل"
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
        )}
      </section>

      {/* High-Absence Watchlist */}
      {frequentAbsentStudents.length > 0 && (
        <section className="card-sculpted bg-gradient-to-br from-amber-50/60 via-white to-rose-50/40 border border-amber-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">تلاميذ متكررو الغياب (يستوجبون إشعار أو استدعاء)</h3>
              <p className="text-xs text-slate-500">التلاميذ الذين سجلوا 3 غيابات فأكثر</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              className="text-xs font-semibold text-teal-800 hover:underline"
            >
              عرض مركز الإشعارات
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {frequentAbsentStudents.map((stu) => (
              <div key={stu.id} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-3 min-w-0">
                  <StudentAvatar
                    name={stu.fullName}
                    photoUrl={stu.photoUrl}
                    gender={stu.gender}
                    size="xs"
                  />
                  <div className="truncate">
                    <span className="font-semibold text-slate-900">{stu.fullName}</span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="text-slate-600">{stu.className}</span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="text-slate-500">
                      الولي: {stu.parentName} ({stu.parentPhone || 'بدون هاتف'})
                    </span>
                  </div>
                </div>
                <div className="font-mono font-semibold text-red-700 tabular-nums whitespace-nowrap">
                  {stu.absenceCount} غيابات · {stu.lateCount} تأخرات
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
