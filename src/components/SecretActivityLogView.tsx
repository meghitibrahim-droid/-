import { useEffect, useMemo, useState } from 'react';
import { VoiceSearchButton } from './VoiceSearchButton';
import { useVoice } from '../contexts/VoiceContext';
import {
  Activity,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Globe,
  KeyRound,
  Lock,
  Mail,
  MonitorSmartphone,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  ACTIVITY_ACTION_LABELS,
  type ActivityActionType,
  type ActivityLogRecord,
  type SchoolSettings,
} from '../types/school';
import {
  buildDailyReportMailtoUrl,
  clearLocalActivityLogs,
  deleteActivityLogEntry,
  deleteDailyReportHistoryEntry,
  exportActivityLogsCsv,
  exportActivityLogsExcel,
  filterLogsForDailyReport,
  formatActivityDateTime,
  getDailyReportConfig,
  getDailyReportHistory,
  getLocalActivityLogs,
  getLocalDateKey,
  isPastScheduledTime,
  logUserActivity,
  mergeActivityLogs,
  saveDailyReportConfig,
  saveDailyReportHistoryEntry,
  subscribeActivityLogs,
  updateDailyReportHistoryStatus,
  type DailyReportHistoryEntry,
  type DailyReportScheduleConfig,
} from '../lib/activityLogService';
import {
  hashPasscode,
  validatePasscodeStrength,
  verifyPasscode,
} from '../lib/passcodeCrypto';
import { saveSecurityPasscodes } from '../lib/schoolService';

interface SecretActivityLogViewProps {
  uid: string;
  actorEmail: string;
  actorName: string;
  isAdmin: boolean;
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
  onSchoolUpdated: (next: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>) => void;
  onLockAndClose: () => void;
}

type DateRangeFilter = 'all' | 'today' | 'week' | 'month';

