import { LogIn, LogOut, ShieldAlert, GraduationCap, Copy, Check } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { DeveloperSignatureFooter } from './DeveloperSignatureFooter';
import { ModernShowcaseBanner } from './ModernShowcaseBanner';
import { PWAInstallButton } from './PWAInstallButton';

export function AuthGate() {
  const { user, isAuthorized, authError, signIn, logOut } = useAuth();
  const [copiedUid, setCopiedUid] = useState(false);

  const handleCopyUid = async () => {
    if (!user?.uid) return;
    try {
      await navigator.clipboard.writeText(user.uid);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  if (user && !isAuthorized) {
    return (
      <div className="min-h-screen aqua-canvas flex items-center justify-center p-6">
        <div className="max-w-lg w-full card-sculpted bg-white/95 border border-teal-200 p-8 shadow-sm">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-11 h-11 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                الحساب غير مخول للوصول إلى سجل المتوسطة
              </h1>
              <p className="text-xs text-slate-500">
                متوسطة بوخبزة المشري · سيدي امحمد بن عودة
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed mb-5">
            تم تسجيل الدخول بالبريد الإلكتروني{' '}
            <span className="font-mono text-slate-900" dir="ltr">
              {user.email}
            </span>
            ، لكن هذا الحساب غير مدرج ضمن قائمة الطاقم الإداري المخول. يرجى تزويد مدير المؤسسة بمعرف الحساب أدناه لتفعيل صلاحيتك.
          </p>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 mb-6 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs text-slate-500 mb-1">معرف المستخدم (UID)</div>
              <div className="font-mono text-xs text-slate-900 truncate" dir="ltr">
                {user.uid}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyUid}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-md text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
            >
              {copiedUid ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedUid ? 'تم النسخ' : 'نسخ'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={logOut}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen aqua-canvas flex flex-col justify-between">
      <div className="flex-1 flex items-center justify-center p-5 sm:p-8">
        <div className="max-w-5xl w-full space-y-6">
          <div className="card-banner-sculpted bg-white/95 border border-teal-200/90 shadow-xs p-6 sm:p-8">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
              <div className="flex items-start gap-3.5">
                <div className="w-12 h-12 rounded-2xl rounded-tr-[24px] bg-gradient-to-br from-teal-700 to-cyan-700 text-white flex items-center justify-center shrink-0 shadow-sm shadow-teal-700/20">
                  <GraduationCap className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-teal-800 mb-0.5">
                    الجمهورية الجزائرية الديمقراطية الشعبية · وزارة التربية الوطنية
                  </p>
                  <h1 className="text-xl font-bold text-slate-900">
                    متوسطة بوخبزة المشري — سيدي امحمد بن عودة
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed max-w-xl">
                    منصة إدارية عصرية لمتابعة الحضور والغيابات بالباركود ورمز QR، صور التلاميذ، وملصقات دفتر المراسلة.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row md:flex-col items-stretch sm:items-center md:items-stretch gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={signIn}
                  className="inline-flex items-center justify-center gap-2.5 px-5 py-3 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-sm font-semibold hover:from-teal-800 hover:to-emerald-700 transition-colors shadow-xs whitespace-nowrap"
                >
                  <LogIn className="w-4 h-4" />
                  <span>تسجيل الدخول بحساب الإدارة (Google)</span>
                </button>
                <div className="flex justify-center">
                  <PWAInstallButton />
                </div>
              </div>
            </div>

            {authError && (
              <div className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                {authError}
              </div>
            )}
          </div>

          <ModernShowcaseBanner compact />
        </div>
      </div>

      <DeveloperSignatureFooter />
    </div>
  );
}
