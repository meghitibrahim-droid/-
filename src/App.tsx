import { Suspense, lazy, useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  CalendarRange,
  Fingerprint,
  Globe,
  GraduationCap,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  QrCode,
  ScanFace,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthGate } from './components/AuthGate';
import { PasscodeGateCard } from './components/PasscodeGateCard';
import { DashboardView } from './components/DashboardView';
import { DeveloperSignatureFooter } from './components/DeveloperSignatureFooter';
import { PWAInstallButton } from './components/PWAInstallButton';

const ScannerAttendanceView = lazy(() =>
  import('./components/ScannerAttendanceView').then((m) => ({
    default: m.ScannerAttendanceView,
  })),
);
const FingerprintAttendanceView = lazy(() =>
  import('./components/FingerprintAttendanceView').then((m) => ({
    default: m.FingerprintAttendanceView,
  })),
);
const FaceAttendanceView = lazy(() =>
  import('./components/FaceAttendanceView').then((m) => ({
    default: m.FaceAttendanceView,
  })),
);
const StudentsBarcodeView = lazy(() =>
  import('./components/StudentsBarcodeView').then((m) => ({
    default: m.StudentsBarcodeView,
  })),
);
const GradesView = lazy(() =>
  import('./components/GradesView').then((m) => ({
    default: m.GradesView,
  })),
);
const ResultsAnalysisView = lazy(() =>
  import('./components/ResultsAnalysisView').then((m) => ({
    default: m.ResultsAnalysisView,
  })),
);
const AwlyaaPortalView = lazy(() =>
  import('./components/AwlyaaPortalView').then((m) => ({
    default: m.AwlyaaPortalView,
  })),
);
const NotificationsView = lazy(() =>
  import('./components/NotificationsView').then((m) => ({
    default: m.NotificationsView,
  })),
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({
    default: m.SettingsView,
  })),
);
const SecretActivityLogView = lazy(() =>
  import('./components/SecretActivityLogView').then((m) => ({
    default: m.SecretActivityLogView,
  })),
);
const AcademicYearsView = lazy(() =>
  import('./components/AcademicYearsView').then((m) => ({
    default: m.AcademicYearsView,
  })),
);
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  CorrespondenceBarcodeCards,
  OfficialParentNoticeSheet,
} from './components/BarcodePrintSheet';
import { AwlyaaSlipsPrintSheet } from './components/AwlyaaSlipsPrintSheet';
import { ResultsAnalysisPrintSheet } from './components/ResultsAnalysisPrintSheet';
import {
  DEFAULT_SCHOOL_SETTINGS,
  type AbsenceRecord,
  type AcademicYearArchiveData,
  type AcademicYearRecord,
  type AttendanceCheckin,
  type AwlyaaExternalAccount,
  type AwlyaaSlipItem,
  type NotebookCodeFormat,
  type NoticeSeverity,
  type ParentNotification,
  type ResultsAnalysisPrintPayload,
  type SchoolSettings,
  type Student,
  type SubjectGradeRecord,
} from './types/school';
import {
  seedDemoSchoolData,
  subscribeAbsences,
  subscribeAwlyaaExternalAccounts,
  subscribeCheckins,
  subscribeNotifications,
  subscribeSchoolSettings,
  subscribeStudents,
} from './lib/schoolService';
import {
  buildOfficialSubjectGrades,
  mergeSubjectGrades,
  subscribeSubjectGrades,
} from './lib/resultsAnalysisService';
import {
  buildDailyReportMailtoUrl,
  exportActivityLogsExcel,
  filterLogsForDailyReport,
  getDailyReportConfig,
  getLocalActivityLogs,
  getLocalDateKey,
  isPastScheduledTime,
  logUserActivity,
  saveDailyReportConfig,
  saveDailyReportHistoryEntry,
  type DailyReportHistoryEntry,
} from './lib/activityLogService';
import { VoiceAndExcelDock } from './components/VoiceAndExcelDock';
import { FloatingVoiceCloud } from './components/FloatingVoiceCloud';
import { VoiceProvider } from './contexts/VoiceContext';
import {
  buildDefaultCurrentYearRecord,
  loadYearArchiveSnapshot,
  makeYearId,
  parseAcademicYearLabel,
  subscribeAcademicYears,
} from './lib/academicYearsService';

type NavTab =
  | 'dashboard'
  | 'scanner'
  | 'fingerprint'
  | 'face'
  | 'students'
  | 'grades'
  | 'analysis'
  | 'awlyaa'
  | 'notifications'
  | 'years'
  | 'settings';