export function SecretActivityLogView({
  uid,
  actorEmail,
  actorName,
  isAdmin,
  school,
  onSchoolUpdated,
  onLockAndClose,
}: SecretActivityLogViewProps) {
  const [cloudLogs, setCloudLogs] = useState<ActivityLogRecord[]>([]);
  const [localLogs, setLocalLogs] = useState<ActivityLogRecord[]>(() => getLocalActivityLogs());
  const [cloudError, setCloudError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const { voiceSearchTarget, clearVoiceSearchTarget } = useVoice();

  useEffect(() => {
    if (!voiceSearchTarget || voiceSearchTarget.tab !== 'secret_audit') return;
    setSearch(voiceSearchTarget.query);
    clearVoiceSearchTarget(voiceSearchTarget.id);
  }, [voiceSearchTarget, clearVoiceSearchTarget]);
  const [actionFilter, setActionFilter] = useState<'all' | ActivityActionType>('all');
  const [actorFilter, setActorFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>('all');

  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [curPin, setCurPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPins, setShowPins] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);

  // Daily 20:00 Excel Report Scheduler State
  const [reportConfig, setReportConfig] = useState<DailyReportScheduleConfig>(() => getDailyReportConfig());
  const [emailDraft, setEmailDraft] = useState<string>(() => getDailyReportConfig().targetEmail);
  const [timeDraft, setTimeDraft] = useState<string>(() => getDailyReportConfig().scheduleTime);
  const [scopeDraft, setScopeDraft] = useState<'today' | 'all'>(() => getDailyReportConfig().includeScope);
  const [enabledDraft, setEnabledDraft] = useState<boolean>(() => getDailyReportConfig().enabled);
  const [autoDownloadDraft, setAutoDownloadDraft] = useState<boolean>(() => getDailyReportConfig().autoDownload);
  const [reportHistory, setReportHistory] = useState<DailyReportHistoryEntry[]>(() => getDailyReportHistory());
  const [dueReportNotice, setDueReportNotice] = useState<DailyReportHistoryEntry | null>(null);

  useEffect(() => {
    setLocalLogs(getLocalActivityLogs());
    if (!isAdmin) return;
    const unsub = subscribeActivityLogs(
      (records) => {
        setCloudLogs(records);
        setCloudError(null);
      },
      (err) => {
        setCloudError(err.message);
      },
    );
    return unsub;
  }, [isAdmin]);

  const allLogs = useMemo(
    () => mergeActivityLogs(cloudLogs, localLogs),
    [cloudLogs, localLogs],
  );

  // Auto-prepare daily report metadata when current time >= scheduled time (default 20:00)
  useEffect(() => {
    const checkSchedule = () => {
      if (!reportConfig.enabled) return;
      const todayKey = getLocalDateKey();
      if (!isPastScheduledTime(reportConfig.scheduleTime)) return;
      if (reportConfig.lastGeneratedDateKey === todayKey) {
        const existingToday = getDailyReportHistory().find(
          (item) => item.dateKey === todayKey && item.status === 'ready',
        );
        if (existingToday) setDueReportNotice(existingToday);
        return;
      }

      const scopedLogs = filterLogsForDailyReport(allLogs, todayKey, reportConfig.includeScope);
      const uniqueIps = new Set(
        scopedLogs
          .map((l) => l.ipAddress)
          .filter((ip) => ip && /^[0-9a-fA-F.:]+$/.test(ip)),
      ).size;
      const suffix = reportConfig.includeScope === 'today' ? todayKey : `شامل-${todayKey}`;
      const entry: DailyReportHistoryEntry = {
        id: `rep_${todayKey}_${reportConfig.includeScope}`,
        dateKey: todayKey,
        generatedAt: new Date().toISOString(),
        fileName: `تقرير-النشاطات-السري-${suffix}.xlsx`,
        recordCount: scopedLogs.length,
        uniqueIps,
        targetEmail: reportConfig.targetEmail,
        scope: reportConfig.includeScope,
        status: 'ready',
        trigger: 'auto_20h',
      };
      const nextCfg: DailyReportScheduleConfig = {
        ...reportConfig,
        lastGeneratedDateKey: todayKey,
        lastGeneratedAt: entry.generatedAt,
      };
      saveDailyReportConfig(nextCfg);
      setReportConfig(nextCfg);
      setReportHistory(saveDailyReportHistoryEntry(entry));
      setDueReportNotice(entry);
    };

    checkSchedule();
    const interval = window.setInterval(checkSchedule, 60_000);
    return () => window.clearInterval(interval);
  }, [allLogs, reportConfig]);

  const actorOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const log of allLogs) {
      const key = log.actorEmail || log.actorUid;
      if (key && !map.has(key)) {
        map.set(key, `${log.actorName || 'مستخدم'} (${log.actorEmail || key})`);
      }
    }
    return Array.from(map.entries());
  }, [allLogs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nowMs = Date.now();
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayMs = todayStart.getTime();

    return allLogs.filter((log) => {
      if (actionFilter !== 'all' && log.action !== actionFilter) return false;
      if (actorFilter !== 'all' && (log.actorEmail || log.actorUid) !== actorFilter) return false;

      if (dateFilter !== 'all') {
        const ms = Date.parse(log.localTimestamp || '') || 0;
        if (dateFilter === 'today' && ms < todayMs) return false;
        if (dateFilter === 'week' && nowMs - ms > 7 * 86400 * 1000) return false;
        if (dateFilter === 'month' && nowMs - ms > 30 * 86400 * 1000) return false;
      }

      if (!q) return true;
      return (
        log.details.toLowerCase().includes(q) ||
        log.section.toLowerCase().includes(q) ||
        log.actorName.toLowerCase().includes(q) ||
        log.actorEmail.toLowerCase().includes(q) ||
        log.ipAddress.toLowerCase().includes(q) ||
        log.deviceInfo.toLowerCase().includes(q) ||
        (ACTIVITY_ACTION_LABELS[log.action] || '').toLowerCase().includes(q)
      );
    });
  }, [allLogs, actionFilter, actorFilter, dateFilter, search]);

  const kpis = useMemo(() => {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayMs = todayStart.getTime();
    let todayCount = 0;
    const ipSet = new Set<string>();
    for (const log of allLogs) {
      const ms = Date.parse(log.localTimestamp || '') || 0;
      if (ms >= todayMs) todayCount += 1;
      if (log.ipAddress && /^[0-9a-fA-F.:]+$/.test(log.ipAddress)) {
        ipSet.add(log.ipAddress);
      }
    }
    const latest = allLogs[0]?.localTimestamp
      ? formatActivityDateTime(allLogs[0].localTimestamp)
      : null;
    return {
      total: allLogs.length,
      todayCount,
      uniqueIps: ipSet.size,
      latestLabel: latest ? latest.time : '—',
      latestDate: latest ? latest.date : 'لا توجد نشاطات بعد',
    };
  }, [allLogs]);

  const handleRefresh = () => {
    setLocalLogs(getLocalActivityLogs());
    setBannerMsg('تم تحديث السجل السري.');
  };

  const handleExport = () => {
    exportActivityLogsCsv(filteredLogs);
    void logUserActivity({
      actorUid: uid,
      actorEmail,
      actorName,
      actorRole: isAdmin ? 'admin' : 'supervisor',
      action: 'audit_export',
      section: 'الخانة السرية',
      details: `تصدير سجل النشاطات بصيغة CSV (${filteredLogs.length} سجل).`,
    });
    setBannerMsg(`تم تصدير (${filteredLogs.length}) عملية إلى ملف CSV بنجاح.`);
  };

  const handleExportExcel = (
    overrideScope?: 'today' | 'all',
    overrideDateKey?: string,
    openEmail = false,
  ) => {
    const scope = overrideScope || 'all';
    const dateKey = overrideDateKey || getLocalDateKey();
    const logsToExport = overrideScope
      ? filterLogsForDailyReport(allLogs, dateKey, scope)
      : filteredLogs;

    const result = exportActivityLogsExcel(logsToExport, {
      dateKey,
      targetEmail: reportConfig.targetEmail,
      scheduleTime: reportConfig.scheduleTime,
      scope,
    });

    const entryId = `rep_${dateKey}_${scope}`;
    const status: DailyReportHistoryEntry['status'] = openEmail ? 'email_opened' : 'downloaded';
    const entry: DailyReportHistoryEntry = {
      id: entryId,
      dateKey,
      generatedAt: new Date().toISOString(),
      fileName: result.fileName,
      recordCount: result.recordCount,
      uniqueIps: result.uniqueIps,
      targetEmail: reportConfig.targetEmail,
      scope,
      status,
      trigger: 'manual',
    };
    setReportHistory(saveDailyReportHistoryEntry(entry));
    if (dateKey === getLocalDateKey()) {
      const nextCfg: DailyReportScheduleConfig = {
        ...reportConfig,
        lastGeneratedDateKey: dateKey,
        lastGeneratedAt: entry.generatedAt,
      };
      saveDailyReportConfig(nextCfg);
      setReportConfig(nextCfg);
      setDueReportNotice(null);
    }

    void logUserActivity({
      actorUid: uid,
      actorEmail,
      actorName,
      actorRole: isAdmin ? 'admin' : 'supervisor',
      action: 'audit_export',
      section: 'الخانة السرية',
      details: `${openEmail ? 'تجهيز تقرير يومي للبريد الإلكتروني' : 'تصدير سجل النشاطات'} بصيغة Excel (${result.recordCount} سجل).`,
    });

    if (openEmail) {
      const mailtoUrl = buildDailyReportMailtoUrl({
        targetEmail: reportConfig.targetEmail,
        dateKey,
        recordCount: result.recordCount,
        uniqueIps: result.uniqueIps,
        fileName: result.fileName,
        scheduleTime: reportConfig.scheduleTime,
        logs: logsToExport,
      });
      const link = document.createElement('a');
      link.href = mailtoUrl;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setBannerMsg(
        `تم تحميل ملف Excel (${result.fileName}) وفتح مسودة بريد إلى ${reportConfig.targetEmail}. يرجى إرفاق الملف المحمّل ثم الإرسال.`,
      );
    } else {
      setBannerMsg(`تم تصدير (${result.recordCount}) عملية إلى ملف Excel (.xlsx) بنجاح.`);
    }
  };

  const handleSaveReportSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedEmail = emailDraft.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedEmail)) {
      setBannerMsg('يرجى إدخال بريد إلكتروني صحيح.');
      return;
    }
    const next: DailyReportScheduleConfig = {
      ...reportConfig,
      enabled: enabledDraft,
      autoDownload: autoDownloadDraft,
      targetEmail: cleanedEmail.slice(0, 160),
      scheduleTime: /^\d{2}:\d{2}$/.test(timeDraft) ? timeDraft : '20:00',
      includeScope: scopeDraft,
    };
    saveDailyReportConfig(next);
    setReportConfig(next);
    setBannerMsg(
      `تم حفظ جدولة التقرير اليومي (${next.scheduleTime}) إلى البريد ${next.targetEmail}.`,
    );
  };

  const handleRedownloadHistoryEntry = (entry: DailyReportHistoryEntry) => {
    const scoped = filterLogsForDailyReport(allLogs, entry.dateKey, entry.scope);
    exportActivityLogsExcel(scoped, {
      dateKey: entry.dateKey,
      targetEmail: entry.targetEmail,
      scheduleTime: reportConfig.scheduleTime,
      scope: entry.scope,
    });
    setReportHistory(updateDailyReportHistoryStatus(entry.id, 'downloaded'));
    if (dueReportNotice?.id === entry.id) setDueReportNotice(null);
    setBannerMsg(`تم إعادة تحميل ملف (${entry.fileName}).`);
  };

  const handleDeleteHistoryEntry = (id: string) => {
    setReportHistory(deleteDailyReportHistoryEntry(id));
    if (dueReportNotice?.id === id) setDueReportNotice(null);
  };

  const handleDeleteOne = async (log: ActivityLogRecord) => {
    if (!isAdmin) return;
    try {
      await deleteActivityLogEntry(log.id, log.source);
      setLocalLogs(getLocalActivityLogs());
      setCloudLogs((prev) => prev.filter((item) => item.id !== log.id));
    } catch {
      setBannerMsg('تعذر حذف هذا السجل من السحابة.');
    }
  };

  const handleClearLocal = () => {
    clearLocalActivityLogs();
    setLocalLogs([]);
    setBannerMsg('تم مسح النسخة المحلية من السجل على هذا الجهاز فقط.');
  };

  const handleChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || pinBusy) return;
    setPinError(null);
    try {
      if (school.auditPasswordHash) {
        const ok = await verifyPasscode(curPin, school.auditPasswordHash);
        if (!ok) {
          setPinError('الرقم السري الحالي غير صحيح.');
          return;
        }
      }
      const clean = validatePasscodeStrength(newPin);
      if (clean !== confirmPin.trim()) {
        setPinError('الرقم السري الجديد وتأكيده غير متطابقين.');
        return;
      }
      if (school.appPasswordHash && (await verifyPasscode(clean, school.appPasswordHash))) {
        setPinError('يجب أن يختلف الرقم السري للخانة السرية عن كلمة سر الدخول للتطبيق.');
        return;
      }
      if (school.awlyaaPasswordHash && (await verifyPasscode(clean, school.awlyaaPasswordHash))) {
        setPinError('يجب أن يختلف الرقم السري للخانة السرية عن كلمة سر فضاء الأولياء.');
        return;
      }

      setPinBusy(true);
      const hashed = await hashPasscode(clean);
      const nextSchool = await saveSecurityPasscodes(uid, school, { auditPasswordHash: hashed });
      onSchoolUpdated(nextSchool);
      void logUserActivity({
        actorUid: uid,
        actorEmail,
        actorName,
        actorRole: 'admin',
        action: 'passcode_change',
        section: 'الخانة السرية',
        details: 'تم تحديث الرقم السري للخانة السرية بنجاح.',
      });
      setCurPin('');
      setNewPin('');
      setConfirmPin('');
      setPinModalOpen(false);
      setBannerMsg('تم تحديث الرقم السري للخانة السرية وحفظه مشفراً.');
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'تعذر تغيير الرقم السري.');
    } finally {
      setPinBusy(false);
    }
  };

  const getActionAccent = (action: ActivityActionType): string => {
    if (action === 'audit_open' || action === 'passcode_change' || action === 'unlock_gate') {
      return 'bg-emerald-50 text-emerald-900 border-emerald-200';
    }
    if (action === 'audit_delete' || action === 'logout') {
      return 'bg-rose-50 text-rose-900 border-rose-200';
    }
    if (action === 'grades_import' || action === 'grades_save' || action === 'awlyaa_action') {
      return 'bg-cyan-50 text-cyan-950 border-cyan-200';
    }
    return 'bg-teal-50 text-teal-950 border-teal-200';
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <section aria-label="ملخص السجل السري" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card-sculpted bg-gradient-to-br from-teal-900 via-teal-800 to-cyan-900 text-white p-5">
          <div className="flex items-center justify-between text-xs text-teal-100 mb-1.5">
            <span>إجمالي العمليات المسجلة</span>
            <Activity className="w-4 h-4 text-cyan-200" />
          </div>
          <div className="text-2xl font-bold tabular-nums">{kpis.total}</div>
          <div className="text-xs text-teal-200/90 mt-1">
            {isAdmin ? 'سجل سحابي + محلي مدمج' : 'العمليات المسجلة محلياً على الجهاز'}
          </div>
        </div>

        <div className="card-sculpted bg-white/95 border border-teal-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-teal-900 mb-1.5">
            <span>عمليات اليوم</span>
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{kpis.todayCount}</div>
          <div className="text-xs text-slate-500 mt-1">مراقبة مباشرة منذ منتصف الليل</div>
        </div>

        <div className="card-sculpted bg-white/95 border border-cyan-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-cyan-900 mb-1.5">
            <span>عناوين IP الفريدة</span>
            <Globe className="w-4 h-4 text-cyan-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">{kpis.uniqueIps}</div>
          <div className="text-xs text-slate-500 mt-1">الشبكات التي استُعمل منها التطبيق</div>
        </div>

        <div className="card-sculpted bg-white/95 border border-emerald-200 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-900 mb-1.5">
            <span>آخر نشاط مسجل</span>
            <Clock className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums" dir="ltr">
            {kpis.latestLabel}
          </div>
          <div className="text-xs text-slate-500 mt-1">{kpis.latestDate}</div>
        </div>
      </section>

      {/* Daily 20:00 Excel Report Scheduler & Email Preparation */}
      <section className="card-sculpted bg-gradient-to-l from-teal-50/90 via-white to-cyan-50/70 border border-teal-200/90 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl rounded-tr-[20px] bg-gradient-to-br from-emerald-700 to-teal-700 text-white flex items-center justify-center shrink-0">
              <CalendarClock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                التقرير اليومي بصيغة Excel (.xlsx) — الساعة {reportConfig.scheduleTime}
              </h2>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                يُجهَّز ملف Excel يوميًا (ورقة ملخص + ورقة السجل الكامل بترميز عربي RTL) عند حلول الساعة{' '}
                <span className="font-mono font-bold text-teal-900" dir="ltr">
                  {reportConfig.scheduleTime}
                </span>{' '}
                إلى البريد{' '}
                <span className="font-mono font-semibold text-teal-900" dir="ltr">
                  {reportConfig.targetEmail}
                </span>
                .
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleExportExcel(reportConfig.includeScope, getLocalDateKey(), false)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-l from-emerald-700 to-teal-700 text-white text-xs font-semibold hover:from-emerald-800 hover:to-teal-800"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>تحميل Excel اليومي الآن</span>
            </button>
            <button
              type="button"
              onClick={() => handleExportExcel(reportConfig.includeScope, getLocalDateKey(), true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-cyan-300 bg-cyan-50 text-cyan-950 text-xs font-semibold hover:bg-cyan-100"
            >
              <Mail className="w-3.5 h-3.5 text-cyan-700" />
              <span>تحميل + فتح البريد</span>
            </button>
          </div>
        </div>

        <div className="p-3 rounded-xl bg-amber-50/90 border border-amber-200 text-xs text-amber-950 leading-relaxed">
          ملاحظة مهمة: نظرًا لعدم تفعيل ربط الإرسال المباشر عبر Gmail وعدم وجود خادم بريد خارجي، لا يتم إرسال الرسائل بصمت عند إغلاق التطبيق. عند فتح التطبيق الساعة {reportConfig.scheduleTime} أو بعدها، يُجهَّز تقرير اليوم فورًا ويمكنك تحميل ملف <span className="font-mono font-semibold">.xlsx</span> وفتح مسودة بريد جاهزة إلى <span className="font-mono font-semibold" dir="ltr">{reportConfig.targetEmail}</span> لإرفاقه وإرساله بضغطة واحدة.
        </div>

        {dueReportNotice && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-emerald-950">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <div className="font-bold">
                  حان موعد التقرير اليومي ({dueReportNotice.dateKey} — الساعة {reportConfig.scheduleTime})
                </div>
                <div className="text-emerald-800 mt-0.5">
                  عدد العمليات الجاهزة للتصدير: <span className="font-bold tabular-nums">{dueReportNotice.recordCount}</span> · عناوين IP الفريدة: <span className="font-bold tabular-nums">{dueReportNotice.uniqueIps}</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleExportExcel(dueReportNotice.scope, dueReportNotice.dateKey, true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>تحميل وإرسال بالبريد</span>
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSaveReportSchedule} className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-teal-100 text-xs items-end">
          <div className="md:col-span-4">
            <label className="block font-semibold text-slate-700 mb-1">البريد الإلكتروني المستلم</label>
            <input
              type="email"
              dir="ltr"
              required
              value={emailDraft}
              onChange={(e) => setEmailDraft(e.target.value)}
              className="w-full px-3 py-2 border field-aqua font-mono"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block font-semibold text-slate-700 mb-1">وقت التجهيز اليومي</label>
            <input
              type="time"
              dir="ltr"
              required
              value={timeDraft}
              onChange={(e) => setTimeDraft(e.target.value)}
              className="w-full px-3 py-2 border field-aqua font-mono"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block font-semibold text-slate-700 mb-1">محتوى ملف Excel اليومي</label>
            <select
              value={scopeDraft}
              onChange={(e) => setScopeDraft(e.target.value as 'today' | 'all')}
              className="w-full px-3 py-2 border field-aqua"
            >
              <option value="today">نشاطات اليوم فقط</option>
              <option value="all">كل النشاطات المسجلة</option>
            </select>
          </div>
          <div className="md:col-span-12 flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={enabledDraft}
                  onChange={(e) => setEnabledDraft(e.target.checked)}
                  className="w-4 h-4 accent-teal-700 rounded"
                />
                <span>تفعيل التجهيز اليومي التلقائي</span>
              </label>
              <label className="inline-flex items-center gap-2 font-semibold text-teal-900 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoDownloadDraft}
                  onChange={(e) => setAutoDownloadDraft(e.target.checked)}
                  className="w-4 h-4 accent-emerald-700 rounded"
                />
                <span>تحميل ملف Excel تلقائيًا عند حلول الوقت وتوفر الإنترنت</span>
              </label>
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl border border-teal-300 bg-teal-50 text-teal-950 font-semibold hover:bg-teal-100 whitespace-nowrap"
            >
              حفظ الجدولة
            </button>
          </div>
        </form>

        {reportHistory.length > 0 && (
          <div className="pt-3 border-t border-teal-100 space-y-2">
            <div className="text-xs font-bold text-teal-950">سجل التقارير اليومية المجهّزة ({reportHistory.length})</div>
            <div className="overflow-x-auto border border-teal-100 rounded-xl bg-white">
              <table className="w-full text-[11px] text-right border-collapse">
                <thead className="bg-teal-50/80 text-teal-950 border-b border-teal-100">
                  <tr>
                    <th className="py-2 px-2.5 font-bold whitespace-nowrap">التاريخ</th>
                    <th className="py-2 px-2.5 font-bold whitespace-nowrap">اسم الملف</th>
                    <th className="py-2 px-2.5 font-bold whitespace-nowrap">العمليات</th>
                    <th className="py-2 px-2.5 font-bold whitespace-nowrap">الحالة</th>
                    <th className="py-2 px-2.5 font-bold whitespace-nowrap">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-teal-50">
                  {reportHistory.slice(0, 8).map((entry) => (
                    <tr key={entry.id} className="hover:bg-teal-50/30">
                      <td className="py-2 px-2.5 font-mono tabular-nums whitespace-nowrap">{entry.dateKey}</td>
                      <td className="py-2 px-2.5 text-slate-700">{entry.fileName}</td>
                      <td className="py-2 px-2.5 font-semibold tabular-nums">{entry.recordCount}</td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md border font-semibold ${
                            entry.status === 'email_opened'
                              ? 'bg-cyan-50 text-cyan-900 border-cyan-200'
                              : entry.status === 'downloaded'
                              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                              : 'bg-amber-50 text-amber-900 border-amber-200'
                          }`}
                        >
                          {entry.status === 'email_opened'
                            ? 'تم فتح البريد'
                            : entry.status === 'downloaded'
                            ? 'تم تحميل Excel'
                            : 'جاهز للتحميل'}
                        </span>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleRedownloadHistoryEntry(entry)}
                            className="px-2 py-1 rounded-lg border border-teal-200 bg-teal-50 text-teal-900 font-semibold hover:bg-teal-100"
                          >
                            تحميل .xlsx
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteHistoryEntry(entry.id)}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50"
                            aria-label="حذف سجل التقرير"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Main Control Card */}
      <section className="card-sculpted bg-white/95 border border-teal-200/90 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl rounded-tr-[20px] bg-gradient-to-br from-teal-800 to-cyan-800 text-white flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                السجل السري لنشاطات المستخدمين (Historique &amp; IP)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                سجل مراقبة محمي برقم سري مستقل يوثق كل عملية بالتاريخ والوقت الدقيق وعنوان IP ونوع الجهاز
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRefresh}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-teal-200 bg-teal-50/70 text-teal-950 text-xs font-semibold hover:bg-teal-100"
            >
              <RefreshCw className="w-3.5 h-3.5 text-teal-700" />
              <span>تحديث</span>
            </button>

            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setPinError(null);
                  setPinModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-cyan-300 bg-cyan-50 text-cyan-950 text-xs font-semibold hover:bg-cyan-100"
              >
                <KeyRound className="w-3.5 h-3.5 text-cyan-700" />
                <span>تغيير الرقم السري</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleExportExcel()}
              disabled={filteredLogs.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-teal-400 bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>تصدير Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={handleExport}
              disabled={filteredLogs.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-950 text-xs font-semibold hover:bg-emerald-100 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" />
              <span>تصدير CSV</span>
            </button>

            <button
              type="button"
              onClick={handleClearLocal}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
            >
              <Trash2 className="w-3.5 h-3.5 text-slate-500" />
              <span>مسح المحلي</span>
            </button>

            <button
              type="button"
              onClick={onLockAndClose}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-800 to-emerald-700 text-white text-xs font-semibold hover:from-teal-900 hover:to-emerald-800"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>قفل وإغلاق</span>
            </button>
          </div>
        </div>

        {bannerMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs text-emerald-900 font-medium">
            <span>{bannerMsg}</span>
            <button
              type="button"
              onClick={() => setBannerMsg(null)}
              className="text-emerald-700"
              aria-label="إخفاء"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {cloudError && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            يُعرض حالياً السجل المحلي للجهاز لعدم توفر السحابة مؤقتاً: {cloudError}
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-teal-100 text-xs">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث في التفاصيل، المستخدم، IP، أو القسم..."
              className="w-full pr-9 pl-9 py-2 border field-aqua"
            />
            <VoiceSearchButton onTranscript={(txt) => setSearch(txt)} />
          </div>

          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value as 'all' | ActivityActionType)}
            className="px-3 py-2 border field-aqua"
            aria-label="تصفية حسب العملية"
          >
            <option value="all">جميع العمليات</option>
            {Object.entries(ACTIVITY_ACTION_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>

          <select
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
            className="px-3 py-2 border field-aqua"
            aria-label="تصفية حسب المستخدم"
          >
            <option value="all">كل المستخدمين</option>
            {actorOptions.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>

          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value as DateRangeFilter)}
            className="px-3 py-2 border field-aqua"
            aria-label="تصفية حسب الفترة"
          >
            <option value="all">كل التواريخ</option>
            <option value="today">اليوم فقط</option>
            <option value="week">آخر 7 أيام</option>
            <option value="month">آخر 30 يوماً</option>
          </select>
        </div>

        {/* Historique Table */}
        <div className="overflow-x-auto border border-teal-100 rounded-2xl">
          <table className="w-full text-xs text-right border-collapse">
            <thead className="bg-gradient-to-l from-teal-50 to-cyan-50/70 text-teal-950 border-b border-teal-200">
              <tr>
                <th className="py-3 px-3 font-bold whitespace-nowrap">التاريخ والوقت</th>
                <th className="py-3 px-3 font-bold whitespace-nowrap">العملية</th>
                <th className="py-3 px-3 font-bold whitespace-nowrap">القسم</th>
                <th className="py-3 px-3 font-bold min-w-[220px]">التفاصيل</th>
                <th className="py-3 px-3 font-bold whitespace-nowrap">المستخدم</th>
                <th className="py-3 px-3 font-bold whitespace-nowrap">عنوان IP</th>
                <th className="py-3 px-3 font-bold whitespace-nowrap">الجهاز / المتصفح</th>
                {isAdmin && <th className="py-3 px-3 font-bold whitespace-nowrap">إجراء</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-teal-100/80 bg-white">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 8 : 7} className="py-10 text-center text-slate-500">
                    لا توجد عمليات مطابقة لمعايير البحث الحالية.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => {
                  const dt = formatActivityDateTime(log.localTimestamp);
                  return (
                    <tr key={log.id} className="hover:bg-teal-50/40 transition-colors">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-900 tabular-nums">{dt.date}</div>
                        <div className="font-mono text-[11px] text-teal-700 tabular-nums" dir="ltr">
                          {dt.time}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-lg border text-[11px] font-semibold ${getActionAccent(log.action)}`}
                        >
                          {ACTIVITY_ACTION_LABELS[log.action] || log.action}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-medium text-slate-800">
                        {log.section}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 leading-relaxed">
                        {log.details}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">{log.actorName || 'مستخدم'}</div>
                        <div className="font-mono text-[11px] text-slate-500" dir="ltr">
                          {log.actorEmail}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-cyan-950 bg-cyan-50/80 border border-cyan-200 px-2 py-0.5 rounded-lg" dir="ltr">
                          <Globe className="w-3 h-3 text-cyan-700 shrink-0" />
                          <span>{log.ipAddress}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-[11px] text-slate-600">
                        <span className="inline-flex items-center gap-1">
                          <MonitorSmartphone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{log.deviceInfo || '—'}</span>
                        </span>
                        <span className="block text-[10px] text-slate-400 mt-0.5">
                          {log.source === 'cloud' ? 'سحابي (Firestore)' : 'محلي (جهاز)'}
                        </span>
                      </td>
                      {isAdmin && (
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => void handleDeleteOne(log)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition-colors"
                            aria-label="حذف هذا السجل"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Change Secret PIN Modal */}
      {pinModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-teal-950/40 backdrop-blur-[1px]">
          <div className="w-full max-w-md card-sculpted bg-white border border-teal-200 shadow-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">تغيير الرقم السري للخانة السرية</h3>
              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                className="p-1 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleChangePin(e)} className="space-y-3 text-xs">
              {school.auditPasswordHash && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    الرقم السري الحالي
                  </label>
                  <input
                    type={showPins ? 'text' : 'password'}
                    required
                    dir="ltr"
                    value={curPin}
                    onChange={(e) => setCurPin(e.target.value)}
                    className="w-full px-3 py-2 border field-aqua font-mono"
                  />
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  الرقم السري الجديد (4 أحرف/أرقام على الأقل)
                </label>
                <div className="relative">
                  <input
                    type={showPins ? 'text' : 'password'}
                    required
                    minLength={4}
                    maxLength={64}
                    dir="ltr"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 border field-aqua font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPins((v) => !v)}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
                  >
                    {showPins ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  تأكيد الرقم السري الجديد
                </label>
                <input
                  type={showPins ? 'text' : 'password'}
                  required
                  minLength={4}
                  maxLength={64}
                  dir="ltr"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                  className="w-full px-3 py-2 border field-aqua font-mono"
                />
              </div>

              {pinError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800">
                  {pinError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPinModalOpen(false)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 font-medium"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={pinBusy}
                  className="px-4 py-2 rounded-xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold disabled:opacity-50"
                >
                  {pinBusy ? 'جاري الحفظ...' : 'حفظ الرقم السري'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
