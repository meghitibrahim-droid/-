import { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import type { SchoolSettings } from '../types/school';
import {
  hashPasscode,
  validatePasscodeStrength,
  verifyPasscode,
} from '../lib/passcodeCrypto';
import { saveSecurityPasscodes } from '../lib/schoolService';
import { DeveloperSignatureFooter } from './DeveloperSignatureFooter';

interface PasscodeGateCardProps {
  mode: 'app' | 'awlyaa' | 'audit';
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
  isAdmin: boolean;
  uid: string;
  onUnlocked: () => void;
  onPasscodeConfigured: (next: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>) => void;
  onSignOut?: () => void;
  onCancel?: () => void;
}

const MAX_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 30;

export function PasscodeGateCard({
  mode,
  school,
  isAdmin,
  uid,
  onUnlocked,
  onPasscodeConfigured,
  onSignOut,
  onCancel,
}: PasscodeGateCardProps) {
  const targetHash =
    mode === 'app'
      ? school.appPasswordHash || ''
      : mode === 'awlyaa'
        ? school.awlyaaPasswordHash || ''
        : school.auditPasswordHash || '';
  const isConfigured = Boolean(targetHash);

  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownLeft, setCooldownLeft] = useState(0);

  useEffect(() => {
    setPasscode('');
    setConfirmPasscode('');
    setErrorMsg(null);
  }, [mode, isConfigured]);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownLeft((sec) => {
        if (sec <= 1) {
          setFailedAttempts(0);
          return 0;
        }
        return sec - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownLeft]);

  const title =
    mode === 'app'
      ? 'قفل الدخول إلى التطبيق المدرسي'
      : mode === 'awlyaa'
        ? 'حماية خانة فضاء الأولياء (Awlyaa)'
        : 'الخانة السرية — سجل النشاطات والـ IP';

  const subtitle =
    mode === 'app'
      ? `${school.schoolName} — أدخل كلمة سر الدخول للوصول إلى لوحة المتابعة والبيانات`
      : mode === 'awlyaa'
        ? 'هذه الخانة تحتوي على البريد الإلكتروني والأرقام السرية لأولياء التلاميذ وتتطلب كلمة سر مستقلة'
        : 'سجل مراقبة سري (Historique) يعرض كل العمليات مع التاريخ والوقت الدقيق وعنوان IP والجهاز';

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldownLeft > 0 || busy) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const ok = await verifyPasscode(passcode, targetHash);
      if (ok) {
        setFailedAttempts(0);
        setPasscode('');
        onUnlocked();
      } else {
        const nextAttempts = failedAttempts + 1;
        setFailedAttempts(nextAttempts);
        if (nextAttempts >= MAX_ATTEMPTS) {
          setCooldownLeft(COOLDOWN_SECONDS);
          setErrorMsg(
            `تم تجاوز عدد المحاولات المسموح به. يرجى الانتظار ${COOLDOWN_SECONDS} ثانية قبل إعادة المحاولة.`,
          );
        } else {
          setErrorMsg(
            `كلمة السر غير صحيحة (${MAX_ATTEMPTS - nextAttempts} محاولات متبقية).`,
          );
        }
      }
    } catch {
      setErrorMsg('تعذر التحقق من كلمة السر.');
    } finally {
      setBusy(false);
    }
  };

  const handleInitialSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || busy) return;
    setErrorMsg(null);

    try {
      const clean = validatePasscodeStrength(passcode);
      if (clean !== confirmPasscode.trim()) {
        setErrorMsg('كلمتا السر غير متطابقتين.');
        return;
      }

      if (mode === 'awlyaa' && school.appPasswordHash) {
        const sameAsApp = await verifyPasscode(clean, school.appPasswordHash);
        if (sameAsApp) {
          setErrorMsg(
            'يجب أن تختلف كلمة سر فضاء الأولياء عن كلمة سر الدخول للتطبيق.',
          );
          return;
        }
      }

      if (mode === 'app' && school.awlyaaPasswordHash) {
        const sameAsAwlyaa = await verifyPasscode(clean, school.awlyaaPasswordHash);
        if (sameAsAwlyaa) {
          setErrorMsg(
            'يجب أن تختلف كلمة سر الدخول للتطبيق عن كلمة سر فضاء الأولياء.',
          );
          return;
        }
      }

      if (mode === 'audit' && school.appPasswordHash) {
        const sameAsApp = await verifyPasscode(clean, school.appPasswordHash);
        if (sameAsApp) {
          setErrorMsg(
            'يجب أن يختلف الرقم السري للخانة السرية عن كلمة سر الدخول للتطبيق.',
          );
          return;
        }
      }

      if (mode === 'audit' && school.awlyaaPasswordHash) {
        const sameAsAwlyaa = await verifyPasscode(clean, school.awlyaaPasswordHash);
        if (sameAsAwlyaa) {
          setErrorMsg(
            'يجب أن يختلف الرقم السري للخانة السرية عن كلمة سر فضاء الأولياء.',
          );
          return;
        }
      }

      setBusy(true);
      const hashed = await hashPasscode(clean);
      const updated = await saveSecurityPasscodes(
        uid,
        school,
        mode === 'app'
          ? { appPasswordHash: hashed }
          : mode === 'awlyaa'
            ? { awlyaaPasswordHash: hashed }
            : { auditPasswordHash: hashed },
      );
      onPasscodeConfigured(updated);
      setPasscode('');
      setConfirmPasscode('');
      onUnlocked();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر حفظ كلمة السر الجديدة.',
      );
    } finally {
      setBusy(false);
    }
  };

  const wrapperClass =
    mode === 'app'
      ? 'min-h-screen aqua-canvas flex flex-col justify-between'
      : 'py-8 flex items-center justify-center';

  const cardElement = (
    <div className="w-full max-w-md card-sculpted bg-white/95 border border-teal-200/90 shadow-sm p-6 sm:p-7 space-y-5">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl rounded-tr-[22px] bg-gradient-to-br from-teal-700 to-cyan-700 text-white flex items-center justify-center shrink-0 shadow-xs">
            {mode === 'app' ? (
              <Lock className="w-5 h-5" />
            ) : (
              <Globe className="w-5 h-5" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              {subtitle}
            </p>
          </div>
        </div>

        {!isConfigured ? (
          isAdmin ? (
            <form onSubmit={(e) => void handleInitialSetup(e)} className="space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-teal-950 leading-relaxed">
                لم يتم ضبط{' '}
                <strong>
                  {mode === 'app'
                    ? 'كلمة سر الدخول للتطبيق'
                    : mode === 'awlyaa'
                      ? 'كلمة سر فضاء الأولياء'
                      : 'الرقم السري للخانة السرية'}
                </strong>{' '}
                بعد. بصفتك مدير المؤسسة، عيّن كلمة السر الآن لحماية البيانات (يمكن تغييرها لاحقاً من الإعدادات).
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">
                  كلمة السر الجديدة (4 أحرف/أرقام على الأقل)
                </label>
                <div className="relative">
                  <input
                    type={showPasscode ? 'text' : 'password'}
                    required
                    minLength={4}
                    maxLength={64}
                    dir="ltr"
                    autoFocus
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="••••••"
                    className="w-full pl-10 pr-3 py-2.5 border field-aqua font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((v) => !v)}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-teal-800"
                    aria-label={showPasscode ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}
                  >
                    {showPasscode ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">
                  تأكيد كلمة السر الجديدة
                </label>
                <input
                  type={showPasscode ? 'text' : 'password'}
                  required
                  minLength={4}
                  maxLength={64}
                  dir="ltr"
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  placeholder="••••••"
                  className="w-full px-3 py-2.5 border field-aqua font-mono"
                />
              </div>

              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800">
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-50"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>
                  {busy
                    ? 'جاري الحفظ والتفعيل...'
                    : mode === 'app'
                      ? 'حفظ كلمة السر ودخول التطبيق'
                      : mode === 'awlyaa'
                        ? 'حفظ كلمة السر وفتح فضاء الأولياء'
                        : 'حفظ الرقم السري وفتح السجل السري'}
                </span>
              </button>
            </form>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 leading-relaxed">
                بانتظار قيام مدير المؤسسة بضبط{' '}
                {mode === 'app'
                  ? 'كلمة سر الدخول للتطبيق'
                  : mode === 'awlyaa'
                    ? 'كلمة سر فضاء الأولياء'
                    : 'الرقم السري للخانة السرية'}{' '}
                لأول مرة قبل فتح هذا القسم.
              </div>
              {mode === 'app' && onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-50"
                >
                  <LogOut className="w-4 h-4" />
                  <span>تسجيل الخروج</span>
                </button>
              )}
            </div>
          )
        ) : (
          <form onSubmit={(e) => void handleVerify(e)} className="space-y-4 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1.5">
                {mode === 'app'
                  ? 'كلمة سر الدخول للتطبيق'
                  : mode === 'awlyaa'
                    ? 'كلمة سر فضاء الأولياء'
                    : 'الرقم السري للخانة السرية'}
              </label>
              <div className="relative">
                <input
                  type={showPasscode ? 'text' : 'password'}
                  required
                  dir="ltr"
                  autoFocus
                  disabled={cooldownLeft > 0}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="أدخل كلمة السر..."
                  className="w-full pl-10 pr-3 py-2.5 border field-aqua font-mono disabled:bg-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((v) => !v)}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-teal-800"
                  aria-label={showPasscode ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}
                >
                  {showPasscode ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {cooldownLeft > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-medium tabular-nums">
                يرجى الانتظار {cooldownLeft} ثانية قبل إعادة المحاولة.
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800">
                {errorMsg}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <button
                type="submit"
                disabled={busy || cooldownLeft > 0}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-50"
              >
                <KeyRound className="w-4 h-4" />
                <span>
                  {busy
                    ? 'جاري التحقق...'
                    : mode === 'app'
                      ? 'دخول إلى التطبيق'
                      : mode === 'awlyaa'
                        ? 'فتح فضاء الأولياء'
                        : 'فتح السجل السري'}
                </span>
              </button>

              {mode === 'audit' && onCancel && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50"
                >
                  <span>إلغاء والعودة</span>
                </button>
              )}

              {mode === 'app' && onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>تسجيل الخروج من الحساب</span>
                </button>
              )}
            </div>
          </form>
        )}
    </div>
  );

  if (mode === 'app') {
    return (
      <div className={wrapperClass}>
        <div className="flex-1 flex items-center justify-center p-5">{cardElement}</div>
        <DeveloperSignatureFooter schoolName={`${school.schoolName} · ${school.municipality}`} />
      </div>
    );
  }

  return <div className={wrapperClass}>{cardElement}</div>;
}