type PrintJob =
  | { kind: 'barcodes'; students: Student[]; codeFormat: NotebookCodeFormat }
  | { kind: 'awlyaa_slips'; items: AwlyaaSlipItem[] }
  | { kind: 'results_analysis'; payload: ResultsAnalysisPrintPayload }
  | {
      kind: 'notice';
      absence: AbsenceRecord;
      student: Student | undefined;
      noticeType: NoticeSeverity;
      message: string;
    };

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof LayoutDashboard;
  iconColor: string;
}> = [
  { id: 'dashboard', label: 'لوحة المتابعة اليومية', icon: LayoutDashboard, iconColor: 'text-teal-600' },
  { id: 'scanner', label: 'الحضور والغياب بالكود بار', icon: QrCode, iconColor: 'text-emerald-600' },
  { id: 'fingerprint', label: 'تسجيل وحضور البصمة', icon: Fingerprint, iconColor: 'text-cyan-600' },
  { id: 'face', label: 'التسجيل والحضور بالوجه', icon: ScanFace, iconColor: 'text-sky-600' },
  { id: 'students', label: 'التلاميذ ودفتر المراسلة', icon: Users, iconColor: 'text-indigo-600' },
  { id: 'grades', label: 'المعدلات والنتائج الفصلية', icon: Award, iconColor: 'text-amber-600' },
  { id: 'analysis', label: 'تحليل النتائج (الأقسام والمواد)', icon: BarChart3, iconColor: 'text-emerald-700' },
  { id: 'awlyaa', label: 'فضاء الأولياء (Awlyaa)', icon: Globe, iconColor: 'text-rose-600' },
  { id: 'notifications', label: 'إشعار الأولياء', icon: Bell, iconColor: 'text-orange-600' },
  { id: 'years', label: 'السنوات الدراسية والأرشيف', icon: CalendarRange, iconColor: 'text-teal-700' },
  { id: 'settings', label: 'الإعدادات والطاقم', icon: Settings, iconColor: 'text-slate-600' },
];

