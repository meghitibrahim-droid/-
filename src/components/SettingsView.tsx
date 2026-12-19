import { useEffect, useMemo, useState } from 'react';
import { VoiceSearchButton } from './VoiceSearchButton';
import { useVoice } from '../contexts/VoiceContext';
import {
  Award,
  CheckCircle2,
  DatabaseBackup,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  Search,
  Shield,
  Smartphone,
  Trash2,
} from 'lucide-react';
import {
  ALGERIAN_EDUCATION_CORPS,
  ALGERIAN_EDUCATION_RANKS,
  STAFF_ROLE_LABELS,
  type AbsenceRecord,
  type AttendanceCheckin,
  type AwlyaaExternalAccount,
  type ParentNotification,
  type SchoolSettings,
  type StaffMember,
  type StaffRole,
  type Student,
} from '../types/school';
import {
  removeStaffMember,
  saveSchoolSettings,
  saveSecurityPasscodes,
  saveStaffMember,
  subscribeStaff,
} from '../lib/schoolService';
import {
  hashPasscode,
  validatePasscodeStrength,
  verifyPasscode,
} from '../lib/passcodeCrypto';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { PWAInstallButton } from './PWAInstallButton';

interface BackupPayload {
  students: Student[];
  checkins: AttendanceCheckin[];
  absences: AbsenceRecord[];
  notifications: ParentNotification[];
  externalAwlyaaAccounts: AwlyaaExternalAccount[];
}

interface SettingsViewProps {
  uid: string;
  isAdmin: boolean;
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
  onSchoolUpdated: (next: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>) => void;
  backupData?: BackupPayload;
}

