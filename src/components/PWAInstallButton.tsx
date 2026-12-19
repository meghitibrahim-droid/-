import { Download, Share, Smartphone, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex items-center justify-center gap-2 rounded-xl rounded-tr-2xl border border-teal-200 bg-teal-50 text-teal-900 font-semibold hover:bg-teal-100 transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`inline-flex items-center justify-center gap-2 rounded-xl rounded-tr-2xl border border-teal-200 bg-white text-teal-900 font-semibold hover:bg-teal-50 transition-colors whitespace-nowrap shrink-0 ${
            compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
          }`}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          <span>تثبيت على الهاتف</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-teal-950/45 p-4">
            <div className="w-full max-w-sm card-sculpted bg-white border border-teal-200 p-6 shadow-xl">
              <div className="flex items-center justify-between gap-3 mb-3">
                <h3 className="text-base font-bold text-slate-900">
                  تثبيت التطبيق على iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-teal-50"
                  aria-label="إغلاق"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2.5 text-xs text-slate-600 leading-relaxed mb-5">
                <li className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-md bg-teal-50 text-teal-900 font-bold flex items-center justify-center shrink-0 tabular-nums">
                    1
                  </span>
                  <span>
                    اضغط على زر <strong>المشاركة</strong>{' '}
                    <Share className="inline w-3.5 h-3.5 text-teal-700" /> في شريط متصفح Safari.
                  </span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-md bg-teal-50 text-teal-900 font-bold flex items-center justify-center shrink-0 tabular-nums">
                    2
                  </span>
                  <span>
                    مرر للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية</strong> (Add to Home Screen).
                  </span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2.5 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800 transition-colors"
              >
                حسناً
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
