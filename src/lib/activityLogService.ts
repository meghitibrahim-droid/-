import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import * as XLSX from 'xlsx';
import { db } from './firebase';
import {
  ACTIVITY_ACTION_LABELS,
  BOOTSTRAPPED_ADMIN_EMAIL,
  SCHOOL_ID,
  type ActivityActionType,
  type ActivityLogRecord,
} from '../types/school';

const LOCAL_AUDIT_KEY = 'bm_secret_activity_log_v1';
const LOCAL_AUDIT_MAX = 400;
const IP_CACHE_KEY = 'bm_cached_public_ip_v1';
const IP_CACHE_TTL_MS = 15 * 60 * 1000;
const DAILY_REPORT_CONFIG_KEY = 'bm_daily_audit_report_config_v1';
const DAILY_REPORT_HISTORY_KEY = 'bm_daily_audit_report_history_v1';
const DAILY_REPORT_HISTORY_MAX = 60;

let cachedIp: string | null = null;
let cachedIpTs = 0;
let ipFetchInFlight: Promise<string> | null = null;

function safeLocalStorageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeLocalStorageSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore storage quota / privacy mode
  }
}

export function getDeviceDescriptor(): string {
  if (typeof navigator === 'undefined') return 'Unknown Device';
  const ua = navigator.userAgent || '';
  let os = 'جهاز غير معروف';
  if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'تطبيق ويب';
  if (/Capacitor|wv\)/i.test(ua)) browser = 'تطبيق أندرويد (APK)';
  else if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  const screenTag =
    typeof window !== 'undefined' && window.screen
      ? ` ${window.screen.width}×${window.screen.height}`
      : '';
  return `${browser} · ${os}${screenTag}`.slice(0, 200);
}

export async function resolvePublicIpAddress(): Promise<string> {
  const now = Date.now();
  if (cachedIp && now - cachedIpTs < IP_CACHE_TTL_MS) {
    return cachedIp;
  }

  const rawStored = safeLocalStorageGet(IP_CACHE_KEY);
  if (rawStored) {
    try {
      const parsed = JSON.parse(rawStored) as { ip?: string; ts?: number };
      if (parsed.ip && typeof parsed.ts === 'number' && now - parsed.ts < IP_CACHE_TTL_MS) {
        cachedIp = parsed.ip;
        cachedIpTs = parsed.ts;
        return parsed.ip;
      }
    } catch {
      // ignore corrupted cache
    }
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return 'غير متاح (بدون إنترنت)';
  }

  if (ipFetchInFlight) return ipFetchInFlight;

  ipFetchInFlight = (async () => {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3500);
      const res = await fetch('https://api.ipify.org?format=json', {
        method: 'GET',
        signal: controller.signal,
        cache: 'no-store',
      });
      window.clearTimeout(timer);
      if (!res.ok) throw new Error('IP lookup failed');
      const data = (await res.json()) as { ip?: string };
      const ip = typeof data.ip === 'string' && /^[0-9a-fA-F.:]{3,64}$/.test(data.ip.trim())
        ? data.ip.trim()
        : 'غير محدد';
      cachedIp = ip;
      cachedIpTs = Date.now();
      safeLocalStorageSet(IP_CACHE_KEY, JSON.stringify({ ip, ts: cachedIpTs }));
      return ip;
    } catch {
      return 'غير متاح (محلي / شبكة محمية)';
    } finally {
      ipFetchInFlight = null;
    }
  })();

  return ipFetchInFlight;
}

export function getLocalActivityLogs(): ActivityLogRecord[] {
  const raw = safeLocalStorageGet(LOCAL_AUDIT_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.id === 'string' && typeof item.localTimestamp === 'string')
      .map((item) => ({ ...item, source: 'local' as const }))
      .slice(0, LOCAL_AUDIT_MAX);
  } catch {
    return [];
  }
}

function appendLocalActivityLog(entry: ActivityLogRecord): void {
  const current = getLocalActivityLogs();
  const next = [entry, ...current.filter((item) => item.id !== entry.id)].slice(0, LOCAL_AUDIT_MAX);
  safeLocalStorageSet(LOCAL_AUDIT_KEY, JSON.stringify(next));
}

export function clearLocalActivityLogs(): void {
  try {
    window.localStorage.removeItem(LOCAL_AUDIT_KEY);
  } catch {
    // ignore
  }
}

