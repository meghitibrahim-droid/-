import { useRef } from 'react';
import { Feather, Shield } from 'lucide-react';

interface DeveloperSignatureFooterProps {
  schoolName?: string;
  onOpenSecretAudit?: () => void;
}

export function DeveloperSignatureFooter({
  schoolName = 'متوسطة بوخبزة المشري · سيدي امحمد بن عودة',
  onOpenSecretAudit,
}: DeveloperSignatureFooterProps) {
  const tapCountRef = useRef(0);
  const tapTimerRef = useRef<number | null>(null);

  const handleSignatureTap = () => {
    if (!onOpenSecretAudit) return;
    tapCountRef.current += 1;
    if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
    if (tapCountRef.current >= 5) {
      tapCountRef.current = 0;
      onOpenSecretAudit();
      return;
    }
    tapTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0;
    }, 1800);
  };

  return (
    <footer className="no-print border-t border-teal-200/80 bg-white/85 backdrop-blur-sm px-5 lg:px-8 py-4 mt-8">
      <div className="max-w-[1400px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-600 text-center sm:text-right">
          <span>{schoolName}</span>
          <span className="mx-1 text-teal-300" aria-hidden="true">·</span>
          <span>نظام متابعة الحضور والغيابات ودفتر المراسلة (Barcode &amp; QR)</span>
          {onOpenSecretAudit && (
            <button
              type="button"
              onClick={onOpenSecretAudit}
              title="دخول محمي"
              aria-label="الولوج المحمي"
              className="inline-flex items-center justify-center w-6 h-6 rounded-lg text-slate-300 hover:text-teal-700 hover:bg-teal-50/80 transition-colors"
            >
              <Shield className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={handleSignatureTap}
          className="flex items-center gap-2.5 shrink-0 px-3.5 py-1.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-50 to-cyan-50/70 border border-teal-200/80 select-none cursor-default"
        >
          <Feather className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
          <span className="text-xs text-teal-800 font-semibold">بصمتي:</span>
          <span className="font-signature text-2xl sm:text-[26px] leading-none text-teal-950 tracking-normal">
            مغيت إبراهيم
          </span>
        </button>
      </div>
    </footer>
  );
}