function SchoolWorkspace() {
  const { user, authReady, isAuthorized, isAdmin, logOut } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [students, setStudents] = useState<Student[]>([]);
  const [subjectGrades, setSubjectGrades] = useState<SubjectGradeRecord[]>(() =>
    buildOfficialSubjectGrades(),
  );
  const [externalAwlyaaAccounts, setExternalAwlyaaAccounts] = useState<AwlyaaExternalAccount[]>([]);
  const [syncedCount, setSyncedCount] = useState<number>(0);
  const [checkins, setCheckins] = useState<AttendanceCheckin[]>([]);
  const [absences, setAbsences] = useState<AbsenceRecord[]>([]);
  const [notifications, setNotifications] = useState<ParentNotification[]>([]);
  const [school, setSchool] = useState<Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>>(
    DEFAULT_SCHOOL_SETTINGS,
  );
  const [schoolLoaded, setSchoolLoaded] = useState(false);
  const [academicYears, setAcademicYears] = useState<AcademicYearRecord[]>([]);
  const [viewingYearId, setViewingYearId] = useState<string>('');
  const [archivedSnapshot, setArchivedSnapshot] = useState<AcademicYearArchiveData | null>(null);
  const [switchingYear, setSwitchingYear] = useState(false);
  const [appUnlocked, setAppUnlocked] = useState(false);
  const [awlyaaUnlocked, setAwlyaaUnlocked] = useState(false);
  const [secretOpen, setSecretOpen] = useState(false);
  const [auditUnlocked, setAuditUnlocked] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);
  const [focusedAbsence, setFocusedAbsence] = useState<AbsenceRecord | null>(null);
  const [faceEnrollStudent, setFaceEnrollStudent] = useState<Student | null>(null);
  const [scannerAutoOpenCamera, setScannerAutoOpenCamera] = useState(false);
  const [printJob, setPrintJob] = useState<PrintJob | null>(null);
  const [autoReportBanner, setAutoReportBanner] = useState<{
    entry: DailyReportHistoryEntry;
    mailtoUrl: string;
    downloaded: boolean;
  } | null>(null);

  const trackAction = (
    action: Parameters<typeof logUserActivity>[0]['action'],
    section: string,
    details: string,
  ) => {
    if (!user) return;
    void logUserActivity({
      actorUid: user.uid,
      actorEmail: user.email || '',
      actorName: user.displayName || 'مستخدم',
      actorRole: isAdmin ? 'admin' : 'supervisor',
      action,
      section,
      details,
    });
  };

  useEffect(() => {
    if (!appUnlocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setSecretOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appUnlocked]);

  // App-level automatic 20:00 + online daily Excel report generator (Admin only)
  useEffect(() => {
    if (!authReady || !user || !isAdmin || !appUnlocked) return;

    const runAutoCheck = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      const cfg = getDailyReportConfig();
      if (!cfg.enabled) return;
      const todayKey = getLocalDateKey();
      if (!isPastScheduledTime(cfg.scheduleTime)) return;
      if (cfg.lastGeneratedDateKey === todayKey) return;

      const localLogs = getLocalActivityLogs();
      const scopedLogs = filterLogsForDailyReport(localLogs, todayKey, cfg.includeScope);
      const uniqueIps = new Set(
        scopedLogs
          .map((l) => l.ipAddress)
          .filter((ip) => ip && /^[0-9a-fA-F.:]+$/.test(ip)),
      ).size;

      let fileName = `تقرير-النشاطات-السري-${cfg.includeScope === 'today' ? todayKey : `شامل-${todayKey}`}.xlsx`;
      let downloaded = false;
      if (cfg.autoDownload) {
        try {
          const exported = exportActivityLogsExcel(scopedLogs, {
            dateKey: todayKey,
            targetEmail: cfg.targetEmail,
            scheduleTime: cfg.scheduleTime,
            scope: cfg.includeScope,
          });
          fileName = exported.fileName;
          downloaded = true;
        } catch {
          downloaded = false;
        }
      }

      const entry: DailyReportHistoryEntry = {
        id: `rep_${todayKey}_${cfg.includeScope}`,
        dateKey: todayKey,
        generatedAt: new Date().toISOString(),
        fileName,
        recordCount: scopedLogs.length,
        uniqueIps,
        targetEmail: cfg.targetEmail,
        scope: cfg.includeScope,
        status: downloaded ? 'downloaded' : 'ready',
        trigger: 'auto_20h',
      };

      saveDailyReportConfig({
        ...cfg,
        lastGeneratedDateKey: todayKey,
        lastGeneratedAt: entry.generatedAt,
      });
      saveDailyReportHistoryEntry(entry);

      const mailtoUrl = buildDailyReportMailtoUrl({
        targetEmail: cfg.targetEmail,
        dateKey: todayKey,
        recordCount: scopedLogs.length,
        uniqueIps,
        fileName,
        scheduleTime: cfg.scheduleTime,
        logs: scopedLogs,
      });
      setAutoReportBanner({ entry, mailtoUrl, downloaded });
    };

    runAutoCheck();
    const timer = window.setInterval(runAutoCheck, 60_000);
    window.addEventListener('online', runAutoCheck);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', runAutoCheck);
    };
  }, [authReady, user, isAdmin, appUnlocked]);

  useEffect(() => {
    if (!authReady || !user || !isAuthorized) {
      setAppUnlocked(false);
      setAwlyaaUnlocked(false);
      setSecretOpen(false);
      setAuditUnlocked(false);
      setSchoolLoaded(false);
      return;
    }

    setLoadingData(true);
    setDataError(null);

    const fallbackTimer = window.setTimeout(() => {
      setSchoolLoaded(true);
    }, 1500);

    const unsubSchool = subscribeSchoolSettings(
      (loaded) => {
        window.clearTimeout(fallbackTimer);
        if (loaded) {
          setSchool({
            schoolId: loaded.schoolId,
            schoolName: loaded.schoolName,
            municipality: loaded.municipality,
            wilaya: loaded.wilaya,
            academicYear: loaded.academicYear,
            directorName: loaded.directorName,
            seededDemo: loaded.seededDemo,
            appPasswordHash: loaded.appPasswordHash || '',
            awlyaaPasswordHash: loaded.awlyaaPasswordHash || '',
            auditPasswordHash: loaded.auditPasswordHash || '',
          });
        }
        setSchoolLoaded(true);
      },
      () => {
        window.clearTimeout(fallbackTimer);
        setSchoolLoaded(true);
      },
    );

    const unsubStudents = subscribeStudents(
      (list, cloudSynced) => {
        setStudents(list);
        setSyncedCount(cloudSynced);
        setLoadingData(false);
      },
      (err) => {
        setDataError(err.message);
        setLoadingData(false);
      },
    );

    const unsubExternalAwlyaa = subscribeAwlyaaExternalAccounts(
      (list) => {
        setExternalAwlyaaAccounts(list);
      },
      (err) => {
        setDataError(err.message);
      },
    );

    const unsubCheckins = subscribeCheckins(
      (list) => {
        setCheckins(list);
      },
      (err) => {
        setDataError(err.message);
      },
    );

    const unsubAbsences = subscribeAbsences(
      (list) => {
        setAbsences(list);
      },
      (err) => {
        setDataError(err.message);
      },
    );

    const unsubNotifications = subscribeNotifications(
      (list) => {
        setNotifications(list);
      },
      (err) => {
        setDataError(err.message);
      },
    );

    const unsubSubjectGrades = subscribeSubjectGrades(
      (cloudList) => {
        setSubjectGrades(mergeSubjectGrades(buildOfficialSubjectGrades(), cloudList));
      },
      (err) => {
        setDataError(err.message);
      },
    );

    const unsubYears = subscribeAcademicYears(
      (list) => {
        setAcademicYears(list);
      },
      (err) => {
        setDataError(err.message);
      },
    );

    return () => {
      window.clearTimeout(fallbackTimer);
      unsubSchool();
      unsubStudents();
      unsubExternalAwlyaa();
      unsubCheckins();
      unsubAbsences();
      unsubNotifications();
      unsubSubjectGrades();
      unsubYears();
    };
  }, [authReady, user, isAuthorized]);

  const triggerPrint = (job: PrintJob) => {
    const label =
      job.kind === 'barcodes'
        ? `طباعة بطاقات كود بار/QR (${job.students.length} تلميذ)`
        : job.kind === 'awlyaa_slips'
          ? `طباعة قصاصات فضاء الأولياء (${job.items.length} تلميذ)`
          : job.kind === 'results_analysis'
            ? `طباعة تقرير تحليل النتائج (${job.payload.scopeLabel})`
            : `طباعة إشعار غياب للتلميذ ${job.absence.studentName}`;
    trackAction('print_export', 'الطباعة والتقارير', label);
    setPrintJob(job);
    window.setTimeout(() => {
      window.print();
    }, 220);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen aqua-canvas flex items-center justify-center p-6">
        <div className="text-sm font-medium text-teal-900">جاري التحقق من الجلسة...</div>
      </div>
    );
  }

  if (!user || !isAuthorized) {
    return <AuthGate />;
  }

  if (!schoolLoaded) {
    return (
      <div className="min-h-screen aqua-canvas flex items-center justify-center p-6">
        <div className="text-sm font-medium text-teal-900">جاري تحميل إعدادات الأمان للمؤسسة...</div>
      </div>
    );
  }

  if (!appUnlocked) {
    return (
      <PasscodeGateCard
        mode="app"
        school={school}
        isAdmin={isAdmin}
        uid={user.uid}
        onUnlocked={() => {
          setAppUnlocked(true);
          trackAction('unlock_gate', 'بوابة الدخول', 'تم فتح قفل الدخول للتطبيق بنجاح.');
        }}
        onPasscodeConfigured={setSchool}
        onSignOut={() => {
          trackAction('logout', 'بوابة الدخول', 'تسجيل الخروج من التطبيق.');
          void logOut();
        }}
      />
    );
  }

  const parsedCurrentYear = parseAcademicYearLabel(school.academicYear);
  const currentYearId = makeYearId(parsedCurrentYear.startYear, parsedCurrentYear.endYear);
  const effectiveViewYearId = viewingYearId || currentYearId;
  const isViewingArchive = Boolean(archivedSnapshot && effectiveViewYearId !== currentYearId);

  const liveCounts = {
    studentCount: students.length,
    checkinCount: checkins.length,
    absenceCount: absences.length,
    notificationCount: notifications.length,
    subjectGradesCount: subjectGrades.length,
    awlyaaCount: externalAwlyaaAccounts.length,
  };

  const displayYears: AcademicYearRecord[] = (() => {
    const hasCurrent = academicYears.some((y) => y.id === currentYearId);
    const list = academicYears.map((y) =>
      y.id === currentYearId ? { ...y, isCurrent: true, status: 'active' as const } : y,
    );
    if (!hasCurrent) {
      list.unshift(buildDefaultCurrentYearRecord(school.academicYear, liveCounts));
    }
    return list;
  })();

  const displayedStudents = isViewingArchive && archivedSnapshot ? archivedSnapshot.students : students;
  const displayedSubjectGrades =
    isViewingArchive && archivedSnapshot ? archivedSnapshot.subjectGrades : subjectGrades;
  const displayedCheckins = isViewingArchive && archivedSnapshot ? archivedSnapshot.checkins : checkins;
  const displayedAbsences = isViewingArchive && archivedSnapshot ? archivedSnapshot.absences : absences;
  const displayedNotifications =
    isViewingArchive && archivedSnapshot ? archivedSnapshot.notifications : notifications;
  const displayedExternalAwlyaa =
    isViewingArchive && archivedSnapshot ? archivedSnapshot.awlyaaAccounts : externalAwlyaaAccounts;
  const displayedSchool =
    isViewingArchive && archivedSnapshot
      ? { ...school, academicYear: archivedSnapshot.yearLabel }
      : school;

  const handleSwitchYear = async (target: AcademicYearRecord) => {
    if (target.id === currentYearId || target.isCurrent) {
      setViewingYearId(currentYearId);
      setArchivedSnapshot(null);
      trackAction('year_action', 'السنوات الدراسية', `العودة إلى السنة الحالية (${school.academicYear}).`);
      return;
    }
    setSwitchingYear(true);
    try {
      const loaded = await loadYearArchiveSnapshot(target.id, true);
      const snapshot: AcademicYearArchiveData = loaded || {
        yearId: target.id,
        yearLabel: target.yearLabel,
        savedAt: '',
        students: [],
        checkins: [],
        absences: [],
        notifications: [],
        awlyaaAccounts: [],
        subjectGrades: [],
      };
      snapshot.yearLabel = target.yearLabel;
      setArchivedSnapshot(snapshot);
      setViewingYearId(target.id);
      trackAction('year_action', 'السنوات الدراسية', `فتح أرشيف السنة الدراسية (${target.yearLabel}).`);
    } finally {
      setSwitchingYear(false);
    }
  };

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];
  const pendingNotificationsCount = displayedAbsences.filter((a) => !a.notified).length;

  const handleNotifyAbsence = (absence: AbsenceRecord) => {
    setFocusedAbsence(absence);
    setActiveTab('notifications');
  };

  const handleNotifyStudentLastAbsence = (studentId: string) => {
    const latest = absences.find((a) => a.studentId === studentId);
    if (latest) {
      handleNotifyAbsence(latest);
    } else {
      setActiveTab('notifications');
    }
  };

  return (
    <VoiceProvider
      activeSection={secretOpen ? 'secret_audit' : activeTab}
      students={displayedStudents}
      subjectGrades={displayedSubjectGrades}
      checkins={displayedCheckins}
      absences={displayedAbsences}
      onNavigate={(target) => {
        if (target === 'secret_audit') {
          setSecretOpen(true);
        } else {
          setSecretOpen(false);
          setActiveTab(target);
        }
      }}
    >
      <div className="no-print min-h-screen aqua-canvas flex">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:flex-col w-64 bg-white/90 backdrop-blur-md border-l border-teal-200/80 shrink-0 shadow-2xs">
          <div className="p-5 border-b border-teal-100 bg-gradient-to-l from-teal-50/70 to-cyan-50/40">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl rounded-tr-[20px] bg-gradient-to-br from-teal-700 to-cyan-700 text-white flex items-center justify-center shrink-0 shadow-xs">
                <GraduationCap className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-slate-900 truncate">
                  {school.schoolName}
                </div>
                <div className="text-xs text-teal-800/80 truncate">
                  {school.municipality} · {school.wilaya}
                </div>
              </div>
            </div>
          </div>

          <nav className="flex-1 p-3 space-y-1.5" aria-label="القائمة الرئيسية">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSecretOpen(false);
                    setActiveTab(item.id);
                    trackAction('tab_open', item.label, `الدخول إلى قسم ${item.label}.`);
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 nav-pill-sculpted text-xs font-semibold transition-all whitespace-nowrap ${
                    isActive
                      ? 'bg-gradient-to-l from-teal-700 via-teal-600 to-emerald-600 text-white shadow-sm shadow-teal-700/20'
                      : 'text-slate-700 hover:bg-teal-50/80 hover:text-teal-950'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={`w-4 h-4 ${isActive ? 'text-white' : item.iconColor}`} />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'notifications' && pendingNotificationsCount > 0 && (
                    <span
                      className={`font-mono text-xs tabular-nums font-bold px-1.5 py-0.5 rounded-md ${
                        isActive ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {pendingNotificationsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-teal-100 space-y-3 bg-gradient-to-t from-teal-50/40 to-transparent">
            <div className="text-xs">
              <div className="font-semibold text-slate-900 truncate">
                {user.displayName || 'المسؤول الإداري'}
              </div>
              <div className="text-slate-500 truncate font-mono text-[11px]" dir="ltr">
                {user.email}
              </div>
            </div>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  setAppUnlocked(false);
                  setAwlyaaUnlocked(false);
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl rounded-tr-2xl border border-teal-200 bg-teal-50 text-xs font-semibold text-teal-900 hover:bg-teal-100 transition-colors"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>قفل التطبيق</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  trackAction('logout', 'تسجيل الخروج', 'قام المستخدم بتسجيل الخروج من الجلسة.');
                  void logOut();
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>تسجيل الخروج</span>
              </button>
            </div>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-teal-950/35 backdrop-blur-[1px]"
              onClick={() => setMobileMenuOpen(false)}
            />
            <aside className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col border-l border-teal-200 z-10">
              <div className="p-4 border-b border-teal-100 bg-teal-50/60 flex items-center justify-between">
                <span className="text-sm font-bold text-teal-950">{school.schoolName}</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg text-teal-700"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 p-3 space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSecretOpen(false);
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                        trackAction('tab_open', item.label, `الدخول إلى قسم ${item.label}.`);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 nav-pill-sculpted text-xs font-semibold ${
                        isActive
                          ? 'bg-gradient-to-l from-teal-700 to-emerald-600 text-white'
                          : 'text-slate-700 hover:bg-teal-50'
                      }`}
                    >
                      <Icon className={`w-4 h-4 ${isActive ? 'text-white' : item.iconColor}`} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
              <div className="p-4 border-t border-teal-100 space-y-2.5">
                <div className="flex justify-center">
                  <PWAInstallButton />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setAppUnlocked(false);
                    setAwlyaaUnlocked(false);
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-teal-200 bg-teal-50 text-xs font-semibold text-teal-900"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>قفل التطبيق</span>
                </button>
                <button
                  type="button"
                  onClick={logOut}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>تسجيل الخروج</span>
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Main Workspace */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* 3-Zone Top Bar */}
          <header className="bg-white/85 backdrop-blur-md border-b border-teal-200/80 px-5 lg:px-8 h-16 flex items-center justify-between gap-8 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 -mr-2 rounded-lg text-teal-800 hover:bg-teal-50"
                aria-label="فتح القائمة"
              >
                <Menu className="w-5 h-5" />
              </button>
              <h1 className="text-base font-bold text-slate-900 whitespace-nowrap shrink-0">
                {secretOpen ? 'السجل السري المحمي' : activeNavMeta.label}
              </h1>
            </div>

            <div className="hidden md:flex items-center gap-2 text-xs text-teal-900/75 whitespace-nowrap">
              <span className="font-semibold text-teal-950">{school.schoolName}</span>
              <span aria-hidden="true" className="text-teal-300">·</span>
              <select
                value={effectiveViewYearId}
                disabled={switchingYear}
                onChange={(e) => {
                  const chosen = displayYears.find((y) => y.id === e.target.value);
                  if (chosen) void handleSwitchYear(chosen);
                }}
                aria-label="تبديل السنة الدراسية"
                className="px-2.5 py-1 rounded-lg border border-teal-200 bg-teal-50/70 text-teal-950 font-semibold text-xs cursor-pointer hover:bg-teal-100/80"
              >
                {displayYears.map((y) => (
                  <option key={y.id} value={y.id}>
                    {y.yearLabel} {y.isCurrent ? '(الحالية)' : y.status === 'archived' ? '(أرشيف)' : '(جديدة)'}
                  </option>
                ))}
              </select>
              <span aria-hidden="true" className="text-teal-300">·</span>
              <span className="tabular-nums font-semibold text-teal-900">{displayedStudents.length} تلميذ</span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={() => {
                  setScannerAutoOpenCamera(true);
                  setActiveTab('scanner');
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700 transition-colors shadow-xs whitespace-nowrap shrink-0"
              >
                <QrCode className="w-4 h-4" />
                <span>مسح كود بار الحضور</span>
              </button>
            </div>
          </header>

          <main className="flex-1 p-5 lg:p-8 max-w-[1400px] w-full mx-auto">
            {isViewingArchive && archivedSnapshot && (
              <div className="mb-5 p-3.5 rounded-2xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950">
                <div className="flex items-center gap-2 font-semibold">
                  <CalendarRange className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>
                    وضع عرض الأرشيف — السنة الدراسية{' '}
                    <span className="font-mono" dir="ltr">{archivedSnapshot.yearLabel}</span>{' '}
                    ({displayedStudents.length} تلميذ · {displayedSubjectGrades.length} سجل نقاط). جميع أعمال السنة الحالية محفوظة بأمان.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const curr = displayYears.find((y) => y.id === currentYearId);
                    if (curr) void handleSwitchYear(curr);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-amber-700 text-white font-semibold hover:bg-amber-800 whitespace-nowrap"
                >
                  العودة للسنة الحالية ({school.academicYear})
                </button>
              </div>
            )}
            {switchingYear && (
              <div className="mb-5 p-3 rounded-xl bg-cyan-50 border border-cyan-200 text-xs text-cyan-950 font-medium">
                جاري تحميل بيانات السنة الدراسية المختارة...
              </div>
            )}
            {autoReportBanner && (
              <div className="mb-5 p-3.5 rounded-2xl bg-emerald-50 border border-emerald-300 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-950">
                <div className="font-semibold">
                  {autoReportBanner.downloaded
                    ? `تم تلقائيًا تجهيز وتحميل التقرير اليومي للخانة السرية (${autoReportBanner.entry.fileName}) بعد حلول الساعة 20:00.`
                    : `حان موعد التقرير اليومي للخانة السرية (${autoReportBanner.entry.dateKey}) — جاهز للتحميل والإرسال إلى ${autoReportBanner.entry.targetEmail}.`}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={autoReportBanner.mailtoUrl}
                    className="px-3 py-1.5 rounded-xl bg-emerald-700 text-white font-semibold hover:bg-emerald-800 whitespace-nowrap"
                  >
                    فتح البريد الجاهز
                  </a>
                  <button
                    type="button"
                    onClick={() => setAutoReportBanner(null)}
                    className="px-2.5 py-1.5 rounded-xl border border-emerald-300 bg-white text-emerald-900 font-semibold"
                  >
                    إخفاء
                  </button>
                </div>
              </div>
            )}
            {dataError && (
              <div className="mb-6 p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                تعذر مزامنة بعض البيانات: {dataError}
              </div>
            )}

            <ErrorBoundary>
              <Suspense
                fallback={
                  <div className="card-sculpted bg-white/95 border border-teal-200 p-8 text-center text-xs text-teal-800">
                    جاري تحميل القسم...
                  </div>
                }
              >
                {secretOpen ? (
                  !auditUnlocked ? (
                    <PasscodeGateCard
                      mode="audit"
                      school={school}
                      isAdmin={isAdmin}
                      uid={user.uid}
                      onUnlocked={() => {
                        setAuditUnlocked(true);
                        trackAction(
                          'audit_open',
                          'الخانة السرية',
                          'تم فتح الخانة السرية لسجل النشاطات وعنوان IP.',
                        );
                      }}
                      onPasscodeConfigured={setSchool}
                      onCancel={() => setSecretOpen(false)}
                    />
                  ) : (
                    <SecretActivityLogView
                      uid={user.uid}
                      actorEmail={user.email || ''}
                      actorName={user.displayName || 'مستخدم'}
                      isAdmin={isAdmin}
                      school={school}
                      onSchoolUpdated={setSchool}
                      onLockAndClose={() => {
                        setAuditUnlocked(false);
                        setSecretOpen(false);
                      }}
                    />
                  )
                ) : (
                  <>
                <VoiceAndExcelDock
                  ctx={{
                    uid: user.uid,
                    section: activeTab,
                    school: displayedSchool,
                    students: displayedStudents,
                    checkins: displayedCheckins,
                    absences: displayedAbsences,
                    notifications: displayedNotifications,
                    externalAwlyaaAccounts: displayedExternalAwlyaa,
                    subjectGrades: displayedSubjectGrades,
                    years: displayYears,
                  }}
                  isViewingArchive={isViewingArchive}
                  onNavigate={(target) => {
                    if (target === 'secret_audit') {
                      setSecretOpen(true);
                    } else {
                      setSecretOpen(false);
                      setActiveTab(target);
                    }
                  }}
                  onTrackAction={(action, section, details) =>
                    trackAction(action, section, details)
                  }
                />
                {activeTab === 'dashboard' && (
              <DashboardView
                uid={user.uid}
                students={displayedStudents}
                checkins={displayedCheckins}
                absences={displayedAbsences}
                loading={loadingData}
                isAdmin={isAdmin}
                onSeedDemo={async () => {
                  await seedDemoSchoolData(user.uid);
                }}
                onNavigate={(tab) => setActiveTab(tab)}
                onNotifyAbsence={handleNotifyAbsence}
              />
            )}

            {activeTab === 'scanner' && (
              <ScannerAttendanceView
                uid={user.uid}
                students={displayedStudents}
                checkins={displayedCheckins}
                absences={displayedAbsences}
                autoOpenCamera={scannerAutoOpenCamera}
                onClearAutoOpenCamera={() => setScannerAutoOpenCamera(false)}
                onNotifyAbsence={handleNotifyAbsence}
                onNotifyStudentLastAbsence={handleNotifyStudentLastAbsence}
              />
            )}

            {activeTab === 'fingerprint' && (
              <FingerprintAttendanceView
                uid={user.uid}
                students={displayedStudents}
                checkins={displayedCheckins}
                absences={displayedAbsences}
                onNotifyAbsence={handleNotifyAbsence}
              />
            )}

            {activeTab === 'face' && (
              <FaceAttendanceView
                uid={user.uid}
                students={displayedStudents}
                checkins={displayedCheckins}
                absences={displayedAbsences}
                initialStudentToEnroll={faceEnrollStudent}
                onClearInitialStudent={() => setFaceEnrollStudent(null)}
                onNotifyAbsence={handleNotifyAbsence}
              />
            )}

            {activeTab === 'students' && (
              <StudentsBarcodeView
                uid={user.uid}
                students={displayedStudents}
                checkins={displayedCheckins}
                syncedCount={syncedCount}
                school={displayedSchool}
                isAdmin={isAdmin}
                onEnrollFace={(stu) => {
                  setFaceEnrollStudent(stu);
                  setActiveTab('face');
                }}
                onPrintBarcodes={(list, codeFormat) =>
                  triggerPrint({ kind: 'barcodes', students: list, codeFormat })
                }
                onOpenFullScanner={(openCamera) => {
                  if (openCamera) setScannerAutoOpenCamera(true);
                  setActiveTab('scanner');
                }}
              />
            )}

            {activeTab === 'grades' && (
              <GradesView
                uid={user.uid}
                students={displayedStudents}
                onOpenAnalysis={() => setActiveTab('analysis')}
              />
            )}

            {activeTab === 'analysis' && (
              <ResultsAnalysisView
                uid={user.uid}
                students={displayedStudents}
                subjectGrades={displayedSubjectGrades}
                isAdmin={isAdmin}
                onPrintReport={(payload) =>
                  triggerPrint({ kind: 'results_analysis', payload })
                }
                onNavigateGrades={() => setActiveTab('grades')}
              />
            )}

            {activeTab === 'awlyaa' &&
              (!awlyaaUnlocked ? (
                <PasscodeGateCard
                  mode="awlyaa"
                  school={school}
                  isAdmin={isAdmin}
                  uid={user.uid}
                  onUnlocked={() => {
                    setAwlyaaUnlocked(true);
                    trackAction('unlock_gate', 'فضاء الأولياء', 'تم فتح قفل فضاء الأولياء بنجاح.');
                  }}
                  onPasscodeConfigured={setSchool}
                />
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 card-sculpted bg-gradient-to-l from-teal-50/90 to-cyan-50/60 border border-teal-200 text-xs">
                    <div className="font-semibold text-teal-950">
                      خانة فضاء الأولياء مفتوحة لهذه الجلسة — يمكنك قفلها في أي وقت لحماية كلمات السر.
                    </div>
                    <button
                      type="button"
                      onClick={() => setAwlyaaUnlocked(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-teal-300 bg-white text-teal-900 font-semibold hover:bg-teal-50 whitespace-nowrap"
                    >
                      <Lock className="w-3.5 h-3.5 text-teal-700" />
                      <span>قفل فضاء الأولياء</span>
                    </button>
                  </div>
                  <AwlyaaPortalView
                    uid={user.uid}
                    students={displayedStudents}
                    externalAccounts={displayedExternalAwlyaa}
                    school={displayedSchool}
                    onPrintAwlyaaSlips={(items) => triggerPrint({ kind: 'awlyaa_slips', items })}
                  />
                </div>
              ))}

            {activeTab === 'notifications' && (
              <NotificationsView
                uid={user.uid}
                absences={displayedAbsences}
                students={displayedStudents}
                notifications={displayedNotifications}
                school={displayedSchool}
                focusedAbsence={focusedAbsence}
                onClearFocusedAbsence={() => setFocusedAbsence(null)}
                onPrintNotice={(params) =>
                  triggerPrint({
                    kind: 'notice',
                    ...params,
                  })
                }
              />
            )}

            {activeTab === 'years' && (
              <AcademicYearsView
                uid={user.uid}
                isAdmin={isAdmin}
                school={school}
                years={displayYears}
                activeViewYearId={effectiveViewYearId}
                currentYearId={currentYearId}
                liveData={{
                  students,
                  checkins,
                  absences,
                  notifications,
                  awlyaaAccounts: externalAwlyaaAccounts,
                  subjectGrades,
                }}
                onSwitchYear={handleSwitchYear}
                onTrackAction={(section, details) => trackAction('year_action', section, details)}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                uid={user.uid}
                isAdmin={isAdmin}
                school={school}
                onSchoolUpdated={setSchool}
                backupData={{
                  students,
                  checkins,
                  absences,
                  notifications,
                  externalAwlyaaAccounts,
                }}
              />
            )}
                  </>
                )}
              </Suspense>
            </ErrorBoundary>
          </main>

          <DeveloperSignatureFooter
            schoolName={`${school.schoolName} · ${school.municipality}`}
            onOpenSecretAudit={() => setSecretOpen(true)}
          />
        </div>
      </div>

      {/* Dedicated Root-Level Print Container */}
      <div className="hidden print-only">
        {printJob?.kind === 'barcodes' && (
          <CorrespondenceBarcodeCards
            students={printJob.students}
            school={displayedSchool}
            codeFormat={printJob.codeFormat}
          />
        )}
        {printJob?.kind === 'awlyaa_slips' && (
          <AwlyaaSlipsPrintSheet items={printJob.items} school={displayedSchool} />
        )}
        {printJob?.kind === 'results_analysis' && (
          <ResultsAnalysisPrintSheet payload={printJob.payload} school={displayedSchool} />
        )}
        {printJob?.kind === 'notice' && (
          <OfficialParentNoticeSheet
            absence={printJob.absence}
            student={printJob.student}
            school={displayedSchool}
            noticeType={printJob.noticeType}
            message={printJob.message}
          />
        )}
      </div>
      <FloatingVoiceCloud />
    </VoiceProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <SchoolWorkspace />
        <OfflineIndicator />
      </AuthProvider>
    </ErrorBoundary>
  );
}