export function SettingsView({
  uid,
  isAdmin,
  school,
  onSchoolUpdated,
  backupData,
}: SettingsViewProps) {
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled } = usePWAInstall();

  const [schoolName, setSchoolName] = useState(school.schoolName);
  const [municipality, setMunicipality] = useState(school.municipality);
  const [wilaya, setWilaya] = useState(school.wilaya);
  const [academicYear, setAcademicYear] = useState(school.academicYear);
  const [directorName, setDirectorName] = useState(school.directorName);
  const [savingSchool, setSavingSchool] = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);

  // App Entry Password Change State
  const [curAppPw, setCurAppPw] = useState('');
  const [newAppPw, setNewAppPw] = useState('');
  const [confirmAppPw, setConfirmAppPw] = useState('');
  const [showAppPw, setShowAppPw] = useState(false);
  const [appPwBusy, setAppPwBusy] = useState(false);
  const [appPwErr, setAppPwErr] = useState<string | null>(null);
  const [appPwSuccess, setAppPwSuccess] = useState<string | null>(null);

  // Awlyaa Portal Password Change State
  const [curAwlyaaPw, setCurAwlyaaPw] = useState('');
  const [newAwlyaaPw, setNewAwlyaaPw] = useState('');
  const [confirmAwlyaaPw, setConfirmAwlyaaPw] = useState('');
  const [showAwlyaaPw, setShowAwlyaaPw] = useState(false);
  const [awlyaaPwBusy, setAwlyaaPwBusy] = useState(false);
  const [awlyaaPwErr, setAwlyaaPwErr] = useState<string | null>(null);
  const [awlyaaPwSuccess, setAwlyaaPwSuccess] = useState<string | null>(null);

  // Staff Authorization State
  const defaultRank = ALGERIAN_EDUCATION_RANKS.find((r) => r.id === 'mustashar_tarbiya') || ALGERIAN_EDUCATION_RANKS[0];
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [newUid, setNewUid] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [selectedRankId, setSelectedRankId] = useState(defaultRank.id);
  const [newRankTitle, setNewRankTitle] = useState(defaultRank.title);
  const [newCategoryCode, setNewCategoryCode] = useState(defaultRank.category);
  const [newRole, setNewRole] = useState<StaffRole>(defaultRank.defaultRole);
  const [staffError, setStaffError] = useState<string | null>(null);
  const [addingStaff, setAddingStaff] = useState(false);
  const [backupSuccess, setBackupSuccess] = useState(false);

  // Algerian Ranks Directory Filters
  const [rankSearch, setRankSearch] = useState('');
  const [corpsFilter, setCorpsFilter] = useState<string>('all');
  const { voiceSearchTarget, clearVoiceSearchTarget } = useVoice();

  useEffect(() => {
    if (!voiceSearchTarget || voiceSearchTarget.tab !== 'settings') return;
    setRankSearch(voiceSearchTarget.query);
    clearVoiceSearchTarget(voiceSearchTarget.id);
  }, [voiceSearchTarget, clearVoiceSearchTarget]);

  useEffect(() => {
    setSchoolName(school.schoolName);
    setMunicipality(school.municipality);
    setWilaya(school.wilaya);
    setAcademicYear(school.academicYear);
    setDirectorName(school.directorName);
  }, [school]);

  useEffect(() => {
    if (!isAdmin) return;
    const unsub = subscribeStaff(setStaffList);
    return unsub;
  }, [isAdmin]);

  const filteredDirectoryRanks = useMemo(() => {
    const q = rankSearch.trim().toLowerCase();
    return ALGERIAN_EDUCATION_RANKS.filter((item) => {
      if (corpsFilter !== 'all' && item.corps !== corpsFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.corps.toLowerCase().includes(q) ||
        STAFF_ROLE_LABELS[item.defaultRole].toLowerCase().includes(q)
      );
    });
  }, [rankSearch, corpsFilter]);

  const handleSaveSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingSchool(true);
    setSavedMsg(false);
    try {
      const payload: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'> = {
        schoolId: school.schoolId,
        schoolName,
        municipality,
        wilaya,
        academicYear,
        directorName,
        seededDemo: school.seededDemo,
        appPasswordHash: school.appPasswordHash,
        awlyaaPasswordHash: school.awlyaaPasswordHash,
        auditPasswordHash: school.auditPasswordHash,
      };
      await saveSchoolSettings(uid, payload);
      onSchoolUpdated(payload);
      setSavedMsg(true);
      setTimeout(() => setSavedMsg(false), 2500);
    } finally {
      setSavingSchool(false);
    }
  };

  const handleChangeAppPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setAppPwErr(null);
    setAppPwSuccess(null);

    try {
      if (school.appPasswordHash) {
        const curOk = await verifyPasscode(curAppPw, school.appPasswordHash);
        if (!curOk) {
          setAppPwErr('كلمة سر التطبيق الحالية غير صحيحة.');
          return;
        }
      }

      const cleanNew = validatePasscodeStrength(newAppPw);
      if (cleanNew !== confirmAppPw.trim()) {
        setAppPwErr('كلمة السر الجديدة وتأكيدها غير متطابقين.');
        return;
      }

      if (school.awlyaaPasswordHash) {
        const matchesAwlyaa = await verifyPasscode(cleanNew, school.awlyaaPasswordHash);
        if (matchesAwlyaa) {
          setAppPwErr('يجب أن تختلف كلمة سر الدخول للتطبيق عن كلمة سر فضاء الأولياء.');
          return;
        }
      }

      setAppPwBusy(true);
      const hashed = await hashPasscode(cleanNew);
      const updated = await saveSecurityPasscodes(uid, school, { appPasswordHash: hashed });
      onSchoolUpdated(updated);
      setCurAppPw('');
      setNewAppPw('');
      setConfirmAppPw('');
      setAppPwSuccess('تم تحديث كلمة سر الدخول للتطبيق بنجاح.');
      setTimeout(() => setAppPwSuccess(null), 3500);
    } catch (err) {
      setAppPwErr(err instanceof Error ? err.message : 'تعذر تحديث كلمة السر.');
    } finally {
      setAppPwBusy(false);
    }
  };

  const handleChangeAwlyaaPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setAwlyaaPwErr(null);
    setAwlyaaPwSuccess(null);

    try {
      if (school.awlyaaPasswordHash) {
        const curAwlyaaOk = await verifyPasscode(curAwlyaaPw, school.awlyaaPasswordHash);
        const curAppOverrideOk = school.appPasswordHash
          ? await verifyPasscode(curAwlyaaPw, school.appPasswordHash)
          : false;
        if (!curAwlyaaOk && !curAppOverrideOk) {
          setAwlyaaPwErr('كلمة سر فضاء الأولياء الحالية (أو كلمة سر التطبيق) غير صحيحة.');
          return;
        }
      }

      const cleanNew = validatePasscodeStrength(newAwlyaaPw);
      if (cleanNew !== confirmAwlyaaPw.trim()) {
        setAwlyaaPwErr('كلمة سر فضاء الأولياء الجديدة وتأكيدها غير متطابقين.');
        return;
      }

      if (school.appPasswordHash) {
        const matchesApp = await verifyPasscode(cleanNew, school.appPasswordHash);
        if (matchesApp) {
          setAwlyaaPwErr('يجب أن تختلف كلمة سر فضاء الأولياء عن كلمة سر الدخول للتطبيق.');
          return;
        }
      }

      setAwlyaaPwBusy(true);
      const hashed = await hashPasscode(cleanNew);
      const updated = await saveSecurityPasscodes(uid, school, { awlyaaPasswordHash: hashed });
      onSchoolUpdated(updated);
      setCurAwlyaaPw('');
      setNewAwlyaaPw('');
      setConfirmAwlyaaPw('');
      setAwlyaaPwSuccess('تم تحديث كلمة سر فضاء الأولياء بنجاح.');
      setTimeout(() => setAwlyaaPwSuccess(null), 3500);
    } catch (err) {
      setAwlyaaPwErr(err instanceof Error ? err.message : 'تعذر تحديث كلمة سر فضاء الأولياء.');
    } finally {
      setAwlyaaPwBusy(false);
    }
  };

  const handleSelectRank = (rankId: string) => {
    setSelectedRankId(rankId);
    const found = ALGERIAN_EDUCATION_RANKS.find((r) => r.id === rankId);
    if (found) {
      setNewRankTitle(found.title);
      setNewCategoryCode(found.category);
      setNewRole(found.defaultRole);
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffError(null);
    if (!/^[a-zA-Z0-9_-]{3,128}$/.test(newUid.trim())) {
      setStaffError('معرف المستخدم (UID) غير صالح.');
      return;
    }
    setAddingStaff(true);
    try {
      await saveStaffMember(
        uid,
        {
          uid: newUid.trim(),
          email: newEmail.trim(),
          displayName: newName.trim(),
          role: newRole,
          rankTitle: newRankTitle,
          categoryCode: newCategoryCode,
          active: true,
        },
        true,
      );
      setNewUid('');
      setNewEmail('');
      setNewName('');
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'تعذر إضافة العضو.');
    } finally {
      setAddingStaff(false);
    }
  };

  const handleDownloadBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      school: {
        schoolId: school.schoolId,
        schoolName: school.schoolName,
        municipality: school.municipality,
        wilaya: school.wilaya,
        academicYear: school.academicYear,
        directorName: school.directorName,
        seededDemo: school.seededDemo,
      },
      students: backupData?.students ?? [],
      checkins: backupData?.checkins ?? [],
      absences: backupData?.absences ?? [],
      notifications: backupData?.notifications ?? [],
      externalAwlyaaAccounts: backupData?.externalAwlyaaAccounts ?? [],
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const today = new Date().toISOString().slice(0, 10);
    link.download = `boukhebza-backup-${today}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setBackupSuccess(true);
    setTimeout(() => setBackupSuccess(false), 3000);
  };

  return (
    <div className="space-y-6 max-w-5xl">
      {/* 1. Password Security & Access Control (Admin Only) */}
      {isAdmin && (
        <section className="card-sculpted bg-white/95 border border-teal-200/80 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-teal-100">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl rounded-tr-2xl bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  كلمات السر وحماية الوصول (التطبيق + فضاء الأولياء)
                </h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  تُحفظ كلمات السر بصيغة مشفرة غير قابلة للقراءة وتُزامن للعمل حتى بدون إنترنت
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
            {/* App Entry Password Form */}
            <form
              onSubmit={(e) => void handleChangeAppPassword(e)}
              className="card-sculpted p-4 border border-teal-200 bg-gradient-to-br from-teal-50/70 via-white to-emerald-50/40 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-slate-900 text-sm">
                  كلمة سر الدخول للتطبيق
                </div>
                <span
                  className={
                    school.appPasswordHash
                      ? 'text-emerald-700 font-semibold'
                      : 'text-amber-700 font-semibold'
                  }
                >
                  {school.appPasswordHash ? 'مفعلة' : 'غير مضبوطة'}
                </span>
              </div>

              {school.appPasswordHash && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    كلمة السر الحالية
                  </label>
                  <input
                    type={showAppPw ? 'text' : 'password'}
                    required
                    dir="ltr"
                    value={curAppPw}
                    onChange={(e) => setCurAppPw(e.target.value)}
                    placeholder="••••••"
                    className="w-full px-3 py-2 border field-aqua font-mono"
                  />
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  كلمة السر الجديدة (4 أحرف/أرقام على الأقل)
                </label>
                <div className="relative">
                  <input
                    type={showAppPw ? 'text' : 'password'}
                    required
                    minLength={4}
                    maxLength={64}
                    dir="ltr"
                    value={newAppPw}
                    onChange={(e) => setNewAppPw(e.target.value)}
                    placeholder="••••••"
                    className="w-full pl-9 pr-3 py-2 border field-aqua font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAppPw((v) => !v)}
                    className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    aria-label={showAppPw ? 'إخفاء' : 'إظهار'}
                  >
                    {showAppPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  تأكيد كلمة السر الجديدة
                </label>
                <input
                  type={showAppPw ? 'text' : 'password'}
                  required
                  minLength={4}
                  maxLength={64}
                  dir="ltr"
                  value={confirmAppPw}
                  onChange={(e) => setConfirmAppPw(e.target.value)}
                  placeholder="••••••"
                  className="w-full px-3 py-2 border field-aqua font-mono"
                />
              </div>

              {appPwErr && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-800">
                  {appPwErr}
                </div>
              )}
              {appPwSuccess && (
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{appPwSuccess}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={appPwBusy}
                className="w-full py-2.5 px-4 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-50"
              >
                {appPwBusy
                  ? 'جاري التحديث...'
                  : school.appPasswordHash
                    ? 'تغيير كلمة سر الدخول'
                    : 'تعيين كلمة سر الدخول'}
              </button>
            </form>

            {/* Awlyaa Portal Password Form */}
            <form
              onSubmit={(e) => void handleChangeAwlyaaPassword(e)}
              className="card-sculpted p-4 border border-cyan-200 bg-gradient-to-br from-cyan-50/70 via-white to-sky-50/40 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-slate-900 text-sm">
                  كلمة سر خانة فضاء الأولياء
                </div>
                <span
                  className={
                    school.awlyaaPasswordHash
                      ? 'text-emerald-700 font-semibold'
                      : 'text-amber-700 font-semibold'
                  }
                >
                  {school.awlyaaPasswordHash ? 'مفعلة' : 'غير مضبوطة'}
                </span>
              </div>

              {school.awlyaaPasswordHash && (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    كلمة سر فضاء الأولياء الحالية (أو كلمة سر التطبيق للمدير)
                  </label>
                  <input
                    type={showAwlyaaPw ? 'text' : 'password'}
                    required
                    dir="ltr"
                    value={curAwlyaaPw}
                    onChange={(e) => setCurAwlyaaPw(e.target.value)}
                    placeholder="••••••"
                    className="w-full px-3 py-2 border field-aqua font-mono"
                  />
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  كلمة السر الجديدة لفضاء الأولياء (مختلفة عن دخول التطبيق)
                </label>
                <div className="relative">
                  <input
                    type={showAwlyaaPw ? 'text' : 'password'}
                    required
                    minLength={4}
                    maxLength={64}
                    dir="ltr"
                    value={newAwlyaaPw}
                    onChange={(e) => setNewAwlyaaPw(e.target.value)}
                    placeholder="••••••"
                    className="w-full pl-9 pr-3 py-2 border field-aqua font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAwlyaaPw((v) => !v)}
                    className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    aria-label={showAwlyaaPw ? 'إخفاء' : 'إظهار'}
                  >
                    {showAwlyaaPw ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  تأكيد كلمة سر فضاء الأولياء الجديدة
                </label>
                <input
                  type={showAwlyaaPw ? 'text' : 'password'}
                  required
                  minLength={4}
                  maxLength={64}
                  dir="ltr"
                  value={confirmAwlyaaPw}
                  onChange={(e) => setConfirmAwlyaaPw(e.target.value)}
                  placeholder="••••••"
                  className="w-full px-3 py-2 border field-aqua font-mono"
                />
              </div>

              {awlyaaPwErr && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-800">
                  {awlyaaPwErr}
                </div>
              )}
              {awlyaaPwSuccess && (
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{awlyaaPwSuccess}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={awlyaaPwBusy}
                className="w-full py-2.5 px-4 rounded-xl rounded-tr-2xl bg-cyan-700 text-white font-semibold hover:bg-cyan-800 disabled:opacity-50"
              >
                {awlyaaPwBusy
                  ? 'جاري التحديث...'
                  : school.awlyaaPasswordHash
                    ? 'تغيير كلمة سر فضاء الأولياء'
                    : 'تعيين كلمة سر فضاء الأولياء'}
              </button>
            </form>
          </div>
        </section>
      )}

      {/* 2. Android APK & Offline Capability */}
      <section className="card-sculpted bg-white/95 border border-teal-200/80 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-teal-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl rounded-tr-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                تطبيق الهاتف (Android APK) والعمل بدون إنترنت
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                حفظ كافة القوائم والمعدلات محلياً في الجهاز وتثبيت التطبيق على الهاتف
              </p>
            </div>
          </div>
          <PWAInstallButton />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-2xl border border-teal-200/80 bg-teal-50/40 space-y-2">
            <div className="font-bold text-slate-900">1. التثبيت الفوري على الهاتف (بدون متجر)</div>
            <p className="text-slate-600 leading-relaxed">
              {isInstalled
                ? 'التطبيق مثبت حالياً كتطبيق مستقل على هذا الجهاز ويعمل بملء الشاشة ويدعم وضع عدم الاتصال.'
                : isInstallable
                  ? 'اضغط على زر «تثبيت التطبيق» أعلاه ليُثبّت مباشرة على شاشة الهاتف كأي تطبيق أصلي ويعمل بدون إنترنت.'
                  : 'من متصفح Chrome على هاتف أندرويد افتح قائمة المتصفح (⋮) ثم اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية» ليصبح تطبيقاً مستقلاً يعمل بدون إنترنت.'}
            </p>
            <div className="pt-1 text-slate-700 font-medium">
              حالة الاتصال والتخزين المحلي:{' '}
              <span className={isOnline ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                {isOnline ? 'متصل — المزامنة السحابية والمحلية نشطة' : 'بدون إنترنت — العمل من قاعدة الجهاز المحلية'}
              </span>
            </div>
          </div>

          <div className="p-4 rounded-2xl border border-amber-200/80 bg-amber-50/40 space-y-2.5">
            <div className="flex items-center gap-2 font-bold text-slate-900">
              <DatabaseBackup className="w-4 h-4 text-amber-700 shrink-0" />
              <span>2. النسخ الاحتياطي الآمن للبيانات</span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              تُحفظ بيانات التلاميذ ({(backupData?.students.length ?? 0).toLocaleString('en-US')} تلميذ)، الغيابات، والمعدلات محلياً، ويمكنك تصدير نسخة كاملة في أي وقت.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl rounded-tr-2xl bg-amber-600 text-white font-semibold hover:bg-amber-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تحميل نسخة احتياطية (JSON)</span>
              </button>
              {backupSuccess && (
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>تم تنزيل النسخة</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="p-4 rounded-2xl border border-cyan-200 bg-cyan-50/60 text-xs space-y-2">
          <div className="font-bold text-teal-950">
            3. استخراج ملف التثبيت APK لهاتف أندرويد (مشروع Capacitor جاهز)
          </div>
          <p className="text-slate-700 leading-relaxed">
            تم تجهيز مجلد <span className="font-mono font-semibold" dir="ltr">android/</span> الأصلي بصلاحيات الكاميرا ودعم اللغة العربية، وإعداد ملف بناء تلقائي على GitHub. للحصول على ملف <span className="font-mono font-semibold" dir="ltr">app-debug.apk</span> وتثبيته على هاتفك:
          </p>
          <ol className="list-decimal list-inside space-y-1 text-slate-700 leading-relaxed">
            <li>
              ارفع الكود إلى GitHub (بأمر واحد أو من زر GitHub في المنصة)، وسيتكفل سير العمل الجاهز ببناء ملف <span className="font-mono" dir="ltr">app-debug.apk</span> تلقائياً في تبويب <strong>Actions</strong> لتنزيله مباشرة على هاتفك.
            </li>
            <li>
              أو على حاسوبك الشخصي: افتح مجلد <span className="font-mono" dir="ltr">android/</span> عبر <strong>Android Studio</strong> ثم اختر{' '}
              <span className="font-mono" dir="ltr">Build → Build App Bundle(s) / APK(s) → Build APK(s)</span>.
            </li>
            <li>
              ملاحظة مهمة: عند فتح التطبيق لأول مرة بعد تثبيت APK، يلزم تسجيل الدخول مرة واحدة عبر الإنترنت لتحميل القوائم إلى ذاكرة الهاتف؛ بعدها يعمل بدون إنترنت ويزامن التعديلات تلقائياً فور توفر الشبكة.
            </li>
          </ol>
        </div>
      </section>

      {/* 3. School Metadata */}
      <section className="card-sculpted bg-white/95 border border-teal-200/80 p-6">
        <div className="pb-4 border-b border-teal-100 mb-5">
          <h2 className="text-base font-bold text-slate-900">
            معلومات المؤسسة التربوية والترويسة الرسمية
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            تظهر هذه المعلومات في ملصقات كود بار دفتر المراسلة وإشعارات الأولياء المطبوعة
          </p>
        </div>

        <form onSubmit={handleSaveSchool} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">اسم المؤسسة</label>
              <input
                type="text"
                disabled={!isAdmin}
                required
                maxLength={120}
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                className="w-full px-3 py-2 border field-aqua disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">البلدية / الدائرة</label>
              <input
                type="text"
                disabled={!isAdmin}
                required
                maxLength={100}
                value={municipality}
                onChange={(e) => setMunicipality(e.target.value)}
                className="w-full px-3 py-2 border field-aqua disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">الولاية</label>
              <input
                type="text"
                disabled={!isAdmin}
                required
                maxLength={80}
                value={wilaya}
                onChange={(e) => setWilaya(e.target.value)}
                className="w-full px-3 py-2 border field-aqua disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">السنة الدراسية</label>
              <input
                type="text"
                disabled={!isAdmin}
                required
                maxLength={20}
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                className="w-full px-3 py-2 border field-aqua font-mono disabled:bg-slate-50"
                dir="ltr"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-slate-700 mb-1">
                توقيع المدير أو المسؤول الإداري
              </label>
              <input
                type="text"
                disabled={!isAdmin}
                maxLength={100}
                value={directorName}
                onChange={(e) => setDirectorName(e.target.value)}
                className="w-full px-3 py-2 border field-aqua disabled:bg-slate-50"
              />
            </div>
          </div>

          {isAdmin && (
            <div className="flex items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={savingSchool}
                className="px-5 py-2.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-60"
              >
                {savingSchool ? 'جاري الحفظ...' : 'حفظ الإعدادات'}
              </button>
              {savedMsg && (
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>تم تحديث البيانات بنجاح</span>
                </span>
              )}
            </div>
          )}
        </form>
      </section>

      {/* 4. Expanded Staff Authorization (with Algerian Education Ranks & Categories) */}
      {isAdmin && (
        <section className="card-sculpted bg-white/95 border border-teal-200/80 p-6 space-y-5">
          <div className="flex items-center gap-2.5 pb-4 border-b border-teal-100">
            <div className="w-9 h-9 rounded-xl rounded-tr-2xl bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                تخويل الطاقم الإداري والتربوي (حسب الرتب والأصناف الرسمية)
              </h3>
              <p className="text-xs text-slate-600">
                اختر الرتبة الإدارية (مدير متوسطة، مدير ثانوية، ناظر، مستشار رئيس/رئيسي/محلل، مشرف عام/رئيس/رئيسي، مستشار التوجيه...) لربطها بالصنف ومستوى الصلاحية
              </p>
            </div>
          </div>

          <form onSubmit={handleAddStaff} className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
            <div className="sm:col-span-4">
              <label className="block font-semibold text-slate-700 mb-1">معرف المستخدم (UID)</label>
              <input
                type="text"
                required
                placeholder="UID من حساب Google"
                value={newUid}
                onChange={(e) => setNewUid(e.target.value)}
                className="w-full px-3 py-2 border field-aqua font-mono"
                dir="ltr"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="block font-semibold text-slate-700 mb-1">الاسم الكامل</label>
              <input
                type="text"
                required
                placeholder="اللقب والاسم"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full px-3 py-2 border field-aqua"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="block font-semibold text-slate-700 mb-1">البريد الإلكتروني</label>
              <input
                type="email"
                required
                placeholder="staff@education.dz"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="w-full px-3 py-2 border field-aqua font-mono"
                dir="ltr"
              />
            </div>

            <div className="sm:col-span-6">
              <label className="block font-semibold text-slate-700 mb-1">
                الرتبة الرسمية في قطاع التربية (مع الصنف)
              </label>
              <select
                value={selectedRankId}
                onChange={(e) => handleSelectRank(e.target.value)}
                className="w-full px-3 py-2 border field-aqua"
              >
                {ALGERIAN_EDUCATION_CORPS.map((corp) => (
                  <optgroup key={corp} label={corp}>
                    {ALGERIAN_EDUCATION_RANKS.filter((r) => r.corps === corp).map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title} — {r.category}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div className="sm:col-span-4">
              <label className="block font-semibold text-slate-700 mb-1">مستوى الصلاحية</label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as StaffRole)}
                className="w-full px-3 py-2 border field-aqua"
              >
                {Object.entries(STAFF_ROLE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                disabled={addingStaff}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة</span>
              </button>
            </div>
          </form>

          {staffError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {staffError}
            </div>
          )}

          <div className="divide-y divide-teal-100/70 text-xs">
            {staffList.length === 0 ? (
              <p className="text-slate-500 py-3">لم تتم إضافة أعضاء آخرين بعد.</p>
            ) : (
              staffList.map((member) => (
                <div key={member.uid} className="py-3 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="font-semibold text-slate-900">{member.displayName}</div>
                    <div className="text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-medium text-teal-800">
                        {member.rankTitle || STAFF_ROLE_LABELS[member.role]}
                      </span>
                      {member.categoryCode && (
                        <>
                          <span>·</span>
                          <span className="font-semibold text-slate-700">{member.categoryCode}</span>
                        </>
                      )}
                      <span>·</span>
                      <span>{STAFF_ROLE_LABELS[member.role]}</span>
                      <span>·</span>
                      <span className="font-mono" dir="ltr">
                        {member.email}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        saveStaffMember(
                          uid,
                          {
                            uid: member.uid,
                            email: member.email,
                            displayName: member.displayName,
                            role: member.role,
                            rankTitle: member.rankTitle,
                            categoryCode: member.categoryCode,
                            active: !member.active,
                          },
                          false,
                        )
                      }
                      className={`px-2.5 py-1 rounded-md border font-medium ${
                        member.active
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-slate-100 text-slate-600'
                      }`}
                    >
                      {member.active ? 'مفعل' : 'معطل'}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeStaffMember(member.uid)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50"
                      aria-label="حذف العضو"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* 5. Complete Algerian Ministry of National Education Ranks & Categories Directory */}
      <section className="card-sculpted bg-white/95 border border-teal-200/80 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-teal-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl rounded-tr-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                دليل الرتب والأصناف في قطاع التربية الوطنية الجزائرية ({ALGERIAN_EDUCATION_RANKS.length} رتبة)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                جميع الأسلاك والرتب (الإدارة، مستشارو التربية، المشرفون والمساعدون، التوجيه المدرسي، الأساتذة، المقتصدون، المخابر، والتفتيش) وأصنافها الوظيفية
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={rankSearch}
              onChange={(e) => setRankSearch(e.target.value)}
              placeholder="ابحث بالرتبة أو الصنف (مثال: ناظر، مشرف، الصنف 15، محلل)..."
              className="w-full pr-9 pl-9 py-2 border field-aqua"
            />
            <VoiceSearchButton onTranscript={(txt) => setRankSearch(txt)} />
          </div>

          <select
            value={corpsFilter}
            onChange={(e) => setCorpsFilter(e.target.value)}
            className="px-3 py-2 border field-aqua font-medium"
            aria-label="تصفية حسب السلك"
          >
            <option value="all">كل الأسلاك ({ALGERIAN_EDUCATION_CORPS.length})</option>
            {ALGERIAN_EDUCATION_CORPS.map((corp) => (
              <option key={corp} value={corp}>
                {corp}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto border border-teal-200 rounded-2xl">
          <table className="w-full text-right border-collapse text-xs">
            <thead>
              <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 font-bold text-teal-950">
                <th className="py-2.5 px-3 w-10">#</th>
                <th className="py-2.5 px-4">الرتبة الوظيفية</th>
                <th className="py-2.5 px-4">الصنف</th>
                <th className="py-2.5 px-4">السلك التابع له</th>
                <th className="py-2.5 px-4">تصنيف الصلاحية</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-teal-100/70">
              {filteredDirectoryRanks.map((rank, index) => (
                <tr key={rank.id} className="hover:bg-teal-50/45">
                  <td className="py-2.5 px-3 font-mono text-slate-400 tabular-nums">{index + 1}</td>
                  <td className="py-2.5 px-4 font-bold text-slate-900">{rank.title}</td>
                  <td className="py-2.5 px-4 font-semibold text-teal-800 whitespace-nowrap">
                    {rank.category}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">{rank.corps}</td>
                  <td className="py-2.5 px-4 text-slate-700">{STAFF_ROLE_LABELS[rank.defaultRole]}</td>
                </tr>
              ))}
              {filteredDirectoryRanks.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    لا توجد رتب مطابقة لبحثك.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
