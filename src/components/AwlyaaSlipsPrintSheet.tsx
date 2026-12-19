import type { AwlyaaSlipItem, SchoolSettings } from '../types/school';

interface AwlyaaSlipsPrintSheetProps {
  items: AwlyaaSlipItem[];
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
}

export function AwlyaaSlipsPrintSheet({ items, school }: AwlyaaSlipsPrintSheetProps) {
  return (
    <div className="grid grid-cols-2 gap-3" dir="rtl">
      {items.map((item) => {
        const displayName =
          `${item.lastName} ${item.firstName === '—' ? '' : item.firstName}`.trim() ||
          item.fullName;
        const secondaryValue = item.birthDate || item.nationalId || school.academicYear;
        const secondaryLabel = item.birthDate
          ? 'تاريخ الازدياد: '
          : item.nationalId
            ? 'رقم التعريف: '
            : 'السنة: ';

        return (
          <div
            key={item.id}
            className="print-break-inside-avoid border border-dashed border-slate-400 rounded-xl p-3.5 bg-white flex flex-col justify-between gap-2.5"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2">
              <div className="min-w-0">
                <div className="text-[10px] text-slate-500 truncate">
                  وزارة التربية الوطنية · منصة فضاء الأولياء
                </div>
                <div className="text-xs font-bold text-slate-900 mt-0.5 truncate">
                  {school.schoolName} — {school.municipality}
                </div>
              </div>
              <div className="text-[10px] font-bold text-blue-900 border border-blue-200 bg-blue-50 px-2 py-0.5 rounded whitespace-nowrap shrink-0">
                قصاصة فضاء الأولياء
              </div>
            </div>

            {/* Student identity */}
            <div className="space-y-1 text-xs">
              <div className="truncate">
                <span className="text-slate-500">التلميذ(ة): </span>
                <span className="font-bold text-slate-900">{displayName}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="truncate">
                  <span className="text-slate-500">القسم / الفئة: </span>
                  <span className="font-bold text-blue-900">
                    {item.className || 'خارج القائمة الحالية'}
                  </span>
                </div>
                <div className="truncate">
                  <span className="text-slate-500">{secondaryLabel}</span>
                  <span className="font-mono text-slate-800 tabular-nums" dir="ltr">
                    {secondaryValue}
                  </span>
                </div>
              </div>
            </div>

            {/* Credentials box */}
            <div className="bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 space-y-1.5">
              <div>
                <div className="text-[10px] font-semibold text-slate-500">البريد الإلكتروني:</div>
                <div className="font-mono text-xs font-bold text-slate-900 truncate" dir="ltr">
                  {item.portalEmail || '—'}
                </div>
              </div>
              <div className="border-t border-slate-200 pt-1.5 flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold text-slate-500">الرقم السري:</span>
                <span className="font-mono text-xs font-bold text-blue-900" dir="ltr">
                  {item.portalPassword || '—'}
                </span>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between gap-2 text-[10px] pt-0.5">
              <span className="text-slate-500 truncate">
                {item.streamBranch
                  ? `الشعبة: ${item.streamBranch}`
                  : item.bemFeeStatus && item.bemFeeStatus !== 'غير معني'
                    ? `حقوق BEM: ${item.bemFeeStatus}`
                    : 'للدخول والمتابعة:'}
              </span>
              <span className="font-mono font-semibold text-blue-800 shrink-0" dir="ltr">
                awlyaa.education.dz/login
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