function makeLogId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `log_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export interface LogActivityParams {
  actorUid: string;
  actorEmail: string;
  actorName: string;
  actorRole: 'admin' | 'director' | 'supervisor' | 'counselor';
  action: ActivityActionType;
  section: string;
  details: string;
}

/**
 * Records a user action to local historique immediately and syncs to Firestore
 * without ever blocking or throwing inside the caller UI flow.
 */
export async function logUserActivity(params: LogActivityParams): Promise<void> {
  if (!params.actorUid) return;
  const logId = makeLogId();
  const isoNow = new Date().toISOString();
  const ipAddress = await resolvePublicIpAddress();
  const deviceInfo = getDeviceDescriptor();

  const record: ActivityLogRecord = {
    id: logId,
    schoolId: SCHOOL_ID,
    actorUid: params.actorUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
    actorEmail: (params.actorEmail || '').slice(0, 160),
    actorName: (params.actorName || 'مستخدم').slice(0, 100),
    actorRole: params.actorRole,
    action: params.action,
    section: (params.section || 'عام').slice(0, 60),
    details: (params.details || '').slice(0, 500),
    ipAddress: ipAddress.slice(0, 64),
    deviceInfo: deviceInfo.slice(0, 200),
    localTimestamp: isoNow,
    source: 'local',
  };

  appendLocalActivityLog(record);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }

  try {
    await setDoc(doc(db, 'activityLogs', logId), {
      schoolId: SCHOOL_ID,
      actorUid: record.actorUid,
      actorEmail: record.actorEmail,
      actorName: record.actorName,
      actorRole: record.actorRole,
      action: record.action,
      section: record.section,
      details: record.details,
      ipAddress: record.ipAddress,
      deviceInfo: record.deviceInfo,
      localTimestamp: record.localTimestamp,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Silent fail: audit entry remains safely stored locally
  }
}

export function subscribeActivityLogs(
  onData: (records: ActivityLogRecord[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const path = 'activityLogs';
  const q = query(
    collection(db, path),
    where('schoolId', '==', SCHOOL_ID),
    orderBy('createdAt', 'desc'),
    limit(300),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: ActivityLogRecord[] = snapshot.docs.map((d) => {
        const data = d.data() as Omit<ActivityLogRecord, 'id' | 'source'>;
        return {
          id: d.id,
          schoolId: SCHOOL_ID,
          actorUid: data.actorUid || '',
          actorEmail: data.actorEmail || '',
          actorName: data.actorName || '',
          actorRole: data.actorRole || 'supervisor',
          action: data.action || 'other',
          section: data.section || '',
          details: data.details || '',
          ipAddress: data.ipAddress || 'غير متاح',
          deviceInfo: data.deviceInfo || '',
          localTimestamp: data.localTimestamp || '',
          source: 'cloud',
          createdAt: data.createdAt,
        };
      });
      onData(list);
    },
    (error) => {
      onError(error instanceof Error ? error : new Error(String(error)));
    },
  );
}

export function mergeActivityLogs(
  cloudLogs: ActivityLogRecord[],
  localLogs: ActivityLogRecord[],
): ActivityLogRecord[] {
  const byId = new Map<string, ActivityLogRecord>();
  for (const item of localLogs) {
    byId.set(item.id, item);
  }
  for (const item of cloudLogs) {
    byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort((a, b) => {
    const ta = Date.parse(a.localTimestamp || '') || 0;
    const tb = Date.parse(b.localTimestamp || '') || 0;
    return tb - ta;
  });
}

export async function deleteActivityLogEntry(logId: string, source?: 'cloud' | 'local'): Promise<void> {
  const local = getLocalActivityLogs().filter((item) => item.id !== logId);
  safeLocalStorageSet(LOCAL_AUDIT_KEY, JSON.stringify(local));
  if (source !== 'local') {
    await deleteDoc(doc(db, 'activityLogs', logId));
  }
}

export function formatActivityDateTime(isoOrTs: string): { date: string; time: string; full: string } {
  const ms = Date.parse(isoOrTs);
  if (!Number.isFinite(ms)) {
    return { date: '—', time: '—', full: isoOrTs || '—' };
  }
  const d = new Date(ms);
  const date = d.toLocaleDateString('ar-DZ', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const time = d.toLocaleTimeString('ar-DZ', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  return { date, time, full: `${date} ${time}` };
}

export function exportActivityLogsCsv(logs: ActivityLogRecord[]): void {
  const escapeCsv = (val: string) => `"${String(val || '').replace(/"/g, '""')}"`;
  const lines = [
    ['التاريخ', 'الوقت', 'المستخدم', 'البريد الإلكتروني', 'الصفة', 'العملية', 'القسم', 'التفاصيل', 'عنوان IP', 'الجهاز / المتصفح', 'المصدر'].join(';'),
    ...logs.map((l) => {
      const dt = formatActivityDateTime(l.localTimestamp);
      return [
        dt.date,
        dt.time,
        escapeCsv(l.actorName),
        escapeCsv(l.actorEmail),
        escapeCsv(l.actorRole),
        escapeCsv(ACTIVITY_ACTION_LABELS[l.action] || l.action),
        escapeCsv(l.section),
        escapeCsv(l.details),
        escapeCsv(l.ipAddress),
        escapeCsv(l.deviceInfo),
        l.source === 'cloud' ? 'سحابي' : 'محلي',
      ].join(';');
    }),
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `سجل-النشاطات-السري-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// ---------------------------------------------------------
// Daily 20:00 Excel (.xlsx) Report Scheduler & Export
// ---------------------------------------------------------

export interface DailyReportScheduleConfig {
  enabled: boolean;
  autoDownload: boolean;
  targetEmail: string;
  scheduleTime: string; // HH:mm
  includeScope: 'today' | 'all';
  lastGeneratedDateKey: string; // YYYY-MM-DD local
  lastGeneratedAt: string; // ISO
}

export interface DailyReportHistoryEntry {
  id: string;
  dateKey: string;
  generatedAt: string;
  fileName: string;
  recordCount: number;
  uniqueIps: number;
  targetEmail: string;
  scope: 'today' | 'all';
  status: 'ready' | 'downloaded' | 'email_opened';
  trigger: 'auto_20h' | 'manual';
}

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isPastScheduledTime(scheduleTime: string, now: Date = new Date()): boolean {
  const match = String(scheduleTime || '20:00').match(/^(\d{1,2}):(\d{2})$/);
  const targetH = match ? Math.min(23, Math.max(0, Number(match[1]))) : 20;
  const targetM = match ? Math.min(59, Math.max(0, Number(match[2]))) : 0;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return nowMinutes >= targetH * 60 + targetM;
}

export function getDailyReportConfig(): DailyReportScheduleConfig {
  const defaults: DailyReportScheduleConfig = {
    enabled: true,
    autoDownload: true,
    targetEmail: BOOTSTRAPPED_ADMIN_EMAIL,
    scheduleTime: '20:00',
    includeScope: 'today',
    lastGeneratedDateKey: '',
    lastGeneratedAt: '',
  };
  const raw = safeLocalStorageGet(DAILY_REPORT_CONFIG_KEY);
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Partial<DailyReportScheduleConfig>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : defaults.enabled,
      autoDownload: typeof parsed.autoDownload === 'boolean' ? parsed.autoDownload : defaults.autoDownload,
      targetEmail:
        typeof parsed.targetEmail === 'string' && parsed.targetEmail.trim().includes('@')
          ? parsed.targetEmail.trim().slice(0, 160)
          : defaults.targetEmail,
      scheduleTime:
        typeof parsed.scheduleTime === 'string' && /^\d{2}:\d{2}$/.test(parsed.scheduleTime)
          ? parsed.scheduleTime
          : defaults.scheduleTime,
      includeScope: parsed.includeScope === 'all' ? 'all' : 'today',
      lastGeneratedDateKey: typeof parsed.lastGeneratedDateKey === 'string' ? parsed.lastGeneratedDateKey : '',
      lastGeneratedAt: typeof parsed.lastGeneratedAt === 'string' ? parsed.lastGeneratedAt : '',
    };
  } catch {
    return defaults;
  }
}

export function saveDailyReportConfig(cfg: DailyReportScheduleConfig): void {
  safeLocalStorageSet(DAILY_REPORT_CONFIG_KEY, JSON.stringify(cfg));
}

export function getDailyReportHistory(): DailyReportHistoryEntry[] {
  const raw = safeLocalStorageGet(DAILY_REPORT_HISTORY_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.id === 'string' && typeof item.dateKey === 'string')
      .slice(0, DAILY_REPORT_HISTORY_MAX) as DailyReportHistoryEntry[];
  } catch {
    return [];
  }
}

export function saveDailyReportHistoryEntry(entry: DailyReportHistoryEntry): DailyReportHistoryEntry[] {
  const current = getDailyReportHistory().filter((item) => item.id !== entry.id);
  const next = [entry, ...current].slice(0, DAILY_REPORT_HISTORY_MAX);
  safeLocalStorageSet(DAILY_REPORT_HISTORY_KEY, JSON.stringify(next));
  return next;
}

export function updateDailyReportHistoryStatus(
  id: string,
  status: DailyReportHistoryEntry['status'],
): DailyReportHistoryEntry[] {
  const next = getDailyReportHistory().map((item) =>
    item.id === id ? { ...item, status } : item,
  );
  safeLocalStorageSet(DAILY_REPORT_HISTORY_KEY, JSON.stringify(next));
  return next;
}

export function deleteDailyReportHistoryEntry(id: string): DailyReportHistoryEntry[] {
  const next = getDailyReportHistory().filter((item) => item.id !== id);
  safeLocalStorageSet(DAILY_REPORT_HISTORY_KEY, JSON.stringify(next));
  return next;
}

export function filterLogsForDailyReport(
  logs: ActivityLogRecord[],
  dateKey: string,
  scope: 'today' | 'all',
): ActivityLogRecord[] {
  if (scope === 'all') return logs;
  return logs.filter((l) => {
    const ms = Date.parse(l.localTimestamp || '');
    if (!Number.isFinite(ms)) return false;
    return getLocalDateKey(new Date(ms)) === dateKey;
  });
}

function countUniqueIps(logs: ActivityLogRecord[]): number {
  const ips = new Set<string>();
  for (const log of logs) {
    if (log.ipAddress && /^[0-9a-fA-F.:]+$/.test(log.ipAddress)) {
      ips.add(log.ipAddress);
    }
  }
  return ips.size;
}

export function buildActivityLogsWorkbook(
  logs: ActivityLogRecord[],
  meta: {
    dateKey: string;
    targetEmail: string;
    scheduleTime: string;
    scope: 'today' | 'all';
  },
): {
  workbook: XLSX.WorkBook;
  fileName: string;
  recordCount: number;
  uniqueIps: number;
} {
  const uniqueIps = countUniqueIps(logs);
  const roleLabel = (role: ActivityLogRecord['actorRole']) => {
    if (role === 'admin') return 'مسؤول النظام';
    if (role === 'director') return 'مدير';
    if (role === 'supervisor') return 'مستشار / مشرف';
    return 'مرشد / عون';
  };

  const rows = logs.map((l, idx) => {
    const dt = formatActivityDateTime(l.localTimestamp);
    return {
      '#': idx + 1,
      'التاريخ': dt.date,
      'الوقت': dt.time,
      'المستخدم': l.actorName || 'مستخدم',
      'البريد الإلكتروني': l.actorEmail || '',
      'الصفة': roleLabel(l.actorRole),
      'العملية': ACTIVITY_ACTION_LABELS[l.action] || l.action,
      'القسم': l.section || '',
      'التفاصيل': l.details || '',
      'عنوان IP': l.ipAddress || '',
      'الجهاز / المتصفح': l.deviceInfo || '',
      'المصدر': l.source === 'cloud' ? 'سحابي (Firestore)' : 'محلي (الجهاز)',
    };
  });

  const detailSheet =
    rows.length > 0
      ? XLSX.utils.json_to_sheet(rows)
      : XLSX.utils.aoa_to_sheet([
          ['لا توجد نشاطات مسجلة ضمن نطاق هذا التقرير.'],
        ]);

  detailSheet['!cols'] = [
    { wch: 6 },
    { wch: 13 },
    { wch: 11 },
    { wch: 22 },
    { wch: 28 },
    { wch: 16 },
    { wch: 22 },
    { wch: 20 },
    { wch: 44 },
    { wch: 18 },
    { wch: 28 },
    { wch: 16 },
  ];
  (detailSheet as XLSX.WorkSheet & { '!views'?: Array<{ rightToLeft: boolean }> })['!views'] = [
    { rightToLeft: true },
  ];

  // Build Summary Sheet
  const actionCounts = new Map<string, number>();
  const actorCounts = new Map<string, number>();
  for (const l of logs) {
    const act = ACTIVITY_ACTION_LABELS[l.action] || l.action;
    actionCounts.set(act, (actionCounts.get(act) || 0) + 1);
    const actorKey = l.actorName
      ? `${l.actorName}${l.actorEmail ? ` (${l.actorEmail})` : ''}`
      : l.actorEmail || l.actorUid || 'غير محدد';
    actorCounts.set(actorKey, (actorCounts.get(actorKey) || 0) + 1);
  }

  const summaryAoa: Array<Array<string | number>> = [
    ['التقرير اليومي لسجل النشاطات السري (Historique & IP)'],
    ['تاريخ التقرير', meta.dateKey],
    ['موعد الإعداد المجدول', meta.scheduleTime],
    ['وقت الإنشاء الفعلي', formatActivityDateTime(new Date().toISOString()).full],
    ['البريد الإلكتروني المستلم', meta.targetEmail],
    ['نطاق البيانات', meta.scope === 'today' ? 'نشاطات اليوم فقط' : 'كل النشاطات المسجلة'],
    ['إجمالي العمليات', logs.length],
    ['عناوين IP الفريدة', uniqueIps],
    [],
    ['توزيع النشاطات حسب نوع العملية', 'العدد'],
    ...Array.from(actionCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => [k, v]),
    [],
    ['توزيع النشاطات حسب المستخدم', 'العدد'],
    ...Array.from(actorCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => [k, v]),
  ];

  const summarySheet = XLSX.utils.aoa_to_sheet(summaryAoa);
  summarySheet['!cols'] = [{ wch: 42 }, { wch: 24 }];
  (summarySheet as XLSX.WorkSheet & { '!views'?: Array<{ rightToLeft: boolean }> })['!views'] = [
    { rightToLeft: true },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'ملخص التقرير');
  XLSX.utils.book_append_sheet(workbook, detailSheet, 'سجل النشاطات');

  const suffix = meta.scope === 'today' ? meta.dateKey : `شامل-${meta.dateKey}`;
  const fileName = `تقرير-النشاطات-السري-${suffix}.xlsx`;

  return { workbook, fileName, recordCount: logs.length, uniqueIps };
}

export function exportActivityLogsExcel(
  logs: ActivityLogRecord[],
  meta?: {
    dateKey?: string;
    targetEmail?: string;
    scheduleTime?: string;
    scope?: 'today' | 'all';
  },
): { fileName: string; recordCount: number; uniqueIps: number } {
  const cfg = getDailyReportConfig();
  const dateKey = meta?.dateKey || getLocalDateKey();
  const targetEmail = meta?.targetEmail || cfg.targetEmail;
  const scheduleTime = meta?.scheduleTime || cfg.scheduleTime;
  const scope = meta?.scope || 'all';

  const built = buildActivityLogsWorkbook(logs, {
    dateKey,
    targetEmail,
    scheduleTime,
    scope,
  });
  XLSX.writeFile(built.workbook, built.fileName);
  return {
    fileName: built.fileName,
    recordCount: built.recordCount,
    uniqueIps: built.uniqueIps,
  };
}

export function buildDailyReportMailtoUrl(params: {
  targetEmail: string;
  dateKey: string;
  recordCount: number;
  uniqueIps: number;
  fileName: string;
  scheduleTime: string;
  logs: ActivityLogRecord[];
}): string {
  const topLines = params.logs.slice(0, 12).map((l, idx) => {
    const dt = formatActivityDateTime(l.localTimestamp);
    const label = ACTIVITY_ACTION_LABELS[l.action] || l.action;
    return `${idx + 1}. [${dt.time}] ${l.actorName || 'مستخدم'} — ${label} (${l.section}) | IP: ${l.ipAddress}\n   ${l.details}`;
  });

  const subject = `تقرير نشاطات التطبيق اليومي (الساعة ${params.scheduleTime}) - ${params.dateKey}`;
  const bodyLines = [
    'السلام عليكم،',
    '',
    `إليكم ملخص التقرير اليومي لسجل النشاطات السري بتاريخ ${params.dateKey} (الموعد المجدول: ${params.scheduleTime}):`,
    `- إجمالي العمليات المسجلة: ${params.recordCount}`,
    `- عدد عناوين IP الفريدة: ${params.uniqueIps}`,
    `- ملف Excel المرفق المقترح: ${params.fileName}`,
    '',
    'يرجى إرفاق ملف Excel (.xlsx) الذي تم تحميله للتو على الجهاز قبل الإرسال.',
    '',
    ...(topLines.length > 0
      ? ['أبرز آخر النشاطات:', ...topLines]
      : ['لا توجد نشاطات مسجلة في هذا النطاق.']),
    ...(params.logs.length > 12 ? [`... بالإضافة إلى ${params.logs.length - 12} عملية أخرى داخل ملف Excel.`] : []),
    '',
    'مع التحية، نظام تسيير متوسطة الشهيد بوخبزة المشري',
  ];

  const to = encodeURIComponent(params.targetEmail.trim());
  const encSubject = encodeURIComponent(subject);
  const encBody = encodeURIComponent(bodyLines.join('\n'));
  return `mailto:${to}?subject=${encSubject}&body=${encBody}`;
}

